import * as THREE from "three";
import { glowSprite } from "./scene/primitives";
import type { Station } from "./scene/station";

/**
 * The souls of HAVEN STATION — the first two residents ported over from
 * STARDRIFT: KIP the dockmaster drone and Capt. Amara Okonkwo, the retired
 * freighter captain who runs the outfitters store. Hail with X in range;
 * the dialogue panel is plain DOM (like the Upgrade Bay) with canned
 * STARDRIFT lines plus question chips. Ambient barks surface as toasts.
 * Pure game fiction — no physics claims anywhere in here.
 */

export interface NpcChip {
  question: string;
  answer: string;
  /** Optional side effect (e.g. Okonkwo opening her store). */
  action?: "openStore";
}

export interface NpcDef {
  id: string;
  name: string;
  title: string;
  /** CSS accent color for the dialogue panel. */
  accent: string;
  greetings: string[];
  chips: NpcChip[];
  barks: string[];
}

const KIP: NpcDef = {
  id: "kip",
  name: "KIP",
  title: "DOCKMASTER DRONE",
  accent: "#7fd4ff",
  greetings: [
    "Pilot! Busy busy — dock four's backed up, dock two smells like ozone, and someone parked a comet in the loading lane. What do you need?",
    "*whirrr* Sorry, my comm relay is chewing static. Say again? Or don't. Honestly a quiet moment is also fine.",
    "You know what I like about you, pilot? You hail. Most ships just DEMAND CLEARANCE in all caps.",
    "Manifest says 400 crates of nutrient paste. My sensors say 399. Somewhere out there, a crate is FREE. Godspeed, little crate.",
    "If you see Captain Okonkwo, tell her dock three's stabilizer is fixed. I fixed it. At 3am. Again.",
    "Error log entry 7741: 'the stars do not file flight plans.' ...Ignore that. Cache overflow. Definitely not poetry.",
  ],
  chips: [
    {
      question: "What needs doing around the dock?",
      answer:
        "Everything, pilot, always — but for YOU? Mission board's on your HUD, top left. Survey work, mostly: the science teams pay credits for every phenomenon you scan out there. Okonkwo turns credits into engines. Oh — and if the flare klaxon sounds, that's not me. That's the disk. Fly AWAY from the pretty light.",
    },
    {
      question: "Read me one of your error logs?",
      answer:
        "Uh. Sure. Log 7741: 'the stars do not file flight plans.' Log 8102: 'the disk sings in a key the manifests don't have.' ...Cache overflow. Both of them. Completely standard drone malfunction. *whirr* You can't prove it's poetry.",
    },
    {
      question: "How do you never burn out?",
      answer:
        "Burn out? Pilot, I'm a drone, I only burn IN— okay. Honestly? You dock, you refit, you go again. That's the whole trick. Works for ships. The umbilicals top you off every time you latch on here. Might work for people too, I wouldn't know, I'm mostly gyros.",
    },
  ],
  barks: [
    "Dock 4, you are NOT a parking orbit!",
    "*whirr* manifest... manifest...",
    "Pilot! Looking aerodynamic today!",
    "Note to self: the stars do not file flight plans.",
    "Coffee cells. I would trade a thruster for coffee cells.",
  ],
};

const OKONKWO: NpcDef = {
  id: "okonkwo",
  name: "CAPT. OKONKWO",
  title: "OUTFITTERS · RET. FREIGHTER CAPTAIN",
  accent: "#ffb84d",
  greetings: [
    "Rookie. Store's open. Engines, charts, fuel. Don't lean on the glass.",
    "Rule one of the drift: check your seals twice, your fuel three times, and your assumptions always.",
    "Ran the Amber Drift convoys for twenty years. Lost two ships and one bet. The bet hurt more.",
    "You want wisdom, go scan the light ring out past the disk. You want a working engine, you talk to me.",
    "KIP flagged your docking as 'enthusiastic'. That's dockmaster for 'you scratched my station'.",
    "Credits up front, rookie. Stories are free. Engines aren't.",
  ],
  chips: [
    {
      question: "Tell me a war story",
      answer:
        "Twenty years on the Amber Drift convoys. Pirates twice, a bad reactor once, and one navigator who swore the hole out there whispered to him on the night watch. Lost two ships and one bet. The bet hurt more. ...Long version costs a quiet afternoon, and the store is never quiet.",
    },
    {
      question: "Any work for me?",
      answer:
        "Work finds you out here, rookie. Fly the survey, run KIP's gate trial, keep your hull in one piece near that thing. Every credit you bank spends right here — engines, tanks, plating, scanners. Press U while you're docked and I'll fit you out proper.",
      action: "openStore",
    },
    {
      question: "What was your ship like?",
      answer:
        "...Her name was Zubeneschamali. Freighter. Slow as a moon and twice as steady. She'd have hated it out here — too much sky, not enough lanes. That's all you get today, rookie. Don't lean on the glass.",
    },
  ],
  barks: [
    "Check your seals, rookie.",
    "Store's open. Glass is not a lean-to.",
    "Hm. Weather's turning past the disk.",
  ],
};

/** World-space hail range around each NPC's anchor. */
const HAIL_RANGE = 7;
const BARK_COOLDOWN = 24; // seconds between ambient barks while in range

export interface NpcHooks {
  /** Okonkwo's "browse the stock" chip; only honored while docked. */
  onOpenStore?: () => void;
  /** Toast plumbing for ambient barks. */
  announce?: (text: string, seconds?: number) => void;
  /** Soft blip when a dialogue opens or a chip answers. */
  chime?: () => void;
}

