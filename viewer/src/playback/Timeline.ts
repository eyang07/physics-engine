/**
 * FE-087 — the shared Systems-view timeline: a scrubber + time readout over
 * the active trajectory, plus a slow-mo (0.25×) toggle.
 *
 * It promotes the Verification `PlaybackBar` concept into the Systems engine:
 * the scrubber maps linearly onto the exported time span (`sampleTrajectory`
 * interpolates whatever time the drag lands on), the readout shows wrapped
 * trajectory seconds against the exported duration, and slow-mo multiplies
 * the user's speed setting by 0.25 (ramped by `PlaybackClock`, so it glides).
 * Dragging pauses playback and restores it on release. Verification keeps its
 * own `verification/playback.ts`; nothing here touches it.
 */
import type { PlaybackClock } from "../playback";

const SCRUB_RESOLUTION = 1000;
export const SLOW_MO_FACTOR = 0.25;

export interface TimelineOptions {
  scrub: HTMLInputElement;
  readout: HTMLElement;
  slowMo: HTMLButtonElement;
  clock: PlaybackClock;
  /** Called after a seek so the host can resync dependent UI. */
  onSeek?: () => void;
}

export class Timeline {
  private duration = 0;
  private dragging = false;
  private wasPlaying = false;
  private slowMoActive = false;

  constructor(private readonly options: TimelineOptions) {
    const { scrub, slowMo, clock } = options;
    scrub.min = "0";
    scrub.max = String(SCRUB_RESOLUTION);
    scrub.step = "1";

    // Pause while dragging so the playhead follows the pointer, not the clock;
    // release restores the previous play state.
    scrub.addEventListener("pointerdown", () => {
      this.dragging = true;
      this.wasPlaying = clock.playing;
      clock.pause();
    });
    const release = () => {
      if (!this.dragging) {
        return;
      }
      this.dragging = false;
      if (this.wasPlaying) {
        clock.toggle();
      }
    };
    scrub.addEventListener("pointerup", release);
    scrub.addEventListener("pointercancel", release);

    scrub.addEventListener("input", () => {
      if (this.duration <= 0) {
        return;
      }
      const fraction = Number(scrub.value) / SCRUB_RESOLUTION;
      clock.seek(fraction * this.duration);
      this.renderReadout(fraction * this.duration);
      options.onSeek?.();
    });

    slowMo.addEventListener("click", () => {
      this.slowMoActive = !this.slowMoActive;
      slowMo.classList.toggle("timeline__slowmo--active", this.slowMoActive);
      slowMo.setAttribute("aria-pressed", String(this.slowMoActive));
    });
  }

  /** The multiplier the host applies to the user's speed setting. */
  get speedFactor(): number {
    return this.slowMoActive ? SLOW_MO_FACTOR : 1;
  }

  /** Bind the scrubber to a new trajectory's exported time span. */
  setDuration(duration: number): void {
    this.duration = Math.max(0, duration);
    this.update(0);
  }

  /** Move the scrubber + readout to the current wrapped trajectory time. */
  update(wrappedTime: number): void {
    if (this.dragging) {
      return;
    }
    const fraction = this.duration > 0 ? wrappedTime / this.duration : 0;
    this.options.scrub.value = String(Math.round(fraction * SCRUB_RESOLUTION));
    this.renderReadout(wrappedTime);
  }

  private renderReadout(time: number): void {
    this.options.readout.textContent =
      this.duration > 0 ? `${time.toFixed(1)}s / ${this.duration.toFixed(1)}s` : "—";
  }
}
