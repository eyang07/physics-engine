/**
 * FE-070 — covariant electromagnetic charged-particle trajectories.
 *
 * Draws the backend-exported worldline in the x1/x2 plane and overlays static
 * uniform E/B field glyphs from `metadata.fields`. The viewer only reads sampled
 * trajectory points, renderer bounds, and field vectors; it does not integrate
 * the Lorentz force or derive fields from potentials.
 */
import type { Trajectory, Vector3Tuple } from "../data/trajectory";
import { theme } from "../design/theme";
import { drawStageBackground } from "../pendulumCanvas";
import type { Sample } from "../playback";
import { clamp } from "../util";
import { drawVectorGlyph } from "../vectorFieldCanvas";

type Vec4 = [number, number, number, number];
type Vec2 = [number, number];

type PlotArea = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
};

type CovariantEmPayload = {
  points: Vec4[];
  bounds: {
    x: [number, number];
    y: [number, number];
  };
  electric: Vector3Tuple | null;
  magnetic: Vector3Tuple | null;
  drift: Vec2 | null;
};

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isVec3(value: unknown): value is Vector3Tuple {
  return Array.isArray(value) && value.length === 3 && value.every(isNumber);
}

function isVec4(value: unknown): value is Vec4 {
  return Array.isArray(value) && value.length === 4 && value.every(isNumber);
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function rangeFrom(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(isNumber)) {
    return null;
  }
  const lo = value[0];
  const hi = value[1];
  if (Math.abs(hi - lo) < 1e-9) {
    return [lo - 1, hi + 1];
  }
  return lo < hi ? [lo, hi] : [hi, lo];
}

function paddedRange(values: number[]): [number, number] {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max(0.2, (hi - lo) * 0.08);
  if (Math.abs(hi - lo) < 1e-9) {
    return [lo - 1, hi + 1];
  }
  return [lo - pad, hi + pad];
}

function vectorFromField(fields: Record<string, unknown> | null, name: string): Vector3Tuple | null {
  const raw = record(fields?.[name]);
  return isVec3(raw?.components) ? raw.components : null;
}

function driftVelocity(meta: Record<string, unknown>): Vec2 | null {
  const raw = record(meta.drift);
  const measured = raw?.measuredVelocity;
  if (!isVec3(measured)) {
    return null;
  }
  return [measured[0], measured[1]];
}

function pointsFromStates(data: Trajectory): Vec4[] {
  const names = new Map(data.state_names.map((name, index) => [name, index]));
  const indices = ["x0", "x1", "x2", "x3"].map((name) => names.get(name));
  if (indices.some((index) => index === undefined)) {
    return [];
  }
  return data.states.flatMap((state) => {
    const point = indices.map((index) => state[index as number]);
    return isVec4(point) ? [point] : [];
  });
}

function covariantEmPayload(data: Trajectory): CovariantEmPayload | null {
  const meta = record(data.metadata);
  if (!meta || meta.kind !== "covariant-em") {
    return null;
  }

  const worldline = record(meta.worldline);
  const points = Array.isArray(worldline?.points)
    ? worldline.points.filter(isVec4)
    : pointsFromStates(data);
  if (points.length < 2) {
    return null;
  }

  const hints = record(meta.rendererHints);
  const bounds = record(hints?.bounds);
  const xRange = rangeFrom(bounds?.x) ?? paddedRange(points.map((point) => point[1]));
  const yRange = rangeFrom(bounds?.y) ?? paddedRange(points.map((point) => point[2]));
  const fields = record(meta.fields);

  return {
    points,
    bounds: { x: xRange, y: yRange },
    electric: vectorFromField(fields, "electric"),
    magnetic: vectorFromField(fields, "magnetic"),
    drift: driftVelocity(meta),
  };
}

function setupCanvas(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const pixelRatio = window.devicePixelRatio || 1;
  ctx.canvas.width = Math.max(1, Math.floor(width * pixelRatio));
  ctx.canvas.height = Math.max(1, Math.floor(height * pixelRatio));
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
}

