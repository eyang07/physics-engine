import { viridis } from "../../design/colormaps";
import { FieldSurface } from "../../fieldSurface";
import { surfaceFieldSeriesList, type SurfaceFieldSeries } from "../../data/trajectory";
import type {
  AdapterContext,
  AdapterFrame,
  CameraDefaultSpec,
  SystemAdapter,
} from "../SystemAdapter";

// Seconds for one full loop through a membrane displacement series.
const MEMBRANE_PERIOD = 6;

/**
 * FE-047 — a 2D membrane mode as an animated displacement surface. The exported
 * displacement series (a modal superposition over time, BE-095) is lifted into the
 * shared `FieldSurface` (FE-039): each frame's grid becomes a height field tinted
 * through the scalar scale, and `update(elapsed)` loops the surface through the
 * frames. Scene-x maps to the surface's second axis and scene-z to the first, so
 * the grid drops onto FieldSurface's row/col convention without transposing the
 * exported data. The viewer plays the exported frames; it never solves the
 * membrane wave equation.
 */
function makeMembraneSurface(series: SurfaceFieldSeries): FieldSurface {
  const xs = series.axes[1];
  const zs = series.axes[0];
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const zMin = Math.min(...zs);
  const zMax = Math.max(...zs);
  const extent = Math.max(xMax - xMin, zMax - zMin, 1e-6);
  const planar = 2.2 / extent;

  // Peak displacement sets both the height exaggeration and a symmetric color
  // domain, so the oscillating field reads crest-bright / trough-dark.
  let amplitude = 0;
  for (const frame of series.frames) {
    for (const row of frame) {
      for (const value of row) {
        const magnitude = Math.abs(value);
        if (Number.isFinite(magnitude) && magnitude > amplitude) {
          amplitude = magnitude;
        }
      }
    }
  }
  const heightScale = amplitude > 1e-6 ? 0.5 / amplitude : 1;
  const domain: [number, number] = amplitude > 1e-6 ? [-amplitude, amplitude] : [-1, 1];

  return new FieldSurface({
    grid: { xValues: xs, yValues: zs, values: series.frames[0] },
    frames: series.frames,
    transform: {
      scale: [planar, heightScale, planar],
      offset: [-((xMin + xMax) / 2) * planar, 0, -((zMin + zMax) / 2) * planar],
    },
    colormap: viridis,
    colorDomain: domain,
    gridLines: true,
    opacity: 0.62,
    period: MEMBRANE_PERIOD,
  });
}

export class MembraneModesAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;
  private series: SurfaceFieldSeries[] = [];
  private surface: FieldSurface | null = null;
  private index = 0;

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    this.series = surfaceFieldSeriesList(ctx.data);
    this.index = 0;
    // The membrane is a surface, not a point — its own animated mesh stands in
    // for the shared playback marker.
    ctx.marker.visible = false;
    const series = this.series[this.index];
    if (series) {
      this.surface = makeMembraneSurface(series);
      ctx.root.add(this.surface.object);
    }
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    // Loop the exported displacement frames; a slow turntable keeps the surface
    // legible without implying any motion the data does not contain.
    this.surface?.update(frame.elapsed);
    this.ctx.root.rotation.y = Math.sin(frame.elapsed * 0.08) * 0.18;
  }

  // FE-047 — switch the membrane between its exported shape families
  // (rectangular / circular) without reloading the trajectory.
  selectSurface(index: number): void {
    if (!this.ctx || this.series.length === 0) {
      return;
    }
    const clamped = Math.min(Math.max(0, index), this.series.length - 1);
    if (clamped === this.index && this.surface) {
      return;
    }
    this.index = clamped;
    if (this.surface) {
      this.ctx.root.remove(this.surface.object);
      this.surface.dispose();
      this.surface = null;
    }
    const series = this.series[clamped];
    if (series) {
      this.surface = makeMembraneSurface(series);
      this.ctx.root.add(this.surface.object);
    }
  }

  cameraDefault(): CameraDefaultSpec {
    return {
      position: [2.6, 2.1, 2.9],
      target: [0, 0, 0],
      useHints: false,
      minDistance: 1.6,
      maxDistance: 8.0,
    };
  }

  dispose(): void {
    this.surface?.dispose();
    this.surface = null;
    this.series = [];
    this.ctx = null;
  }
}
