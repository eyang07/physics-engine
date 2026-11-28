/**
 * Shared dark-stage plotting primitives for the Fourier Lab.
 *
 * Rendering-only helpers in the Systems visual language: deep-ink stage,
 * luminous curves, hairline structure, chip-backed labels that never sit
 * naked on top of a curve. Every value drawn through these helpers comes
 * from backend-exported samples — nothing mathematical is computed here.
 */
import { theme } from "../../design/theme";

export type Area = { x: number; y: number; width: number; height: number };
export type Range = readonly [number, number];

/** Data accents shared by all four lesson scenes (chrome stays in tokens.css). */
export const palette = {
  /** The original function f: quiet foreground reference. */
  target: "rgba(232, 237, 242, 0.62)",
  targetFaint: "rgba(232, 237, 242, 0.3)",
  /** The luminous primary object (partial sum, convolution output, Re f). */
  amber: "#f0b46a",
  amberStrong: "#f6cd92",
  amberDim: "rgba(240, 180, 106, 0.3)",
  amberFill: "rgba(240, 180, 106, 0.2)",
  /** Secondary structure (kernel, frequency domain, residual leg). */
  cool: "#6fb6c9",
  coolStrong: "#8fd0e2",
  coolDim: "rgba(111, 182, 201, 0.3)",
  coolFill: "rgba(111, 182, 201, 0.16)",
  /** Residuals and signed/negative material. */
  rose: "#e07a9f",
  roseDim: "rgba(224, 122, 159, 0.35)",
  roseFill: "rgba(224, 122, 159, 0.18)",
  faint: "rgba(232, 237, 242, 0.14)",
  guide: "rgba(232, 237, 242, 0.26)",
} as const;

export const fonts = {
  mono: '500 11px "IBM Plex Mono", ui-monospace, monospace',
  monoSmall: '500 10px "IBM Plex Mono", ui-monospace, monospace',
  sans: '600 12px "IBM Plex Sans", system-ui, sans-serif',
} as const;

export function prepareCanvas(canvas: HTMLCanvasElement): {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
} {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.floor(canvas.clientWidth));
  const height = Math.max(1, Math.floor(canvas.clientHeight));
  if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
    canvas.width = Math.floor(width * ratio);
    canvas.height = Math.floor(height * ratio);
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Fourier canvas context is unavailable.");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { ctx, width, height };
}

/** The deep-ink stage: soft diagonal gradient, no graph paper, no frames. */
export function drawStage(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, theme.ink900);
  gradient.addColorStop(0.55, theme.ink800);
  gradient.addColorStop(1, theme.ink850);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  // A faint center lift so luminous curves sit in a shallow pool of light.
  const glow = ctx.createRadialGradient(
    width * 0.5,
    height * 0.42,
    0,
    width * 0.5,
    height * 0.42,
    Math.max(width, height) * 0.75,
  );
  glow.addColorStop(0, "rgba(111, 182, 201, 0.05)");
  glow.addColorStop(1, "rgba(111, 182, 201, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
}

export function extent(values: readonly number[], includeZero = true, pad = 0.14): [number, number] {
  let low = includeZero ? 0 : Infinity;
  let high = includeZero ? 0 : -Infinity;
  for (const value of values) {
    if (Number.isFinite(value)) {
      if (value < low) low = value;
      if (value > high) high = value;
    }
  }
  if (!Number.isFinite(low) || !Number.isFinite(high) || low === high) {
    return [low - 1, high + 1];
  }
  const padding = (high - low) * pad;
  return [low - padding, high + padding];
}

export function mergedExtent(series: readonly (readonly number[])[], includeZero = true): [number, number] {
  let low = includeZero ? 0 : Infinity;
  let high = includeZero ? 0 : -Infinity;
  for (const values of series) {
    const [seriesLow, seriesHigh] = extent(values, includeZero, 0);
    low = Math.min(low, seriesLow);
    high = Math.max(high, seriesHigh);
  }
  if (low === high) return [low - 1, high + 1];
  const padding = (high - low) * 0.14;
  return [low - padding, high + padding];
}

export function sampleX(area: Area, index: number, count: number): number {
  return area.x + (index / Math.max(1, count - 1)) * area.width;
}

export function valueY(area: Area, range: Range, value: number): number {
  const [low, high] = range;
  return area.y + area.height - ((value - low) / (high - low)) * area.height;
}

export type StrokeOptions = {
  color: string;
  width?: number;
  alpha?: number;
  glow?: boolean;
  dash?: readonly number[];
  /** Draw only samples with index <= upTo (fractional: interpolates last px). */
  upTo?: number;
};

