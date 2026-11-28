import { useEffect, useRef, useState } from "react";
import {
  contourLevels,
  createPlot,
  drawAxes,
  drawContours,
  drawGrid,
  drawHeatmap,
  drawPoints,
  drawPolyline,
  drawVectorStrokes,
  extent,
  fieldColor,
  fillBackground,
  formatTick,
  observeWidth,
  parseColor,
  prepareCanvas,
  readPalette,
  type Plot,
  type PlotPalette,
} from "../figure";
import type { Figure, FigureTrace } from "./contract.gen";
import { exitPoint, exitStep, stepPoint } from "./trace";
import { useThemeVersion } from "./util";

export type Layer = "vectors" | "curves" | "trajectories" | "traces";

export interface FigureView {
  field: string | null;
  layers: ReadonlySet<Layer>;
  trace: number;
  step: number | null;
}

const MARGIN = { top: 28, right: 14, bottom: 46, left: 52 };

function drawField(plot: Plot, palette: PlotPalette, figure: Figure, name: string) {
  const grid = figure.fields[name];
  if (!grid) return;
  const xr = figure.axes[0].range as [number, number];
  const yr = figure.axes[1].range as [number, number];
  if (figure.fieldKinds[name] === "indicator") {
    const fill = parseColor(palette.setFill);
    drawHeatmap(plot, grid, xr, yr, (v) => (v >= 0.5 ? fill : null), false);
    drawContours(plot, grid, [0.5], xr, yr, palette.setEdge, 1.5);
    return;
  }
  const range = extent(grid);
  if (!range) return;
  drawHeatmap(plot, grid, xr, yr, fieldColor(palette, range[0], range[1]));
  drawContours(plot, grid, contourLevels(range[0], range[1], 9), xr, yr, palette.axis, 0.8);
  if (range[0] < 0 && range[1] > 0) drawContours(plot, grid, [0], xr, yr, palette.text, 1.4, [5, 3]);
}

function drawTrace(plot: Plot, palette: PlotPalette, trace: FigureTrace, step: number | null) {
  const upto = step ?? exitStep(trace);
  trace.arcs.forEach((arc, j) => {
    drawPolyline(plot, arc, { color: palette.traceFaint, width: 2 });
    if (j < upto) drawPolyline(plot, arc, { color: palette.trace, width: 2.5 });
  });
  trace.sampleAxes.forEach((p, k) => {
    drawPoints(plot, [p], { color: palette.trace, radius: 3.5, alpha: k <= upto ? 1 : 0.35 });
  });
  const exit = exitPoint(trace);
  if (exit) {
    drawPoints(plot, [exit], { color: null, radius: 9, ring: palette.exit, ringWidth: 2 });
    const [ex, ey] = exit;
    if (ex !== null && ey !== null) {
      const { ctx } = plot;
      ctx.save();
      ctx.fillStyle = palette.exit;
      ctx.font = `600 11px ${palette.fontSans}`;
      ctx.textBaseline = "bottom";
      const px = plot.x(ex);
      const left = px > plot.area.left + plot.area.width - 60;
      ctx.textAlign = left ? "right" : "left";
      ctx.fillText("exit", px + (left ? -12 : 12), plot.y(ey) - 6);
      ctx.restore();
    }
  }
  if (step !== null) {
    const current = stepPoint(trace, step);
    if (current) drawPoints(plot, [current], { color: palette.highlight, radius: 5, ring: palette.text, ringWidth: 1.5 });
  }
}

