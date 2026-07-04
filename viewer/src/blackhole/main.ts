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

declare global {
  interface Window {
    __bhReady?: boolean;
    __bhMode?: string;
    __bhErgo?: boolean;
    /** Debug/test handle for the Playwright smoke tests. */
    __bhSim?: ProbeSim;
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

  const disk = createAccretionDisk(
    kerrMode
      ? {
          // The disk hugs the prograde ISCO — the visual signature of spin.
          innerRadius: kerr.iscoRadii.prograde * 0.98,
          outerRadius: rs * 8.6,
          beta: 0.46,
          twist: spin,
        }
      : { innerRadius: rs * 1.35, outerRadius: rs * 8.6 },
    glowMap,
  );
  scene.add(disk.object);

  const companionOrbits = kerrMode ? kerr.companions : bundle.companions;
  const flyby = kerrMode ? kerr.photonFlyby : bundle.photonFlyby;
  const companions = createCompanions(companionOrbits, flyby, glowMap);
  scene.add(companions.object);

  const probe = createProbe(glowMap);
  scene.add(probe.object);
  scene.add(probe.streak.object);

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

  // --- simulation ----------------------------------------------------------
  const dragRate = kerrMode ? dragRateFunction(kerr.frameDragging, spin) : null;
  const sim = new ProbeSim({
    schwarzschildRadius: rs,
    horizonRadius,
    frameDrag: dragRate ?? undefined,
    timeScale: SIM_TIME_SCALE,
  });
  window.__bhSim = sim;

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
  }));
  const celestialTargets: SurveyTarget[] = celestials.bodies.map((body) => ({
    id: body.id,
    name: body.name,
    factoid: celestialFactoids[body.id] ?? "logged",
    anchor: (out: THREE.Vector3) => out.copy(body.position),
    range: 12,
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
        },
        {
          id: "accretion-disk",
          name: "ACCRETION DISK",
          factoid: `disk inner edge rides the prograde ISCO r = ${kerr.iscoRadii.prograde.toFixed(2)} M — Doppler-boosted approaching limb`,
          anchor: originAnchor,
          minRange: 3.6,
          range: 8.0,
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
        },
        {
          id: "accretion-disk",
          name: "ACCRETION DISK",
          factoid: `ISCO at r = 3 rs — no stable circular orbits inside`,
          anchor: originAnchor,
          range: bundle.iscoRadius * 2.2,
          glyphRadius: bundle.iscoRadius,
          glyphColor: 0xffa95e,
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
      },
    },
  );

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
  const signalDetail = document.getElementById("bhSignalLostDetail");
  if (signalDetail && kerrMode) {
    signalDetail.textContent = "telemetry terminated · r ≤ r₊";
  }

  const rig = new CameraRig(camera);

  const input = new InputState(canvas, {
    onReset: () => resetProbe(),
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
      if (!locked) {
        // Empty-handed ping: a quiet ripple from the probe itself.
        resonance.trigger({ anchor: sim.position, ping: true });
      }
    },
    onToggleSpin: () => {
      const next = kerrMode ? "schw" : "kerr";
      const url = new URL(window.location.href);
      url.searchParams.set("mode", next);
      window.location.assign(url.toString());
    },
    onAnyInput: () => {
      rig.skipIntro();
      hud.dismissTitle();
      hud.markLive();
    },
  });

  // --- capture / reset choreography ---------------------------------------
  let captureTime = -1; // wall-clock time the horizon was crossed
  let fadeIn = 1; // 1 → black; eases to 0 during the intro reveal

  function resetProbe(): void {
    sim.reset();
    probe.resetStreak();
    prediction.clear();
    captureTime = -1;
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

    // Input → thrust (locked during intro and capture).
    const controllable = !rig.introRunning() && !sim.captured;
    const thrusting = controllable && thrustFromInput();
    if (!thrusting) thrustWorld.set(0, 0, 0);
    const braking = controllable && input.held.has("Space");
    sim.step(dt, thrustWorld, braking);

    // Capture sequence: redshift fade, SIGNAL LOST, auto-reset.
    let redshift = 0;
    let fadeOut = 0;
    if (sim.captured) {
      if (captureTime < 0) {
        captureTime = elapsed;
        hud.setSignalLost(true);
      }
      const t = (elapsed - captureTime) / 2.6;
      redshift = Math.min(t * 1.6, 1);
      fadeOut = THREE.MathUtils.smoothstep(t, 0.45, 1);
      if (t >= 1.45) resetProbe();
    }

    // Intro reveal from black + HUD choreography.
    fadeIn = Math.max(0, fadeIn - dt * 0.5);
    if (rig.introProgress() > 0.55) hud.dismissTitle();
    if (!rig.introRunning()) hud.markLive();

    const danger = sim.captured ? 1 : sim.dangerLevel();
    const simTime = elapsed * SIM_TIME_SCALE;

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
    probe.update(dt, sim.position, sim.velocity, thrustWorld, thrusting);
    probe.object.visible = !sim.captured;
    resonance.update(dt);

    if (predictionOn && controllable) {
      predictionClock -= dt;
      if (predictionClock <= 0) {
        predictionClock = 0.25;
        const count = sim.predict(predictionBuffer, 360);
        prediction.setFromPath(predictionBuffer, count, count);
      }
    }
    prediction.object.visible = predictionOn && controllable;

    // Camera, lensing, grade.
    const pointer = input.takePointer();
    rig.applyPointer(pointer.dx, pointer.dy, pointer.wheel);
    rig.update(dt, sim.position, danger, elapsed);
    lensing.setShimmer(resonance.shimmer());
    lensing.updateFromCamera(camera, elapsed);
    grade.set(elapsed, danger * (sim.captured ? 0 : 1), redshift, Math.max(fadeIn, fadeOut));

    survey.update(dt, sim.position, camera, controllable);

    hud.update(
      elapsed,
      kerrMode ? sim.radius() : sim.radius() / rs,
      sim.speed(),
      sim.timeDilationFactor(),
      danger,
      sim.captured,
      kerrMode ? sim.dragRate() : null,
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
