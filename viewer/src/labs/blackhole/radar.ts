import * as THREE from "three";

/**
 * Orbital radar: a top-down 2D minimap of the equatorial plane on a small
 * canvas. Reference rings (horizon, static limit, photon orbit, ISCOs, the
 * disk band) come straight from the backend bundle radii; the probe trail,
 * velocity vector, predicted path, and target blips are gameplay telemetry.
 * Radial distance is log-compressed so both the horizon neighborhood and the
 * outer field stay readable. Toggle with N.
 */

export interface RadarRing {
  radius: number;
  color: string;
  dashed?: boolean;
}

export interface RadarBlip {
  position: THREE.Vector3;
  scanned: boolean;
  /** Marker shape; survey targets are the default diamonds. */
  kind?: "target" | "station" | "gate" | "flare";
  /** Emphasized marker (the live trial gate, a charging flare). */
  highlight?: boolean;
}

export interface RadarOptions {
  rings: RadarRing[];
  /** [inner, outer] radii of the accretion disk band. */
  diskBand: [number, number];
  horizonRadius: number;
  maxRadius?: number;
}

const RADIAL_SCALE = 3.2; // log-compression knee
const TRAIL_CAPACITY = 130;
const REDRAW_INTERVAL = 1 / 24;
const TRAIL_INTERVAL = 0.1;

export class Radar {
  visible = true;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly rings: RadarRing[];
  private readonly diskBand: [number, number];
  private readonly horizonRadius: number;
  private readonly maxRadius: number;
  private readonly size: number;

  private readonly trail: Float32Array; // packed x,z pairs, ring buffer
  private trailCount = 0;
  private trailHead = 0;
  private trailClock = 0;
  private redrawClock = 0;

  private prediction: Float32Array | null = null;
  private predictionCount = 0;
  private clock = 0;

  constructor(canvas: HTMLCanvasElement, options: RadarOptions) {
    this.canvas = canvas;
    this.rings = options.rings;
    this.diskBand = options.diskBand;
    this.horizonRadius = options.horizonRadius;
    this.maxRadius = options.maxRadius ?? 60;
    this.trail = new Float32Array(TRAIL_CAPACITY * 2);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssSize = canvas.clientWidth || 190;
    this.size = cssSize * dpr;
    canvas.width = this.size;
    canvas.height = this.size;
    this.ctx = canvas.getContext("2d")!;
  }

  toggle(): boolean {
    this.visible = !this.visible;
    this.canvas.parentElement!.hidden = !this.visible;
    return this.visible;
  }

  clearTrail(): void {
    this.trailCount = 0;
    this.trailHead = 0;
  }

  setPrediction(buffer: Float32Array | null, count: number): void {
    this.prediction = buffer;
    this.predictionCount = count;
  }

  update(dt: number, probePos: THREE.Vector3, probeVel: THREE.Vector3, blips: RadarBlip[]): void {
    if (!this.visible) return;
    this.clock += dt;

    this.trailClock -= dt;
    if (this.trailClock <= 0) {
      this.trailClock = TRAIL_INTERVAL;
      this.trail[this.trailHead * 2] = probePos.x;
      this.trail[this.trailHead * 2 + 1] = probePos.z;
      this.trailHead = (this.trailHead + 1) % TRAIL_CAPACITY;
      this.trailCount = Math.min(this.trailCount + 1, TRAIL_CAPACITY);
    }

    this.redrawClock -= dt;
    if (this.redrawClock > 0) return;
    this.redrawClock = REDRAW_INTERVAL;
    this.draw(probePos, probeVel, blips);
  }

  /** World (x, z) → canvas pixels, log-compressed radially. */
  private project(x: number, z: number, out: [number, number]): void {
    const r = Math.hypot(x, z);
    const half = this.size / 2;
    const rho =
      (Math.log1p(r / RADIAL_SCALE) / Math.log1p(this.maxRadius / RADIAL_SCALE)) *
      half *
      0.94;
    const clamped = Math.min(rho, half * 0.97);
    const inv = r > 1e-6 ? clamped / r : 0;
    out[0] = half + x * inv;
    out[1] = half + z * inv;
  }

  private ringRadiusPx(r: number): number {
    const half = this.size / 2;
    return Math.min(
      (Math.log1p(r / RADIAL_SCALE) / Math.log1p(this.maxRadius / RADIAL_SCALE)) *
        half *
        0.94,
      half * 0.97,
    );
  }

