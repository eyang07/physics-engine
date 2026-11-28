/**
 * FE-072 — scalar field-density mode surface.
 *
 * Renders the backend-exported field configuration as a time-vs-space mode
 * surface. The viewer projects sampled frames only; it does not solve or step a
 * PDE. The conservation residual is handled by the companion readout module.
 */
import type { ScalarFieldSeries } from "../data/trajectory";
import { scalarScale, viridis } from "../design/colormaps";
import { theme } from "../design/theme";
import { drawStageBackground } from "../pendulumCanvas";
import type { Sample } from "../playback";
import { clamp } from "../util";

type Point = { x: number; y: number };

type SurfaceFrame = {
  series: ScalarFieldSeries;
  amplitude: number;
  timeIndex: number;
};

function setupCanvas(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const pixelRatio = window.devicePixelRatio || 1;
  ctx.canvas.width = Math.max(1, Math.floor(width * pixelRatio));
  ctx.canvas.height = Math.max(1, Math.floor(height * pixelRatio));
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
}

function maxAmplitude(series: ScalarFieldSeries): number {
  let amplitude = 0;
  for (const frame of series.values) {
    for (const value of frame) {
      const magnitude = Math.abs(value);
      if (Number.isFinite(magnitude) && magnitude > amplitude) {
        amplitude = magnitude;
      }
    }
  }
  return amplitude > 1e-9 ? amplitude : 1;
}

function surfaceFrame(series: ScalarFieldSeries, sample: Sample): SurfaceFrame {
  return {
    series,
    amplitude: maxAmplitude(series),
    timeIndex: clamp(sample.index, 0, series.values.length - 1),
  };
}

function project(
  width: number,
  height: number,
  frame: SurfaceFrame,
  timeIndex: number,
  spaceIndex: number,
  value: number,
): Point {
  const t = frame.series.values.length > 1 ? timeIndex / (frame.series.values.length - 1) : 0;
  const x = frame.series.axis.length > 1 ? spaceIndex / (frame.series.axis.length - 1) : 0;
  const centerX = width * 0.5;
  const baseY = height * 0.68;
  const planeWidth = Math.min(width * 0.72, 720);
  const planeDepth = Math.min(height * 0.28, 190);
  const heightScale = Math.min(height * 0.28, 170);
  const isoX = centerX + (x - 0.5) * planeWidth + (t - 0.5) * planeDepth * 0.54;
  const isoY = baseY + (t - 0.5) * planeDepth - (value / frame.amplitude) * heightScale;
  return { x: isoX, y: isoY };
}

function drawSurface(ctx: CanvasRenderingContext2D, width: number, height: number, frame: SurfaceFrame): void {
  const series = frame.series;
  const scale = scalarScale(viridis, [-frame.amplitude, frame.amplitude]);
  const timeStep = Math.max(1, Math.floor(series.values.length / 40));
  const spaceStep = Math.max(1, Math.floor(series.axis.length / 44));

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let ti = 0; ti < series.values.length; ti += timeStep) {
    const phase = ti / Math.max(1, series.values.length - 1);
    ctx.globalAlpha = 0.28 + phase * 0.52;
    ctx.lineWidth = ti === frame.timeIndex ? 2.4 : 1.05;
    ctx.strokeStyle = ti === frame.timeIndex ? theme.accentStrong : "rgba(232, 237, 242, 0.28)";
    ctx.beginPath();
    for (let xi = 0; xi < series.axis.length; xi += spaceStep) {
      const point = project(width, height, frame, ti, xi, series.values[ti][xi]);
      if (xi === 0) {
        ctx.moveTo(point.x, point.y);
      } else {
        ctx.lineTo(point.x, point.y);
      }
    }
    ctx.stroke();
  }

  for (let xi = 0; xi < series.axis.length; xi += Math.max(spaceStep * 3, 1)) {
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = "rgba(111, 182, 201, 0.32)";
    ctx.beginPath();
    for (let ti = 0; ti < series.values.length; ti += timeStep) {
      const point = project(width, height, frame, ti, xi, series.values[ti][xi]);
      if (ti === 0) {
        ctx.moveTo(point.x, point.y);
      } else {
        ctx.lineTo(point.x, point.y);
      }
    }
    ctx.stroke();
  }

  const active = series.values[frame.timeIndex];
  ctx.globalAlpha = 1;
  ctx.lineWidth = 3.4;
  ctx.strokeStyle = theme.accent;
  ctx.shadowColor = theme.accent;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  for (let xi = 0; xi < series.axis.length; xi += 1) {
    const point = project(width, height, frame, frame.timeIndex, xi, active[xi]);
    if (xi === 0) {
      ctx.moveTo(point.x, point.y);
    } else {
      ctx.lineTo(point.x, point.y);
    }
  }
  ctx.stroke();
  ctx.shadowBlur = 0;

  for (let xi = 0; xi < series.axis.length; xi += Math.max(1, Math.floor(series.axis.length / 14))) {
    const value = active[xi];
    const point = project(width, height, frame, frame.timeIndex, xi, value);
    ctx.fillStyle = scale.css(value);
    ctx.beginPath();
    ctx.arc(point.x, point.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawFrameLabels(ctx: CanvasRenderingContext2D, width: number, height: number, frame: SurfaceFrame): void {
  const origin = project(width, height, frame, 0, 0, 0);
  const timeEnd = project(width, height, frame, frame.series.values.length - 1, 0, 0);
  const spaceEnd = project(width, height, frame, 0, frame.series.axis.length - 1, 0);

  ctx.save();
  ctx.strokeStyle = theme.hairlineStrong;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(origin.x, origin.y);
  ctx.lineTo(timeEnd.x, timeEnd.y);
  ctx.moveTo(origin.x, origin.y);
  ctx.lineTo(spaceEnd.x, spaceEnd.y);
  ctx.stroke();

  ctx.fillStyle = theme.textMuted;
  ctx.font = '13px "IBM Plex Sans", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.fillText("time", timeEnd.x + 24, timeEnd.y + 18);
  ctx.fillText(frame.series.coordinate, spaceEnd.x, spaceEnd.y + 26);
  ctx.fillText("field configuration", width * 0.5, Math.max(42, height * 0.1));
  ctx.restore();
}

export function drawScalarFieldDensityScene(
  ctx: CanvasRenderingContext2D,
  series: ScalarFieldSeries,
  sample: Sample,
  width: number,
  height: number,
): void {
  setupCanvas(ctx, width, height);
  drawStageBackground(ctx, width, height);

  const frame = surfaceFrame(series, sample);
  drawSurface(ctx, width, height, frame);
  drawFrameLabels(ctx, width, height, frame);
}
