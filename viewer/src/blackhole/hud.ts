/**
 * Minimal sci-fi telemetry overlay. All elements live in blackhole.html; this
 * module only wires them. Readouts update at ~6 Hz so the numbers feel like
 * instruments, not counters.
 */

export class Hud {
  private readonly root = document.getElementById("bhHud")!;
  private readonly titleCard = document.getElementById("bhTitleCard")!;
  private readonly eyebrow = document.getElementById("bhEyebrow")!;
  private readonly mode = document.getElementById("bhMode")!;
  private readonly radius = document.getElementById("bhRadius")!;
  private readonly speed = document.getElementById("bhSpeed")!;
  private readonly dilation = document.getElementById("bhDilation")!;
  private readonly dragWrap = document.getElementById("bhDragWrap")!;
  private readonly drag = document.getElementById("bhDrag")!;
  private readonly warning = document.getElementById("bhWarning")!;
  private readonly help = document.getElementById("bhHelp")!;
  private readonly signalLost = document.getElementById("bhSignalLost")!;
  private lastUpdate = 0;
  private titleDismissed = false;
  private radiusUnit = "rs";

  /** Regime chrome: mode chip, title eyebrow, radius unit, ω readout. */
  setRegime(
    modeLabel: string,
    eyebrowText: string,
    radiusUnit: string,
    showDrag: boolean,
  ): void {
    this.mode.textContent = modeLabel;
    this.eyebrow.textContent = eyebrowText;
    this.radiusUnit = radiusUnit;
    this.dragWrap.hidden = !showDrag;
  }

  markLive(): void {
    this.root.classList.add("bh-live");
  }

  dismissTitle(): void {
    if (this.titleDismissed) return;
    this.titleDismissed = true;
    this.titleCard.classList.add("bh-fade-out");
  }

  toggleHelp(): void {
    this.help.hidden = !this.help.hidden;
  }

  setSignalLost(lost: boolean): void {
    this.signalLost.hidden = !lost;
  }

  update(
    time: number,
    radiusValue: number,
    speedInC: number,
    dilationFactor: number,
    danger: number,
    captured: boolean,
    dragRate: number | null = null,
  ): void {
    if (time - this.lastUpdate < 0.16) return;
    this.lastUpdate = time;

    this.radius.textContent = captured
      ? `— ${this.radiusUnit}`
      : `${radiusValue.toFixed(2)} ${this.radiusUnit}`;
    this.speed.textContent = captured ? "—" : `${speedInC.toFixed(3)} c`;
    this.dilation.textContent = captured
      ? "0.000"
      : dilationFactor > 0
        ? dilationFactor.toFixed(3)
        : "DRAGGED";
    if (dragRate !== null) {
      this.drag.textContent = captured ? "—" : `${dragRate.toFixed(4)} /M`;
    }

    const danger3 = danger > 0.25;
    this.radius.classList.toggle("bh-danger", danger3);
    this.dilation.classList.toggle("bh-danger", danger3);
    this.warning.hidden = !(danger > 0.35 && !captured);
    this.warning.textContent =
      danger > 0.75 ? "TIDAL ALERT · ESCAPE BURN ADVISED" : "PROXIMITY WARNING";
  }
}
