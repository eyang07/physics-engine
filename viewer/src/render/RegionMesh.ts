import * as THREE from "three";
import { theme } from "../design/theme";

/**
 * FE-090 — translucent region meshes for exported safe/unsafe set geometry.
 *
 * These render *backend-exported* region descriptions (a geofence box, an
 * obstacle keep-out cylinder) as quiet translucent volumes with edge lines, in
 * the reference register (matte, faint) so the live body stays the brightest
 * thing on stage. They draw geometry only — every rigor claim ("measured",
 * never "proved") comes from the exported metadata and is rendered as a label
 * by the caller, not asserted here.
 */

export type BoxBounds = {
  x: [number, number];
  y: [number, number];
  z: [number, number];
};

/** A translucent axis-aligned box (safe-set geofence) with edge lines. */
export function regionBox(bounds: BoxBounds, color: THREE.ColorRepresentation = theme.cool): THREE.Group {
  const group = new THREE.Group();
  const size = new THREE.Vector3(
    bounds.x[1] - bounds.x[0],
    bounds.y[1] - bounds.y[0],
    bounds.z[1] - bounds.z[0],
  );
  const center = new THREE.Vector3(
    (bounds.x[0] + bounds.x[1]) / 2,
    (bounds.y[0] + bounds.y[1]) / 2,
    (bounds.z[0] + bounds.z[1]) / 2,
  );

  const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
  const walls = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color,
      transparent: true,
      opacity: 0.06,
      roughness: 0.85,
      metalness: 0.0,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  walls.position.copy(center);
  group.add(walls);

  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.4 }),
  );
  edges.position.copy(center);
  group.add(edges);

  return group;
}

export type CylinderSpec = {
  /** Scene-space center of the cylinder axis footprint (x, z). */
  center: [number, number];
  radius: number;
  /** Vertical extent [bottom, top] in scene y. */
  height: [number, number];
};

/** A translucent vertical cylinder (obstacle / keep-out region). */
export function regionCylinder(
  spec: CylinderSpec,
  color: THREE.ColorRepresentation = theme.accent,
  opacity = 0.18,
): THREE.Group {
  const group = new THREE.Group();
  const height = spec.height[1] - spec.height[0];
  const geometry = new THREE.CylinderGeometry(spec.radius, spec.radius, height, 48, 1, false);
  const body = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color,
      transparent: true,
      opacity,
      roughness: 0.7,
      metalness: 0.02,
      depthWrite: false,
    }),
  );
  body.position.set(spec.center[0], (spec.height[0] + spec.height[1]) / 2, spec.center[1]);
  group.add(body);

  // Rim rings at both ends keep the silhouette legible through the glass.
  for (const y of spec.height) {
    const rim = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 65 }, (_, index) => {
          const angle = (index / 64) * Math.PI * 2;
          return new THREE.Vector3(
            spec.center[0] + Math.cos(angle) * spec.radius,
            y,
            spec.center[1] + Math.sin(angle) * spec.radius,
          );
        }),
      ),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.5 }),
    );
    group.add(rim);
  }

  return group;
}