export function strokeSeries(
  ctx: CanvasRenderingContext2D,
  area: Area,
  values: readonly number[],
  range: Range,
  options: StrokeOptions,
): void {
  const count = values.length;
  if (count < 2) return;
  const limit = options.upTo === undefined ? count - 1 : Math.max(0, Math.min(count - 1, options.upTo));
  ctx.save();
  ctx.globalAlpha = options.alpha ?? 1;
  ctx.strokeStyle = options.color;
  ctx.lineWidth = options.width ?? 2;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (options.dash) ctx.setLineDash([...options.dash]);
  if (options.glow) {
    ctx.shadowColor = options.color;
    ctx.shadowBlur = 12;
  }
  ctx.beginPath();
  const whole = Math.floor(limit);
  for (let index = 0; index <= whole; index += 1) {
    const x = sampleX(area, index, count);
    const y = valueY(area, range, values[index]);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  const fraction = limit - whole;
  if (fraction > 0 && whole + 1 < count) {
    const x = sampleX(area, whole + fraction, count);
    const y = valueY(
      area,
      range,
      values[whole] + (values[whole + 1] - values[whole]) * fraction,
    );
    ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

/** Area fill from a curve to the zero line; negative lobes read as signed. */
export function fillToZero(
  ctx: CanvasRenderingContext2D,
  area: Area,
  values: readonly number[],
  range: Range,
  positiveColor: string,
  negativeColor?: string,
): void {
  const count = values.length;
  if (count < 2) return;
  const zeroY = valueY(area, range, 0);
  const trace = (predicate: (value: number) => boolean, color: string) => {
    ctx.beginPath();
    ctx.moveTo(area.x, zeroY);
    for (let index = 0; index < count; index += 1) {
      const value = predicate(values[index]) ? values[index] : 0;
      ctx.lineTo(sampleX(area, index, count), valueY(area, range, value));
    }
    ctx.lineTo(area.x + area.width, zeroY);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  trace((value) => value >= 0, positiveColor);
  trace((value) => value < 0, negativeColor ?? positiveColor);
}

/** The quiet zero baseline that replaces plot boxes. */
export function zeroLine(ctx: CanvasRenderingContext2D, area: Area, range: Range): void {
  const y = valueY(area, range, 0);
  if (y < area.y - 1 || y > area.y + area.height + 1) return;
  ctx.save();
  ctx.strokeStyle = palette.faint;
  ctx.lineWidth = 1;
  ctx.setLineDash([1, 5]);
  ctx.beginPath();
  ctx.moveTo(area.x, y);
  ctx.lineTo(area.x + area.width, y);
  ctx.stroke();
  ctx.restore();
}

export function verticalGuide(
  ctx: CanvasRenderingContext2D,
  x: number,
  top: number,
  bottom: number,
  color: string = palette.guide,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.lineTo(x, bottom);
  ctx.stroke();
  ctx.restore();
}

export function dot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  radius = 3.5,
  glow = true,
): void {
  ctx.save();
  if (glow) {
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function ring(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, radius = 7): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export type ChipOptions = {
  color?: string;
  align?: CanvasTextAlign;
  font?: string;
};

/**
 * A label on a translucent ink chip, clamped to the canvas, so text never
 * collides illegibly with curves or gets clipped at the edges.
 */
export function chip(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  canvasWidth: number,
  options: ChipOptions = {},
): void {
  ctx.save();
  ctx.font = options.font ?? fonts.mono;
  const metrics = ctx.measureText(text);
  const padX = 6;
  const width = metrics.width + padX * 2;
  const height = 18;
  let left = x;
  if (options.align === "center") left = x - width / 2;
  else if (options.align === "right") left = x - width;
  left = Math.max(2, Math.min(canvasWidth - width - 2, left));
  const top = Math.max(2, y - height / 2);
  ctx.fillStyle = "rgba(13, 17, 23, 0.72)";
  ctx.beginPath();
  ctx.roundRect(left, top, width, height, 4);
  ctx.fill();
  ctx.fillStyle = options.color ?? theme.textMuted;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, left + padX, top + height / 2 + 0.5);
  ctx.restore();
}

/** A small unchipped axis caption for empty margins (never over curves). */
export function caption(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: CanvasTextAlign = "left",
  color = theme.textFaint,
): void {
  ctx.save();
  ctx.font = fonts.monoSmall;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, x, y);
  ctx.restore();
}

export type LegendEntry = { label: string; color: string };

/** A single row of swatch + label pairs above a plot area. */
export function legend(
  ctx: CanvasRenderingContext2D,
  entries: readonly LegendEntry[],
  x: number,
  y: number,
): void {
  ctx.save();
  ctx.font = fonts.monoSmall;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  let cursor = x;
  for (const entry of entries) {
    ctx.fillStyle = entry.color;
    ctx.beginPath();
    ctx.arc(cursor + 3, y, 3, 0, Math.PI * 2);
    ctx.fill();
    cursor += 11;
    ctx.fillStyle = theme.textMuted;
    ctx.fillText(entry.label, cursor, y + 0.5);
    cursor += ctx.measureText(entry.label).width + 16;
  }
  ctx.restore();
}

export function clampIndex(value: number, length: number): number {
  return Math.max(0, Math.min(length - 1, value));
}

/** Linear interpolation between two aligned exported sample arrays (display only). */
export function mixSeries(a: readonly number[], b: readonly number[], t: number): number[] {
  if (t <= 0) return [...a];
  if (t >= 1) return [...b];
  const result = new Array<number>(a.length);
  for (let index = 0; index < a.length; index += 1) {
    result[index] = a[index] + (b[index] - a[index]) * t;
  }
  return result;
}
