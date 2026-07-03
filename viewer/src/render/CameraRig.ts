import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

/**
 * FE-086 — the camera rig: named presets with damped transitions, plus a slow
 * idle auto-orbit that replaces the old per-mode `root.rotation.y` sway hack.
 *
 * The rig owns *framing motion* only — it eases `camera.position` and the
 * OrbitControls target toward preset goals and, when the viewer has been idle,
 * drifts the camera slowly around the target. It never touches scene content,
 * so what the data shows is exactly what the exports contain. Any user
 * interaction (OrbitControls `start`) interrupts both the tween and the orbit;
 * the orbit re-arms after `REARM_SECONDS` of idleness.
 */

export type CameraPreset = "hero" | "top" | "phase" | "follow";

/** Seconds for a preset transition to close ~63% of the remaining gap. */
const TWEEN_TAU = 0.45;
/** Snap threshold: below this remaining distance the tween completes. */
const TWEEN_EPSILON = 1e-3;
/** Idle seconds before the ambient auto-orbit re-arms after interaction. */
const REARM_SECONDS = 8;
/** Auto-orbit angular rate (rad/s) — slow, deliberate hero drift. */
const ORBIT_RATE = 0.03;
/** Damping for the follow preset's target tracking. */
const FOLLOW_TAU = 0.3;

export class CameraRig {
  private readonly homePosition = new THREE.Vector3();
  private readonly homeTarget = new THREE.Vector3();
  private goalPosition: THREE.Vector3 | null = null;
  private goalTarget: THREE.Vector3 | null = null;
  private preset: CameraPreset = "hero";
  private readonly focus = new THREE.Vector3();
  private hasFocus = false;
  private autoOrbit = true;
  // Start armed so the ambient drift replaces the old always-on sway from the
  // first frame; interaction resets this to 0.
  private idleSeconds = REARM_SECONDS;
  private lastNow = performance.now();
  private readonly scratch = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly controls: OrbitControls,
  ) {
    // Any user interaction takes over: cancel the tween, drop follow tracking,
    // and disarm the auto-orbit until the viewer has been idle again.
    controls.addEventListener("start", () => {
      this.goalPosition = null;
      this.goalTarget = null;
      this.preset = "hero";
      this.idleSeconds = 0;
    });
  }

  /** Capture the current framing as this scene's "hero" home. */
  setHome(position: THREE.Vector3, target: THREE.Vector3): void {
    this.homePosition.copy(position);
    this.homeTarget.copy(target);
    this.preset = "hero";
    this.goalPosition = null;
    this.goalTarget = null;
    this.idleSeconds = REARM_SECONDS;
  }

  /** The live point of interest (marker), used by the `follow` preset. */
  setFocus(point: THREE.Vector3): void {
    this.focus.copy(point);
    this.hasFocus = true;
  }

  /** Enable/disable the ambient idle auto-orbit (cinematic capture may pause it). */
  setAutoOrbit(on: boolean): void {
    this.autoOrbit = on;
  }

  /** Begin a damped transition to a named framing derived from the hero home. */
  goTo(preset: CameraPreset): void {
    this.preset = preset;
    const distance = Math.max(0.5, this.homePosition.distanceTo(this.homeTarget));
    const target = this.homeTarget.clone();
    let position: THREE.Vector3;
    if (preset === "top") {
      // Straight down; the tiny z offset keeps the up-vector well-defined.
      position = target.clone().add(new THREE.Vector3(0, distance, distance * 0.02));
    } else if (preset === "phase") {
      // Level, straight-on view — reads planar structure like a phase portrait.
      position = target.clone().add(new THREE.Vector3(0, distance * 0.12, distance));
    } else {
      // hero and follow both start from the home framing; follow then tracks.
      position = this.homePosition.clone();
    }
    this.goalPosition = position;
    this.goalTarget = target;
  }

  /**
   * Advance tweens/orbit on wall-clock time (idle drift must not pause or
   * scale with trajectory playback). Call once per rendered frame, before
   * `controls.update()`.
   */
  update(): void {
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0, (now - this.lastNow) / 1000));
    this.lastNow = now;
    this.idleSeconds += dt;

    if (this.goalPosition && this.goalTarget) {
      const alpha = 1 - Math.exp(-dt / TWEEN_TAU);
      this.camera.position.lerp(this.goalPosition, alpha);
      this.controls.target.lerp(this.goalTarget, alpha);
      const remaining =
        this.camera.position.distanceTo(this.goalPosition) +
        this.controls.target.distanceTo(this.goalTarget);
      if (remaining < TWEEN_EPSILON) {
        this.camera.position.copy(this.goalPosition);
        this.controls.target.copy(this.goalTarget);
        this.goalPosition = null;
        this.goalTarget = null;
      }
      return;
    }

    // Follow: the target eases after the live marker; the camera keeps its
    // offset, so the body stays centered while the frame drifts with it.
    if (this.preset === "follow" && this.hasFocus) {
      const alpha = 1 - Math.exp(-dt / FOLLOW_TAU);
      this.controls.target.lerp(this.focus, alpha);
    }

    // Ambient auto-orbit: a slow azimuthal drift around the target once the
    // viewer has been idle; interaction disarms it (idleSeconds resets).
    if (this.autoOrbit && this.idleSeconds >= REARM_SECONDS) {
      const angle = ORBIT_RATE * dt;
      this.scratch.copy(this.camera.position).sub(this.controls.target);
      this.scratch.applyAxisAngle(UP, angle);
      this.camera.position.copy(this.controls.target).add(this.scratch);
    }
  }
}

const UP = new THREE.Vector3(0, 1, 0);
