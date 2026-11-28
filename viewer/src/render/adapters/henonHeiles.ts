import * as THREE from "three";
import { sampleGrid } from "../../figure/contour";
import { viridis } from "../../design/colormaps";
import { theme } from "../../design/theme";
import { FieldSurface } from "../../fieldSurface";
import type { RendererHints, Trajectory, Vector3Tuple } from "../../data/trajectory";
import {
  contextLine,
  flowRange,
  lineFromPoints,
  makeLabel,
  referenceHint,
  vectorArrow,
} from "../primitives";
import type {
  AdapterContext,
  AdapterFrame,
  CameraDefaultSpec,
  SystemAdapter,
} from "../SystemAdapter";

/**
 * FE-084 — the Hénon–Heiles flow lens as a system adapter, moved verbatim from
 * `threeScene.ts`: the exported potential surface (via the shared FieldSurface,
 * FE-039), the trajectory lifted onto it, and force glyphs sampled on the grid.
 *
 * Points are lifted onto the exported potential surface by interpolating its
 * grid. Remaining debt (docs/FRONTEND.md): the force glyphs still evaluate the
 * closed-form gradient -grad V in TypeScript; nothing exports it yet.
 */

type PotentialSurfaceMetadata = {
  xValues: number[];
  yValues: number[];
  values: number[][];
  energy?: number;
};

function potentialSurfaceMetadata(data: Trajectory): PotentialSurfaceMetadata | null {
  const surface = data.metadata?.potentialSurface;
  if (!surface || typeof surface !== "object") {
    return null;
  }
  const candidate = surface as Partial<PotentialSurfaceMetadata>;
  if (!Array.isArray(candidate.xValues) || !Array.isArray(candidate.yValues) || !Array.isArray(candidate.values)) {
    return null;
  }
  return candidate as PotentialSurfaceMetadata;
}

// The height of the exported potential surface at (x, y): bilinear
// interpolation of metadata.potentialSurface (display only; 0 off the grid).
function surfaceHeight(x: number, y: number, data: Trajectory): number {
  const surface = potentialSurfaceMetadata(data);
  if (!surface) return 0;
  const xs = surface.xValues;
  const ys = surface.yValues;
  return sampleGrid(surface.values, x, y, [xs[0], xs[xs.length - 1]], [ys[0], ys[ys.length - 1]]) ?? 0;
}

function henonSurfaceTransform(hints: RendererHints): { scale: Vector3Tuple; offset: Vector3Tuple } {
  const surface = referenceHint(hints, "potentialSurface");
  return {
    scale: surface?.scale ?? [1.38, 0.95, 1.38],
    offset: surface?.offset ?? [0.0, -0.36, 0.0],
  };
}

function henonPoint(state: number[], data: Trajectory, hints: RendererHints): THREE.Vector3 {
  const x = state[0];
  const y = state[1];
  const transform = henonSurfaceTransform(hints);
  return new THREE.Vector3(
    x * transform.scale[0] + transform.offset[0],
    surfaceHeight(x, y, data) * transform.scale[1] + transform.offset[1],
    y * transform.scale[2] + transform.offset[2],
  );
}

function makeHenonSurface(data: Trajectory, hints: RendererHints): THREE.Group {
  const surface = potentialSurfaceMetadata(data);
  if (!surface) {
    return new THREE.Group();
  }
  // The potential surface is the static-mesh consumer of the shared field
  // primitive (FE-039): a scalar grid lifted into a height surface and tinted
  // through the shared viridis scale, with faint reference grid lines.
  const fieldSurface = new FieldSurface({
    grid: { xValues: surface.xValues, yValues: surface.yValues, values: surface.values },
    transform: henonSurfaceTransform(hints),
    colormap: viridis,
    gridLines: true,
    opacity: 0.5,
  });
  return fieldSurface.object;
}

function makeHenonHeilesGroup(data: Trajectory, hints: RendererHints): THREE.Group {
  const group = new THREE.Group();
  group.rotation.y = -0.24;
  group.add(makeHenonSurface(data, hints));
  const transform = henonSurfaceTransform(hints);

  const trajectory = data.states.map((state) => henonPoint(state, data, hints));
  group.add(contextLine(trajectory, 0.28));
  group.add(lineFromPoints(trajectory, new THREE.Color(theme.textFaint), 0.1));

  const metadata = data.metadata as { stiffness?: number; coupling?: number } | undefined;
  const stiffness = metadata?.stiffness ?? 1;
  const coupling = metadata?.coupling ?? 1;
  const [sampleXMin, sampleXMax] = flowRange(hints, "x", [-0.85, 0.86]);
  const [sampleYMin, sampleYMax] = flowRange(hints, "z", [-0.78, 0.79]);
  const xStep = Math.max(0.12, (sampleXMax - sampleXMin) / 5);
  const yStep = Math.max(0.12, (sampleYMax - sampleYMin) / 5);
  for (let x = sampleXMin; x <= sampleXMax + 1e-6; x += xStep) {
    for (let y = sampleYMin; y <= sampleYMax + 1e-6; y += yStep) {
      const value = surfaceHeight(x, y, data);
      const forceX = -(stiffness * x + 2 * coupling * x * y);
      const forceY = -(stiffness * y + coupling * (x * x - y * y));
      const force = new THREE.Vector3(forceX, 0, forceY);
      if (force.length() < 1e-5) {
        continue;
      }
      const start = new THREE.Vector3(
        x * transform.scale[0] + transform.offset[0],
        value * transform.scale[1] + transform.offset[1] + 0.12,
        y * transform.scale[2] + transform.offset[2],
      );
      group.add(vectorArrow(start, force.normalize().multiplyScalar(0.12), new THREE.Color(theme.textFaint), 0.22));
    }
  }

  const label = makeLabel("H");
  label.position.set(-1.3, 0.72, -1.25);
  group.add(label);
  return group;
}

export class HenonHeilesAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    ctx.root.add(makeHenonHeilesGroup(ctx.data, ctx.hints));
    ctx.setMotionTrail(
      ctx.data.states.map((state) => henonPoint(state, ctx.data, ctx.hints)),
      150,
    );
    ctx.marker.scale.setScalar(0.78);
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    this.ctx.marker.position.copy(henonPoint(frame.state, this.ctx.data, this.ctx.hints));
  }

  cameraDefault(): CameraDefaultSpec {
    return { position: [2.7, 1.75, 3.45], target: [0, 0.05, 0] };
  }

  dispose(): void {
    this.ctx = null;
  }
}
