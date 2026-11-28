import * as THREE from "three";

/**
 * The science survey — the demo's one gameplay loop, kept diegetic and quiet:
 * fly within range of a target and dwell to scan it, or press F to fire a
 * Resonance Scan that locks the nearest in-range phenomenon much faster. A
 * corner chip tracks progress, each scan raises a one-line toast (and the
 * resonance ripple burst, via the onScan hook), and a faint screen-space
 * marker (toggle T) points at the nearest unscanned target.
 *
 * Factoids attached to relativistic targets carry real numbers from the
 * backend bundle; decorative bodies get flavor text that claims nothing.
 * Progress deliberately survives probe resets and captures.
 */

export interface SurveyTarget {
  id: string;
  name: string;
  factoid: string;
  /** Current anchor point of the target (called every frame). */
  anchor: (out: THREE.Vector3) => void;
  /** Scan succeeds while the probe is within this range of the anchor. */
  range: number;
  /** Optional annulus floor, for nested shell targets around the hole. */
  minRange?: number;
  dwell?: number;
  /** Reference radius traced by the resonance glyph on a successful scan. */
  glyphRadius?: number;
  glyphColor?: number;
  /** Score awarded on scan (survey points are game fiction, not physics). */
  score?: number;
}

export interface SurveyHooks {
  onScan?: (target: SurveyTarget, anchor: THREE.Vector3) => void;
}

export interface SurveyOptions {
  /** Target ids already scanned in a previous session (restored quietly). */
  restoredIds?: readonly string[];
}

const MARKER_MARGIN = 0.08; // fraction of the viewport kept clear at edges

export class Survey {
  /** Scanner-upgrade multipliers: widen lock range, shorten dwell. */
  rangeScale = 1;
  dwellScale = 1;

  private readonly targets: SurveyTarget[];
  private readonly scanned = new Set<string>();
  private readonly progress = new Map<string, number>();

  private readonly chip = document.getElementById("bhSurvey")!;
  private readonly toast = document.getElementById("bhToast")!;
  private readonly marker = document.getElementById("bhMarker")!;
  private readonly markerName = document.getElementById("bhMarkerName")!;
  private readonly markerDist = document.getElementById("bhMarkerDist")!;

  private markersOn = true;
  private toastTimer = 0;
  private readonly pending: { text: string; seconds: number }[] = [];
  private readonly anchorScratch = new THREE.Vector3();
  private readonly projectScratch = new THREE.Vector3();

  constructor(
    targets: SurveyTarget[],
    private readonly hooks: SurveyHooks = {},
    options: SurveyOptions = {},
  ) {
    this.targets = targets;
    if (options.restoredIds) {
      const known = new Set(targets.map((target) => target.id));
      for (const id of options.restoredIds) {
        if (known.has(id)) this.scanned.add(id);
      }
    }
    this.refreshChip();
  }

  scannedCount(): number {
    return this.scanned.size;
  }

  isScanned(id: string): boolean {
    return this.scanned.has(id);
  }

  /**
   * Raise the shared toast for non-survey events (missions, mode toggles).
   * If a toast is already up (e.g. the scan that just completed a mission),
   * the announcement queues behind it instead of stomping it.
   */
  announce(text: string, seconds = 5): void {
    if (this.toastTimer > 0.8) this.pending.push({ text, seconds });
    else this.showToast(text, seconds);
  }

  totalCount(): number {
    return this.targets.length;
  }

  /**
   * Fire a Resonance Scan: instantly lock the nearest unscanned in-range
   * phenomenon (the flight in is the challenge — near the hole a pass lasts
   * a fraction of a second of wall time, so the lock must not dwell).
   * Returns the locked target, or null if nothing is in range (the caller
   * answers that with an empty ping).
   */
  fireResonance(probePos: THREE.Vector3): SurveyTarget | null {
    let best: SurveyTarget | null = null;
    let bestDistance = Infinity;
    for (const target of this.targets) {
      if (this.scanned.has(target.id)) continue;
      target.anchor(this.anchorScratch);
      const distance = probePos.distanceTo(this.anchorScratch);
      if (distance <= target.range * this.rangeScale && distance >= (target.minRange ?? 0)) {
        if (distance < bestDistance) {
          bestDistance = distance;
          best = target;
        }
      }
    }
    if (best) this.scan(best);
    return best;
  }

