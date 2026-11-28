import * as THREE from "three";

/**
 * Cinematic camera rig with three modes:
 * - "intro":       a scripted 9-second sweep from deep space down to the
 *                  probe's shoulder; any input skips it,
 * - "chase":       damped orbit around the probe, framing both probe and
 *                  hole, with a slow idle drift so the shot never sits still,
 * - "observatory": damped orbit around the black hole itself.
 * Danger adds a small hand-held tremble instead of a hard shake.
 */

export type CameraMode = "intro" | "chase" | "observatory";

const INTRO_DURATION = 9;

export class CameraRig {
  mode: CameraMode = "intro";

  private yaw = 2.35;
  private pitch = 0.24;
  private distance = 7.5;
  private introTime = 0;
  private idleTime = 0;

  private readonly smoothedPos = new THREE.Vector3(52, 20, 34);
  private readonly smoothedTarget = new THREE.Vector3();
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredTarget = new THREE.Vector3();
  private readonly introStart = new THREE.Vector3(60, 22, 40);
  private readonly scratch = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    camera.position.copy(this.smoothedPos);
  }

  applyPointer(dx: number, dy: number, wheel: number): void {
    if (dx !== 0 || dy !== 0 || wheel !== 0) this.idleTime = 0;
    this.yaw -= dx * 0.0042;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0032, -1.25, 1.25);
    const zoomScale = this.mode === "observatory" ? 0.045 : 0.011;
    this.distance = THREE.MathUtils.clamp(
      this.distance * (1 + wheel * zoomScale * 0.01),
      this.mode === "observatory" ? 8 : 2.6,
      this.mode === "observatory" ? 90 : 26,
    );
  }

  cycleMode(): CameraMode {
    if (this.mode === "intro") this.skipIntro();
    this.mode = this.mode === "chase" ? "observatory" : "chase";
    this.distance = this.mode === "observatory" ? 34 : 7.5;
    return this.mode;
  }

  skipIntro(): void {
    if (this.mode === "intro") {
      this.mode = "chase";
    }
  }

  introRunning(): boolean {
    return this.mode === "intro";
  }

  /** 0→1 progress of the scripted opening, for HUD choreography. */
  introProgress(): number {
    return Math.min(this.introTime / INTRO_DURATION, 1);
  }

  update(dt: number, probePos: THREE.Vector3, danger: number, time: number): void {
    this.idleTime += dt;

    if (this.mode === "intro") {
      this.introTime += dt;
      const t = THREE.MathUtils.smoothstep(this.introProgress(), 0, 1);
      // Sweep: wide establishing arc that spirals down to the chase slot.
      const angle = 2.9 - 1.05 * t;
      const radius = THREE.MathUtils.lerp(this.introStart.length(), 26, t);
      const height = THREE.MathUtils.lerp(this.introStart.y, 7, t);
      this.desiredPos.set(
        Math.cos(angle) * radius,
        height,
        Math.sin(angle) * radius,
      );
      this.scratch.set(0, 0, 0).lerp(probePos, t * 0.7);
      this.desiredTarget.copy(this.scratch);
      const ease = 1 - Math.exp(-dt * 2.2);
      this.smoothedPos.lerp(this.desiredPos, ease);
      this.smoothedTarget.lerp(this.desiredTarget, ease);
      if (this.introTime >= INTRO_DURATION) {
        this.mode = "chase";
        this.distance = 7.5;
      }
    } else if (this.mode === "chase") {
      // Slow idle drift keeps the frame alive when the user lets go.
      if (this.idleTime > 5) this.yaw += dt * 0.03;

      const cosP = Math.cos(this.pitch);
      this.desiredPos.set(
        probePos.x + Math.cos(this.yaw) * cosP * this.distance,
        probePos.y + Math.sin(this.pitch) * this.distance,
        probePos.z + Math.sin(this.yaw) * cosP * this.distance,
      );
      // Frame probe and hole together: look slightly past the probe toward
      // the origin.
      this.desiredTarget.copy(probePos).multiplyScalar(0.78);
      const ease = 1 - Math.exp(-dt * 3.4);
      this.smoothedPos.lerp(this.desiredPos, ease);
      this.smoothedTarget.lerp(this.desiredTarget, ease);
    } else {
      if (this.idleTime > 6) this.yaw += dt * 0.02;
      const cosP = Math.cos(this.pitch);
      this.desiredPos.set(
        Math.cos(this.yaw) * cosP * this.distance,
        Math.sin(this.pitch) * this.distance,
        Math.sin(this.yaw) * cosP * this.distance,
      );
      this.desiredTarget.set(0, 0, 0);
      const ease = 1 - Math.exp(-dt * 3.0);
      this.smoothedPos.lerp(this.desiredPos, ease);
      this.smoothedTarget.lerp(this.desiredTarget, ease);
    }

    this.camera.position.copy(this.smoothedPos);
    if (danger > 0.01) {
      const tremble = danger * danger * 0.09;
      this.camera.position.x += Math.sin(time * 31.7) * tremble;
      this.camera.position.y += Math.sin(time * 27.1 + 1.7) * tremble;
      this.camera.position.z += Math.cos(time * 34.3 + 0.6) * tremble;
    }
    this.camera.lookAt(this.smoothedTarget);
  }
}
