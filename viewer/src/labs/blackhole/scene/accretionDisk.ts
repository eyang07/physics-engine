import * as THREE from "three";
import { glowSprite, glowTexture } from "./primitives";

/**
 * Shader accretion disk in the equatorial (xz) plane:
 * - Keplerian differential rotation (pattern angular speed ∝ r^-3/2),
 * - azimuthally-stretched fbm noise for turbulent bands,
 * - blackbody-style temperature ramp (white-hot rim → deep ember edge),
 * - Doppler-beaming brightness asymmetry toward the approaching side,
 * - additive blending so bloom lifts the hot inner rim into a glare.
 */

const DISK_VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const DISK_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uInner;
  uniform float uOuter;
  uniform float uBeta;
  uniform float uTwist;
  uniform vec3 uCameraPos;
  varying vec3 vWorldPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 4; i++) {
      value += amplitude * noise(p);
      p *= 2.1;
      amplitude *= 0.5;
    }
    return value;
  }

  void main() {
    float r = length(vWorldPos.xz);
    float theta = atan(vWorldPos.z, vWorldPos.x);

    float radial = clamp((r - uInner) / (uOuter - uInner), 0.0, 1.0);

    // Keplerian pattern speed: inner material laps the outer disk.
    float omega = 3.2 * pow(r, -1.5);
    float swirl = theta - omega * uTime;
    // Frame-drag twist (SPIN mode): shear the pattern into a trailing spiral
    // that tightens toward the inner edge.
    swirl += uTwist * 5.0 * pow(uInner / max(r, uInner), 1.5);

    // Turbulence stretched along the orbital direction -> streaky bands.
    vec2 sample1 = vec2(swirl * 2.2, r * 1.05);
    vec2 sample2 = vec2(swirl * 5.5, r * 2.3);
    float bands = fbm(sample1) * 0.72 + fbm(sample2) * 0.28;
    bands = pow(smoothstep(0.18, 0.9, bands), 1.4);

    // Faint concentric density ripples for lane structure.
    float lanes = 0.88 + 0.12 * sin(r * 5.1 + fbm(vec2(r * 1.4, swirl)) * 4.0);

    // Emissivity: hot rim at the inner edge, decaying outward.
    float rim = smoothstep(0.0, 0.045, radial) * (1.0 - radial);
    float emissivity = pow(1.0 - radial, 2.3) * 1.45 + rim * 0.85;

    // Temperature ramp: white-gold rim -> orange -> deep ember.
    vec3 hot = vec3(1.35, 1.18, 0.95);
    vec3 mid = vec3(1.25, 0.62, 0.22);
    vec3 cool = vec3(0.48, 0.12, 0.045);
    vec3 color = mix(hot, mid, smoothstep(0.02, 0.38, radial));
    color = mix(color, cool, smoothstep(0.34, 1.0, radial));

    // Doppler beaming toward the approaching (prograde) limb.
    vec3 orbitDir = normalize(vec3(-vWorldPos.z, 0.0, vWorldPos.x));
    vec3 viewDir = normalize(uCameraPos - vWorldPos);
    float beta = uBeta * inversesqrt(max(r * 0.5, 1.0));
    float doppler = pow(max(1.0 + beta * dot(orbitDir, viewDir), 0.35), 3.0);
    // Mild blueshift tint on the approaching side.
    color = mix(color, color * vec3(0.9, 0.98, 1.22), clamp((doppler - 1.0) * 0.8, 0.0, 0.55));

    float edgeFade = smoothstep(0.0, 0.03, radial) * (1.0 - smoothstep(0.62, 1.0, radial));
    float intensity = emissivity * (0.32 + 0.68 * bands) * lanes * doppler * edgeFade;

    gl_FragColor = vec4(color * intensity, clamp(intensity, 0.0, 1.0));
  }
`;

export interface AccretionDisk {
  object: THREE.Group;
  update(time: number, cameraPosition: THREE.Vector3): void;
}

export interface DiskConfig {
  /** Inner edge — the ISCO of the active regime (prograde ISCO in SPIN mode). */
  innerRadius: number;
  outerRadius: number;
  /** Doppler-beaming strength; boost it with spin. */
  beta?: number;
  /** Frame-drag spiral shear, 0 for Schwarzschild. */
  twist?: number;
}

export function createAccretionDisk(
  config: DiskConfig,
  texture: THREE.Texture = glowTexture(),
): AccretionDisk {
  const group = new THREE.Group();
  const inner = config.innerRadius;
  const outer = config.outerRadius;

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uInner: { value: inner },
      uOuter: { value: outer },
      uBeta: { value: config.beta ?? 0.34 },
      uTwist: { value: config.twist ?? 0 },
      uCameraPos: { value: new THREE.Vector3() },
    },
    vertexShader: DISK_VERTEX,
    fragmentShader: DISK_FRAGMENT,
    side: THREE.DoubleSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const disk = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 220, 48), material);
  disk.rotation.x = -Math.PI / 2;
  disk.renderOrder = 3;
  group.add(disk);

  // Whisper-thin secondary sheet, slightly tilted, for vertical depth.
  const haze = new THREE.Mesh(new THREE.RingGeometry(inner * 1.12, outer * 0.8, 160, 24), material);
  haze.rotation.x = -Math.PI / 2 + 0.045;
  haze.renderOrder = 3;
  group.add(haze);

  // Hot ambient glow hugging the inner rim.
  const rimGlow = glowSprite(texture, 0xffb060, inner * 4.0, 0.12);
  rimGlow.renderOrder = 0;
  group.add(rimGlow);

  return {
    object: group,
    update(time: number, cameraPosition: THREE.Vector3) {
      material.uniforms.uTime.value = time;
      material.uniforms.uCameraPos.value.copy(cameraPosition);
    },
  };
}
