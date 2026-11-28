/**
 * PlaybackClock: plain-field phase in [0, 1], one rAF loop, subscribe/invalidate,
 * idempotent cleanup. Used to synchronize the state-space figure and playback bar
 * to a single shared phase without coupling them through React state.
 */

type PhaseCallback = (phase: number) => void;

export class PlaybackClock {
  private phase = 0;
  private _playing = false;
  private rafId: number | null = null;
  private lastTs: number | null = null;
  private subscribers = new Set<PhaseCallback>();
  private readonly duration: number;

  constructor(duration = 4) {
    this.duration = Math.max(0.1, duration);
  }

  get playing(): boolean {
    return this._playing;
  }

  get currentPhase(): number {
    return this.phase;
  }

  subscribe(callback: PhaseCallback): () => void {
    this.subscribers.add(callback);
    return () => {
      this.subscribers.delete(callback);
    };
  }

  private invalidate(): void {
    this.subscribers.forEach((cb) => cb(this.phase));
  }

  setPhase(phase: number): void {
    this.phase = Math.max(0, Math.min(1, phase));
    this.invalidate();
  }

  play(): void {
    if (this._playing) return;
    this._playing = true;
    this.lastTs = null;
    this.scheduleTick();
  }

  pause(): void {
    if (!this._playing) return;
    this._playing = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.lastTs = null;
  }

  toggle(): void {
    if (this._playing) {
      this.pause();
    } else {
      this.play();
    }
  }

  destroy(): void {
    this.pause();
    this.subscribers.clear();
  }

  private scheduleTick(): void {
    this.rafId = requestAnimationFrame((ts) => {
      this.rafId = null;
      if (!this._playing) return;
      if (this.lastTs !== null) {
        const dt = (ts - this.lastTs) / 1000;
        this.phase = (this.phase + dt / this.duration) % 1;
      }
      this.lastTs = ts;
      this.invalidate();
      this.scheduleTick();
    });
  }
}
