import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import "./blackhole.css";

import { loadDemoBundle, type FrameDragTable } from "./data";
import { ProbeSim } from "./sim";
import { InputState } from "./input";
import { CameraRig } from "./cameraRig";
import { Hud } from "./hud";
import { LensingPass } from "./post/lensingPass";
import { GradePass } from "./post/gradePass";
import { createNebulaSky, createStarfield } from "./scene/sky";
import { createBlackHole } from "./scene/blackHole";
import { createAccretionDisk } from "./scene/accretionDisk";
import { createErgosphere } from "./scene/ergosphere";
import { createCompanions } from "./scene/companions";
import { createProbe } from "./scene/probe";
import { createCelestials, createNearStars } from "./scene/celestials";
import { createAsteroidBelt } from "./scene/asteroidBelt";
import { createComet, createMeteors } from "./scene/meteors";
import { Survey, type SurveyTarget } from "./survey";
import { ResonanceFX } from "./resonance";
import { FadingStreak, glowTexture } from "./scene/primitives";
import { GameState } from "./gameState";
import { MissionLog, buildKerrMissions, buildSchwMissions } from "./missions";
import { AudioDirector } from "./audio";
import { Radar, type RadarBlip } from "./radar";
import { createJets } from "./scene/jets";
import { createInfall } from "./scene/infall";
import { createDebris } from "./scene/debris";
import { createStation } from "./scene/station";
import { NpcDirector } from "./npcs";
import { FlareDirector } from "./flares";
import { TrialDirector } from "./trials";
import { UpgradeBay, loadoutEffects } from "./upgrades";

declare global {
  interface Window {
    __bhReady?: boolean;
    __bhMode?: string;
    __bhErgo?: boolean;
    /** Debug/test handles for the Playwright smoke tests. */
    __bhSim?: ProbeSim;
    __bhGame?: GameState;
    __bhFlares?: FlareDirector;
    __bhTrial?: TrialDirector;
    __bhUpgrades?: UpgradeBay;
    __bhStation?: import("./scene/station").Station;
    __bhNpcs?: NpcDirector;
  }
}

const SIM_TIME_SCALE = 26;

/**
 * ZAMO drag rate ω(r) for the probe's labeled-approximation frame-drag
 * advection: interpolated from the backend-exported table when available,
 * with an ω ∝ r⁻³ tail beyond it (and the same closed form inline as a
 * bundle-less fallback — part of the approximate client probe model, not a
 * claim of exactness).
 */
function dragRateFunction(table: FrameDragTable | null, spin: number): (r: number) => number {
  if (table && table.r.length > 1) {
    const radii = table.r;
    const omega = table.omega;
    const last = radii.length - 1;
    return (r: number) => {
      if (r <= radii[0]) return omega[0];
      if (r >= radii[last]) return omega[last] * (radii[last] / r) ** 3;
      let lo = 0;
      let hi = last;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (radii[mid] <= r) lo = mid;
        else hi = mid;
      }
      const t = (r - radii[lo]) / (radii[hi] - radii[lo]);
      return omega[lo] + (omega[hi] - omega[lo]) * t;
    };
  }
  return (r: number) => (2 * spin) / (r ** 3 + spin * spin * r + 2 * spin * spin);
}

