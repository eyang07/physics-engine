import * as THREE from "three";
import { glowSprite } from "./scene/primitives";

/**
 * The gate trial: a repeatable time-trial course of glowing rings laid along
 * a Keplerian-shaped ellipse (focus on the hole) that dives from the calm
 * mid-field down past the photon band and back out. Fly the gates in order
 * against the clock; medals pay credits and the best time persists. The
 * course shape borrows the r(ν) = p/(1 + e·cos ν) conic only as level
 * geometry — it is a race track, not an orbit the probe model would fly.
 * Toggle with J; capture or breach aborts the run.
 */

export type TrialMedal = "gold" | "silver" | "bronze";

export interface TrialHooks {
  onStart?: () => void;
  onGate?: (passed: number, total: number) => void;
  onFinish?: (ms: number, medal: TrialMedal | null, reward: number, record: boolean) => void;
  onAbort?: (reason: string) => void;
}

export interface TrialOptions {
  /** Ellipse periapsis — placed just outside the photon band. */
  periapsis: number;
  apoapsis: number;
  gateCount?: number;
  timeLimitSeconds?: number;
  /** Previous best in ms, for the record callout. */
  bestMs?: number | null;
}

const GATE_RADIUS = 1.0;
const PASS_DISTANCE = 1.3;
const MEDALS: { medal: TrialMedal; seconds: number; reward: number }[] = [
  { medal: "gold", seconds: 60, reward: 600 },
  { medal: "silver", seconds: 95, reward: 350 },
  { medal: "bronze", seconds: Infinity, reward: 180 },
];

export class TrialDirector {
  readonly object = new THREE.Group();
  running = false;

  private readonly chip = document.getElementById("bhTrial")!;
  private readonly gates: {
    position: THREE.Vector3;
    ring: THREE.Mesh;
    material: THREE.MeshBasicMaterial;
  }[] = [];
  private readonly beacon: THREE.Sprite;
  private readonly gateCount: number;
  private readonly timeLimit: number;
  private bestMs: number | null;
  private next = 0;
  private elapsedS = 0;
  private uiClock = 0;

  constructor(
    glowMap: THREE.Texture,
    private readonly options: TrialOptions,
    private readonly hooks: TrialHooks = {},
  ) {
    this.gateCount = options.gateCount ?? 9;
    this.timeLimit = options.timeLimitSeconds ?? 150;
    this.bestMs = options.bestMs ?? null;
    const geometry = new THREE.TorusGeometry(GATE_RADIUS, 0.05, 8, 40);
    for (let i = 0; i < this.gateCount; i += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: 0x9fd0ff,
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(geometry, material);
      this.object.add(ring);
      this.gates.push({ position: new THREE.Vector3(), ring, material });
    }
    this.beacon = glowSprite(glowMap, 0x8fffe0, 1.6, 0.5);
    this.object.add(this.beacon);
    this.object.visible = false;
  }

  bestTimeMs(): number | null {
    return this.bestMs;
  }

  /** Lay a fresh course and start the clock. */
  start(): void {
    const rp = this.options.periapsis;
    const ra = this.options.apoapsis;
    const e = (ra - rp) / (ra + rp);
    const p = rp * (1 + e);
    const tilt = Math.random() * Math.PI * 2;
    for (let i = 0; i < this.gateCount; i += 1) {
      const gate = this.gates[i];
      // True anomaly from apoapsis so the run starts wide and dives mid-course.
      const nu = Math.PI + (i / this.gateCount) * Math.PI * 2;
      const r = p / (1 + e * Math.cos(nu));
      const angle = tilt + nu;
      gate.position.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
      gate.ring.position.copy(gate.position);
    }
    // Face each ring along the direction of travel to the following gate.
    for (let i = 0; i < this.gateCount; i += 1) {
      const target = this.gates[(i + 1) % this.gateCount].position;
      this.gates[i].ring.lookAt(target);
    }
    this.next = 0;
    this.elapsedS = 0;
    this.uiClock = 0;
    this.running = true;
    this.object.visible = true;
    this.chip.hidden = false;
    this.refreshStyles();
    this.refreshChip();
    this.hooks.onStart?.();
  }

  abort(reason: string): void {
    if (!this.running) return;
    this.running = false;
    this.object.visible = false;
    this.chip.hidden = true;
    this.hooks.onAbort?.(reason);
  }

  /** Gate anchors for the radar overlay; `next` marks the live gate. */
  radarGates(): { position: THREE.Vector3; passed: boolean; next: boolean }[] {
    if (!this.running) return [];
    return this.gates.map((gate, i) => ({
      position: gate.position,
      passed: i < this.next,
      next: i === this.next,
    }));
  }

  update(dt: number, probePos: THREE.Vector3, controllable: boolean): void {
    if (!this.running) return;
    if (!controllable) return; // clock holds during capture choreography; abort comes from main

    this.elapsedS += dt;
    if (this.elapsedS > this.timeLimit) {
      this.abort("TRIAL EXPIRED");
      return;
    }

    const gate = this.gates[this.next];
    if (probePos.distanceTo(gate.position) < PASS_DISTANCE) {
      this.next += 1;
      if (this.next >= this.gateCount) {
        this.finish();
        return;
      }
      this.refreshStyles();
      this.hooks.onGate?.(this.next, this.gateCount);
    }

    // Pulse the live gate and park the beacon on it.
    const live = this.gates[this.next];
    const pulse = 0.55 + 0.45 * Math.sin(this.elapsedS * 6);
    live.material.opacity = 0.5 + 0.4 * pulse;
    this.beacon.position.copy(live.position);
    (this.beacon.material as THREE.SpriteMaterial).opacity = 0.3 + 0.3 * pulse;

    this.uiClock -= dt;
    if (this.uiClock <= 0) {
      this.uiClock = 0.1;
      this.refreshChip();
    }
  }

  private finish(): void {
    this.running = false;
    this.object.visible = false;
    this.chip.hidden = true;
    const ms = Math.round(this.elapsedS * 1000);
    const tier = MEDALS.find((entry) => this.elapsedS < entry.seconds)!;
    const record = this.bestMs === null || ms < this.bestMs;
    if (record) this.bestMs = ms;
    this.hooks.onFinish?.(ms, tier.medal, tier.reward, record);
  }

  private refreshStyles(): void {
    for (let i = 0; i < this.gateCount; i += 1) {
      const gate = this.gates[i];
      if (i < this.next) {
        gate.material.color.setHex(0x62d9a0);
        gate.material.opacity = 0.14;
      } else if (i === this.next) {
        gate.material.color.setHex(0x8fffe0);
        gate.material.opacity = 0.85;
      } else {
        gate.material.color.setHex(0x9fd0ff);
        gate.material.opacity = 0.3;
      }
    }
  }

  private refreshChip(): void {
    this.chip.textContent = `TRIAL · GATE ${this.next + 1}/${this.gateCount} · ${this.elapsedS.toFixed(1)} s`;
  }
}