interface NpcRuntime {
  def: NpcDef;
  anchor: THREE.Vector3;
  greetIndex: number;
  barkIndex: number;
}

export class NpcDirector {
  /** Currently open dialogue partner id, or null. */
  openId: string | null = null;

  private readonly npcs: NpcRuntime[];
  private readonly kipDrone: THREE.Group;
  private readonly storeSign: THREE.Sprite;
  private barkClock = BARK_COOLDOWN * 0.5; // first bark arrives quickly
  private bobPhase = 0;

  private readonly panel = document.getElementById("bhDialogue")!;
  private readonly nameEl = document.getElementById("bhDlgName")!;
  private readonly titleEl = document.getElementById("bhDlgTitle")!;
  private readonly textEl = document.getElementById("bhDlgText")!;
  private readonly chipsEl = document.getElementById("bhDlgChips")!;
  private readonly scratch = new THREE.Vector3();

  constructor(
    glowMap: THREE.Texture,
    private readonly station: Station,
    private readonly hooks: NpcHooks = {},
  ) {
    this.npcs = [
      { def: KIP, anchor: new THREE.Vector3(), greetIndex: 0, barkIndex: 0 },
      { def: OKONKWO, anchor: new THREE.Vector3(), greetIndex: 0, barkIndex: 0 },
    ];

    // KIP: a palm-sized cyan drone bobbing around the docking cradle.
    this.kipDrone = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.12, 0.16),
      new THREE.MeshStandardMaterial({ color: 0x9fc8e8, metalness: 0.7, roughness: 0.4 }),
    );
    this.kipDrone.add(body);
    const eye = glowSprite(glowMap, 0x7fd4ff, 0.28, 0.95);
    this.kipDrone.add(eye);
    this.kipDrone.add(new THREE.PointLight(0x7fd4ff, 0.5, 2.5, 2));

    // Okonkwo: the amber storefront glow on the station hub — she stays
    // behind her counter; you talk to the lit window.
    this.storeSign = glowSprite(glowMap, 0xffb84d, 0.55, 0.85);

    this.panel.hidden = true;
  }

  /** Meshes to add to the scene (world-tracked, not parented to the station). */
  get objects(): THREE.Object3D[] {
    return [this.kipDrone, this.storeSign];
  }

  /** Follow the station and animate; call once per frame. */
  update(dt: number, probePosition: THREE.Vector3): void {
    this.bobPhase += dt;

    // KIP loiters just off the docking cradle, wobbling like he's mid-errand.
    const kip = this.npcs[0];
    kip.anchor.copy(this.station.dockPoint);
    kip.anchor.y += 0.7 + Math.sin(this.bobPhase * 1.7) * 0.25;
    kip.anchor.x += Math.sin(this.bobPhase * 0.9) * 0.6;
    kip.anchor.z += Math.cos(this.bobPhase * 0.7) * 0.6;
    this.kipDrone.position.copy(kip.anchor);
    this.kipDrone.rotation.y = this.bobPhase * 0.8;

    // Okonkwo's store window sits on the station hub.
    const okonkwo = this.npcs[1];
    okonkwo.anchor.copy(this.station.position);
    okonkwo.anchor.y += 0.35;
    this.storeSign.position.copy(okonkwo.anchor);

    // Ambient barks when the pilot is hanging around and nobody is talking.
    this.barkClock -= dt;
    if (this.barkClock <= 0 && this.openId === null) {
      const near = this.nearest(probePosition);
      if (near) {
        const bark = near.def.barks[near.barkIndex % near.def.barks.length];
        near.barkIndex += 1;
        this.hooks.announce?.(`${near.def.name} · ${bark}`, 4.5);
      }
      this.barkClock = BARK_COOLDOWN;
    }
  }

  /** "X — HAIL KIP" prompt text when someone is in range, else null. */
  hailPrompt(probePosition: THREE.Vector3): string | null {
    if (this.openId !== null) return null;
    const near = this.nearest(probePosition);
    return near ? `X — HAIL ${near.def.name}` : null;
  }

  /** X pressed: open the nearest NPC's dialogue, or close an open one. */
  hail(probePosition: THREE.Vector3): void {
    if (this.openId !== null) {
      this.close();
      return;
    }
    const near = this.nearest(probePosition);
    if (!near) return;
    this.openId = near.def.id;
    const line = near.def.greetings[near.greetIndex % near.def.greetings.length];
    near.greetIndex += 1;
    this.render(near.def, line);
    this.hooks.chime?.();
  }

  close(): void {
    this.openId = null;
    this.panel.hidden = true;
  }

  private nearest(probePosition: THREE.Vector3): NpcRuntime | null {
    let best: NpcRuntime | null = null;
    let bestDist = HAIL_RANGE;
    for (const npc of this.npcs) {
      const dist = this.scratch.copy(npc.anchor).distanceTo(probePosition);
      if (dist < bestDist) {
        best = npc;
        bestDist = dist;
      }
    }
    return best;
  }

  private render(def: NpcDef, line: string): void {
    this.nameEl.textContent = def.name;
    (this.nameEl as HTMLElement).style.color = def.accent;
    this.titleEl.textContent = def.title;
    this.textEl.textContent = line;
    this.chipsEl.replaceChildren();
    for (const chip of def.chips) {
      const button = document.createElement("button");
      button.className = "bh-dlg-chip";
      button.type = "button";
      button.textContent = chip.question;
      button.addEventListener("click", () => {
        this.textEl.textContent = chip.answer;
        this.hooks.chime?.();
        if (chip.action === "openStore") this.hooks.onOpenStore?.();
      });
      this.chipsEl.append(button);
    }
    this.panel.hidden = false;
  }
}
