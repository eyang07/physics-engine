import * as THREE from "three";

/**
 * The hole itself: a light-swallowing horizon sphere wrapped in a thin
 * fresnel "photon ring" shell that hugs the silhouette at grazing angles —
 * a scene-space nod to the bright ring of captured light. With spin the
 * shell brightens and blue-shifts on the approaching (prograde) limb, a
 * Doppler-style asymmetry cue; the honest photon-orbit radii live in the
 * backend bundle. The screen-space lensing pass supplies the shadow and
 * background pull.
 */

const RING_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vec4 mvPosition = viewMatrix * worldPos;
    vViewDir = normalize(-mvPosition.xyz);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const RING_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uSpin;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;
  void main() {
    float facing = abs(dot(normalize(vNormal), normalize(vViewDir)));
    float rim = pow(1.0 - facing, 6.0);

    // Spin asymmetry: the limb whose orbital tangent points at the camera
    // (approaching, prograde sense = theta_xz increasing) burns brighter.
    vec3 tangent = normalize(vec3(-vWorldPos.z, 0.0, vWorldPos.x));
    vec3 toCamera = normalize(cameraPosition - vWorldPos);
    float approach = dot(tangent, toCamera);
    float boost = 1.0 + uSpin * 0.85 * approach;
    vec3 color = mix(uColor, uColor * vec3(0.82, 0.96, 1.3),
                     clamp(uSpin * approach, 0.0, 0.7));

    gl_FragColor = vec4(color * rim * uIntensity * boost, rim * boost);
  }
`;

export interface BlackHole {
  object: THREE.Group;
}

export function createBlackHole(horizonRadius: number, spin = 0): BlackHole {
  const group = new THREE.Group();

  const horizon = new THREE.Mesh(
    new THREE.SphereGeometry(horizonRadius, 64, 48),
    new THREE.MeshBasicMaterial({ color: 0x000000 }),
  );
  horizon.renderOrder = 1;
  group.add(horizon);

  const ring = new THREE.Mesh(
    new THREE.SphereGeometry(horizonRadius * 1.02, 64, 48),
    new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(1.0, 0.62, 0.28) },
        uIntensity: { value: 2.4 },
        uSpin: { value: spin },
      },
      vertexShader: RING_VERTEX,
      fragmentShader: RING_FRAGMENT,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  ring.renderOrder = 2;
  group.add(ring);

  return { object: group };
}
