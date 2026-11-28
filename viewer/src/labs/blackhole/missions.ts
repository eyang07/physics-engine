/**
 * The mission campaign: a short sequence of flight objectives per regime,
 * layered over the survey. Each mission is a briefing line, a per-frame
 * progress tracker, and a reward (propellant + score). Objectives reference
 * backend-exact radii (ISCOs, the photon band, the static limit) but the
 * missions themselves are game structure, not physics claims. Completed
 * missions persist via GameState.
 */

export interface MissionContext {
  dt: number;
  radius: number;
  /** Periapsis radius recorded this frame, if the sim detected one. */
  periapsisRadius: number | null;
  scannedCount: number;
  surveyComplete: boolean;
  captured: boolean;
  /** False during the intro sweep and capture/breach choreography. */
  active: boolean;
}

/** Returns progress in 0..1; the mission completes when it reaches 1. */
type Tracker = (ctx: MissionContext) => number;

export interface Mission {
  id: string;
  title: string;
  objective: string;
  rewardFuel: number;
  rewardScore: number;
  createTracker(): Tracker;
}

export interface MissionHooks {
  onComplete?: (mission: Mission, index: number, total: number) => void;
  onAllComplete?: () => void;
}

function scanCount(needed: number): () => Tracker {
  return () => (ctx) => Math.min(1, ctx.scannedCount / needed);
}

/** Cumulative seconds spent inside the radial band [rMin, rMax]. */
function holdBand(rMin: number, rMax: number, seconds: number): () => Tracker {
  return () => {
    let held = 0;
    return (ctx) => {
      if (ctx.active && !ctx.captured && ctx.radius >= rMin && ctx.radius <= rMax) {
        held += ctx.dt;
      }
      return Math.min(1, held / seconds);
    };
  };
}

/** Dive below `rIn`, then climb back above `rOut` without being captured. */
function diveAndReturn(rIn: number, rOut: number): () => Tracker {
  return () => {
    let dove = false;
    return (ctx) => {
      if (ctx.captured) {
        dove = false;
        return 0;
      }
      if (!ctx.active) return dove ? 0.5 : 0;
      if (!dove && ctx.radius < rIn) dove = true;
      if (dove && ctx.radius > rOut) return 1;
      return dove ? 0.5 : 0;
    };
  };
}

/** Record a periapsis below `rPeri`, then climb back above `rOut`. */
function periapsisAndReturn(rPeri: number, rOut: number): () => Tracker {
  return () => {
    let grazed = false;
    return (ctx) => {
      if (ctx.captured) {
        grazed = false;
        return 0;
      }
      if (ctx.periapsisRadius !== null && ctx.periapsisRadius < rPeri) grazed = true;
      if (grazed && ctx.radius > rOut) return 1;
      return grazed ? 0.5 : 0;
    };
  };
}

function fullSurvey(total: number): () => Tracker {
  return () => (ctx) =>
    ctx.surveyComplete ? 1 : Math.min(0.99, ctx.scannedCount / total);
}

/** Kerr campaign; radii come from the backend bundle (geometrized M units). */
export function buildKerrMissions(kerr: {
  outerHorizonRadius: number;
  ergosphereEquatorialRadius: number;
  photonOrbitRadii: { prograde: number };
  iscoRadii: { prograde: number };
}, surveyTotal: number): Mission[] {
  const rPhoton = kerr.photonOrbitRadii.prograde;
  const rIsco = kerr.iscoRadii.prograde;
  const rStatic = kerr.ergosphereEquatorialRadius;
  return [
    {
      id: "first-light",
      title: "FIRST LIGHT",
      objective: "calibrate the resonance array · scan 2 phenomena (F)",
      rewardFuel: 30,
      rewardScore: 200,
      createTracker: scanCount(2),
    },
    {
      id: "ring-runner",
      title: "RING RUNNER",
      objective: `skim the prograde light ring · hold r < ${(rPhoton * 1.45).toFixed(1)} M for 2.0 s total`,
      rewardFuel: 45,
      rewardScore: 600,
      createTracker: holdBand(kerr.outerHorizonRadius * 1.02, rPhoton * 1.45, 2.0),
    },
    {
      id: "ergo-breaker",
      title: "ERGO BREAKER",
      objective: `cross the static limit r < ${rStatic.toFixed(0)} M, then climb out past ${(rIsco * 2.6).toFixed(0)} M`,
      rewardFuel: 45,
      rewardScore: 700,
      createTracker: diveAndReturn(rStatic, rIsco * 2.6),
    },
    {
      id: "periapsis-graze",
      title: "PERIAPSIS GRAZE",
      objective: `swing a periapsis below ${(rIsco * 1.35).toFixed(1)} M and coast back beyond ${(rIsco * 4.5).toFixed(0)} M`,
      rewardFuel: 45,
      rewardScore: 800,
      createTracker: periapsisAndReturn(rIsco * 1.35, rIsco * 4.5),
    },
    {
      id: "full-archive",
      title: "FULL ARCHIVE",
      objective: "complete the science survey",
      rewardFuel: 100,
      rewardScore: 1500,
      createTracker: fullSurvey(surveyTotal),
    },
  ];
}