async function boot(): Promise<void> {
  const canvas = document.getElementById("bhCanvas") as HTMLCanvasElement;
  const bundle = await loadDemoBundle();
  const rs = bundle.schwarzschildRadius;

  // --- regime: SPIN (Kerr a = 0.9) is the showcase default; G toggles ------
  const params = new URLSearchParams(window.location.search);
  const kerrMode = (params.get("mode") ?? "kerr") !== "schw";
  const kerr = bundle.kerr;
  const spin = kerrMode ? kerr.spin : 0;
  const horizonRadius = kerrMode ? kerr.outerHorizonRadius : rs;
  window.__bhMode = kerrMode ? "kerr" : "schw";

  // --- renderer / scene / camera -----------------------------------------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    55,
    window.innerWidth / window.innerHeight,
    0.1,
    4000,
  );

  // --- world ---------------------------------------------------------------
  const glowMap = glowTexture();

  scene.add(createNebulaSky(renderer));
  const starfield = createStarfield(28000);
  scene.add(starfield.object);
  const nearStars = createNearStars();
  scene.add(nearStars.object);

  const blackHole = createBlackHole(horizonRadius, spin);
  scene.add(blackHole.object);

  const ergosphere = kerrMode
    ? createErgosphere(kerr.ergosphereEquatorialRadius, kerr.outerHorizonRadius)
    : null;
  if (ergosphere) scene.add(ergosphere.object);
  window.__bhErgo = ergosphere !== null;

  // The disk hugs the prograde ISCO in SPIN mode — the visual signature of
  // spin; the inner edge also anchors the infall streams and the radar band.
  const diskInnerRadius = kerrMode ? kerr.iscoRadii.prograde * 0.98 : rs * 1.35;
  const diskOuterRadius = rs * 8.6;
  const disk = createAccretionDisk(
    kerrMode
      ? {
          innerRadius: diskInnerRadius,
          outerRadius: diskOuterRadius,
          beta: 0.46,
          twist: spin,
        }
      : { innerRadius: diskInnerRadius, outerRadius: diskOuterRadius },
    glowMap,
  );
  scene.add(disk.object);

  // Spin-powered polar jets (SPIN only) and matter infall from the disk's
  // inner edge — both labeled cinematography, no physics claim.
  const jets = kerrMode ? createJets(horizonRadius, glowMap) : null;
  if (jets) scene.add(jets.object);
  const infall = createInfall(horizonRadius, diskInnerRadius, glowMap);
  scene.add(infall.object);

  const companionOrbits = kerrMode ? kerr.companions : bundle.companions;
  const flyby = kerrMode ? kerr.photonFlyby : bundle.photonFlyby;
  const companions = createCompanions(companionOrbits, flyby, glowMap);
  scene.add(companions.object);

  const probe = createProbe(glowMap);
  scene.add(probe.object);
  scene.add(probe.streak.object);
  scene.add(probe.exhaust);

  const celestials = createCelestials(glowMap);
  scene.add(celestials.object);
  const belt = createAsteroidBelt();
  scene.add(belt.object);
  const meteors = createMeteors();
  scene.add(meteors.object);
  const comet = createComet(glowMap);
  scene.add(comet.object);

  // Light: the disk is the sun of this scene — a warm point at the origin —
  // plus a cold, faint fill so the probe's dark side still reads, and a dim
  // directional so belt rocks far from the disk keep their silhouettes.
  scene.add(new THREE.PointLight(0xffb266, 620, 0, 2.0));
  scene.add(new THREE.HemisphereLight(0x223355, 0x0a0d18, 0.9));
  const fill = new THREE.DirectionalLight(0x8899cc, 0.5);
  fill.position.set(0.4, 1, 0.55);
  scene.add(fill);

  // Predicted ballistic path (toggle P).
  const prediction = new FadingStreak(360, 0x66ffd0, 0.28);
  prediction.object.visible = false;
  scene.add(prediction.object);
  const predictionBuffer = new Float32Array(360 * 3);
  let predictionOn = false;
  let predictionClock = 0;
  let predictionCount = 0;

  // --- simulation ----------------------------------------------------------
  const dragRate = kerrMode ? dragRateFunction(kerr.frameDragging, spin) : null;
  const sim = new ProbeSim({
    schwarzschildRadius: rs,
    horizonRadius,
    frameDrag: dragRate ?? undefined,
    timeScale: SIM_TIME_SCALE,
  });
  window.__bhSim = sim;

  // --- game systems: resources, audio, breach debris -----------------------
  const game = new GameState({ regime: kerrMode ? "kerr" : "schw" });
  window.__bhGame = game;
  const audio = new AudioDirector();
  const debris = createDebris(glowMap, (position, out) => {
    // Same pseudo-potential pull as the probe model (mass = rs/2 = 1).
    const r = Math.max(position.length(), horizonRadius * 0.5);
    const denom = Math.max(r - horizonRadius, 0.04);
    out.copy(position).multiplyScalar(-(rs / 2) / (denom * denom) / r);
  });
  scene.add(debris.object);

  // HAVEN STATION: home port and starting point — the probe wakes docked
  // here, with the black hole hanging in the background. Dock to refit and
  // browse Okonkwo's Outfitters.
  const station = createStation(glowMap, {
    orbitRadius: 26,
    horizonRadius,
    phase: 2.2,
  });
  scene.add(station.object);
  window.__bhStation = station;
  sim.spawnAt(station.dockPoint, station.velocity);

  // --- resonance-scan visuals ---------------------------------------------
  const resonance = new ResonanceFX(glowMap);
  scene.add(resonance.object);

  // --- science survey ------------------------------------------------------
  const celestialFactoids: Record<string, string> = {
    "blue-giant": "B-class supergiant · logged for scale, no physics claim",
    "red-dwarf": "M-class dwarf smoldering past the belt",
    "ice-wanderer": "unbound ice world adrift between orbits",
    pulsar: "lighthouse beacon, spin 1.35 rad/s · set dressing",
  };
  const originAnchor = (out: THREE.Vector3) => out.set(0, 0, 0);

  const companionLabels: Record<string, string> = {
    "inner-rosette": "INNER ROSETTE",
    "middle-rosette": "MIDDLE ROSETTE",
    "outer-ring": "OUTER RING",
    "inner-prograde": "INNER PROGRADE STAR",
    "retro-rosette": "RETROGRADE STAR",
    "outer-prograde": "OUTER PROGRADE STAR",
  };
  const companionTargets: SurveyTarget[] = companions.bodies.map((body) => ({
    id: `companion-${body.name}`,
    name: companionLabels[body.name] ?? body.name.toUpperCase(),
    factoid: kerrMode
      ? `periapsis advance ${body.precessionPerOrbit.toFixed(2)} rad/orbit along its ${body.sense ?? "orbital"} motion — measured Kerr geodesic, a = ${kerr.spin.toFixed(1)} M`
      : `periapsis advance ${body.precessionPerOrbit.toFixed(2)} rad/orbit — measured Schwarzschild geodesic`,
    anchor: (out: THREE.Vector3) => out.copy(body.position),
    range: 6,
    dwell: 0.9,
    glyphColor: body.sense === "retrograde" ? 0x8fc4ff : 0xffc878,
    score: 150,
  }));
  const celestialTargets: SurveyTarget[] = celestials.bodies.map((body) => ({
    id: body.id,
    name: body.name,
    factoid: celestialFactoids[body.id] ?? "logged",
    anchor: (out: THREE.Vector3) => out.copy(body.position),
    range: 12,
    score: 100,
  }));

  const regionTargets: SurveyTarget[] = kerrMode
    ? [
        {
          id: "kerr-photon-ring",
          name: "PROGRADE LIGHT RING",
          factoid: `unstable prograde photon orbit r = ${kerr.photonOrbitRadii.prograde.toFixed(3)} M · b_c = ${kerr.criticalImpactParameters.prograde.toFixed(3)} M — symbolic-exact`,
          anchor: originAnchor,
          minRange: horizonRadius * 1.06,
          range: 1.7,
          dwell: 0.5,
          glyphRadius: kerr.photonOrbitRadii.prograde,
          glyphColor: 0xffd27a,
          score: 400,
        },
        {
          id: "ergosphere",
          name: "ERGOSPHERE",
          factoid: `static limit r = 2M · Ω_H = ${kerr.horizonAngularVelocity.toFixed(3)} / M — no hovering inside`,
          anchor: originAnchor,
          minRange: 1.7,
          range: 2.6,
          dwell: 0.7,
          glyphRadius: kerr.ergosphereEquatorialRadius,
          glyphColor: 0x7fd4ff,
          score: 300,
        },
        {
          id: "isco-prograde",
          name: "PROGRADE ISCO",
          factoid: `innermost stable prograde orbit r = ${kerr.iscoRadii.prograde.toFixed(3)} M (6M at zero spin) — symbolic-exact`,
          anchor: originAnchor,
          minRange: 2.6,
          range: 3.6,
          glyphRadius: kerr.iscoRadii.prograde,
          glyphColor: 0xffa95e,
          score: 300,
        },
        {
          id: "accretion-disk",
          name: "ACCRETION DISK",
          factoid: `disk inner edge rides the prograde ISCO r = ${kerr.iscoRadii.prograde.toFixed(2)} M — Doppler-boosted approaching limb`,
          anchor: originAnchor,
          minRange: 3.6,
          range: 8.0,
          score: 200,
        },
        {
          id: "isco-retrograde",
          name: "RETROGRADE ISCO",
          factoid: `counter-rotating orbits destabilize at r = ${kerr.iscoRadii.retrograde.toFixed(3)} M — symbolic-exact`,
          anchor: originAnchor,
          minRange: 8.0,
          range: 10.6,
          glyphRadius: kerr.iscoRadii.retrograde,
          glyphColor: 0x8fc4ff,
          score: 200,
        },
      ]
    : [
        {
          id: "photon-sphere",
          name: "PHOTON SPHERE",
          factoid: `unstable light orbits at r = 1.5 rs (b_crit = 3√3·M) — symbolic-exact`,
          anchor: originAnchor,
          range: bundle.photonSphereRadius * 1.75,
          dwell: 0.8,
          glyphRadius: bundle.photonSphereRadius,
          glyphColor: 0xffd27a,
          score: 350,
        },
        {
          id: "accretion-disk",
          name: "ACCRETION DISK",
          factoid: `ISCO at r = 3 rs — no stable circular orbits inside`,
          anchor: originAnchor,
          range: bundle.iscoRadius * 2.2,
          glyphRadius: bundle.iscoRadius,
          glyphColor: 0xffa95e,
          score: 200,
        },
      ];

  const survey = new Survey(
    [...regionTargets, ...companionTargets, ...celestialTargets],
    {
      onScan: (target, anchor) => {
        resonance.trigger({
          anchor,
          glyphRadius: target.glyphRadius,
          color: target.glyphColor,
        });
        game.recordScan(target.id);
        game.award(target.score ?? 100);
        audio.scanChime();
      },
    },
    { restoredIds: game.progress.scannedIds },
  );

  // --- mission campaign -----------------------------------------------------
  const missions = kerrMode
    ? buildKerrMissions(kerr, survey.totalCount())
    : buildSchwMissions(bundle, survey.totalCount());
  const missionLog = new MissionLog(missions, game.progress.missionsDone, {
    onComplete: (mission) => {
      game.recordMission(mission.id);
      game.addFuel(mission.rewardFuel);
      game.award(mission.rewardScore);
      audio.missionJingle();
      survey.announce(
        `${mission.title} COMPLETE · +${mission.rewardScore} · propellant transferred`,
        6,
      );
    },
    onAllComplete: () => {
      audio.campaignFanfare();
      survey.announce("CAMPAIGN COMPLETE · THE ARCHIVE IS YOURS", 9);
    },
  });

  // --- disk flares: periodic plasma hazard + transient-science bounty -------
  const flares = new FlareDirector(
    glowMap,
    { diskInnerRadius },
    {
      onWarning: (bearing) => {
        audio.flareKlaxon();
        survey.announce(
          `STELLAR FLARE CHARGING · disk inner edge · bearing ${bearing.toFixed(0)}°`,
          4,
        );
      },
      onErupt: () => survey.announce("FLARE ERUPTION · plasma bolus outbound — scan or evade", 5),
    },
  );
  scene.add(flares.object);
  window.__bhFlares = flares;

  // --- gate trial: repeatable time-trial course (J) --------------------------
  const trial = new TrialDirector(
    glowMap,
    {
      periapsis: kerrMode
        ? kerr.photonOrbitRadii.prograde * 1.5
        : bundle.photonSphereRadius * 1.4,
      apoapsis: 16,
      bestMs: game.progress.bestTrialMs,
    },
    {
      onStart: () => {
        audio.gateChime();
        survey.announce("GATE TRIAL · thread the rings in order — clock is running", 5);
      },
      onGate: () => audio.gateChime(),
      onFinish: (ms, medal, reward, record) => {
        game.award(reward);
        game.recordTrialTime(ms);
        audio.trialResult(true);
        survey.announce(
          `TRIAL COMPLETE · ${(ms / 1000).toFixed(1)} s · ${(medal ?? "finish").toUpperCase()} · +${reward}${record ? " · NEW RECORD" : ""}`,
          7,
        );
      },
      onAbort: (reason) => {
        audio.trialResult(false);
        survey.announce(reason, 4);
      },
    },
  );
  scene.add(trial.object);
  window.__bhTrial = trial;

  // --- upgrade bay: credits → loadout, applied across every system ----------
  const probeLoadoutTiers = () => ({
    thrusters: game.upgradeTier("thrusters"),
    tank: game.upgradeTier("tank"),
    hull: game.upgradeTier("hull"),
    scanner: game.upgradeTier("scanner"),
  });
  function applyLoadout(): void {
    const effects = loadoutEffects((id) => game.upgradeTier(id));
    sim.thrustMultiplier = effects.thrustMult;
    sim.brakeMultiplier = effects.brakeMult;
    survey.rangeScale = effects.scanRangeMult;
    survey.dwellScale = effects.scanDwellMult;
    game.applyLoadout(effects);
    probe.applyLoadout(probeLoadoutTiers());
  }
  const upgradeBay = new UpgradeBay(game, {
    onPurchase: (track, tier) => {
      applyLoadout();
      audio.purchaseChime();
      survey.announce(`${track.name} MK ${tier} FITTED`, 4);
    },
    onDenied: () => audio.denyBuzz(),
  });
  window.__bhUpgrades = upgradeBay;
  applyLoadout(); // restore the saved loadout before the first frame

  // --- Haven Station residents: KIP and Capt. Okonkwo (from STARDRIFT) ------
  const npcs = new NpcDirector(glowMap, station, {
    onOpenStore: () => {
      if (docked) upgradeBay.open();
    },
    announce: (text, seconds) => survey.announce(text, seconds),
    chime: () => audio.scanChime(),
  });
  for (const object of npcs.objects) scene.add(object);
  window.__bhNpcs = npcs;

  // --- orbital radar ---------------------------------------------------------
  const radar = new Radar(document.getElementById("bhRadar") as HTMLCanvasElement, {
    rings: kerrMode
      ? [
          { radius: kerr.ergosphereEquatorialRadius, color: "rgba(127, 212, 255, 0.5)", dashed: true },
          { radius: kerr.photonOrbitRadii.prograde, color: "rgba(255, 210, 122, 0.55)" },
          { radius: kerr.iscoRadii.prograde, color: "rgba(255, 169, 94, 0.45)" },
          { radius: kerr.iscoRadii.retrograde, color: "rgba(143, 196, 255, 0.4)", dashed: true },
        ]
      : [
          { radius: bundle.photonSphereRadius, color: "rgba(255, 210, 122, 0.55)" },
          { radius: bundle.iscoRadius, color: "rgba(255, 169, 94, 0.45)" },
        ],
    diskBand: [diskInnerRadius, diskOuterRadius],
    horizonRadius,
  });
  // Positional targets feed radar blips; the nested shells around the hole
  // are already drawn as reference rings.
  const blipTargets = [...companionTargets, ...celestialTargets];
  const radarBlips: RadarBlip[] = blipTargets.map(() => ({
    position: new THREE.Vector3(),
    scanned: false,
  }));
  // Live-reference overlays: the station square, the flare triangle, and the
  // trial gates get appended to the blip list per frame as they apply.
  const stationBlip: RadarBlip = { position: station.position, scanned: false, kind: "station" };
  const flareBlip: RadarBlip = { position: flares.position, scanned: false, kind: "flare" };

  // --- post chain ----------------------------------------------------------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const lensing = new LensingPass({
    criticalImpactParameter: kerrMode
      ? (kerr.criticalImpactParameters.prograde + kerr.criticalImpactParameters.retrograde) / 2
      : 3 * Math.sqrt(3),
    horizonRadius,
    spin,
  });
  composer.addPass(lensing);
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.55,
    0.42,
    0.82,
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new GradePass();
  grade.renderToScreen = true;
  composer.addPass(grade);

  // --- hud / input / camera -----------------------------------------------
  const hud = new Hud();
  hud.setRegime(
    kerrMode ? `SPIN · a = ${kerr.spin.toFixed(2)} M` : "SCHWARZSCHILD · a = 0",
    kerrMode
      ? "physics-engine · kerr exterior"
      : "physics-engine · schwarzschild exterior",
    kerrMode ? "M" : "rs",
    kerrMode,
  );
  const captureDetail = kerrMode
    ? "telemetry terminated · r ≤ r₊"
    : "telemetry terminated · r ≤ rs";

  const rig = new CameraRig(camera);

  // Docking state: latched to the station, plus a re-latch cooldown so an
  // undock burn gets clear before the clamps grab again. The game opens
  // docked at Haven — the first burn is the departure.
  let docked = true;
  let dockCooldown = 0;

  const input = new InputState(canvas, {
    onReset: (hard) => {
      if (hard) {
        // Shift+R: wipe the saved archive and start the regime fresh.
        game.wipeProgress();
        window.location.reload();
        return;
      }
      resetProbe();
    },
    onToggleHelp: () => hud.toggleHelp(),
    onCycleCamera: () => rig.cycleMode(),
    onTogglePrediction: () => {
      predictionOn = !predictionOn;
      prediction.object.visible = predictionOn;
    },
    onToggleMarkers: () => survey.toggleMarkers(),
    onResonanceScan: () => {
      if (rig.introRunning() || sim.captured) return;
      const locked = survey.fireResonance(sim.position);
      if (locked) return;
      // No survey target in range — a live flare bolus still counts as
      // transient science, once per eruption.
      const bounty = flares.tryScan(sim.position);
      if (bounty !== null) {
        game.award(bounty);
        resonance.trigger({ anchor: flares.position, color: 0xff8a3c });
        audio.scanChime();
        survey.announce(`FLARE SCANNED · transient event archived · +${bounty}`, 5);
        return;
      }
      // Empty-handed ping: a quiet ripple from the probe itself.
      resonance.trigger({ anchor: sim.position, ping: true });
    },
    onToggleSpin: () => {
      const next = kerrMode ? "schw" : "kerr";
      const url = new URL(window.location.href);
      url.searchParams.set("mode", next);
      window.location.assign(url.toString());
    },
    onToggleMute: () => {
      const muted = audio.toggleMute();
      survey.announce(muted ? "SOUND OFF" : "SOUND ON", 2.2);
    },
    onToggleRadar: () => {
      radar.toggle();
    },
    onToggleUpgrades: () => {
      if (docked) {
        upgradeBay.toggle();
      } else {
        audio.denyBuzz();
        survey.announce("OUTFITTERS CLOSED · dock at HAVEN STATION first", 3.5);
      }
    },
    onHail: () => {
      if (sim.captured || breachTime >= 0) return;
      npcs.hail(sim.position);
    },
    onToggleTrial: () => {
      if (rig.introRunning() || sim.captured) return;
      if (trial.running) trial.abort("TRIAL ABORTED");
      else trial.start();
    },
    onAnyInput: () => {
      audio.unlock();
      rig.skipIntro();
      hud.dismissTitle();
      hud.markLive();
    },
  });

  // --- capture / breach / reset choreography -------------------------------
  let captureTime = -1; // wall-clock time the horizon was crossed
  let breachTime = -1; // wall-clock time the hull failed
  let fadeIn = 1; // 1 → black; eases to 0 during the intro reveal
  let lastCloseBonus = -999; // cooldown clock for the close-pass score bonus

  function resetProbe(): void {
    // Every reset — manual or after a loss — puts the pilot back on the
    // Haven Station dock, refit and latched.
    sim.spawnAt(station.dockPoint, station.velocity);
    game.refit();
    probe.resetStreak();
    radar.clearTrail();
    prediction.clear();
    trial.abort("TRIAL ABORTED");
    npcs.close();
    docked = true;
    dockCooldown = 0;
    upgradeBay.close();
    hud.setDockPrompt(null);
    captureTime = -1;
    breachTime = -1;
    hud.setSignalLost(false);
  }

  // --- frame loop ----------------------------------------------------------
  const clock = new THREE.Clock();
  const thrustWorld = new THREE.Vector3();
  const camForward = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const camUp = new THREE.Vector3(0, 1, 0);
  let elapsed = 0;
  let frames = 0;

  function thrustFromInput(): boolean {
    thrustWorld.set(0, 0, 0);
    const held = input.held;
    if (held.size === 0) return false;
    camera.getWorldDirection(camForward);
    camRight.crossVectors(camForward, camUp).normalize();
    if (held.has("KeyW")) thrustWorld.add(camForward);
    if (held.has("KeyS")) thrustWorld.sub(camForward);
    if (held.has("KeyD")) thrustWorld.add(camRight);
    if (held.has("KeyA")) thrustWorld.sub(camRight);
    if (held.has("KeyE")) thrustWorld.y += 1;
    if (held.has("KeyQ")) thrustWorld.y -= 1;
    if (thrustWorld.lengthSq() > 1e-6) {
      thrustWorld.normalize();
      return true;
    }
    return false;
  }

  function frame(): void {
    const dt = Math.min(clock.getDelta(), 1 / 20);
    elapsed += dt;

    // Input → thrust (locked during intro, capture, and breach; burns need
    // propellant).
    const controllable = !rig.introRunning() && !sim.captured && breachTime < 0;
    const wantsThrust = controllable && thrustFromInput();
    const thrusting = wantsThrust && game.hasFuel();
    if (!thrusting) thrustWorld.set(0, 0, 0);
    if (wantsThrust && !game.hasFuel()) audio.lowFuelWarning();
    const braking = controllable && game.hasFuel() && input.held.has("Space");
    // Docking assist: near Haven, the retro-brake matches the station's
    // orbit instead of killing all motion, so rendezvous is just "point,
    // coast, hold Space".
    const nearHaven = sim.position.distanceTo(station.position) < 14;
    sim.step(dt, thrustWorld, braking, nearHaven ? station.velocity : null);

    // Station rendezvous: latch when alongside and slow, refit while docked;
    // any burn releases the clamps. The latch also holds through the intro —
    // the game opens seated on the dock.
    station.update(dt * SIM_TIME_SCALE);
    if (dockCooldown > 0) dockCooldown -= dt;
    if (docked) {
      if (sim.captured || breachTime >= 0) {
        docked = false;
        upgradeBay.close();
        npcs.close();
      } else if (wantsThrust) {
        docked = false;
        dockCooldown = 2.5;
        upgradeBay.close();
        npcs.close();
        survey.announce("UNDOCKED FROM HAVEN · clamps released", 3);
      } else {
        sim.position.lerp(station.dockPoint, Math.min(1, dt * 5));
        sim.velocity.copy(station.velocity);
        game.dockRefit(dt);
      }
    } else if (controllable && dockCooldown <= 0) {
      if (
        sim.position.distanceTo(station.dockPoint) < 3.0 &&
        sim.velocity.distanceTo(station.velocity) < 0.65
      ) {
        docked = true;
        audio.dockLatch();
        survey.announce("DOCKED AT HAVEN STATION · refit active · X — hail · U — outfitters", 5);
      }
    }
    const hailPrompt = controllable || rig.introRunning() ? npcs.hailPrompt(sim.position) : null;
    if (docked) {
      hud.setDockPrompt(
        hailPrompt !== null
          ? `DOCKED AT HAVEN · ${hailPrompt} · U — OUTFITTERS`
          : "DOCKED AT HAVEN · REFIT ACTIVE · U — OUTFITTERS",
      );
    } else if (controllable) {
      const dockDistance = sim.position.distanceTo(station.dockPoint);
      hud.setDockPrompt(
        hailPrompt ??
          (dockDistance < 9
            ? `HAVEN ${dockDistance.toFixed(1)} u · Δv ${sim.velocity.distanceTo(station.velocity).toFixed(2)} — hold Space alongside to latch`
            : null),
      );
    } else {
      hud.setDockPrompt(null);
    }

    // Capture sequence: redshift fade, SIGNAL LOST, auto-reset.
    let redshift = 0;
    let fadeOut = 0;
    if (sim.captured) {
      if (captureTime < 0) {
        captureTime = elapsed;
        hud.setSignalLost(true, "SIGNAL LOST", captureDetail);
        audio.captureRumble();
        trial.abort("TRIAL LOST · SIGNAL LOST");
      }
      const t = (elapsed - captureTime) / 2.6;
      redshift = Math.min(t * 1.6, 1);
      fadeOut = THREE.MathUtils.smoothstep(t, 0.45, 1);
      if (t >= 1.45) resetProbe();
    }

    // Hull breach: tidal stress ate the hull before the horizon did.
    if (!sim.captured && breachTime < 0 && !rig.introRunning() && game.hullDepleted()) {
      breachTime = elapsed;
      debris.trigger(sim.position, sim.velocity);
      audio.breachCrunch();
      hud.setSignalLost(true, "HULL BREACH", "structural integrity zero · tidal shear");
      trial.abort("TRIAL LOST · HULL BREACH");
    }
    if (breachTime >= 0) {
      const t = (elapsed - breachTime) / 2.6;
      fadeOut = THREE.MathUtils.smoothstep(t, 0.55, 1);
      if (t >= 1.45) resetProbe();
    }

    // Intro reveal from black + HUD choreography.
    fadeIn = Math.max(0, fadeIn - dt * 0.5);
    if (rig.introProgress() > 0.55) hud.dismissTitle();
    if (!rig.introRunning()) hud.markLive();

    const danger = sim.captured ? 1 : sim.dangerLevel();
    const simTime = elapsed * SIM_TIME_SCALE;

    // Flares: hazard damage stacks on tidal stress, and proximity feeds the
    // same threat cues (shake, red edge, drone) as the hole itself.
    if (!rig.introRunning()) flares.update(dt);
    const flareHazard = controllable ? flares.hazardAt(sim.position) : 0;
    if (flareHazard > 0) game.applyHazardDamage(26 * flareHazard * flareHazard * dt);
    const threat = Math.max(danger, flareHazard * 0.9);

    // Resources, missions, and the close-pass bonus.
    game.update(dt, controllable ? danger : 0, sim.radius(), thrusting, braking);
    audio.update(dt, thrusting || braking ? 1 : 0, controllable ? threat : 0);
    const periapsis = sim.takePeriapsis();
    if (!rig.introRunning()) {
      missionLog.update({
        dt,
        radius: sim.radius(),
        periapsisRadius: controllable ? periapsis : null,
        scannedCount: survey.scannedCount(),
        surveyComplete: survey.complete(),
        captured: sim.captured || breachTime >= 0,
        active: controllable,
      });
    }
    if (
      controllable &&
      periapsis !== null &&
      periapsis < horizonRadius * 2.6 &&
      elapsed - lastCloseBonus > 10
    ) {
      lastCloseBonus = elapsed;
      const bonus = Math.round((150 * horizonRadius * 2.6) / Math.max(periapsis, horizonRadius));
      game.award(bonus);
      audio.emptyPing();
      const periLabel = kerrMode
        ? `${periapsis.toFixed(2)} M`
        : `${(periapsis / rs).toFixed(2)} rs`;
      survey.announce(`CLOSE PASS · periapsis ${periLabel} · +${bonus}`, 4);
    }

    // World updates.
    starfield.update(elapsed);
    nearStars.update(elapsed);
    disk.update(simTime * 0.24, camera.position);
    ergosphere?.update(elapsed);
    companions.update(simTime);
    celestials.update(dt);
    belt.update(dt);
    meteors.update(dt);
    comet.update(dt);
    jets?.update(elapsed);
    infall.update(dt);
    debris.update(dt);
    probe.update(dt, sim.position, sim.velocity, thrustWorld, thrusting, braking);
    probe.object.visible = !sim.captured && breachTime < 0;
    npcs.update(dt, sim.position);
    resonance.update(dt);
    trial.update(dt, sim.position, controllable);

    if (predictionOn && controllable) {
      predictionClock -= dt;
      if (predictionClock <= 0) {
        predictionClock = 0.25;
        predictionCount = sim.predict(predictionBuffer, 360);
        prediction.setFromPath(predictionBuffer, predictionCount, predictionCount);
      }
    }
    prediction.object.visible = predictionOn && controllable;

    // Radar: positional blips + the same predicted path, top-down, plus the
    // station, any live flare, and the trial gates.
    for (let i = 0; i < blipTargets.length; i += 1) {
      blipTargets[i].anchor(radarBlips[i].position);
      radarBlips[i].scanned = survey.isScanned(blipTargets[i].id);
    }
    const frameBlips = radarBlips.slice();
    frameBlips.push(stationBlip);
    if (flares.phase !== "idle") {
      flareBlip.highlight = flares.phase === "charging";
      frameBlips.push(flareBlip);
    }
    for (const gate of trial.radarGates()) {
      frameBlips.push({
        position: gate.position,
        scanned: gate.passed,
        kind: "gate",
        highlight: gate.next,
      });
    }
    radar.setPrediction(
      predictionOn && controllable ? predictionBuffer : null,
      predictionCount,
    );
    radar.update(dt, sim.position, sim.velocity, frameBlips);

    // Camera, lensing, grade. Speed pumps the FOV and a radial chromatic
    // warp so a hot periapsis pass reads fast from inside the chase frame.
    const pointer = input.takePointer();
    rig.applyPointer(pointer.dx, pointer.dy, pointer.wheel);
    rig.update(dt, sim.position, threat, elapsed);
    const speedRush = sim.captured
      ? 0
      : THREE.MathUtils.smoothstep(sim.speed(), 0.5, 1.15);
    const warp = Math.min(1, speedRush + (thrusting ? 0.12 : 0));
    const targetFov = 55 + 16 * speedRush;
    if (Math.abs(camera.fov - targetFov) > 0.01) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 2.5);
      camera.updateProjectionMatrix();
    }
    lensing.setShimmer(resonance.shimmer());
    lensing.updateFromCamera(camera, elapsed);
    const stressFx =
      breachTime >= 0
        ? 1
        : THREE.MathUtils.smoothstep(game.stressLevel(), 0.25, 1) * 0.85;
    grade.set(
      elapsed,
      threat * (sim.captured ? 0 : 1),
      redshift,
      Math.max(fadeIn, fadeOut),
      stressFx,
      warp,
    );

    survey.update(dt, sim.position, camera, controllable);

    hud.update(
      elapsed,
      kerrMode ? sim.radius() : sim.radius() / rs,
      sim.speed(),
      sim.timeDilationFactor(),
      threat,
      sim.captured,
      kerrMode ? sim.dragRate() : null,
      game.fuelFraction(),
      game.hullFraction(),
      game.score,
      game.credits(),
    );

    composer.render();

    frames += 1;
    if (frames === 10) window.__bhReady = true;
    requestAnimationFrame(frame);
  }

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
  });

  requestAnimationFrame(frame);
}

void boot();
