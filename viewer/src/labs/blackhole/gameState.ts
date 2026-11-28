/**
 * Gameplay bookkeeping for the probe: propellant, hull integrity, the survey
 * score, and the credits economy behind the Upgrade Bay, plus localStorage
 * persistence of long-term progress (scans, missions, best score, credits,
 * purchased upgrades, best trial time) per regime. All of it is game fiction
 * layered on top of the labeled-approximation probe model — nothing here
 * computes or claims physics; the numbers are tuned for pacing, not derived.
 */

export interface PersistedProgress {
  scannedIds: string[];
  missionsDone: string[];
  bestScore: number;
  credits: number;
  /** Purchased tier (0..3) per upgrade track id. */
  upgrades: Record<string, number>;
  /** Best trial-course time in milliseconds; null until one is finished. */
  bestTrialMs: number | null;
}

/** The slice of a purchased loadout that GameState itself consumes. */
export interface ResourceLoadout {
  fuelCapacity: number;
  /** Multiplier on the solar trickle-charge rate. */
  solarMult: number;
  hullCapacity: number;
  /** Multiplier on the hull self-repair rate. */
  repairMult: number;
}

export interface GameStateOptions {
  /** Storage key suffix; progress is kept per regime. */
  regime: "kerr" | "schw";
  /** Danger level above which tidal stress starts chewing the hull. */
  stressThreshold?: number;
}

const STORAGE_PREFIX = "eventHorizon.progress.v1.";

const FUEL_CAPACITY = 100;
const HULL_CAPACITY = 100;
const THRUST_BURN_PER_S = 3.0; // ~33 s of continuous burn
const BRAKE_BURN_PER_S = 4.6;
const SOLAR_RECHARGE_PER_S = 1.6; // wings trickle-charge while coasting far out
const SOLAR_RECHARGE_RADIUS = 11; // no recharge deep in the well
const STRESS_DRAIN_PER_S = 9.5; // at danger = 1 (hull survives ~10 s of skimming)
const HULL_REPAIR_PER_S = 0.8; // slow self-repair, only well clear of the hole
const DOCK_FUEL_PER_S = 16; // station umbilicals refit far faster than space
const DOCK_HULL_PER_S = 14;

function emptyProgress(): PersistedProgress {
  return {
    scannedIds: [],
    missionsDone: [],
    bestScore: 0,
    credits: 0,
    upgrades: {},
    bestTrialMs: null,
  };
}

function loadProgress(key: string): PersistedProgress {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return emptyProgress();
    const parsed = JSON.parse(raw) as Partial<PersistedProgress>;
    const upgrades: Record<string, number> = {};
    if (parsed.upgrades && typeof parsed.upgrades === "object") {
      for (const [track, tier] of Object.entries(parsed.upgrades)) {
        if (Number.isInteger(tier) && Number(tier) > 0) upgrades[track] = Number(tier);
      }
    }
    return {
      scannedIds: Array.isArray(parsed.scannedIds)
        ? parsed.scannedIds.filter((id): id is string => typeof id === "string")
        : [],
      missionsDone: Array.isArray(parsed.missionsDone)
        ? parsed.missionsDone.filter((id): id is string => typeof id === "string")
        : [],
      bestScore: Number.isFinite(parsed.bestScore) ? Number(parsed.bestScore) : 0,
      credits: Number.isFinite(parsed.credits) ? Math.max(0, Number(parsed.credits)) : 0,
      upgrades,
      bestTrialMs: Number.isFinite(parsed.bestTrialMs) ? Number(parsed.bestTrialMs) : null,
    };
  } catch {
    return emptyProgress();
  }
}

export class GameState {
  fuel = FUEL_CAPACITY;
  hull = HULL_CAPACITY;
  score = 0;

  fuelCapacity = FUEL_CAPACITY;
  hullCapacity = HULL_CAPACITY;
  readonly progress: PersistedProgress;

  private solarMult = 1;
  private repairMult = 1;
  private readonly storageKey: string;
  private readonly stressThreshold: number;

  constructor(options: GameStateOptions) {
    this.storageKey = STORAGE_PREFIX + options.regime;
    this.stressThreshold = options.stressThreshold ?? 0.55;
    this.progress = loadProgress(this.storageKey);
    this.score = 0;
  }

  /** Resize tanks/plating to the purchased loadout (applied at boot and on
   *  purchase; current levels keep their fraction so a buy feels instant). */
  applyLoadout(loadout: ResourceLoadout): void {
    const fuelFrac = this.fuel / this.fuelCapacity;
    const hullFrac = this.hull / this.hullCapacity;
    this.fuelCapacity = loadout.fuelCapacity;
    this.hullCapacity = loadout.hullCapacity;
    this.solarMult = loadout.solarMult;
    this.repairMult = loadout.repairMult;
    this.fuel = Math.min(this.fuelCapacity, Math.max(this.fuel, fuelFrac * this.fuelCapacity));
    this.hull = Math.min(this.hullCapacity, Math.max(this.hull, hullFrac * this.hullCapacity));
  }

