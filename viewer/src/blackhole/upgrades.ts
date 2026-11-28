import type { GameState, ResourceLoadout } from "./gameState";

/**
 * The Upgrade Bay: four upgrade tracks, three tiers each, bought with the
 * credits the survey/missions/trials pay out. Tiers persist per regime via
 * GameState. Every number here is game fiction for pacing — the multipliers
 * feed the labeled-approximation probe model and the scanner, never the
 * backend physics. The panel itself is plain DOM, opened while docked at the
 * relay station (U).
 */

export type UpgradeTrackId = "thrusters" | "tank" | "hull" | "scanner";

export interface UpgradeTrack {
  id: UpgradeTrackId;
  name: string;
  blurb: string;
}

export const MAX_TIER = 3;
/** Credit cost of tier 1, 2, 3 on every track. */
export const UPGRADE_COSTS = [600, 1500, 3200] as const;

export const UPGRADE_TRACKS: UpgradeTrack[] = [
  {
    id: "thrusters",
    name: "ION THRUSTERS",
    blurb: "+40% burn and brake authority per mark",
  },
  {
    id: "tank",
    name: "PROPELLANT TANK",
    blurb: "+50 capacity and faster solar trickle per mark",
  },
  {
    id: "hull",
    name: "HULL PLATING",
    blurb: "+50 integrity and quicker self-repair per mark",
  },
  {
    id: "scanner",
    name: "RESONANCE SCANNER",
    blurb: "+30% lock range, faster dwell per mark",
  },
];

/** Everything a purchased loadout changes, resource slice included. */
export interface LoadoutEffects extends ResourceLoadout {
  thrustMult: number;
  brakeMult: number;
  scanRangeMult: number;
  scanDwellMult: number;
}

export function loadoutEffects(tierOf: (id: UpgradeTrackId) => number): LoadoutEffects {
  const thrusters = tierOf("thrusters");
  const tank = tierOf("tank");
  const hull = tierOf("hull");
  const scanner = tierOf("scanner");
  return {
    thrustMult: 1 + 0.4 * thrusters,
    brakeMult: 1 + 0.35 * thrusters,
    fuelCapacity: 100 + 50 * tank,
    solarMult: 1 + 0.45 * tank,
    hullCapacity: 100 + 50 * hull,
    repairMult: 1 + 0.6 * hull,
    scanRangeMult: 1 + 0.3 * scanner,
    scanDwellMult: 1 / (1 + 0.35 * scanner),
  };
}

export interface UpgradeBayHooks {
  /** A purchase went through; the caller re-applies the loadout everywhere. */
  onPurchase?: (track: UpgradeTrack, tier: number) => void;
  /** Purchase refused (maxed or credits short). */
  onDenied?: () => void;
}

export class UpgradeBay {
  visible = false;

  private readonly panel = document.getElementById("bhUpgrades")!;
  private readonly creditsEl = document.getElementById("bhUpgradeCredits")!;
  private readonly listEl = document.getElementById("bhUpgradeList")!;
  private readonly rows = new Map<
    UpgradeTrackId,
    { pips: HTMLElement; button: HTMLButtonElement }
  >();

  constructor(
    private readonly game: GameState,
    private readonly hooks: UpgradeBayHooks = {},
  ) {
    for (const track of UPGRADE_TRACKS) {
      const row = document.createElement("div");
      row.className = "bh-upgrade-row";

      const head = document.createElement("div");
      head.className = "bh-upgrade-head";
      const name = document.createElement("span");
      name.className = "bh-upgrade-name";
      name.textContent = track.name;
      const pips = document.createElement("span");
      pips.className = "bh-upgrade-pips";
      head.append(name, pips);

      const blurb = document.createElement("p");
      blurb.className = "bh-upgrade-blurb";
      blurb.textContent = track.blurb;

      const button = document.createElement("button");
      button.className = "bh-upgrade-buy";
      button.type = "button";
      button.addEventListener("click", () => this.purchase(track.id));

      row.append(head, blurb, button);
      this.listEl.append(row);
      this.rows.set(track.id, { pips, button });
    }
    this.refresh();
  }

  /** Buy the next tier on a track. Returns true when the purchase lands. */
  purchase(trackId: UpgradeTrackId): boolean {
    const track = UPGRADE_TRACKS.find((entry) => entry.id === trackId);
    if (!track) return false;
    const tier = this.game.upgradeTier(trackId);
    if (tier >= MAX_TIER) {
      this.hooks.onDenied?.();
      return false;
    }
    const cost = UPGRADE_COSTS[tier];
    if (!this.game.commitUpgrade(trackId, tier + 1, cost)) {
      this.hooks.onDenied?.();
      return false;
    }
    this.refresh();
    this.hooks.onPurchase?.(track, tier + 1);
    return true;
  }

  open(): void {
    this.visible = true;
    this.panel.hidden = false;
    this.refresh();
  }

  close(): void {
    this.visible = false;
    this.panel.hidden = true;
  }

  toggle(): void {
    if (this.visible) this.close();
    else this.open();
  }

  /** Redraw pips, costs, and affordability from the saved progress. */
  refresh(): void {
    this.creditsEl.textContent = `CR ${this.game.credits()}`;
    for (const track of UPGRADE_TRACKS) {
      const row = this.rows.get(track.id)!;
      const tier = this.game.upgradeTier(track.id);
      row.pips.textContent = "●".repeat(tier) + "○".repeat(MAX_TIER - tier);
      if (tier >= MAX_TIER) {
        row.button.textContent = "MAX";
        row.button.disabled = true;
      } else {
        const cost = UPGRADE_COSTS[tier];
        row.button.textContent = `MK ${tier + 1} · ${cost} CR`;
        row.button.disabled = this.game.credits() < cost;
      }
    }
  }
}
