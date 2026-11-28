import * as THREE from "three";
import { FadingStreak, glowSprite } from "./primitives";

/**
 * The player's probe: a small procedural spacecraft (hex bus, dish, solar
 * wings, nav lights) with a thruster glow, an exhaust plume cone and particle
 * wake that answer the input vector, a retro-ring flash when braking, and an
 * additive motion streak. Orientation eases toward the thrust direction when
 * burning, otherwise toward the velocity — floaty, never snappy. Purchased
 * upgrades change the loadout visibly: longer wings, armor plates, a bigger
 * dish, a hotter engine.
 */

export interface ProbeLoadoutTiers {
  thrusters: number;
  tank: number;
  hull: number;
  scanner: number;
}

export interface Probe {
  object: THREE.Group;
  streak: FadingStreak;
  /** World-space particle wake; add to the scene alongside `object`. */
  exhaust: THREE.Points;
  update(
    dt: number,
    position: THREE.Vector3,
    velocity: THREE.Vector3,
    thrustDir: THREE.Vector3,
    thrusting: boolean,
    braking?: boolean,
  ): void;
  /** Re-dress the model for the purchased upgrade tiers. */
  applyLoadout(tiers: ProbeLoadoutTiers): void;
  resetStreak(): void;
}

const EXHAUST_CAPACITY = 140;
const EXHAUST_RATE = 85; // particles per second at full burn
const EXHAUST_COLOR = new THREE.Color(0x86c4ff);

