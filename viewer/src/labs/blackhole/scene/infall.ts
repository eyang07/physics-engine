import * as THREE from "three";

/**
 * Matter infall: particle streams peeling off the accretion disk's inner
 * edge and spiraling down to the horizon, brightening and blue-whitening as
 * they fall. Each particle cycles a normalized fall parameter and respawns
 * at the disk edge with a fresh azimuth, so a handful of streams reads as a
 * continuous plunging flow. Pure cinematography — the spiral is an eased
 * curve, not a plunge geodesic.
 */

const PARTICLE_COUNT = 700;
const STREAM_COUNT = 5;
const WRAP_TURNS = 2.4; // azimuth wound during the plunge

export interface Infall {
  object: THREE.Points;
  update(dt: number): void;
}

export function createInfall(
  horizonRadius: number,
  diskInnerRadius: number,
  glowMap: THREE.Texture,
): Infall {
  const positions = new Float32Array(PARTICLE_COUNT * 3);
  const colors = new Float32Array(PARTICLE_COUNT * 3);
  // Per-particle state: fall parameter p (0 at disk edge → 1 at horizon),
  // base azimuth, cycle speed, and vertical jitter.
  const param = new Float32Array(PARTICLE_COUNT);
  const azimuth = new Float32Array(PARTICLE_COUNT);
  const speed = new Float32Array(PARTICLE_COUNT);
  const wobble = new Float32Array(PARTICLE_COUNT);

  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const stream = i % STREAM_COUNT;
    param[i] = Math.random();
    azimuth[i] =
      (stream / STREAM_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
    speed[i] = 0.05 + Math.random() * 0.05;
    wobble[i] = (Math.random() - 0.5) * 0.16;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const material = new THREE.PointsMaterial({
    size: 0.16,
    map: glowMap,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geometry, material);
  points.renderOrder = 3;
  points.frustumCulled = false;

  const warm = new THREE.Color(1.0, 0.62, 0.28);
  const hot = new THREE.Color(0.85, 0.95, 1.3);
  const color = new THREE.Color();

  function place(i: number): void {
    const p = param[i];
    // Ease the radial plunge: slow peel-off, accelerating dive.
    const fall = p * p;
    const r = THREE.MathUtils.lerp(diskInnerRadius * 1.02, horizonRadius * 1.02, fall);
    const angle = azimuth[i] - WRAP_TURNS * Math.PI * 2 * fall;
    positions[i * 3] = Math.cos(angle) * r;
    positions[i * 3 + 1] = wobble[i] * (1 - fall);
    positions[i * 3 + 2] = Math.sin(angle) * r;
    // Heat up on the way down; fade sharply right at the horizon.
    const glow = (0.25 + 0.75 * fall) * (1 - THREE.MathUtils.smoothstep(fall, 0.93, 1.0));
    color.lerpColors(warm, hot, fall * fall);
    colors[i * 3] = color.r * glow;
    colors[i * 3 + 1] = color.g * glow;
    colors[i * 3 + 2] = color.b * glow;
  }

  for (let i = 0; i < PARTICLE_COUNT; i += 1) place(i);
  geometry.attributes.position.needsUpdate = true;
  geometry.attributes.color.needsUpdate = true;

  return {
    object: points,
    update(dt: number) {
      for (let i = 0; i < PARTICLE_COUNT; i += 1) {
        param[i] += speed[i] * dt;
        if (param[i] >= 1) {
          param[i] -= 1;
          azimuth[i] += (Math.random() - 0.5) * 0.4;
        }
        place(i);
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    },
  };
}
