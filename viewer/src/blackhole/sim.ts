import * as THREE from "three";

/**
 * Client-side probe dynamics: the pseudo-Newtonian Paczyński–Wiita potential
 * Φ(r) = −M / (r − r_h), integrated with fixed-substep semi-implicit Euler.
 * This is the standard "honest but simplified" black-hole potential — it
 * reproduces the ISCO at r = 3 r_s and diverging pull at the horizon — but it
 * is an approximation, not a geodesic. In SPIN mode the local frame is also
 * advected azimuthally at the backend-exported ZAMO rate ω(r), so hovering
 * inside the ergosphere is impossible; the combination is labeled
 * `paczynski-wiita-horizon + zamo-advection` (rigor: approximation) in the
 * bundle. All genuinely relativistic curves in the scene come precomputed
 * from the Python backend.
 *
 * Units are geometrized (G = c = 1, M = 1, r_s = 2); `timeScale` only maps
 * wall-clock seconds to simulation time for pacing, it never changes the
 * dynamics.
 */

export interface SimOptions {
  schwarzschildRadius: number;
  /** Capture/divergence radius; defaults to the Schwarzschild radius. In
   *  SPIN mode this is the outer Kerr horizon r_+. */
  horizonRadius?: number;
  /** ZAMO angular velocity ω(r) for frame-drag advection (SPIN mode). */
  frameDrag?: (radius: number) => number;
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
  /** Upgrade-bay multipliers on the base burn authority (game fiction). */
  thrustMultiplier = 1;
  brakeMultiplier = 1;

  private prevRadialVelocity = 0;
  private pendingPeriapsis: number | null = null;

  private readonly rs: number;
  private readonly horizon: number;
  private readonly frameDrag: ((radius: number) => number) | null;
  private readonly mass: number;
  private readonly timeScale: number;
  readonly thrustAccel: number;
  readonly brakeAccel: number;
  private readonly scratch = new THREE.Vector3();
  private static readonly UP = new THREE.Vector3(0, 1, 0);

  constructor(options: SimOptions) {
    this.rs = options.schwarzschildRadius;
    this.horizon = options.horizonRadius ?? this.rs;
    this.frameDrag = options.frameDrag ?? null;
    this.mass = options.mass ?? this.rs / 2;
    this.timeScale = options.timeScale ?? 26;
    // Δv per real second is thrustAccel × timeScale: authoritative enough
    // that a held key visibly bends the orbit, still gentle enough that a
    // tap nudges it.
    this.thrustAccel = options.thrustAccel ?? 0.0036;
    this.brakeAccel = options.brakeAccel ?? 0.007;
    this.reset();
  }

  reset(): void {
    // Slightly eccentric prograde start above the disk plane; the boot path
    // immediately re-seats the probe at the Haven Station dock, so this is
    // only the fallback state.
    const r0 = 22;
    this.position.set(r0, 2.2, 0);
    const vCirc = Math.sqrt(this.mass * r0) / (r0 - this.horizon);
    this.velocity.set(0, -0.006, vCirc * 0.96);
    this.captured = false;
    this.prevRadialVelocity = 0;
    this.pendingPeriapsis = null;
  }

  /** Seat the probe at a dock: co-located and co-moving with the station. */
  spawnAt(position: THREE.Vector3, velocity: THREE.Vector3): void {
    this.position.copy(position);
    this.velocity.copy(velocity);
    this.captured = false;
    this.prevRadialVelocity = 0;
    this.pendingPeriapsis = null;
  }

  radius(): number {
    return this.position.length();
  }

  /** Coordinate speed in units of c (geometrized velocity magnitude). */
  speed(): number {
    return this.velocity.length();
  }

  /**
   * Static-observer factor √(1 − 2M/r) (with r_s = 2M). In SPIN mode it
   * reaches 0 at the static limit r = 2M — the ergosphere boundary — where
   * hovering becomes impossible, rather than at the horizon.
   */
  timeDilationFactor(): number {
    const r = this.radius();
    return r > this.rs ? Math.sqrt(1 - this.rs / r) : 0;
  }

  /** Current ZAMO drag rate ω(r), 0 when frame dragging is off. */
  dragRate(): number {
    return this.frameDrag ? this.frameDrag(this.radius()) : 0;
  }

  /** Outward radial speed (positive = climbing away from the hole). */
  radialVelocity(): number {
    const r = this.radius();
    return r > 1e-8 ? this.position.dot(this.velocity) / r : 0;
  }

