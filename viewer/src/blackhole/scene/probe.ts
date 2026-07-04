import * as THREE from "three";
import { FadingStreak, glowSprite } from "./primitives";

/**
 * The player's probe: a small procedural spacecraft (hex bus, dish, solar
 * wings, nav lights) with a thruster glow that answers the input vector and
 * an additive motion streak. Orientation eases toward the thrust direction
 * when burning, otherwise toward the velocity — floaty, never snappy.
 */

export interface Probe {
  object: THREE.Group;
  streak: FadingStreak;
  update(
    dt: number,
    position: THREE.Vector3,
    velocity: THREE.Vector3,
    thrustDir: THREE.Vector3,
    thrusting: boolean,
  ): void;
  resetStreak(): void;
}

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

  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.015, 0.2), panel);
    wing.position.x = side * 0.42;
    group.add(wing);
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

  const thrusterGlow = glowSprite(glowMap, 0x9fd0ff, 0.0, 0.9);
  thrusterGlow.position.z = -0.26;
  group.add(thrusterGlow);
  const thrusterLight = new THREE.PointLight(0x9fd0ff, 0, 4, 1.8);
  thrusterLight.position.z = -0.3;
  group.add(thrusterLight);

  const streak = new FadingStreak(340, 0x8fd8ff, 0.5);
  streak.object.visible = true;

  const desired = new THREE.Quaternion();
  const lookHelper = new THREE.Object3D();
  const aim = new THREE.Vector3();
  let glowLevel = 0;
  let streakAccumulator = 0;

  return {
    object: group,
    streak,
    update(dt, position, velocity, thrustDir, thrusting) {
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
      thrusterGlow.scale.setScalar(glowLevel * 0.55 * flicker);
      (thrusterGlow.material as THREE.SpriteMaterial).opacity = glowLevel * 0.85;
      thrusterLight.intensity = glowLevel * 2.2 * flicker;

      streakAccumulator += dt;
      if (streakAccumulator > 0.035) {
        streakAccumulator = 0;
        streak.push(position);
      }
    },
    resetStreak() {
      streak.clear();
    },
  };
}
