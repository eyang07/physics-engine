import * as THREE from "three";

/**
 * Deep-space backdrop: a procedural nebula skysphere (domain-warped fbm with
 * a galactic dust band) plus ~22k twinkling point stars on a spherical shell.
 * Both live at extreme distance so parallax reads as "infinitely far".
 */

const BAKE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const NEBULA_FRAGMENT = /* glsl */ `
  varying vec2 vUv;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z);
  }

  float fbm(vec3 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
      value += amplitude * noise(p);
      p *= 2.03;
      amplitude *= 0.5;
    }
    return value;
  }

  void main() {
    // Equirectangular uv -> direction on the sky sphere.
    float theta = vUv.x * 6.28318530718;
    float phi = (1.0 - vUv.y) * 3.14159265359;
    vec3 dir = vec3(sin(phi) * cos(theta), cos(phi), sin(phi) * sin(theta));

    // Domain-warped nebula body.
    vec3 q = vec3(
      fbm(dir * 2.6 + vec3(1.7, 9.2, 4.4)),
      fbm(dir * 2.6 + vec3(8.3, 2.8, 6.1)),
      fbm(dir * 2.6 + vec3(3.9, 5.7, 1.2)));
    float n = fbm(dir * 2.1 + 1.9 * q);
    float wisps = smoothstep(0.42, 0.78, n);

    // Tilted galactic band with dark dust lanes carved by a second fbm.
    vec3 bandNormal = normalize(vec3(0.22, 1.0, -0.14));
    float band = pow(1.0 - abs(dot(dir, bandNormal)), 3.0);
    float dust = fbm(dir * 5.0 + vec3(11.0, 3.0, 7.0));
    band *= smoothstep(0.25, 0.65, dust);

    vec3 deep = vec3(0.012, 0.018, 0.045);
    vec3 indigo = vec3(0.10, 0.08, 0.24);
    vec3 teal = vec3(0.05, 0.16, 0.22);
    vec3 ember = vec3(0.22, 0.12, 0.10);

    vec3 color = deep;
    color += indigo * wisps * 0.26;
    color += teal * smoothstep(0.5, 0.85, fbm(dir * 3.4 + 4.0 * q)) * 0.16;
    color += (ember * 0.45 + indigo * 0.35) * band;

    // Keep the void black: the hole must read against darkness.
    gl_FragColor = vec4(color * 0.42, 1.0);
  }
`;

/**
 * The nebula fbm is expensive per-pixel, so it is baked once at startup into
 * an equirect texture and mapped onto the skysphere — the backdrop then costs
 * a single texture fetch per pixel per frame.
 */
export function createNebulaSky(renderer: THREE.WebGLRenderer, radius = 1200): THREE.Mesh {
  const target = new THREE.WebGLRenderTarget(2048, 1024, {
    depthBuffer: false,
    stencilBuffer: false,
  });
  const bakeMaterial = new THREE.ShaderMaterial({
    vertexShader: BAKE_VERTEX,
    fragmentShader: NEBULA_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bakeMaterial);
  const bakeScene = new THREE.Scene();
  bakeScene.add(quad);
  const bakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  renderer.setRenderTarget(target);
  renderer.render(bakeScene, bakeCamera);
  renderer.setRenderTarget(null);
  quad.geometry.dispose();
  bakeMaterial.dispose();

  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 48, 32),
    new THREE.MeshBasicMaterial({
      map: target.texture,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

const STAR_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  varying vec3 vColor;
  varying float vPhase;
  void main() {
    vColor = color;
    vPhase = aPhase;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (900.0 / -mvPosition.z);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec3 vColor;
  varying float vPhase;
  void main() {
    vec2 offset = gl_PointCoord - vec2(0.5);
    float d = length(offset);
    float core = smoothstep(0.5, 0.06, d);
    float twinkle = 0.78 + 0.22 * sin(uTime * (0.6 + vPhase * 2.4) + vPhase * 41.0);
    gl_FragColor = vec4(vColor * core * twinkle, core);
  }
`;

export interface Starfield {
  object: THREE.Points;
  update(time: number): void;
}

export function createStarfield(count = 22000, innerRadius = 380, outerRadius = 950): Starfield {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const color = new THREE.Color();
  const bandNormal = new THREE.Vector3(0.22, 1.0, -0.14).normalize();
  const dir = new THREE.Vector3();

  let placed = 0;
  while (placed < count) {
    dir.set(
      Math.random() * 2 - 1,
      Math.random() * 2 - 1,
      Math.random() * 2 - 1,
    );
    if (dir.lengthSq() > 1 || dir.lengthSq() < 1e-4) continue;
    dir.normalize();
    // Densify toward the galactic band so the sky has structure.
    const bandCloseness = 1 - Math.abs(dir.dot(bandNormal));
    if (Math.random() > 0.35 + 0.65 * bandCloseness ** 2.4) continue;

    const radius = innerRadius + (outerRadius - innerRadius) * Math.random();
    positions[placed * 3] = dir.x * radius;
    positions[placed * 3 + 1] = dir.y * radius;
    positions[placed * 3 + 2] = dir.z * radius;

    // Rough stellar temperature mix: mostly white/blue-white, some warm.
    const roll = Math.random();
    if (roll < 0.55) color.setHSL(0.62, 0.25 + Math.random() * 0.3, 0.75 + Math.random() * 0.2);
    else if (roll < 0.85) color.setHSL(0.12, 0.1 + Math.random() * 0.2, 0.8 + Math.random() * 0.15);
    else color.setHSL(0.05, 0.55 + Math.random() * 0.3, 0.68 + Math.random() * 0.15);
    const brightness = 0.35 + Math.random() ** 2.2 * 0.65;
    colors[placed * 3] = color.r * brightness;
    colors[placed * 3 + 1] = color.g * brightness;
    colors[placed * 3 + 2] = color.b * brightness;

    sizes[placed] = 0.6 + Math.random() ** 2.6 * 2.6;
    phases[placed] = Math.random();
    placed += 1;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: STAR_VERTEX,
    fragmentShader: STAR_FRAGMENT,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = -9;
  return {
    object: points,
    update(time: number) {
      material.uniforms.uTime.value = time;
    },
  };
}
