import * as THREE from "three";

/**
 * Client-side probe dynamics: the pseudo-Newtonian Paczyński–Wiita potential
 * Φ(r) = −M / (r − r_s), integrated with fixed-substep semi-implicit Euler.
 * This is the standard "honest but simplified" black-hole potential — it
 * reproduces the ISCO at r = 3 r_s and diverging pull at the horizon — but it
 * is an approximation, not a geodesic. All genuinely relativistic curves in
 * the scene come precomputed from the Python backend.
 *
 * Units are geometrized (G = c = 1, M = 1, r_s = 2); `timeScale` only maps
 * wall-clock seconds to simulation time for pacing, it never changes the
 * dynamics.
 */

export interface SimOptions {
  schwarzschildRadius: number;
  mass?: number;
  timeScale?: number;
  thrustAccel?: number;
  brakeAccel?: number;
}

const SUBSTEP = 0.02;
const CAPTURE_FACTOR = 1.05;
const OUTER_LEASH = 150;

export class ProbeSim {
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  captured = false;

  private readonly rs: number;
  private readonly mass: number;
  private readonly timeScale: number;
  readonly thrustAccel: number;
  readonly brakeAccel: number;
  private readonly scratch = new THREE.Vector3();

  constructor(options: SimOptions) {
    this.rs = options.schwarzschildRadius;
    this.mass = options.mass ?? this.rs / 2;
    this.timeScale = options.timeScale ?? 26;
    // Δv per real second is thrustAccel × timeScale: keep burns gentle so a
    // held key nudges the orbit instead of deorbiting it.
    this.thrustAccel = options.thrustAccel ?? 0.0022;
    this.brakeAccel = options.brakeAccel ?? 0.0042;
    this.reset();
  }

  reset(): void {
    // Slightly eccentric prograde start above the disk plane, drifting down
    // through it so the opening shot has depth.
    const r0 = 22;
    this.position.set(r0, 2.2, 0);
    const vCirc = Math.sqrt(this.mass * r0) / (r0 - this.rs);
    this.velocity.set(0, -0.006, vCirc * 0.96);
    this.captured = false;
  }

  radius(): number {
    return this.position.length();
  }

  /** Coordinate speed in units of c (geometrized velocity magnitude). */
  speed(): number {
    return this.velocity.length();
  }

  timeDilationFactor(): number {
    const r = this.radius();
    return r > this.rs ? Math.sqrt(1 - this.rs / r) : 0;
  }

  private accelerationInto(position: THREE.Vector3, out: THREE.Vector3): void {
    const r = Math.max(position.length(), this.rs * 0.5);
    const denom = Math.max(r - this.rs, 0.04);
    const magnitude = this.mass / (denom * denom);
    out.copy(position).multiplyScalar(-magnitude / r);
  }

  /**
   * Advance by `dtReal` wall-clock seconds. `thrust` is a world-frame unit
   * (or shorter) direction; `brake` opposes the current velocity.
   */
  step(dtReal: number, thrust: THREE.Vector3, brake: boolean): void {
    if (this.captured) return;
    let remaining = Math.min(dtReal, 1 / 20) * this.timeScale;
    while (remaining > 0) {
      const h = Math.min(SUBSTEP, remaining);
      remaining -= h;

      this.accelerationInto(this.position, this.scratch);
      this.velocity.addScaledVector(this.scratch, h);
      this.velocity.addScaledVector(thrust, this.thrustAccel * h);
      if (brake && this.velocity.lengthSq() > 1e-8) {
        const drop = Math.min(this.brakeAccel * h, this.velocity.length());
        this.velocity.addScaledVector(
          this.scratch.copy(this.velocity).normalize(),
          -drop,
        );
      }
      // Invisible guardrail: past the leash, bleed outward radial velocity so
      // the probe never strands itself in empty space.
      const r = this.position.length();
      if (r > OUTER_LEASH) {
        const outward = this.position.dot(this.velocity) / r;
        if (outward > 0) {
          this.velocity.addScaledVector(
            this.scratch.copy(this.position).normalize(),
            -outward * Math.min(1, 0.5 * h),
          );
        }
      }
      this.position.addScaledVector(this.velocity, h);

      if (this.position.length() <= this.rs * CAPTURE_FACTOR) {
        this.captured = true;
        return;
      }
    }
  }

  /**
   * Ballistic look-ahead (no thrust) for the predicted-path line. Writes up
   * to `maxPoints` xyz triples into `out` and returns the count written.
   * Stops at capture or once the path leaves the interesting region.
   */
  predict(out: Float32Array, maxPoints: number): number {
    const pos = this.scratch.copy(this.position).clone();
    const vel = this.velocity.clone();
    const accel = new THREE.Vector3();
    const h = 0.6;
    const stride = 4; // one stored point per `stride` integration steps
    let written = 0;
    for (let i = 0; i < maxPoints * stride; i += 1) {
      accel.set(0, 0, 0);
      const r = Math.max(pos.length(), this.rs * 0.5);
      const denom = Math.max(r - this.rs, 0.04);
      accel.copy(pos).multiplyScalar(-this.mass / (denom * denom) / r);
      vel.addScaledVector(accel, h);
      pos.addScaledVector(vel, h);
      if (i % stride === 0) {
        out[written * 3] = pos.x;
        out[written * 3 + 1] = pos.y;
        out[written * 3 + 2] = pos.z;
        written += 1;
      }
      if (pos.length() <= this.rs * CAPTURE_FACTOR || pos.length() > 220) break;
    }
    return written;
  }

  /** 0 → safe, 1 → at the capture threshold; drives every danger cue. */
  dangerLevel(): number {
    const r = this.radius();
    const outer = 3.4 * this.rs;
    const inner = 1.15 * this.rs;
    if (r >= outer) return 0;
    if (r <= inner) return 1;
    const t = (outer - r) / (outer - inner);
    return t * t * (3 - 2 * t);
  }
}
