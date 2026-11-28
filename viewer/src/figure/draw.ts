/**
 * Drawing primitives of the 2-D plot kit: a plot frame (scales over a plot
 * area), axes with ticks, heat maps and contours from exported grids,
 * polylines, points and short vector strokes. Everything is rendering of
 * exported values; nothing here evaluates a model.
 */

import { contourSegments, type GridValues, type Segment } from "./contour";
import { parseColor, rampColor, type PlotPalette } from "./palette";
import { formatTick, linearScale, type LinearScale } from "./scale";

export type XY = readonly [number | null, number | null];

export interface PlotArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Plot {
  ctx: CanvasRenderingContext2D;
  x: LinearScale;
  y: LinearScale;
  area: PlotArea;
}

export interface Margin {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export function createPlot(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  xDomain: readonly [number, number],
  yDomain: readonly [number, number],
  margin: Margin,
): Plot {
  const area = {
    left: margin.left,
    top: margin.top,
    width: Math.max(10, width - margin.left - margin.right),
    height: Math.max(10, height - margin.top - margin.bottom),
  };
  return {
    ctx,
    area,
    x: linearScale(xDomain, [area.left, area.left + area.width]),
    y: linearScale(yDomain, [area.top + area.height, area.top]),
  };
}

export function clipToArea(plot: Plot): void {
  const { ctx, area } = plot;
  ctx.beginPath();
  ctx.rect(area.left, area.top, area.width, area.height);
  ctx.clip();
}

export function fillBackground(plot: Plot, color: string): void {
  const { ctx, area } = plot;
  ctx.fillStyle = color;
  ctx.fillRect(area.left, area.top, area.width, area.height);
}

export function drawAxes(
  plot: Plot,
  palette: PlotPalette,
  labels: { x?: string; y?: string } = {},
  tickCount: { x?: number; y?: number } = {},
  grid = true,
): void {
  const { ctx, area, x, y } = plot;
  const xTicks = x.ticks(tickCount.x ?? Math.max(2, Math.round(area.width / 80)));
  const yTicks = y.ticks(tickCount.y ?? Math.max(2, Math.round(area.height / 60)));
  ctx.save();
  if (grid) drawGrid(plot, palette, tickCount);
  ctx.lineWidth = 1;
  ctx.strokeStyle = palette.axis;
  ctx.strokeRect(area.left + 0.5, area.top + 0.5, area.width - 1, area.height - 1);
  ctx.fillStyle = palette.textMuted;
  ctx.font = `11px ${palette.fontMono}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const t of xTicks) ctx.fillText(formatTick(t), x(t), area.top + area.height + 6);
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const t of yTicks) ctx.fillText(formatTick(t), area.left - 6, y(t));
  ctx.fillStyle = palette.text;
  ctx.font = `12px ${palette.fontMono}`;
  if (labels.x) {
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(labels.x, area.left + area.width / 2, area.top + area.height + 40);
  }
  if (labels.y) {
    // Above the vertical axis, unrotated: short state names stay legible.
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(labels.y, area.left, area.top - 6);
  }
  ctx.restore();
}

/** Grid lines at the axis ticks (draw before data so fields cover them). */
export function drawGrid(plot: Plot, palette: PlotPalette, tickCount: { x?: number; y?: number } = {}): void {
  const { ctx, area, x, y } = plot;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = palette.grid;
  ctx.beginPath();
  for (const t of x.ticks(tickCount.x ?? Math.max(2, Math.round(area.width / 80)))) {
    const px = Math.round(x(t)) + 0.5;
    ctx.moveTo(px, area.top);
    ctx.lineTo(px, area.top + area.height);
  }
  for (const t of y.ticks(tickCount.y ?? Math.max(2, Math.round(area.height / 60)))) {
    const py = Math.round(y(t)) + 0.5;
    ctx.moveTo(area.left, py);
    ctx.lineTo(area.left + area.width, py);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * A heat map of a grid sampled at evenly spaced points spanning the ranges
 * (rows along y). `color(value)` returns [r, g, b, a] (a in 0-1) or null for
 * a transparent cell.
 */
export function drawHeatmap(
  plot: Plot,
  values: GridValues,
  xRange: readonly [number, number],
  yRange: readonly [number, number],
  color: (value: number) => [number, number, number, number] | null,
  smooth = true,
): void {
  const rows = values.length;
  const cols = rows ? values[0].length : 0;
  if (rows < 2 || cols < 2) return;
  const image = new ImageData(cols, rows);
  for (let i = 0; i < rows; i += 1) {
    for (let j = 0; j < cols; j += 1) {
      const value = values[i][j];
      const rgba = value === null || !Number.isFinite(value) ? null : color(value);
      const offset = ((rows - 1 - i) * cols + j) * 4;
      if (rgba) {
        image.data[offset] = rgba[0];
        image.data[offset + 1] = rgba[1];
        image.data[offset + 2] = rgba[2];
        image.data[offset + 3] = Math.round(rgba[3] * 255);
      }
    }
  }
  const buffer = document.createElement("canvas");
  buffer.width = cols;
  buffer.height = rows;
  buffer.getContext("2d")?.putImageData(image, 0, 0);
  // Grid points sit at cell centres: widen by half a cell on each side.
  const hx = (xRange[1] - xRange[0]) / (cols - 1) / 2;
  const hy = (yRange[1] - yRange[0]) / (rows - 1) / 2;
  const { ctx, x, y } = plot;
  ctx.save();
  clipToArea(plot);
  ctx.imageSmoothingEnabled = smooth;
  const left = x(xRange[0] - hx);
  const top = y(yRange[1] + hy);
  ctx.drawImage(buffer, left, top, x(xRange[1] + hx) - left, y(yRange[0] - hy) - top);
  ctx.restore();
}

/** A colour function over [lo, hi]: sequential ramp, or diverging around 0 when the range straddles it. */
export function fieldColor(
  palette: PlotPalette,
  lo: number,
  hi: number,
  alpha = 1,
): (value: number) => [number, number, number, number] {
  if (lo < 0 && hi > 0) {
    const [neg, mid, pos] = palette.diverging.map(parseColor);
    const m = Math.max(-lo, hi);
    return (value) => {
      const t = value / m;
      const rgb = t < 0 ? rampColor([mid, neg], -t) : rampColor([mid, pos], t);
      return [rgb[0], rgb[1], rgb[2], alpha];
    };
  }
  const stops = palette.ramp.map(parseColor);
  return (value) => {
    const rgb = rampColor(stops, (value - lo) / (hi - lo || 1));
    return [rgb[0], rgb[1], rgb[2], alpha];
  };
}

export function drawSegments(plot: Plot, segments: Segment[], color: string, width = 1, dash: number[] = []): void {
  const { ctx, x, y } = plot;
  ctx.save();
  clipToArea(plot);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  for (const [a, b] of segments) {
    ctx.moveTo(x(a[0]), y(a[1]));
    ctx.lineTo(x(b[0]), y(b[1]));
  }
  ctx.stroke();
  ctx.restore();
}

export function drawContours(
  plot: Plot,
  values: GridValues,
  levels: number[],
  xRange: readonly [number, number],
  yRange: readonly [number, number],
  color: string,
  width = 1,
  dash: number[] = [],
): void {
  for (const level of levels) {
    drawSegments(plot, contourSegments(values, level, xRange, yRange), color, width, dash);
  }
}

export function drawPolyline(
  plot: Plot,
  points: ReadonlyArray<XY>,
  options: { color: string; width?: number; dash?: number[]; fill?: string; alpha?: number },
): void {
  const { ctx, x, y } = plot;
  ctx.save();
  clipToArea(plot);
  ctx.globalAlpha = options.alpha ?? 1;
  ctx.beginPath();
  let pen = false;
  for (const [px, py] of points) {
    if (px === null || py === null) {
      pen = false;
      continue;
    }
    if (pen) ctx.lineTo(x(px), y(py));
    else ctx.moveTo(x(px), y(py));
    pen = true;
  }
  if (options.fill) {
    ctx.fillStyle = options.fill;
    ctx.fill();
  }
  ctx.strokeStyle = options.color;
  ctx.lineWidth = options.width ?? 1.5;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.setLineDash(options.dash ?? []);
  ctx.stroke();
  ctx.restore();
}

export function drawPoints(
  plot: Plot,
  points: ReadonlyArray<XY>,
  options: { color: string | null; radius?: number; ring?: string; ringWidth?: number; alpha?: number },
): void {
  const { ctx, x, y } = plot;
  ctx.save();
  clipToArea(plot);
  ctx.globalAlpha = options.alpha ?? 1;
  const r = options.radius ?? 3;
  for (const [px, py] of points) {
    if (px === null || py === null) continue;
    ctx.beginPath();
    ctx.arc(x(px), y(py), r, 0, Math.PI * 2);
    if (options.color) {
      ctx.fillStyle = options.color;
      ctx.fill();
    }
    if (options.ring) {
      ctx.lineWidth = options.ringWidth ?? 2;
      ctx.strokeStyle = options.ring;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Short direction strokes of a vector field on every `stride`-th grid point,
 * each a fixed fraction of the cell with a dot at its tail (unit length: the
 * direction is shown, not the magnitude).
 */
export function drawVectorStrokes(
  plot: Plot,
  u: GridValues,
  v: GridValues,
  xRange: readonly [number, number],
  yRange: readonly [number, number],
  color: string,
  stride = 3,
): void {
  const rows = u.length;
  const cols = rows ? u[0].length : 0;
  if (rows < 2 || cols < 2) return;
  const { ctx, x, y } = plot;
  const cell = Math.min(
    Math.abs(x(xRange[0] + ((xRange[1] - xRange[0]) / (cols - 1)) * stride) - x(xRange[0])),
    Math.abs(y(yRange[0] + ((yRange[1] - yRange[0]) / (rows - 1)) * stride) - y(yRange[0])),
  );
  const length = cell * 0.7;
  ctx.save();
  clipToArea(plot);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1;
  ctx.lineCap = "round";
  const offset = Math.floor(stride / 2);
  for (let i = offset; i < rows; i += stride) {
    for (let j = offset; j < cols; j += stride) {
      const a = u[i][j];
      const b = v[i][j];
      if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b)) continue;
      // Screen direction: x right, y up (canvas y flipped).
      const sx = (a / (xRange[1] - xRange[0])) * plot.area.width;
      const sy = -(b / (yRange[1] - yRange[0])) * plot.area.height;
      const norm = Math.hypot(sx, sy);
      const px = x(xRange[0] + (j / (cols - 1)) * (xRange[1] - xRange[0]));
      const py = y(yRange[0] + (i / (rows - 1)) * (yRange[1] - yRange[0]));
      ctx.beginPath();
      ctx.arc(px, py, 1.2, 0, Math.PI * 2);
      ctx.fill();
      if (norm < 1e-12) continue;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + (sx / norm) * length, py + (sy / norm) * length);
      ctx.stroke();
    }
  }
  ctx.restore();
}