  toggleMarkers(): void {
    this.markersOn = !this.markersOn;
    if (!this.markersOn) this.marker.hidden = true;
  }

  complete(): boolean {
    return this.scanned.size === this.targets.length;
  }

  update(dt: number, probePos: THREE.Vector3, camera: THREE.PerspectiveCamera, active: boolean): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.hidden = true;
    } else if (this.pending.length > 0) {
      const next = this.pending.shift()!;
      this.showToast(next.text, next.seconds);
    }

    // Nearest unscanned target (by distance beyond scan range) drives both
    // the dwell check and the marker.
    let nearest: SurveyTarget | null = null;
    let nearestGap = Infinity;
    let nearestDistance = 0;
    const nearestAnchor = new THREE.Vector3();
    for (const target of this.targets) {
      if (this.scanned.has(target.id)) continue;
      target.anchor(this.anchorScratch);
      const distance = probePos.distanceTo(this.anchorScratch);
      const floor = target.minRange ?? 0;
      const range = target.range * this.rangeScale;
      const gap = Math.max(0, distance - range) + Math.max(0, floor - distance);
      if (gap < nearestGap) {
        nearestGap = gap;
        nearest = target;
        nearestDistance = distance;
        nearestAnchor.copy(this.anchorScratch);
      }
      // Dwell accumulates for every in-range target, not just the nearest.
      if (active && distance <= range && distance >= floor) {
        const dwell = (target.dwell ?? 1.1) * this.dwellScale;
        const value = (this.progress.get(target.id) ?? 0) + dt / dwell;
        if (value >= 1) this.scan(target);
        else this.progress.set(target.id, value);
      } else {
        const value = this.progress.get(target.id);
        if (value !== undefined) this.progress.set(target.id, Math.max(0, value - dt));
      }
    }

    // Keep the frame clean during the intro sweep and the capture sequence.
    if (!nearest || !this.markersOn || !active) {
      this.marker.hidden = true;
      return;
    }
    this.placeMarker(nearest, nearestAnchor, nearestDistance, camera);
  }

  private scan(target: SurveyTarget): void {
    this.scanned.add(target.id);
    this.progress.delete(target.id);
    target.anchor(this.anchorScratch);
    this.hooks.onScan?.(target, this.anchorScratch);
    this.refreshChip();
    const done = this.complete();
    this.showToast(
      done
        ? `SURVEY COMPLETE · TELEMETRY ARCHIVE FULL`
        : `${target.name} SCANNED — ${target.factoid}`,
      done ? 9 : 6.5,
    );
  }

  private showToast(text: string, seconds: number): void {
    this.toast.textContent = text;
    this.toast.hidden = false;
    this.toastTimer = seconds;
  }

  private refreshChip(): void {
    this.chip.textContent = `SURVEY ${this.scanned.size}/${this.targets.length}`;
    this.chip.classList.toggle("bh-survey-done", this.complete());
  }

  private placeMarker(
    target: SurveyTarget,
    anchor: THREE.Vector3,
    distance: number,
    camera: THREE.PerspectiveCamera,
  ): void {
    const projected = this.projectScratch.copy(anchor).project(camera);
    const behind = projected.z > 1 || projected.z < -1;
    let x = projected.x;
    let y = projected.y;
    if (behind) {
      // Behind the camera: pin to the closest screen edge, mirrored.
      x = -x;
      y = -y;
    }
    const limit = 1 - MARKER_MARGIN * 2;
    const offEdge = behind || Math.abs(x) > limit || Math.abs(y) > limit;
    if (offEdge) {
      const scale = limit / Math.max(Math.abs(x), Math.abs(y), 1e-4);
      x *= scale;
      y *= scale;
    }
    const px = ((x + 1) / 2) * window.innerWidth;
    const py = ((1 - y) / 2) * window.innerHeight;
    this.marker.hidden = false;
    this.marker.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
    this.marker.classList.toggle("bh-marker-edge", offEdge);
    const scanning = (this.progress.get(target.id) ?? 0) > 0.02;
    this.marker.classList.toggle("bh-marker-scanning", scanning);
    this.markerName.textContent = scanning ? "SCANNING" : target.name;
    this.markerDist.textContent = `${distance.toFixed(0)} u`;
  }
}