function draw(canvas: HTMLCanvasElement, width: number, height: number, figure: Figure, view: FigureView) {
  const ctx = prepareCanvas(canvas, width, height);
  if (!ctx) return;
  const palette = readPalette(canvas);
  const [ax, ay] = figure.axes;
  const plot = createPlot(ctx, width, height, ax.range as [number, number], ay.range as [number, number], MARGIN);
  fillBackground(plot, palette.background);
  drawGrid(plot, palette);
  if (view.field) drawField(plot, palette, figure, view.field);
  const xr = ax.range as [number, number];
  const yr = ay.range as [number, number];
  if (view.layers.has("vectors") && figure.vectorField) {
    // About one stroke per 24 px, whatever the canvas width.
    const n = figure.vectorField[0][0]?.length ?? 2;
    const stride = Math.max(2, Math.ceil((24 * (n - 1)) / plot.area.width));
    drawVectorStrokes(plot, figure.vectorField[0], figure.vectorField[1], xr, yr, palette.vector, stride);
  }
  if (view.layers.has("trajectories")) {
    for (const t of figure.trajectories) {
      if (t.label === "measured") {
        drawPolyline(plot, t.points, { color: palette.measured, width: 1.25, alpha: 0.9 });
        drawPoints(plot, t.points.slice(0, 1), { color: palette.measured, radius: 3 });
      } else {
        for (const arc of t.arcs) drawPolyline(plot, arc, { color: palette.simulated, width: 1.5 });
        drawPoints(plot, t.sampleAxes, { color: palette.simulated, radius: 2.5 });
      }
    }
  }
  if (view.layers.has("curves")) {
    figure.curves.forEach((curve, k) => {
      const color = palette.categorical[k % palette.categorical.length];
      for (const line of curve.polylines) {
        drawPolyline(plot, line, { color, width: 2, dash: curve.kind === "polygon" ? [7, 4] : [] });
      }
    });
  }
  if (view.layers.has("traces")) {
    figure.traces.forEach((trace, k) => drawTrace(plot, palette, trace, k === view.trace ? view.step : null));
  }
  drawAxes(plot, palette, { x: ax.name, y: ay.name }, {}, false);
}

/** A text alternative for the canvas: what is drawn, from the exported block. */
export function describeFigure(figure: Figure, view: FigureView): string {
  const [ax, ay] = figure.axes;
  const range = (r: Figure["axes"][number]["range"]) => `${formatTick(r[0] ?? 0)} to ${formatTick(r[1] ?? 0)}`;
  const parts = [`State-space slice: ${ax.name} from ${range(ax.range)} (horizontal), ${ay.name} from ${range(ay.range)} (vertical).`];
  if (view.field) {
    parts.push(
      figure.fieldKinds[view.field] === "indicator"
        ? `Shaded: the set where ${view.field} holds.`
        : `Heat map and contour lines of ${view.field}.`,
    );
  }
  if (view.layers.has("vectors") && figure.vectorField) parts.push("Short strokes show the direction of the vector field.");
  if (view.layers.has("curves") && figure.curves.length) parts.push(`Curves: ${figure.curves.map((c) => c.label).join("; ")}.`);
  if (view.layers.has("trajectories") && figure.trajectories.length) {
    const measured = figure.trajectories.filter((t) => t.label === "measured").length;
    const simulated = figure.trajectories.length - measured;
    parts.push(
      [measured ? `${measured} measured trajectories (numerical integration)` : "", simulated ? `${simulated} simulated sampled run(s)` : ""]
        .filter(Boolean)
        .join(" and ") + ".",
    );
  }
  if (view.layers.has("traces")) {
    figure.traces.forEach((t) => {
      parts.push(
        `Counterexample trace with ${t.samples.length} sample(s); it leaves the safe set ` +
          (t.exit.at === "sample" ? `at sample ${t.exit.index}.` : `between samples, τ = ${t.exit.tau} after sample ${t.exit.interval}.`),
      );
    });
  }
  return parts.join(" ");
}

export function StateSpaceFigure({ figure, view, label }: { figure: Figure; view: FigureView; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const theme = useThemeVersion();
  useEffect(() => (host.current ? observeWidth(host.current, setWidth) : undefined), []);
  const height = Math.round(Math.max(240, Math.min(width * 0.72, 460)));
  useEffect(() => {
    if (canvas.current && width > 0) draw(canvas.current, width, height, figure, view);
  }, [figure, view, width, height, theme]);
  return (
    <div ref={host} className="lab-canvas-host">
      <canvas ref={canvas} className="lab-canvas" role="img" aria-label={`${label}. ${describeFigure(figure, view)}`} />
    </div>
  );
}