  /**
   * Consume the most recent periapsis passage, if one occurred since the
   * last call: the radius at which radial velocity swung inbound → outbound.
   * Gameplay telemetry for the graze missions, not a physics claim.
   */
  takePeriapsis(): number | null {
    const value = this.pendingPeriapsis;
    this.pendingPeriapsis = null;
    return value;
  }

  private accelerationInto(position: THREE.Vector3, out: THREE.Vector3): void {
    const r = Math.max(position.length(), this.horizon * 0.5);
    const denom = Math.max(r - this.horizon, 0.04);
    const magnitude = this.mass / (denom * denom);
    out.copy(position).multiplyScalar(-magnitude / r);
  }

  /**
   * Frame-drag advection: rigidly rotate the state about the spin axis by
   * ω(r)·h in the prograde (θ_xz-increasing) sense, matching the backend
   * orbit data. Gated to the ergosphere neighborhood (full inside
   * ~1.55 r_+, off above ~1.95 r_+): there a motionless probe is whirled
   * around and hovering is impossible, while mid-field orbits keep clean
   * PW dynamics. The gate is part of the labeled approximation; the HUD's
   * ω(r) readout stays the exact ZAMO rate.
   */
  private advect(position: THREE.Vector3, velocity: THREE.Vector3, h: number): void {
    if (!this.frameDrag) return;
    const r = position.length();
    const gate = THREE.MathUtils.clamp(
      (this.horizon * 1.95 - r) / (this.horizon * 0.4),
      0,
      1,
    );
    if (gate <= 0) return;
    const angle = -this.frameDrag(r) * gate * h;
    position.applyAxisAngle(ProbeSim.UP, angle);
    velocity.applyAxisAngle(ProbeSim.UP, angle);
  }

  /**
   * Advance by `dtReal` wall-clock seconds. `thrust` is a world-frame unit
   * (or shorter) direction; `brake` opposes the current velocity — or, when
   * `brakeReference` is given, the velocity *relative* to that reference
   * (the docking assist: near the station, Space matches its orbit instead
   * of killing all motion).
   */
  step(
    dtReal: number,
    thrust: THREE.Vector3,
    brake: boolean,
    brakeReference: THREE.Vector3 | null = null,
  ): void {
    if (this.captured) return;
    let remaining = Math.min(dtReal, 1 / 20) * this.timeScale;
    while (remaining > 0) {
      const h = Math.min(SUBSTEP, remaining);
      remaining -= h;

      this.accelerationInto(this.position, this.scratch);
      this.velocity.addScaledVector(this.scratch, h);
      this.velocity.addScaledVector(thrust, this.thrustAccel * this.thrustMultiplier * h);
      if (brake) {
        this.scratch.copy(this.velocity);
        if (brakeReference) this.scratch.sub(brakeReference);
        const rel = this.scratch.length();
        if (rel > 1e-8) {
          const drop = Math.min(this.brakeAccel * this.brakeMultiplier * h, rel);
          this.velocity.addScaledVector(this.scratch.normalize(), -drop);
        }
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
      this.advect(this.position, this.velocity, h);

      // Periapsis passage: radial velocity crossing inbound → outbound.
      const radialVelocity = this.radialVelocity();
      if (this.prevRadialVelocity < 0 && radialVelocity >= 0) {
        this.pendingPeriapsis = this.position.length();
      }
      this.prevRadialVelocity = radialVelocity;

      if (this.position.length() <= this.horizon * CAPTURE_FACTOR) {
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
      const r = Math.max(pos.length(), this.horizon * 0.5);
      const denom = Math.max(r - this.horizon, 0.04);
      accel.copy(pos).multiplyScalar(-this.mass / (denom * denom) / r);
      vel.addScaledVector(accel, h);
      pos.addScaledVector(vel, h);
      this.advect(pos, vel, h);
      if (i % stride === 0) {
        out[written * 3] = pos.x;
        out[written * 3 + 1] = pos.y;
        out[written * 3 + 2] = pos.z;
        written += 1;
      }
      if (pos.length() <= this.horizon * CAPTURE_FACTOR || pos.length() > 220) break;
    }
    return written;
  }

  /** 0 → safe, 1 → at the capture threshold; drives every danger cue. */
  dangerLevel(): number {
    const r = this.radius();
    const outer = 3.4 * this.horizon;
    const inner = 1.15 * this.horizon;
    if (r >= outer) return 0;
    if (r <= inner) return 1;
    const t = (outer - r) / (outer - inner);
    return t * t * (3 - 2 * t);
  }
}
