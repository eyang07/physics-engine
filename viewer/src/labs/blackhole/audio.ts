/**
 * Procedural sound design, synthesized entirely with WebAudio — no assets.
 * Three continuous layers (deep-space ambience, thruster noise, a
 * proximity-keyed danger drone) plus one-shot cues (scan chime, empty ping,
 * mission jingle, low-fuel blip, capture rumble, hull-breach crunch). The
 * context unlocks on the first user gesture per autoplay policy; M toggles
 * mute (persisted). Volumes are deliberately low: instruments, not a score.
 */

const MUTE_KEY = "eventHorizon.audio.muted";

export class AudioDirector {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;

  private thrusterGain: GainNode | null = null;
  private dangerGain: GainNode | null = null;
  private thrustLevel = 0;
  private dangerLevel = 0;
  private alarmTimer = 0;
  private lowFuelCooldown = 0;

  muted = false;

  constructor() {
    try {
      this.muted = window.localStorage.getItem(MUTE_KEY) === "1";
    } catch {
      this.muted = false;
    }
  }

  /** Create/resume the context; call from any user-input handler. */
  unlock(): void {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return; // no WebAudio — play silent
      }
      this.buildGraph();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.08);
    }
    try {
      window.localStorage.setItem(MUTE_KEY, this.muted ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
    return this.muted;
  }

  /** Per-frame layer control. thrust and danger are 0..1. */
  update(dt: number, thrust: number, danger: number): void {
    if (!this.ctx || !this.thrusterGain || !this.dangerGain) return;
    const t = this.ctx.currentTime;

    this.thrustLevel += (thrust - this.thrustLevel) * Math.min(1, dt * 8);
    this.thrusterGain.gain.setTargetAtTime(this.thrustLevel * 0.16, t, 0.05);

    this.dangerLevel += (danger - this.dangerLevel) * Math.min(1, dt * 3);
    this.dangerGain.gain.setTargetAtTime(this.dangerLevel * this.dangerLevel * 0.11, t, 0.1);

    // Discrete alarm pips on top of the drone when danger runs deep.
    this.alarmTimer -= dt;
    if (danger > 0.72 && this.alarmTimer <= 0) {
      this.alarmTimer = 0.62;
      this.beep(940, 0.07, 0.045, "square");
    }
    if (this.lowFuelCooldown > 0) this.lowFuelCooldown -= dt;
  }

  scanChime(): void {
    this.arpeggio([660, 880, 1320], 0.09, 0.09);
  }

  emptyPing(): void {
    this.beep(440, 0.16, 0.05, "sine");
  }

  missionJingle(): void {
    this.arpeggio([523, 659, 784, 1046], 0.11, 0.1);
  }

  campaignFanfare(): void {
    this.arpeggio([523, 659, 784, 1046, 1318, 1568], 0.12, 0.12);
  }

  lowFuelWarning(): void {
    if (this.lowFuelCooldown > 0) return;
    this.lowFuelCooldown = 4;
    this.beep(330, 0.1, 0.06, "triangle");
    this.beep(330, 0.1, 0.06, "triangle", 0.18);
  }

  /** Soft two-note latch as the station umbilicals grab the probe. */
  dockLatch(): void {
    this.beep(392, 0.14, 0.06, "sine");
    this.beep(523, 0.2, 0.055, "sine", 0.14);
  }

  /** Cash-register arpeggio for an Upgrade Bay purchase. */
  purchaseChime(): void {
    this.arpeggio([784, 988, 1319], 0.08, 0.07);
  }

  /** Flat refusal (credits short / track maxed). */
  denyBuzz(): void {
    this.beep(196, 0.16, 0.05, "square");
  }

  /** Alternating klaxon while a disk flare charges. */
  flareKlaxon(): void {
    for (let i = 0; i < 3; i += 1) {
      this.beep(620, 0.11, 0.055, "square", i * 0.34);
      this.beep(470, 0.11, 0.055, "square", i * 0.34 + 0.16);
    }
  }

  /** Quick two-note pass confirmation for a trial gate. */
  gateChime(): void {
    this.beep(880, 0.07, 0.055, "sine");
    this.beep(1319, 0.1, 0.05, "sine", 0.07);
  }

  /** Trial result: rising for a medal, falling for an abort. */
  trialResult(success: boolean): void {
    if (success) this.arpeggio([659, 784, 988, 1319], 0.1, 0.09);
    else this.arpeggio([494, 415, 330], 0.12, 0.11);
  }

  /** Redshifted rumble as the signal dies inside the horizon. */
  captureRumble(): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const source = this.noiseSource();
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(700, t);
    filter.frequency.exponentialRampToValueAtTime(45, t + 2.4);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.22, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(t);
    source.stop(t + 2.7);
  }

  /** Structural crunch for the hull-breach fail state. */
  breachCrunch(): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const source = this.noiseSource();
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(2600, t);
    filter.frequency.exponentialRampToValueAtTime(120, t + 0.5);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.3, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(t);
    source.stop(t + 0.6);
    this.beep(70, 0.5, 0.16, "sine");
  }

  // --- graph construction ---------------------------------------------------

  private buildGraph(): void {
    const ctx = this.ctx!;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    this.master.connect(ctx.destination);

    // Ambience: two barely-detuned low sines beating against each other,
    // under a whisper of low-passed noise, breathing on a very slow LFO.
    const ambienceGain = ctx.createGain();
    ambienceGain.gain.value = 0.045;
    ambienceGain.connect(this.master);
    for (const freq of [46, 46.4, 69]) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = freq > 60 ? 0.35 : 1;
      osc.connect(g).connect(ambienceGain);
      osc.start();
    }
    const spaceNoise = this.noiseSource(true);
    const spaceFilter = ctx.createBiquadFilter();
    spaceFilter.type = "lowpass";
    spaceFilter.frequency.value = 220;
    const spaceGain = ctx.createGain();
    spaceGain.gain.value = 0.4;
    spaceNoise.connect(spaceFilter).connect(spaceGain).connect(ambienceGain);
    spaceNoise.start();
    const breath = ctx.createOscillator();
    breath.type = "sine";
    breath.frequency.value = 0.05;
    const breathDepth = ctx.createGain();
    breathDepth.gain.value = 0.015;
    breath.connect(breathDepth).connect(ambienceGain.gain);
    breath.start();

    // Thruster: band-passed noise, gain driven per frame.
    const thrusterNoise = this.noiseSource(true);
    const thrusterFilter = ctx.createBiquadFilter();
    thrusterFilter.type = "bandpass";
    thrusterFilter.frequency.value = 420;
    thrusterFilter.Q.value = 0.8;
    this.thrusterGain = ctx.createGain();
    this.thrusterGain.gain.value = 0;
    thrusterNoise.connect(thrusterFilter).connect(this.thrusterGain).connect(this.master);
    thrusterNoise.start();

    // Danger drone: a dark detuned pair with a slow tremble, gain per frame.
    this.dangerGain = ctx.createGain();
    this.dangerGain.gain.value = 0;
    this.dangerGain.connect(this.master);
    for (const freq of [64, 96.5]) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = freq;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 300;
      osc.connect(filter).connect(this.dangerGain);
      osc.start();
    }
    const tremble = ctx.createOscillator();
    tremble.type = "sine";
    tremble.frequency.value = 5.2;
    const trembleDepth = ctx.createGain();
    trembleDepth.gain.value = 0.03;
    tremble.connect(trembleDepth).connect(this.dangerGain.gain);
    tremble.start();
  }

  private noiseBuffer: AudioBuffer | null = null;

  private noiseSource(loop = false): AudioBufferSourceNode {
    const ctx = this.ctx!;
    if (!this.noiseBuffer) {
      const length = ctx.sampleRate * 2;
      this.noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    }
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = loop;
    return source;
  }

  private beep(
    freq: number,
    duration: number,
    volume: number,
    type: OscillatorType,
    delay = 0,
  ): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }

  private arpeggio(freqs: number[], noteLength: number, gap: number): void {
    freqs.forEach((freq, i) => {
      this.beep(freq, noteLength + 0.16, 0.055, "sine", i * gap);
    });
  }
}