/** Schwarzschild campaign; radii in scene units where r_s = 2. */
export function buildSchwMissions(bundle: {
  schwarzschildRadius: number;
  photonSphereRadius: number;
  iscoRadius: number;
}, surveyTotal: number): Mission[] {
  const rs = bundle.schwarzschildRadius;
  return [
    {
      id: "first-light",
      title: "FIRST LIGHT",
      objective: "calibrate the resonance array · scan 2 phenomena (F)",
      rewardFuel: 30,
      rewardScore: 200,
      createTracker: scanCount(2),
    },
    {
      id: "photon-skim",
      title: "PHOTON SKIM",
      objective: `ride the photon sphere · hold r < ${(bundle.photonSphereRadius / rs * 1.4).toFixed(1)} rs for 2.5 s total`,
      rewardFuel: 45,
      rewardScore: 600,
      createTracker: holdBand(rs * 1.05, bundle.photonSphereRadius * 1.4, 2.5),
    },
    {
      id: "periapsis-graze",
      title: "PERIAPSIS GRAZE",
      objective: `swing a periapsis inside the ISCO r < ${(bundle.iscoRadius / rs).toFixed(0)} rs and coast back beyond ${(bundle.iscoRadius / rs * 2.5).toFixed(1)} rs`,
      rewardFuel: 45,
      rewardScore: 800,
      createTracker: periapsisAndReturn(bundle.iscoRadius, bundle.iscoRadius * 2.5),
    },
    {
      id: "full-archive",
      title: "FULL ARCHIVE",
      objective: "complete the science survey",
      rewardFuel: 100,
      rewardScore: 1200,
      createTracker: fullSurvey(surveyTotal),
    },
  ];
}

export class MissionLog {
  private readonly panel = document.getElementById("bhMission")!;
  private readonly indexEl = document.getElementById("bhMissionIndex")!;
  private readonly titleEl = document.getElementById("bhMissionTitle")!;
  private readonly objectiveEl = document.getElementById("bhMissionObjective")!;
  private readonly progressEl = document.getElementById("bhMissionProgress")!;

  private readonly done = new Set<string>();
  private cursor = 0;
  private tracker: Tracker | null = null;
  private lastShownProgress = -1;

  constructor(
    private readonly missions: Mission[],
    completedIds: readonly string[],
    private readonly hooks: MissionHooks = {},
  ) {
    for (const id of completedIds) this.done.add(id);
    while (this.cursor < missions.length && this.done.has(missions[this.cursor].id)) {
      this.cursor += 1;
    }
    this.arm();
    this.refreshPanel();
  }

  current(): Mission | null {
    return this.cursor < this.missions.length ? this.missions[this.cursor] : null;
  }

  allComplete(): boolean {
    return this.cursor >= this.missions.length;
  }

  completedIds(): string[] {
    return [...this.done];
  }

  update(ctx: MissionContext): void {
    const mission = this.current();
    if (!mission || !this.tracker) return;
    const progress = this.tracker(ctx);
    if (progress >= 1) {
      this.done.add(mission.id);
      const index = this.cursor;
      this.cursor += 1;
      // Skip anything already persisted as done (out-of-order archive loads).
      while (this.cursor < this.missions.length && this.done.has(this.missions[this.cursor].id)) {
        this.cursor += 1;
      }
      this.arm();
      this.refreshPanel();
      this.hooks.onComplete?.(mission, index, this.missions.length);
      if (this.allComplete()) this.hooks.onAllComplete?.();
      return;
    }
    const shown = Math.floor(progress * 20) / 20; // 5% steps, calm readout
    if (shown !== this.lastShownProgress) {
      this.lastShownProgress = shown;
      this.progressEl.textContent = progress > 0 ? `${Math.round(shown * 100)}%` : "";
    }
  }

  private arm(): void {
    const mission = this.current();
    this.tracker = mission ? mission.createTracker() : null;
    this.lastShownProgress = -1;
  }

  private refreshPanel(): void {
    const mission = this.current();
    if (!mission) {
      this.indexEl.textContent = "CAMPAIGN COMPLETE";
      this.titleEl.textContent = "FREE FLIGHT";
      this.objectiveEl.textContent = "the archive is yours · fly";
      this.progressEl.textContent = "";
      this.panel.classList.add("bh-mission-done");
      return;
    }
    this.indexEl.textContent = `MISSION ${this.cursor + 1}/${this.missions.length}`;
    this.titleEl.textContent = mission.title;
    this.objectiveEl.textContent = mission.objective;
    this.progressEl.textContent = "";
    this.panel.classList.remove("bh-mission-done");
  }
}
