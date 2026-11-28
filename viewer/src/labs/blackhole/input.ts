/**
 * Keyboard + pointer state for the demo. Movement keys are polled each frame;
 * one-shot actions (reset, help, camera mode, prediction toggle) fire
 * callbacks so the main loop stays declarative.
 */

export interface InputCallbacks {
  /** `hard` (Shift+R) wipes the saved archive, not just the probe state. */
  onReset: (hard: boolean) => void;
  onToggleHelp: () => void;
  onCycleCamera: () => void;
  onTogglePrediction: () => void;
  onToggleMarkers: () => void;
  onResonanceScan: () => void;
  onToggleSpin: () => void;
  onToggleMute: () => void;
  onToggleRadar: () => void;
  /** U — the Upgrade Bay panel (only honored while docked). */
  onToggleUpgrades: () => void;
  /** J — start (or abort) the gate trial. */
  onToggleTrial: () => void;
  /** X — hail the nearest station NPC (or close an open dialogue). */
  onHail: () => void;
  onAnyInput: () => void;
}

const MOVEMENT_CODES = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyQ",
  "KeyE",
  "Space",
]);

export class InputState {
  readonly held = new Set<string>();
  dragDeltaX = 0;
  dragDeltaY = 0;
  wheelDelta = 0;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;

  constructor(canvas: HTMLCanvasElement, private readonly callbacks: InputCallbacks) {
    window.addEventListener("keydown", (event) => {
      if (event.repeat) return;
      this.callbacks.onAnyInput();
      if (MOVEMENT_CODES.has(event.code)) {
        this.held.add(event.code);
        event.preventDefault();
        return;
      }
      switch (event.code) {
        case "KeyR":
          this.callbacks.onReset(event.shiftKey);
          break;
        case "KeyH":
          this.callbacks.onToggleHelp();
          break;
        case "KeyC":
          this.callbacks.onCycleCamera();
          break;
        case "KeyP":
          this.callbacks.onTogglePrediction();
          break;
        case "KeyT":
          this.callbacks.onToggleMarkers();
          break;
        case "KeyF":
          this.callbacks.onResonanceScan();
          break;
        case "KeyG":
          this.callbacks.onToggleSpin();
          break;
        case "KeyM":
          this.callbacks.onToggleMute();
          break;
        case "KeyN":
          this.callbacks.onToggleRadar();
          break;
        case "KeyU":
          this.callbacks.onToggleUpgrades();
          break;
        case "KeyJ":
          this.callbacks.onToggleTrial();
          break;
        case "KeyX":
          this.callbacks.onHail();
          break;
      }
    });
    window.addEventListener("keyup", (event) => {
      this.held.delete(event.code);
    });
    window.addEventListener("blur", () => this.held.clear());

    canvas.addEventListener("pointerdown", (event) => {
      this.dragging = true;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
      this.callbacks.onAnyInput();
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!this.dragging) return;
      this.dragDeltaX += event.clientX - this.lastX;
      this.dragDeltaY += event.clientY - this.lastY;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
    });
    canvas.addEventListener("pointerup", () => {
      this.dragging = false;
    });
    canvas.addEventListener(
      "wheel",
      (event) => {
        this.wheelDelta += event.deltaY;
        event.preventDefault();
      },
      { passive: false },
    );
  }

  /** Consume accumulated pointer deltas (called once per frame). */
  takePointer(): { dx: number; dy: number; wheel: number } {
    const result = { dx: this.dragDeltaX, dy: this.dragDeltaY, wheel: this.wheelDelta };
    this.dragDeltaX = 0;
    this.dragDeltaY = 0;
    this.wheelDelta = 0;
    return result;
  }

  thrusting(): boolean {
    for (const code of this.held) if (code !== "Space") return true;
    return false;
  }
}