  private draw(probePos: THREE.Vector3, probeVel: THREE.Vector3, blips: RadarBlip[]): void {
    const ctx = this.ctx;
    const size = this.size;
    const half = size / 2;
    const px: [number, number] = [0, 0];

    ctx.clearRect(0, 0, size, size);

    // Scope face.
    ctx.beginPath();
    ctx.arc(half, half, half * 0.985, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(4, 9, 18, 0.78)";
    ctx.fill();
    ctx.strokeStyle = "rgba(146, 176, 220, 0.28)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Accretion-disk band.
    const diskInner = this.ringRadiusPx(this.diskBand[0]);
    const diskOuter = this.ringRadiusPx(this.diskBand[1]);
    ctx.beginPath();
    ctx.arc(half, half, diskOuter, 0, Math.PI * 2);
    ctx.arc(half, half, diskInner, 0, Math.PI * 2, true);
    ctx.fillStyle = "rgba(255, 156, 80, 0.07)";
    ctx.fill();

    // Reference rings from the bundle.
    for (const ring of this.rings) {
      const radius = this.ringRadiusPx(ring.radius);
      ctx.beginPath();
      ctx.setLineDash(ring.dashed ? [3, 4] : []);
      ctx.arc(half, half, radius, 0, Math.PI * 2);
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // The hole itself.
    ctx.beginPath();
    ctx.arc(half, half, this.ringRadiusPx(this.horizonRadius), 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.92)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 96, 60, 0.75)";
    ctx.stroke();

    // Predicted ballistic path.
    if (this.prediction && this.predictionCount > 1) {
      ctx.beginPath();
      for (let i = 0; i < this.predictionCount; i += 1) {
        this.project(this.prediction[i * 3], this.prediction[i * 3 + 2], px);
        if (i === 0) ctx.moveTo(px[0], px[1]);
        else ctx.lineTo(px[0], px[1]);
      }
      ctx.strokeStyle = "rgba(102, 255, 208, 0.4)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Probe trail (oldest → newest, fading in).
    if (this.trailCount > 1) {
      const start = (this.trailHead - this.trailCount + TRAIL_CAPACITY) % TRAIL_CAPACITY;
      ctx.lineWidth = 1;
      for (let i = 1; i < this.trailCount; i += 1) {
        const a = (start + i - 1) % TRAIL_CAPACITY;
        const b = (start + i) % TRAIL_CAPACITY;
        ctx.beginPath();
        this.project(this.trail[a * 2], this.trail[a * 2 + 1], px);
        ctx.moveTo(px[0], px[1]);
        this.project(this.trail[b * 2], this.trail[b * 2 + 1], px);
        ctx.lineTo(px[0], px[1]);
        ctx.strokeStyle = `rgba(143, 216, 255, ${(0.45 * i) / this.trailCount})`;
        ctx.stroke();
      }
    }

    // Blips. Survey targets: hollow diamonds until scanned, dim dots after.
    // Station: a square with a heart dot. Gates: circles, the live one hot.
    // Flares: a blinking triangle.
    const blink = 0.5 + 0.5 * Math.sin(this.clock * 7);
    for (const blip of blips) {
      this.project(blip.position.x, blip.position.z, px);
      switch (blip.kind ?? "target") {
        case "station":
          ctx.strokeStyle = "rgba(127, 212, 255, 0.9)";
          ctx.lineWidth = 1;
          ctx.strokeRect(px[0] - 3, px[1] - 3, 6, 6);
          ctx.fillStyle = "rgba(127, 212, 255, 0.7)";
          ctx.fillRect(px[0] - 0.8, px[1] - 0.8, 1.6, 1.6);
          break;
        case "gate": {
          ctx.beginPath();
          ctx.arc(px[0], px[1], blip.highlight ? 3.2 : 2, 0, Math.PI * 2);
          if (blip.scanned) {
            ctx.strokeStyle = "rgba(98, 217, 160, 0.35)";
          } else if (blip.highlight) {
            ctx.strokeStyle = `rgba(143, 255, 224, ${0.55 + 0.45 * blink})`;
          } else {
            ctx.strokeStyle = "rgba(159, 208, 255, 0.55)";
          }
          ctx.lineWidth = 1;
          ctx.stroke();
          break;
        }
        case "flare":
          ctx.beginPath();
          ctx.moveTo(px[0], px[1] - 3.4);
          ctx.lineTo(px[0] + 3, px[1] + 2.4);
          ctx.lineTo(px[0] - 3, px[1] + 2.4);
          ctx.closePath();
          ctx.fillStyle = blip.highlight
            ? `rgba(255, 138, 60, ${0.35 + 0.65 * blink})`
            : "rgba(255, 138, 60, 0.9)";
          ctx.fill();
          break;
        default:
          if (blip.scanned) {
            ctx.beginPath();
            ctx.arc(px[0], px[1], 1.4, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(150, 220, 185, 0.4)";
            ctx.fill();
          } else {
            ctx.save();
            ctx.translate(px[0], px[1]);
            ctx.rotate(Math.PI / 4);
            ctx.strokeStyle = "rgba(190, 214, 246, 0.85)";
            ctx.lineWidth = 1;
            ctx.strokeRect(-2.4, -2.4, 4.8, 4.8);
            ctx.restore();
          }
          break;
      }
    }

    // The probe: a heading triangle plus a short velocity vector.
    this.project(probePos.x, probePos.z, px);
    const heading = Math.atan2(probeVel.z, probeVel.x);
    ctx.save();
    ctx.translate(px[0], px[1]);
    ctx.rotate(heading);
    ctx.beginPath();
    ctx.moveTo(5, 0);
    ctx.lineTo(-3.4, 3);
    ctx.lineTo(-3.4, -3);
    ctx.closePath();
    ctx.fillStyle = "rgba(180, 230, 255, 0.95)";
    ctx.fill();
    const speedPx = Math.min(probeVel.length() * 26, 18);
    ctx.beginPath();
    ctx.moveTo(5, 0);
    ctx.lineTo(5 + speedPx, 0);
    ctx.strokeStyle = "rgba(180, 230, 255, 0.5)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
}
