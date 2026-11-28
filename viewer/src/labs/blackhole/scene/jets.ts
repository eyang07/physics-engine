import * as THREE from "three";
import { glowSprite } from "./primitives";

/**
 * Relativistic polar jets — a SPIN-mode set piece (spin-powered launching à
 * la Blandford–Znajek is the visual excuse, but this is pure cinematography,
 * no physics claim): two additive shader cones along ±y with streaming
 * plasma pulses racing outward, a bright collimated core inside a fainter
 * sheath, helical striations twisted in the prograde sense, and hot base
 * glows where the jet roots into the hole's magnetosphere.
 */

const JET_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vLocalPos;
  void main() {
    vUv = uv;
    vLocalPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const JET_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uSense;    // +1 up-jet, -1 down-jet (helix handedness flips)
  uniform float uCore;     // 1 = tight core cone, 0 = wide sheath cone
  varying vec2 vUv;
  varying vec3 vLocalPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  void main() {
    // ConeGeometry uv.y runs 0 at the base to 1 at the apex; the cones are
    // placed base-at-the-hole, so h = 0 is the launch point.
    float h = vUv.y;
    float angle = atan(vLocalPos.z, vLocalPos.x);

    // Plasma pulses streaming outward, faster in the core.
    float speed = mix(1.6, 3.4, uCore);
    float pulses = 0.55 + 0.45 * sin(h * 26.0 - uTime * speed * 6.0
                                     + hash(vec2(floor(angle * 3.0), 0.0)) * 6.28);
    // Helical striation, handedness set by the jet's sense.
    float helix = 0.75 + 0.25 * sin(angle * 4.0 + uSense * (uTime * 2.2 + h * 9.0));

    // Brightness: hot at the launch point, fading along the jet, with a
    // soft tip so the cone never ends on a hard edge.
    float falloff = pow(1.0 - h, 1.9);
    float tipFade = smoothstep(1.0, 0.82, h);
    float baseFlare = smoothstep(0.16, 0.0, h) * 0.8;

    vec3 coreColor = vec3(0.72, 0.86, 1.35);
    vec3 sheathColor = vec3(0.42, 0.5, 1.05);
    vec3 color = mix(sheathColor, coreColor, uCore);

    float intensity = (falloff * pulses * helix + baseFlare) * tipFade
                    * mix(0.16, 0.5, uCore);
    gl_FragColor = vec4(color * intensity, clamp(intensity, 0.0, 1.0));
  }
`;

export interface Jets {
  object: THREE.Group;
  update(time: number): void;
}

export function createJets(horizonRadius: number, glowMap: THREE.Texture): Jets {
  const group = new THREE.Group();
  const materials: THREE.ShaderMaterial[] = [];
  const length = horizonRadius * 30;

  function jetMaterial(sense: number, core: number): THREE.ShaderMaterial {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSense: { value: sense },
        uCore: { value: core },
      },
      vertexShader: JET_VERTEX,
      fragmentShader: JET_FRAGMENT,
      side: THREE.DoubleSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    materials.push(material);
    return material;
  }

  for (const sense of [1, -1]) {
    // Tight luminous core inside a wider, fainter sheath.
    const core = new THREE.Mesh(
      new THREE.ConeGeometry(horizonRadius * 0.5, length, 40, 24, true),
      jetMaterial(sense, 1),
    );
    const sheath = new THREE.Mesh(
      new THREE.ConeGeometry(horizonRadius * 1.15, length * 0.82, 40, 24, true),
      jetMaterial(sense, 0),
    );
    for (const cone of [core, sheath]) {
      // Cone apex points +y by default with base below; place the base at
      // the hole and the tip pointing away along the jet axis.
      cone.rotation.x = sense > 0 ? 0 : Math.PI;
      cone.position.y = sense * (cone === core ? length : length * 0.82) * 0.5;
      cone.renderOrder = 2;
      group.add(cone);
    }
    const baseGlow = glowSprite(glowMap, 0x9fc4ff, horizonRadius * 3.2, 0.3);
    baseGlow.position.y = sense * horizonRadius * 1.4;
    group.add(baseGlow);
  }

  return {
    object: group,
    update(time: number) {
      for (const material of materials) material.uniforms.uTime.value = time;
    },
  };
}
