import * as THREE from "three";

/**
 * A circumstellar debris belt: ~500 tumbled rocks in one InstancedMesh whose
 * parent group rotates slowly, so the whole band drifts prograde for the cost
 * of a single draw call. Instance matrices are static; variety comes from
 * per-instance scale/rotation and vertex-jittered geometry.
 */

export interface AsteroidBelt {
  object: THREE.Group;
  update(dt: number): void;
}

export function createAsteroidBelt(
  count = 520,
  radius = 62,
  radialSpread = 7,
  verticalSpread = 2.4,
): AsteroidBelt {
  // Jitter a dodecahedron so instances read as rock, not dice.
  const geometry = new THREE.DodecahedronGeometry(1, 0);
  const vertex = new THREE.Vector3();
  const positionAttr = geometry.getAttribute("position");
  for (let i = 0; i < positionAttr.count; i += 1) {
    vertex.fromBufferAttribute(positionAttr, i);
    vertex.multiplyScalar(0.82 + 0.36 * Math.abs(Math.sin(vertex.x * 12.9 + vertex.y * 7.7 + vertex.z * 5.3)));
    positionAttr.setXYZ(i, vertex.x, vertex.y, vertex.z);
  }
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    color: 0x9a8877,
    roughness: 0.92,
    metalness: 0.06,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const rotation = new THREE.Euler();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    // Bias toward the band's center line so the edges feather out.
    const radial = radius + (Math.random() + Math.random() - 1) * radialSpread;
    position.set(
      Math.cos(angle) * radial,
      (Math.random() + Math.random() - 1) * verticalSpread,
      Math.sin(angle) * radial,
    );
    rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    quaternion.setFromEuler(rotation);
    const base = 0.1 + Math.random() ** 2.4 * 0.5;
    scale.set(
      base * (0.7 + Math.random() * 0.7),
      base * (0.7 + Math.random() * 0.7),
      base * (0.7 + Math.random() * 0.7),
    );
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(i, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;

  const group = new THREE.Group();
  group.add(mesh);
  return {
    object: group,
    update(dt: number) {
      group.rotation.y += dt * 0.008;
    },
  };
}