  /** Thrust is available while any propellant remains. */
  hasFuel(): boolean {
    return this.fuel > 0;
  }

  hullDepleted(): boolean {
    return this.hull <= 0;
  }

  /** 0..1 hull damage, for the stress grade and audio. */
  stressLevel(): number {
    return 1 - this.hull / this.hullCapacity;
  }

  fuelFraction(): number {
    return this.fuel / this.fuelCapacity;
  }

  hullFraction(): number {
    return Math.max(0, this.hull / this.hullCapacity);
  }

  credits(): number {
    return this.progress.credits;
  }

  upgradeTier(trackId: string): number {
    return this.progress.upgrades[trackId] ?? 0;
  }

  /**
   * Per-frame resource bookkeeping. `danger` is the sim's 0..1 proximity
   * level; `radius` gates the solar recharge and self-repair.
   */
  update(dt: number, danger: number, radius: number, thrusting: boolean, braking: boolean): void {
    if (thrusting) this.fuel -= THRUST_BURN_PER_S * dt;
    if (braking) this.fuel -= BRAKE_BURN_PER_S * dt;
    if (!thrusting && !braking && radius > SOLAR_RECHARGE_RADIUS) {
      this.fuel += SOLAR_RECHARGE_PER_S * this.solarMult * dt;
    }
    this.fuel = Math.min(this.fuelCapacity, Math.max(0, this.fuel));

    const stress = Math.max(0, danger - this.stressThreshold) / (1 - this.stressThreshold);
    if (stress > 0) {
      this.hull -= STRESS_DRAIN_PER_S * stress * stress * dt;
    } else if (danger < 0.2 && this.hull > 0) {
      this.hull += HULL_REPAIR_PER_S * this.repairMult * dt;
    }
    this.hull = Math.min(this.hullCapacity, Math.max(0, this.hull));
  }

  /** External hull damage (flare plasma) on top of tidal stress. */
  applyHazardDamage(amount: number): void {
    this.hull = Math.max(0, this.hull - amount);
  }

  /** Fast refit while latched to the station umbilicals. */
  dockRefit(dt: number): void {
    this.fuel = Math.min(this.fuelCapacity, this.fuel + DOCK_FUEL_PER_S * dt);
    this.hull = Math.min(this.hullCapacity, this.hull + DOCK_HULL_PER_S * dt);
  }

  addFuel(amount: number): void {
    this.fuel = Math.min(this.fuelCapacity, this.fuel + amount);
  }

  /** Score and credits move together: every point earned is a credit banked. */
  award(points: number): void {
    this.score += points;
    this.progress.credits += points;
    if (this.score > this.progress.bestScore) this.progress.bestScore = this.score;
    this.save();
  }

  /**
   * Commit an upgrade purchase: deduct credits and persist the new tier.
   * Returns false (and changes nothing) if credits are short.
   */
  commitUpgrade(trackId: string, tier: number, cost: number): boolean {
    if (this.progress.credits < cost) return false;
    this.progress.credits -= cost;
    this.progress.upgrades[trackId] = tier;
    this.save();
    return true;
  }

  /** Record a finished trial; returns true if it is a new best. */
  recordTrialTime(ms: number): boolean {
    const best = this.progress.bestTrialMs;
    if (best !== null && ms >= best) return false;
    this.progress.bestTrialMs = ms;
    this.save();
    return true;
  }

  /** Restore flight resources after a reset (progress is untouched). */
  refit(): void {
    this.fuel = this.fuelCapacity;
    this.hull = this.hullCapacity;
  }

  recordScan(id: string): void {
    if (this.progress.scannedIds.includes(id)) return;
    this.progress.scannedIds.push(id);
    this.save();
  }

  recordMission(id: string): void {
    if (this.progress.missionsDone.includes(id)) return;
    this.progress.missionsDone.push(id);
    this.save();
  }

  /** Wipe the saved archive (Shift+R); the caller reloads the page. */
  wipeProgress(): void {
    try {
      window.localStorage.removeItem(this.storageKey);
    } catch {
      /* storage unavailable — nothing to wipe */
    }
  }

  private save(): void {
    try {
      window.localStorage.setItem(this.storageKey, JSON.stringify(this.progress));
    } catch {
      /* storage unavailable (private mode) — play session-only */
    }
  }
}
