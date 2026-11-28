import * as THREE from "three";
import { FadingStreak, glowSprite } from "./scene/primitives";

/**
 * Disk flare hazards: every minute or so a magnetic reconnection event
 * "charges" at a random azimuth on the accretion disk's inner edge (warning
 * pulse + klaxon), then hurls a plasma bolus outward on a slow spiral. Fly
 * near it and it chews the hull; scan it in flight (F) and it pays the best
 * transient-science bounty in the game. Entirely cinematography and game
 * fiction — reconnection flares are real astrophysics, this one is a glow
 * sprite with a timer. Timings are wall-clock seconds, tuned for pacing.
 */

export type FlarePhase = "idle" | "charging" | "active";

export interface FlareHooks {
  /** Charging began; bearing is degrees clockwise from +x in the disk plane. */
  onWarning?: (bearing: number) => void;
  onErupt?: () => void;
  /** The bolus dissipated without incident. */
  onExpire?: () => void;
}

export interface FlareOptions {
  diskInnerRadius: number;
  /** First flare fires sooner than the steady cadence, to teach the mechanic. */
  firstDelay?: number;
}

const CHARGE_SECONDS = 3.4;
const LIFE_SECONDS = 10;
const BOLUS_SPEED = 2.1; // scene units per real second, outward
const SPIRAL_RATE = 0.16; // radians per second of azimuthal drift
const HAZARD_RADIUS = 3.0; // hull damage inside this range
const SCAN_RANGE = 5.0;
export const FLARE_SCAN_SCORE = 500;

export class FlareDirector {
  readonly object = new THREE.Group();
  phase: FlarePhase = "idle";

  /** Live world position of the charge site / bolus, for radar and camera. */
  readonly position = new THREE.Vector3();

  private timer: number;
  private azimuth = 0;
  private radius = 0;
  private age = 0;
  private scannedThisFlare = false;

  private readonly core: THREE.Sprite;
  private readonly halo: THREE.Sprite;
  private readonly light: THREE.PointLight;
  private readonly trail: FadingStreak;
  private trailClock = 0;

  constructor(
    glowMap: THREE.Texture,
    private readonly options: FlareOptions,
    private readonly hooks: FlareHooks = {},
  ) {
    this.timer = options.firstDelay ?? 24 + Math.random() * 18;
    this.core = glowSprite(glowMap, 0xfff1c8, 0, 0.95);
    this.halo = glowSprite(glowMap, 0xff8a3c, 0, 0.5);
    this.light = new THREE.PointLight(0xff9a4a, 0, 26, 1.9);
    this.trail = new FadingStreak(140, 0xffa14a, 0.65);
    this.object.add(this.core, this.halo, this.light, this.trail.object);
    this.object.visible = false;
  }

  active(): boolean {
    return this.phase === "active";
  }

  /** Force the cycle to start now (teaching moment + Playwright hook). */
  trigger(): void {
    if (this.phase === "idle") this.timer = 0;
  }

  /** 0..1 hull hazard by proximity to the live bolus. */
  hazardAt(probePos: THREE.Vector3): number {
    if (this.phase !== "active") return 0;
    const d = probePos.distanceTo(this.position);
    if (d >= HAZARD_RADIUS) return 0;
    const t = 1 - d / HAZARD_RADIUS;
    return t * t;
  }

  /**
   * Attempt a transient scan of the live bolus; returns the bounty once per
   * eruption, null otherwise. Wired behind the same F key as the survey.
   */
  tryScan(probePos: THREE.Vector3): number | null {
    if (this.phase !== "active" || this.scannedThisFlare) return null;
    if (probePos.distanceTo(this.position) > SCAN_RANGE) return null;
    this.scannedThisFlare = true;
    return FLARE_SCAN_SCORE;
  }

  update(dt: number): void {
    this.timer -= dt;
    if (this.phase === "idle") {
      if (this.timer <= 0) this.beginCharging();
      return;
    }

    this.age += dt;
    if (this.phase === "charging") {
      // The charge site rides the disk's inner edge, swelling as it arms.
      this.position.set(
        Math.cos(this.azimuth) * this.radius,
        0.05,
        Math.sin(this.azimuth) * this.radius,
      );
      const swell = Math.min(1, this.age / CHARGE_SECONDS);
      const flicker = 0.75 + 0.25 * Math.sin(this.age * 21);
      this.core.scale.setScalar((0.3 + 0.9 * swell) * flicker);
      this.halo.scale.setScalar((1.0 + 2.2 * swell) * flicker);
      (this.core.material as THREE.SpriteMaterial).opacity = 0.5 + 0.45 * swell;
      (this.halo.material as THREE.SpriteMaterial).opacity = 0.2 + 0.25 * swell;
      this.light.intensity = 2.5 * swell * flicker;
      this.syncSprites();
      if (this.age >= CHARGE_SECONDS) this.erupt();
      return;
    }

    // Active bolus: outward spiral, following the disk's sense of rotation.
    this.radius += BOLUS_SPEED * dt;
    this.azimuth += SPIRAL_RATE * dt;
    this.position.set(
      Math.cos(this.azimuth) * this.radius,
      0.05,
      Math.sin(this.azimuth) * this.radius,
    );
    const life = 1 - this.age / LIFE_SECONDS;
    const flicker = 0.8 + 0.2 * Math.sin(this.age * 17);
    this.core.scale.setScalar(1.5 * flicker * (0.4 + 0.6 * life));
    this.halo.scale.setScalar(4.2 * flicker * (0.4 + 0.6 * life));
    (this.core.material as THREE.SpriteMaterial).opacity = 0.95 * life;
    (this.halo.material as THREE.SpriteMaterial).opacity = 0.4 * life;
    this.light.intensity = 5.5 * life * flicker;
    this.syncSprites();

    this.trailClock -= dt;
    if (this.trailClock <= 0) {
      this.trailClock = 0.05;
      this.trail.push(this.position);
    }

    if (this.age >= LIFE_SECONDS) {
      this.phase = "idle";
      this.object.visible = false;
      this.trail.clear();
      this.timer = 42 + Math.random() * 33;
      this.hooks.onExpire?.();
    }
  }

  private beginCharging(): void {
    this.phase = "charging";
    this.age = 0;
    this.scannedThisFlare = false;
    this.azimuth = Math.random() * Math.PI * 2;
    this.radius = this.options.diskInnerRadius * 1.04;
    this.trail.clear();
    this.object.visible = true;
    this.hooks.onWarning?.((this.azimuth * 180) / Math.PI);
  }

  private erupt(): void {
    this.phase = "active";
    this.age = 0;
    this.hooks.onErupt?.();
  }

  private syncSprites(): void {
    this.core.position.copy(this.position);
    this.halo.position.copy(this.position);
    this.light.position.copy(this.position);
  }
}