function plotArea(width: number, height: number): PlotArea {
  const marginX = Math.min(86, Math.max(42, width * 0.09));
  const marginTop = Math.min(76, Math.max(42, height * 0.1));
  const marginBottom = Math.min(78, Math.max(48, height * 0.14));
  const left = marginX;
  const right = width - marginX;
  const top = marginTop;
  const bottom = height - marginBottom;
  return {
    left,
    right,
    top,
    bottom,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
}

function project(payload: CovariantEmPayload, area: PlotArea, point: Vec4 | Vec2): { x: number; y: number } {
  const xValue = point.length === 4 ? point[1] : point[0];
  const yValue = point.length === 4 ? point[2] : point[1];
  const [x0, x1] = payload.bounds.x;
  const [y0, y1] = payload.bounds.y;
  return {
    x: area.left + ((xValue - x0) / (x1 - x0)) * area.width,
    y: area.bottom - ((yValue - y0) / (y1 - y0)) * area.height,
  };
}

function drawAxes(ctx: CanvasRenderingContext2D, payload: CovariantEmPayload, area: PlotArea): void {
  const origin = project(payload, area, [0, 0]);
  const originX = clamp(origin.x, area.left, area.right);
  const originY = clamp(origin.y, area.top, area.bottom);

  ctx.save();
  ctx.strokeStyle = theme.hairlineStrong;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(area.left, originY);
  ctx.lineTo(area.right, originY);
  ctx.moveTo(originX, area.top);
  ctx.lineTo(originX, area.bottom);
  ctx.stroke();

  ctx.fillStyle = theme.textMuted;
  ctx.font = '13px "IBM Plex Sans", system-ui, sans-serif';
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("x1", area.right, originY - 10);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("x2", originX + 10, area.top);
  ctx.restore();
}

function drawElectricGlyphs(
  ctx: CanvasRenderingContext2D,
  area: PlotArea,
  electric: Vector3Tuple | null,
): void {
  if (!electric) {
    return;
  }
  const [ex, ey] = electric;
  const norm = Math.hypot(ex, ey);
  if (!(norm > 1e-9)) {
    return;
  }

  ctx.save();
  ctx.globalAlpha = 0.76;
  const columns = 7;
  const rows = 5;
  const length = Math.min(area.width / columns, area.height / rows) * 0.44;
  for (let i = 0; i < columns; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const x = area.left + ((i + 0.5) / columns) * area.width;
      const y = area.top + ((j + 0.5) / rows) * area.height;
      drawVectorGlyph(ctx, x, y, ex / norm, ey / norm, length, theme.accentStrong);
    }
  }
  ctx.restore();
}

