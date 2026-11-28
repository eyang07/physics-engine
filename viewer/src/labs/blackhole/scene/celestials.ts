import * as THREE from "three";
import { glowSprite } from "./primitives";

/**
 * Hero celestial bodies that turn the empty mid-field into a landscape:
 * a blue giant, a deep-red dwarf, a rogue ice wanderer, and a pulsar whose
 * two additive lighthouse beams sweep the dark. All of it is set dressing —
 * fixed landmarks with no orbital-physics claim (the honest orbits in this
 * scene are the backend geodesics).
 */

export interface CelestialBody {
  id: string;
  name: string;
  position: THREE.Vector3;
}

export interface Celestials {
  object: THREE.Group;
  bodies: CelestialBody[];
  update(dt: number): void;
}

const BEAM_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    // v runs along the beam: bright at the star, dissolving at the tip.
    float along = pow(1.0 - vUv.y, 2.2);
    gl_FragColor = vec4(uColor * along, along * 0.55);
  }
`;

function star(
  glowMap: THREE.Texture,
  color: THREE.ColorRepresentation,
  coreColor: THREE.ColorRepresentation,
  radius: number,
  glowScale: number,
): THREE.Group {
  const group = new THREE.Group();
  group.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(radius, 28, 20),
      new THREE.MeshBasicMaterial({ color: coreColor }),
    ),
  );
  group.add(glowSprite(glowMap, color, glowScale, 0.8));
  group.add(glowSprite(glowMap, color, glowScale * 2.6, 0.22));
  return group;
}

function pulsar(glowMap: THREE.Texture): { object: THREE.Group; spin: THREE.Group } {
  const group = new THREE.Group();
  group.add(star(glowMap, 0x9fc4ff, 0xf2f7ff, 0.5, 6));

  // Beam pair, tilted off the spin axis for the lighthouse wobble.
  const spin = new THREE.Group();
  const beamMaterial = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0x86b4ff) } },
    vertexShader: BEAM_VERTEX,
    fragmentShader: BEAM_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beamGeometry = new THREE.CylinderGeometry(2.2, 0.14, 64, 20, 1, true);
  for (const side of [1, -1]) {
    const beam = new THREE.Mesh(beamGeometry, beamMaterial);
    beam.position.y = side * 32;
    beam.rotation.z = side === -1 ? Math.PI : 0;
    spin.add(beam);
  }
  spin.rotation.z = 0.42;
  group.add(spin);
  return { object: group, spin };
}

export function createCelestials(glowMap: THREE.Texture): Celestials {
  const group = new THREE.Group();
  const bodies: CelestialBody[] = [];

  function place(id: string, name: string, object: THREE.Group, position: THREE.Vector3) {
    object.position.copy(position);
    group.add(object);
    bodies.push({ id, name, position });
  }

  place(
    "blue-giant",
    "AZURE GIANT",
    star(glowMap, 0x9db8ff, 0xeef3ff, 2.6, 26),
    new THREE.Vector3(-88, 10, 38),
  );
  place(
    "red-dwarf",
    "EMBER DWARF",
    star(glowMap, 0xff7a4d, 0xffc9a3, 1.1, 12),
    new THREE.Vector3(42, -7, 92),
  );

  // Rogue ice wanderer: the only lit (non-emissive) body — a cold planet
  // catching the disk's warm light on one limb.
  const wanderer = new THREE.Group();
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(1.7, 40, 28),
    new THREE.MeshStandardMaterial({
      color: 0x93b4c4,
      roughness: 0.55,
      metalness: 0.08,
      emissive: 0x0a1420,
      emissiveIntensity: 0.5,
    }),
  );
  wanderer.add(planet);
  wanderer.add(glowSprite(glowMap, 0x9fd4e8, 5.2, 0.14));
  place("ice-wanderer", "ROGUE WANDERER", wanderer, new THREE.Vector3(-33, -5, -32));

  const psr = pulsar(glowMap);
  place("pulsar", "BEACON PSR-1", psr.object, new THREE.Vector3(64, 16, -82));

  return {
    object: group,
    bodies,
    update(dt: number) {
      psr.spin.rotation.y += dt * 1.35;
      // Slow tumble sells the planet as a body, not a prop.
      wanderer.rotation.y += dt * 0.05;
    },
  };
}

/**
 * A sparse shell of bright near-field stars (inside the far skybox shell) so
 * flying outward has parallax depth. One extra Points draw call.
 */
export function createNearStars(
  count = 64,
  innerRadius = 150,
  outerRadius = 330,
): { object: THREE.Points; update(time: number): void } {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const color = new THREE.Color();
  const dir = new THREE.Vector3();
  for (let i = 0; i < count; i += 1) {
    do {
      dir.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
    } while (dir.lengthSq() > 1 || dir.lengthSq() < 1e-4);
    dir.normalize().multiplyScalar(innerRadius + (outerRadius - innerRadius) * Math.random());
    positions.set([dir.x, dir.y, dir.z], i * 3);
    const roll = Math.random();
    if (roll < 0.5) color.setHSL(0.6, 0.3, 0.82);
    else if (roll < 0.85) color.setHSL(0.11, 0.18, 0.85);
    else color.setHSL(0.04, 0.6, 0.72);
    const brightness = 0.5 + Math.random() * 0.5;
    colors.set([color.r * brightness, color.g * brightness, color.b * brightness], i * 3);
    sizes[i] = 2.4 + Math.random() * 3.4;
    phases[i] = Math.random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

  // Same point shader as the far starfield (kept in sky.ts).
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aPhase;
      varying vec3 vColor;
      varying float vPhase;
      void main() {
        vColor = color;
        vPhase = aPhase;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * (900.0 / -mvPosition.z), 0.0, 26.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vColor;
      varying float vPhase;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        float core = smoothstep(0.5, 0.05, d);
        float twinkle = 0.8 + 0.2 * sin(uTime * (0.5 + vPhase * 2.0) + vPhase * 37.0);
        gl_FragColor = vec4(vColor * core * twinkle, core);
      }
    `,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return {
    object: points,
    update(time: number) {
      material.uniforms.uTime.value = time;
    },
  };
}
