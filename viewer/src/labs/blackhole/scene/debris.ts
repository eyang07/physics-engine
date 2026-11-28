import * as THREE from "three";

/**
 * Hull-breach debris burst: a pooled one-shot of glowing shards and sparks
 * thrown from the probe's last position, inheriting its velocity and falling
 * ballistically toward the hole while they cool and fade. Cinematic game-over
 * dressing; the shard paths are simple pseudo-potential ballistics, no claim.
 */

const SHARD_COUNT = 46;
const LIFE = 3.2;

export interface DebrisBurst {
  object: THREE.Points;
  trigger(position: THREE.Vector3, velocity: THREE.Vector3): void;
  update(dt: number): void;
}

export function createDebris(
  glowMap: THREE.Texture,
  gravity: (position: THREE.Vector3, out: THREE.Vector3) => void,
): DebrisBurst {
  const positions = new Float32Array(SHARD_COUNT * 3);
  const colors = new Float32Array(SHARD_COUNT * 3);
  const velocities = new Float32Array(SHARD_COUNT * 3);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setDrawRange(0, 0);

  const material = new THREE.PointsMaterial({
    size: 0.12,
    map: glowMap,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.visible = false;

  let age = -1; // negative → inactive
  const hot = new THREE.Color(1.2, 0.85, 0.55);
  const cold = new THREE.Color(0.35, 0.4, 0.55);
  const color = new THREE.Color();
  const shardPos = new THREE.Vector3();
  const accel = new THREE.Vector3();

  return {
    object: points,
    trigger(position: THREE.Vector3, velocity: THREE.Vector3) {
      age = 0;
      for (let i = 0; i < SHARD_COUNT; i += 1) {
        positions[i * 3] = position.x;
        positions[i * 3 + 1] = position.y;
        positions[i * 3 + 2] = position.z;
        // Isotropic burst on top of the probe's final velocity.
        const theta = Math.random() * Math.PI * 2;
        const z = Math.random() * 2 - 1;
        const s = Math.sqrt(1 - z * z);
        const kick = 0.25 + Math.random() * 0.85;
        velocities[i * 3] = velocity.x + Math.cos(theta) * s * kick;
        velocities[i * 3 + 1] = velocity.y + z * kick * 0.6;
        velocities[i * 3 + 2] = velocity.z + Math.sin(theta) * s * kick;
      }
      geometry.setDrawRange(0, SHARD_COUNT);
      points.visible = true;
    },
    update(dt: number) {
      if (age < 0) return;
      age += dt;
      if (age >= LIFE) {
        age = -1;
        points.visible = false;
        geometry.setDrawRange(0, 0);
        return;
      }
      const t = age / LIFE;
      color.lerpColors(hot, cold, Math.min(1, t * 1.6));
      const fade = (1 - t) * (1 - t);
      for (let i = 0; i < SHARD_COUNT; i += 1) {
        shardPos.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
        gravity(shardPos, accel);
        velocities[i * 3] += accel.x * dt * 8;
        velocities[i * 3 + 1] += accel.y * dt * 8;
        velocities[i * 3 + 2] += accel.z * dt * 8;
        positions[i * 3] += velocities[i * 3] * dt * 8;
        positions[i * 3 + 1] += velocities[i * 3 + 1] * dt * 8;
        positions[i * 3 + 2] += velocities[i * 3 + 2] * dt * 8;
        const flicker = 0.7 + 0.3 * Math.sin(age * 22 + i * 2.4);
        colors[i * 3] = color.r * fade * flicker;
        colors[i * 3 + 1] = color.g * fade * flicker;
        colors[i * 3 + 2] = color.b * fade * flicker;
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    },
  };
}
