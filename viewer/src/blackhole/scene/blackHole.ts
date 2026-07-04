import * as THREE from "three";

/**
 * The hole itself: a light-swallowing horizon sphere wrapped in a thin
 * fresnel "photon ring" shell that hugs the silhouette at grazing angles —
 * a scene-space nod to the bright ring of captured light at r ≈ 1.5 r_s.
 * The screen-space lensing pass supplies the shadow and background pull.
 */

const RING_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-mvPosition.xyz);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const RING_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    float facing = abs(dot(normalize(vNormal), normalize(vViewDir)));
    float rim = pow(1.0 - facing, 6.0);
    gl_FragColor = vec4(uColor * rim * uIntensity, rim);
  }
`;

export interface BlackHole {
  object: THREE.Group;
}

export function createBlackHole(schwarzschildRadius: number): BlackHole {
  const group = new THREE.Group();

  const horizon = new THREE.Mesh(
    new THREE.SphereGeometry(schwarzschildRadius, 64, 48),
    new THREE.MeshBasicMaterial({ color: 0x000000 }),
  );
  horizon.renderOrder = 1;
  group.add(horizon);

  const ring = new THREE.Mesh(
    new THREE.SphereGeometry(schwarzschildRadius * 1.02, 64, 48),
    new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(1.0, 0.62, 0.28) },
        uIntensity: { value: 2.4 },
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
