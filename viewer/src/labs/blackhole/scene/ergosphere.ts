import * as THREE from "three";

/**
 * The ergosphere: a translucent oblate shell between the outer horizon and
 * the static limit (equatorial radius 2M, polar radius r_+), rendered as a
 * fresnel-rimmed membrane threaded by azimuthal flow filaments that sweep
 * around the hole in the prograde sense — the region where spacetime itself
 * is dragged faster than light can stand still. Geometry radii come straight
 * from the backend bundle; the shimmer and filaments are pure cinematography.
 */

const ERGO_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocal;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vLocal = position;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-mvPosition.xyz);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const ERGO_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocal;

  void main() {
    float facing = abs(dot(normalize(vNormal), normalize(vViewDir)));
    float rim = pow(1.0 - facing, 2.6);

    // Azimuthal flow filaments swept prograde (theta_xz increasing), sheared
    // faster near the equator like the drag rate itself.
    float azimuth = atan(vLocal.z, vLocal.x);
    float lat = vLocal.y; // unit sphere: -1..1
    float equatorial = 1.0 - lat * lat;
    float flow = azimuth + uTime * (0.55 + 0.75 * equatorial);
    float filaments =
      0.5 + 0.5 * sin(flow * 9.0 + lat * 7.0) * sin(flow * 4.0 - lat * 3.0);
    filaments = pow(filaments, 3.0) * (0.35 + 0.65 * equatorial);

    // Slow breathing so the membrane never reads as static.
    float breathe = 0.86 + 0.14 * sin(uTime * 0.7 + azimuth * 2.0);

    vec3 color = mix(uColorA, uColorB, rim) * breathe;
    float alpha = rim * 0.5 + filaments * rim * 0.85 + filaments * 0.05;
    gl_FragColor = vec4(color * (rim * 1.5 + filaments * 1.1), alpha * 0.55);
  }
`;

export interface Ergosphere {
  object: THREE.Group;
  update(elapsed: number): void;
}

export function createErgosphere(
  equatorialRadius: number,
  polarRadius: number,
): Ergosphere {
  const group = new THREE.Group();

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(0x2a3f8f) },
      uColorB: { value: new THREE.Color(0x7fd4ff) },
    },
    vertexShader: ERGO_VERTEX,
    fragmentShader: ERGO_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), material);
  shell.scale.set(equatorialRadius, polarRadius, equatorialRadius);
  shell.renderOrder = 2;
  group.add(shell);

  // Static-limit ring: a thin equatorial circle marking r = 2M exactly.
  const segments = 192;
  const ringPositions = new Float32Array((segments + 1) * 3);
  for (let i = 0; i <= segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2;
    ringPositions[i * 3] = Math.cos(angle) * equatorialRadius * 1.002;
    ringPositions[i * 3 + 1] = 0;
    ringPositions[i * 3 + 2] = Math.sin(angle) * equatorialRadius * 1.002;
  }
  const ringGeometry = new THREE.BufferGeometry();
  ringGeometry.setAttribute("position", new THREE.BufferAttribute(ringPositions, 3));
  const ring = new THREE.Line(
    ringGeometry,
    new THREE.LineBasicMaterial({
      color: 0x9fd8ff,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  ring.renderOrder = 2;
  group.add(ring);

  return {
    object: group,
    update(elapsed: number) {
      material.uniforms.uTime.value = elapsed;
    },
  };
}