export function createProbe(glowMap: THREE.Texture): Probe {
  const group = new THREE.Group();

  const hull = new THREE.MeshStandardMaterial({
    color: 0xc9d2e2,
    metalness: 0.85,
    roughness: 0.35,
  });
  const panel = new THREE.MeshStandardMaterial({
    color: 0x1d3a6e,
    metalness: 0.6,
    roughness: 0.4,
    emissive: 0x0a1e40,
    emissiveIntensity: 0.35,
  });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.36, 6), hull);
  body.rotation.x = Math.PI / 2; // axis along +z (forward)
  group.add(body);

  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2.6),
    new THREE.MeshStandardMaterial({ color: 0xe8edf6, metalness: 0.9, roughness: 0.25, side: THREE.DoubleSide }),
  );
  dish.rotation.x = -Math.PI / 2;
  dish.position.z = 0.24;
  group.add(dish);

  const wings: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.015, 0.2), panel);
    wing.position.x = side * 0.42;
    group.add(wing);
    wings.push(wing);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.012, 0.03), hull);
    strut.position.x = side * 0.24;
    group.add(strut);
  }

  const navRed = new THREE.Mesh(
    new THREE.SphereGeometry(0.018, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xff4a3a }),
  );
  navRed.position.set(-0.66, 0, 0);
  group.add(navRed);
  const navGreen = new THREE.Mesh(
    new THREE.SphereGeometry(0.018, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0x3aff7a }),
  );
  navGreen.position.set(0.66, 0, 0);
  group.add(navGreen);

  // Upgrade dressing, hidden until the matching tier is bought: hull armor
  // plates around the bus, and a scanner collar behind the dish.
  const armorMaterial = new THREE.MeshStandardMaterial({
    color: 0x707c94,
    metalness: 0.9,
    roughness: 0.3,
  });
  const armorPlates: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.3), armorMaterial);
    plate.position.set(Math.cos(angle) * 0.18, Math.sin(angle) * 0.18, 0);
    plate.rotation.z = angle + Math.PI / 2;
    plate.visible = false;
    group.add(plate);
    armorPlates.push(plate);
  }
  const scannerCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.15, 0.018, 8, 20),
    new THREE.MeshBasicMaterial({ color: 0x8fffe0, transparent: true, opacity: 0.7 }),
  );
  scannerCollar.position.z = 0.16;
  scannerCollar.visible = false;
  group.add(scannerCollar);

  const thrusterGlow = glowSprite(glowMap, 0x9fd0ff, 0.0, 0.9);
  thrusterGlow.position.z = -0.26;
  group.add(thrusterGlow);
  const thrusterLight = new THREE.PointLight(0x9fd0ff, 0, 4, 1.8);
  thrusterLight.position.z = -0.3;
  group.add(thrusterLight);

  // Exhaust plume: an additive cone trailing the engine bell, stretched and
  // flickered with the burn.
  const plumeMaterial = new THREE.MeshBasicMaterial({
    color: 0x86c4ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const plume = new THREE.Mesh(new THREE.ConeGeometry(0.085, 1, 14, 1, true), plumeMaterial);
  plume.rotation.x = Math.PI / 2; // apex toward the engine bell, exhaust down -z
  plume.position.z = -0.72;
  group.add(plume);

  // Retro-brake flash: a ring facing forward that pulses while braking.
  const retroMaterial = new THREE.MeshBasicMaterial({
    color: 0xffc98a,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const retro = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.2, 24), retroMaterial);
  retro.position.z = 0.3;
  group.add(retro);

  // Particle wake: a world-space Points cloud fed from the engine bell while
  // burning; each particle drifts opposite the burn and fades out.
  const exhaustPositions = new Float32Array(EXHAUST_CAPACITY * 3);
  const exhaustColors = new Float32Array(EXHAUST_CAPACITY * 3);
  const exhaustVelocity = new Float32Array(EXHAUST_CAPACITY * 3);
  const exhaustLife = new Float32Array(EXHAUST_CAPACITY);
  const exhaustMaxLife = new Float32Array(EXHAUST_CAPACITY);
  exhaustPositions.fill(1e6);
  const exhaustGeometry = new THREE.BufferGeometry();
  exhaustGeometry.setAttribute("position", new THREE.BufferAttribute(exhaustPositions, 3));
  exhaustGeometry.setAttribute("color", new THREE.BufferAttribute(exhaustColors, 3));
  const exhaust = new THREE.Points(
    exhaustGeometry,
    new THREE.PointsMaterial({
      map: glowMap,
      size: 0.16,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    }),
  );
  exhaust.frustumCulled = false;
  let exhaustCursor = 0;
  let spawnBudget = 0;

  const streak = new FadingStreak(340, 0x8fd8ff, 0.5);
  streak.object.visible = true;

  const desired = new THREE.Quaternion();
  const lookHelper = new THREE.Object3D();
  const aim = new THREE.Vector3();
  const bellWorld = new THREE.Vector3();
  const exhaustDir = new THREE.Vector3();
  let glowLevel = 0;
  let streakAccumulator = 0;
  let plumeScale = 1;
  let retroLevel = 0;

  return {
    object: group,
    streak,
    exhaust,
    update(dt, position, velocity, thrustDir, thrusting, braking = false) {
      group.position.copy(position);

      // Face the burn when thrusting, otherwise the direction of travel.
      aim.copy(thrusting && thrustDir.lengthSq() > 1e-6 ? thrustDir : velocity);
      if (aim.lengthSq() > 1e-8) {
        lookHelper.position.copy(position);
        lookHelper.lookAt(aim.add(position));
        desired.copy(lookHelper.quaternion);
        group.quaternion.slerp(desired, Math.min(1, dt * 2.4));
      }

      // Thruster response with a soft attack/decay.
      const target = thrusting ? 1 : 0;
      glowLevel += (target - glowLevel) * Math.min(1, dt * 6);
      const flicker = 0.85 + 0.15 * Math.sin(performance.now() * 0.02);
      thrusterGlow.scale.setScalar(glowLevel * 0.55 * flicker * plumeScale);
      (thrusterGlow.material as THREE.SpriteMaterial).opacity = glowLevel * 0.85;
      thrusterLight.intensity = glowLevel * 2.2 * flicker * plumeScale;

      // Exhaust plume stretches and shivers with the burn.
      plume.visible = glowLevel > 0.02;
      // The cone's length axis is its local y (rotated onto the group's -z).
      plume.scale.set(
        (0.7 + 0.3 * flicker) * plumeScale,
        Math.max(glowLevel * (1.1 + 0.35 * Math.sin(performance.now() * 0.031)) * plumeScale, 0.01),
        (0.7 + 0.3 * flicker) * plumeScale,
      );
      plumeMaterial.opacity = glowLevel * 0.5 * flicker;

      // Retro ring answers the brake, pulsing against the direction of travel.
      retroLevel += ((braking ? 1 : 0) - retroLevel) * Math.min(1, dt * 7);
      retro.visible = retroLevel > 0.02;
      retroMaterial.opacity = retroLevel * (0.4 + 0.25 * Math.sin(performance.now() * 0.04));
      retro.scale.setScalar(1 + retroLevel * 0.6);

      // Particle wake: spawn from the engine bell against the burn, age the
      // live particles, and let the vertex color carry the fade.
      if (thrusting && thrustDir.lengthSq() > 1e-6) {
        spawnBudget += dt * EXHAUST_RATE;
        bellWorld.set(0, 0, -0.34).applyQuaternion(group.quaternion).add(position);
        exhaustDir.copy(thrustDir).multiplyScalar(-1);
        while (spawnBudget >= 1) {
          spawnBudget -= 1;
          const i = exhaustCursor;
          exhaustCursor = (exhaustCursor + 1) % EXHAUST_CAPACITY;
          exhaustPositions[i * 3] = bellWorld.x + (Math.random() - 0.5) * 0.06;
          exhaustPositions[i * 3 + 1] = bellWorld.y + (Math.random() - 0.5) * 0.06;
          exhaustPositions[i * 3 + 2] = bellWorld.z + (Math.random() - 0.5) * 0.06;
          const speed = (2.0 + Math.random() * 1.4) * plumeScale;
          exhaustVelocity[i * 3] = exhaustDir.x * speed + (Math.random() - 0.5) * 0.6;
          exhaustVelocity[i * 3 + 1] = exhaustDir.y * speed + (Math.random() - 0.5) * 0.6;
          exhaustVelocity[i * 3 + 2] = exhaustDir.z * speed + (Math.random() - 0.5) * 0.6;
          exhaustMaxLife[i] = 0.35 + Math.random() * 0.35;
          exhaustLife[i] = exhaustMaxLife[i];
        }
      } else {
        spawnBudget = 0;
      }
      for (let i = 0; i < EXHAUST_CAPACITY; i += 1) {
        if (exhaustLife[i] <= 0) continue;
        exhaustLife[i] -= dt;
        if (exhaustLife[i] <= 0) {
          exhaustPositions[i * 3] = 1e6;
          exhaustColors[i * 3] = 0;
          exhaustColors[i * 3 + 1] = 0;
          exhaustColors[i * 3 + 2] = 0;
          continue;
        }
        exhaustPositions[i * 3] += exhaustVelocity[i * 3] * dt;
        exhaustPositions[i * 3 + 1] += exhaustVelocity[i * 3 + 1] * dt;
        exhaustPositions[i * 3 + 2] += exhaustVelocity[i * 3 + 2] * dt;
        const fade = (exhaustLife[i] / exhaustMaxLife[i]) ** 1.5;
        exhaustColors[i * 3] = EXHAUST_COLOR.r * fade;
        exhaustColors[i * 3 + 1] = EXHAUST_COLOR.g * fade;
        exhaustColors[i * 3 + 2] = EXHAUST_COLOR.b * fade;
      }
      exhaustGeometry.attributes.position.needsUpdate = true;
      exhaustGeometry.attributes.color.needsUpdate = true;

      streakAccumulator += dt;
      if (streakAccumulator > 0.035) {
        streakAccumulator = 0;
        streak.push(position);
      }
    },
    applyLoadout(tiers) {
      plumeScale = 1 + 0.18 * tiers.thrusters;
      for (const wing of wings) wing.scale.x = 1 + 0.3 * tiers.tank;
      for (let i = 0; i < armorPlates.length; i += 1) {
        armorPlates[i].visible = tiers.hull > i;
      }
      dish.scale.setScalar(1 + 0.18 * tiers.scanner);
      scannerCollar.visible = tiers.scanner > 0;
      (scannerCollar.material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.2 * tiers.scanner;
    },
    resetStreak() {
      streak.clear();
    },
  };
}
