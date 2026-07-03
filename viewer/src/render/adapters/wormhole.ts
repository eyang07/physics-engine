import * as THREE from "three";
import { theme } from "../../design/theme";
import {
  wormholeGeodesicGeometry,
  type SurfaceGeodesicGeometry,
  type Trajectory,
  type Vector3Tuple,
} from "../../data/trajectory";
import { lineFromPoints, vectorFromTuple } from "../primitives";
import { drawOnTop, makeSurfaceGeodesicGroup } from "./surfaceGeodesic";
import type {
  AdapterContext,
  AdapterFrame,
  CameraDefaultSpec,
  SystemAdapter,
} from "../SystemAdapter";

/**
 * FE-053 — the Ellis-wormhole embedding lens. Reuses the surface-geodesic mesh
 * primitive (FE-049) for the funnel surface + geodesic-on-surface, then highlights
 * the throat: the narrowest circle of the funnel, where a reflected geodesic turns
 * back and a traversing one passes through to the far sheet. Whether the exported
 * geodesic reflects or traverses reads straight off the curve on the surface.
 */
function makeWormholeEmbeddingGroup(geometry: SurfaceGeodesicGeometry): THREE.Group {
  const group = makeSurfaceGeodesicGroup(geometry);
  const throat = makeWormholeThroatRing(geometry.mesh.points, geometry.mesh.shape);
  if (throat) {
    group.add(throat);
  }
  return group;
}

// Find the funnel's throat — the mesh row (constant u) with the smallest mean
// cylindrical radius — and draw it as a closed ring, so the narrowest circle the
// geodesic must cross to traverse the wormhole is visible on the surface.
function makeWormholeThroatRing(
  points: Vector3Tuple[],
  shape: [number, number],
): THREE.Line | null {
  const [uCount, phiCount] = shape;
  if (uCount < 1 || phiCount < 2) {
    return null;
  }
  let throatRow = 0;
  let throatRadius = Infinity;
  for (let u = 0; u < uCount; u += 1) {
    let sum = 0;
    for (let phi = 0; phi < phiCount; phi += 1) {
      const [x, y] = points[u * phiCount + phi];
      sum += Math.hypot(x, y);
    }
    const meanRadius = sum / phiCount;
    if (meanRadius < throatRadius) {
      throatRadius = meanRadius;
      throatRow = u;
    }
  }
  const ring: THREE.Vector3[] = [];
  for (let phi = 0; phi < phiCount; phi += 1) {
    ring.push(vectorFromTuple(points[throatRow * phiCount + phi]));
  }
  ring.push(ring[0].clone());
  const line = lineFromPoints(ring, new THREE.Color(theme.accent), 0.95);
  drawOnTop(line, 3);
  return line;
}

// Locate the embedding [x, y, z] state columns by name, falling back to the last
// three columns. Used to ride the live marker along the exported geodesic surface.
function embeddingColumnsOf(data: Trajectory): [number, number, number] {
  const ix = data.state_names.indexOf("x");
  const iy = data.state_names.indexOf("y");
  const iz = data.state_names.indexOf("z");
  if (ix >= 0 && iy >= 0 && iz >= 0) {
    return [ix, iy, iz];
  }
  const width = data.states[0]?.length ?? 3;
  return [width - 3, width - 2, width - 1];
}

export class WormholeGeodesicAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;
  // The state columns holding the embedding [x, y, z] of the geodesic, so the
  // live marker rides the funnel surface without assuming a fixed layout.
  private embeddingColumns: [number, number, number] = [0, 1, 2];

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    const geometry = wormholeGeodesicGeometry(ctx.data);
    if (geometry) {
      ctx.root.add(makeWormholeEmbeddingGroup(geometry));
    }
    // The geodesic's embedding [x, y, z] is the trajectory's named columns; the
    // marker rides those so it stays on the funnel surface.
    const [ix, iy, iz] = embeddingColumnsOf(ctx.data);
    this.embeddingColumns = [ix, iy, iz];
    ctx.setMotionTrail(
      ctx.data.states.map((state) => new THREE.Vector3(state[ix], state[iy], state[iz])),
      130,
    );
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    const [ix, iy, iz] = this.embeddingColumns;
    this.ctx.marker.position.set(frame.state[ix], frame.state[iy], frame.state[iz]);
    this.ctx.root.rotation.y = Math.sin(frame.elapsed * 0.08) * 0.1;
  }

  cameraDefault(): CameraDefaultSpec {
    return { position: [9.6, -11.0, 5.5], target: [0, 0, 0] };
  }

  dispose(): void {
    this.ctx = null;
  }
}
