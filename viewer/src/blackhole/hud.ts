/**
 * Minimal sci-fi telemetry overlay. All elements live in blackhole.html; this
 * module only wires them. Readouts update at ~6 Hz so the numbers feel like
 * instruments, not counters.
 */

export class Hud {
  private readonly root = document.getElementById("bhHud")!;
  private readonly titleCard = document.getElementById("bhTitleCard")!;
  private readonly radius = document.getElementById("bhRadius")!;
  private readonly speed = document.getElementById("bhSpeed")!;
  private readonly dilation = document.getElementById("bhDilation")!;
  private readonly warning = document.getElementById("bhWarning")!;
  private readonly help = document.getElementById("bhHelp")!;
  private readonly signalLost = document.getElementById("bhSignalLost")!;
  private lastUpdate = 0;
  private titleDismissed = false;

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
    radiusInRs: number,
    speedInC: number,
    dilationFactor: number,
    danger: number,
    captured: boolean,
  ): void {
    if (time - this.lastUpdate < 0.16) return;
    this.lastUpdate = time;

    this.radius.textContent = captured ? "— rs" : `${radiusInRs.toFixed(2)} rs`;
    this.speed.textContent = captured ? "—" : `${speedInC.toFixed(3)} c`;
    this.dilation.textContent = captured ? "0.000" : dilationFactor.toFixed(3);

    const danger3 = danger > 0.25;
    this.radius.classList.toggle("bh-danger", danger3);
    this.dilation.classList.toggle("bh-danger", danger3);
    this.warning.hidden = !(danger > 0.35 && !captured);
    this.warning.textContent =
      danger > 0.75 ? "TIDAL ALERT · ESCAPE BURN ADVISED" : "PROXIMITY WARNING";
  }
}