function drawMagneticOutOfPlane(
  ctx: CanvasRenderingContext2D,
  area: PlotArea,
  magnetic: Vector3Tuple | null,
): void {
  if (!magnetic || Math.abs(magnetic[2]) < 1e-9) {
    return;
  }
  const sign = Math.sign(magnetic[2]);
  const columns = 8;
  const rows = 6;
  const radius = Math.max(4, Math.min(area.width / columns, area.height / rows) * 0.11);

  ctx.save();
  ctx.strokeStyle = theme.cool;
  ctx.fillStyle = theme.cool;
  ctx.lineWidth = 1.3;
  ctx.globalAlpha = 0.62;
  for (let i = 0; i < columns; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const x = area.left + ((i + 0.5) / columns) * area.width;
      const y = area.top + ((j + 0.5) / rows) * area.height;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.stroke();
      if (sign > 0) {
        ctx.beginPath();
        ctx.arc(x, y, radius * 0.32, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(x - radius * 0.55, y - radius * 0.55);
        ctx.lineTo(x + radius * 0.55, y + radius * 0.55);
        ctx.moveTo(x + radius * 0.55, y - radius * 0.55);
        ctx.lineTo(x - radius * 0.55, y + radius * 0.55);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function drawInPlaneMagneticGlyphs(
  ctx: CanvasRenderingContext2D,
  area: PlotArea,
  magnetic: Vector3Tuple | null,
): void {
  if (!magnetic) {
    return;
  }
  const [bx, by] = magnetic;
  const norm = Math.hypot(bx, by);
  if (!(norm > 1e-9)) {
    return;
  }
  ctx.save();
  ctx.globalAlpha = 0.62;
  const columns = 6;
  const rows = 4;
  const length = Math.min(area.width / columns, area.height / rows) * 0.36;
  for (let i = 0; i < columns; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const x = area.left + ((i + 0.5) / columns) * area.width;
      const y = area.top + ((j + 0.5) / rows) * area.height;
      drawVectorGlyph(ctx, x, y, bx / norm, by / norm, length, theme.cool);
    }
  }
  ctx.restore();
}

function drawTrajectory(
  ctx: CanvasRenderingContext2D,
  payload: CovariantEmPayload,
  area: PlotArea,
  currentIndex: number,
): void {
  const points = payload.points.map((point) => project(payload, area, point));

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(232, 237, 242, 0.22)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  points.forEach((point, index) => {
    if (index === 0) {
      ctx.moveTo(point.x, point.y);
    } else {
      ctx.lineTo(point.x, point.y);
    }
  });
  ctx.stroke();

  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 3.2;
  ctx.shadowColor = theme.accent;
  ctx.shadowBlur = 11;
  ctx.beginPath();
  for (let index = 0; index <= currentIndex && index < points.length; index += 1) {
    const point = points[index];
    if (index === 0) {
      ctx.moveTo(point.x, point.y);
    } else {
      ctx.lineTo(point.x, point.y);
    }
  }
  ctx.stroke();
  ctx.shadowBlur = 0;

  const start = points[0];
  const current = points[Math.min(currentIndex, points.length - 1)];
  ctx.fillStyle = theme.textPrimary;
  ctx.beginPath();
  ctx.arc(start.x, start.y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = theme.accentStrong;
  ctx.beginPath();
  ctx.arc(current.x, current.y, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawDriftVector(
  ctx: CanvasRenderingContext2D,
  area: PlotArea,
  drift: Vec2 | null,
): void {
  if (!drift) {
    return;
  }
  const norm = Math.hypot(drift[0], drift[1]);
  if (!(norm > 1e-9)) {
    return;
  }
  const x = area.left + area.width * 0.18;
  const y = area.bottom - area.height * 0.13;
  const length = Math.min(area.width, area.height) * 0.12;
  ctx.save();
  drawVectorGlyph(ctx, x, y, drift[0] / norm, drift[1] / norm, length, theme.textPrimary);
  ctx.fillStyle = theme.textMuted;
  ctx.font = '12px "IBM Plex Sans", system-ui, sans-serif';
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("measured drift", x + 16, y - 18);
  ctx.restore();
}

function drawLegend(ctx: CanvasRenderingContext2D, payload: CovariantEmPayload, area: PlotArea): void {
  const rows = [
    { color: theme.accentStrong, label: "E field", visible: payload.electric !== null },
    { color: theme.cool, label: "B field", visible: payload.magnetic !== null },
    { color: theme.accent, label: "exported worldline", visible: true },
  ].filter((row) => row.visible);

  ctx.save();
  ctx.font = '12px "IBM Plex Sans", system-ui, sans-serif';
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  let y = area.top + 12;
  const x = area.left + 12;
  for (const row of rows) {
    ctx.strokeStyle = row.color;
    ctx.fillStyle = row.color;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 22, y);
    ctx.stroke();
    ctx.fillStyle = theme.textMuted;
    ctx.fillText(row.label, x + 32, y);
    y += 20;
  }

  ctx.fillStyle = theme.textMuted;
  ctx.font = '11px "IBM Plex Sans", system-ui, sans-serif';
  ctx.fillText("measured rollout", x, area.bottom + 30);
  ctx.restore();
}

export function drawCovariantEmScene(
  ctx: CanvasRenderingContext2D,
  data: Trajectory,
  sample: Sample,
  width: number,
  height: number,
): void {
  setupCanvas(ctx, width, height);
  drawStageBackground(ctx, width, height);

  const payload = covariantEmPayload(data);
  if (!payload) {
    ctx.fillStyle = theme.textMuted;
    ctx.font = '16px "IBM Plex Sans", system-ui, sans-serif';
    ctx.fillText("Covariant EM trajectory data unavailable.", 32, 48);
    return;
  }

  const area = plotArea(width, height);
  const currentIndex = clamp(sample.index, 0, payload.points.length - 1);
  drawMagneticOutOfPlane(ctx, area, payload.magnetic);
  drawInPlaneMagneticGlyphs(ctx, area, payload.magnetic);
  drawElectricGlyphs(ctx, area, payload.electric);
  drawAxes(ctx, payload, area);
  drawTrajectory(ctx, payload, area, currentIndex);
  drawDriftVector(ctx, area, payload.drift);
  drawLegend(ctx, payload, area);
}
