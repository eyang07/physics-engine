import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import "./blackhole.css";

import { loadDemoBundle } from "./data";
import { ProbeSim } from "./sim";
import { InputState } from "./input";
import { CameraRig } from "./cameraRig";
import { Hud } from "./hud";
import { LensingPass } from "./post/lensingPass";
import { GradePass } from "./post/gradePass";
import { createNebulaSky, createStarfield } from "./scene/sky";
import { createBlackHole } from "./scene/blackHole";
import { createAccretionDisk } from "./scene/accretionDisk";
import { createCompanions } from "./scene/companions";
import { createProbe } from "./scene/probe";
import { createCelestials, createNearStars } from "./scene/celestials";
import { createAsteroidBelt } from "./scene/asteroidBelt";
import { createComet, createMeteors } from "./scene/meteors";
import { Survey, type SurveyTarget } from "./survey";
import { FadingStreak, glowTexture } from "./scene/primitives";

declare global {
  interface Window {
    __bhReady?: boolean;
  }
}

const SIM_TIME_SCALE = 26;

async function boot(): Promise<void> {
  const canvas = document.getElementById("bhCanvas") as HTMLCanvasElement;
  const bundle = await loadDemoBundle();
  const rs = bundle.schwarzschildRadius;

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

  const blackHole = createBlackHole(rs);
  scene.add(blackHole.object);

  const disk = createAccretionDisk(rs, glowMap);
  scene.add(disk.object);

  const companions = createCompanions(bundle.companions, bundle.photonFlyby, glowMap);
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
  const sim = new ProbeSim({ schwarzschildRadius: rs, timeScale: SIM_TIME_SCALE });

  // --- science survey ------------------------------------------------------
  const companionLabels: Record<string, string> = {
    "inner-rosette": "INNER ROSETTE",
    "middle-rosette": "MIDDLE ROSETTE",
    "outer-ring": "OUTER RING",
  };
  const celestialFactoids: Record<string, string> = {
    "blue-giant": "B-class supergiant · logged for scale, no physics claim",
    "red-dwarf": "M-class dwarf smoldering past the belt",
    "ice-wanderer": "unbound ice world adrift between orbits",
    pulsar: "lighthouse beacon, spin 1.35 rad/s · set dressing",
  };
  const originAnchor = (out: THREE.Vector3) => out.set(0, 0, 0);
  const surveyTargets: SurveyTarget[] = [
    {
      id: "photon-sphere",
      name: "PHOTON SPHERE",
      factoid: `unstable light orbits at r = 1.5 rs (b_crit = 3√3·M) — symbolic-exact`,
      anchor: originAnchor,
      range: bundle.photonSphereRadius * 1.75,
      dwell: 0.8,
    },
    {
      id: "accretion-disk",
      name: "ACCRETION DISK",
      factoid: `ISCO at r = 3 rs — no stable circular orbits inside`,
      anchor: originAnchor,
      range: bundle.iscoRadius * 2.2,
    },
    ...companions.bodies.map((body) => ({
      id: `companion-${body.name}`,
      name: companionLabels[body.name] ?? body.name.toUpperCase(),
      factoid: `periapsis advance ${body.precessionPerOrbit.toFixed(2)} rad/orbit — measured Schwarzschild geodesic`,
      anchor: (out: THREE.Vector3) => out.copy(body.position),
      range: 6,
      dwell: 0.9,
    })),
    ...celestials.bodies.map((body) => ({
      id: body.id,
      name: body.name,
      factoid: celestialFactoids[body.id] ?? "logged",
      anchor: (out: THREE.Vector3) => out.copy(body.position),
      range: 12,
    })),
  ];
  const survey = new Survey(surveyTargets);

  // --- post chain ----------------------------------------------------------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const lensing = new LensingPass(rs);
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
    companions.update(simTime);
    celestials.update(dt);
    belt.update(dt);
    meteors.update(dt);
    comet.update(dt);
    probe.update(dt, sim.position, sim.velocity, thrustWorld, thrusting);
    probe.object.visible = !sim.captured;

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
    lensing.updateFromCamera(camera);
    grade.set(elapsed, danger * (sim.captured ? 0 : 1), redshift, Math.max(fadeIn, fadeOut));

    survey.update(dt, sim.position, camera, controllable);

    hud.update(
      elapsed,
      sim.radius() / rs,
      sim.speed(),
      sim.timeDilationFactor(),
      danger,
      sim.captured,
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
