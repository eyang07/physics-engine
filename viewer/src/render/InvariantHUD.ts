/**
 * FE-088 — the on-stage invariant HUD.
 *
 * A compact, collapsible corner overlay that reads the playhead value of every
 * exported `Trajectory.series` channel (conserved quantities like H or L, and
 * BE-109's measured margins / control magnitudes). It is honest by
 * construction: every number and sparkline is the exported series sampled at
 * the current index — nothing is recomputed, integrated, or extrapolated in
 * TypeScript, and a trajectory with no exported series shows no HUD.
 *
 * Like the scalar/body legends it is a plain DOM overlay appended to the
 * stage, so it sits over both the 2D canvas lenses and the three.js scenes.
 * The cinematic mode (FE-089) hides it with the rest of the stage chrome.
 */
import type { Trajectory } from "../data/trajectory";

type SeriesRow = {
  values: number[];
  valueNode: HTMLElement;
  canvas: HTMLCanvasElement;
  /** Pre-rendered sparkline curve; per-frame updates blit this + a playhead dot. */
  backing: HTMLCanvasElement;
  min: number;
  max: number;
};

export interface InvariantHUD {
  /** The overlay element; append it to the stage container once. */
  readonly element: HTMLElement;
  /** Bind the HUD to a trajectory's exported series (empty hides the HUD). */
  setTrajectory(trajectory: Trajectory | null): void;
  /** Move the playhead readout to an exported sample index. */
  update(index: number): void;
  show(): void;
  hide(): void;
  dispose(): void;
}

const SPARK_WIDTH = 96;
const SPARK_HEIGHT = 22;

// "safety_margin" -> "safety margin", "metricNorm" -> "metric norm", but keep
// symbol-like channel names ("H", "ell", "p_z", "L_z") exactly as exported —
// lowercasing a Hamiltonian's H would misname it.
function humanizeSeriesName(name: string): string {
  const words = name.split(/[_-]+/);
  if (words.length > 1 && words.every((word) => word.length >= 2)) {
    return words.join(" ").toLowerCase();
  }
  if (words.length === 1 && /[a-z0-9][A-Z]/.test(name)) {
    return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  }
  return name;
}

// Adaptive precision: enough digits to see conservation hold (or drift), no
// scientific noise for ordinary magnitudes.
function formatValue(value: number): string {
  if (!Number.isFinite(value)) {
    return "—";
  }
  const magnitude = Math.abs(value);
  if (magnitude !== 0 && (magnitude >= 10_000 || magnitude < 0.001)) {
    return value.toExponential(3);
  }
  return value.toPrecision(4);
}

function renderSparkline(values: number[], min: number, max: number): HTMLCanvasElement {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement("canvas");
  canvas.width = SPARK_WIDTH * ratio;
  canvas.height = SPARK_HEIGHT * ratio;
  const context = canvas.getContext("2d");
  if (!context) {
    return canvas;
  }
  context.scale(ratio, ratio);
  const span = max - min;
  const pad = 2;
  const innerHeight = SPARK_HEIGHT - pad * 2;
  context.strokeStyle = "rgba(111, 182, 201, 0.75)";
  context.lineWidth = 1.2;
  context.beginPath();
  for (let index = 0; index < values.length; index += 1) {
    const x = (index / Math.max(1, values.length - 1)) * SPARK_WIDTH;
    // A constant series (span 0) draws as a midline — conservation at a glance.
    const unit = span > 0 ? (values[index] - min) / span : 0.5;
    const y = pad + (1 - unit) * innerHeight;
    if (index === 0) {
      context.moveTo(x, y);
    } else {
      context.lineTo(x, y);
    }
  }
  context.stroke();
  return canvas;
}

export function createInvariantHUD(): InvariantHUD {
  const element = document.createElement("aside");
  element.className = "invariant-hud";
  element.hidden = true;
  element.setAttribute("aria-label", "Exported series readout");

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "invariant-hud__toggle";
  const marker = document.createElement("span");
  marker.className = "invariant-hud__disclosure";
  marker.textContent = "▾";
  const title = document.createElement("span");
  title.textContent = "measured series";
  toggle.append(marker, title);

  const body = document.createElement("div");
  body.className = "invariant-hud__body";

  toggle.addEventListener("click", () => {
    const collapsed = element.classList.toggle("invariant-hud--collapsed");
    marker.textContent = collapsed ? "▸" : "▾";
  });

  element.append(toggle, body);

  let rows: SeriesRow[] = [];
  let lastIndex = -1;

  function setTrajectory(trajectory: Trajectory | null): void {
    body.replaceChildren();
    rows = [];
    lastIndex = -1;
    const series = trajectory?.series;
    const entries = series ? Object.entries(series).filter(([, values]) => values.length > 0) : [];
    if (entries.length === 0) {
      element.hidden = true;
      return;
    }
    for (const [name, values] of entries) {
      const row = document.createElement("div");
      row.className = "invariant-hud__row";

      const label = document.createElement("span");
      label.className = "invariant-hud__label";
      label.textContent = humanizeSeriesName(name);

      const canvas = document.createElement("canvas");
      canvas.className = "invariant-hud__spark";
      canvas.width = SPARK_WIDTH * Math.min(window.devicePixelRatio || 1, 2);
      canvas.height = SPARK_HEIGHT * Math.min(window.devicePixelRatio || 1, 2);
      canvas.style.width = `${SPARK_WIDTH}px`;
      canvas.style.height = `${SPARK_HEIGHT}px`;

      const valueNode = document.createElement("span");
      valueNode.className = "invariant-hud__value";

      let min = Infinity;
      let max = -Infinity;
      for (const value of values) {
        if (Number.isFinite(value)) {
          min = Math.min(min, value);
          max = Math.max(max, value);
        }
      }
      if (!Number.isFinite(min)) {
        min = 0;
        max = 0;
      }

      row.append(label, canvas, valueNode);
      body.append(row);
      rows.push({
        values,
        valueNode,
        canvas,
        backing: renderSparkline(values, min, max),
        min,
        max,
      });
    }
    update(0);
  }

  function update(index: number): void {
    if (rows.length === 0 || index === lastIndex) {
      return;
    }
    lastIndex = index;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    for (const row of rows) {
      const clamped = Math.min(Math.max(0, index), row.values.length - 1);
      const value = row.values[clamped];
      row.valueNode.textContent = formatValue(value);

      const context = row.canvas.getContext("2d");
      if (!context) {
        continue;
      }
      context.clearRect(0, 0, row.canvas.width, row.canvas.height);
      context.drawImage(row.backing, 0, 0);
      // Playhead dot at the current sample on the exported curve.
      const span = row.max - row.min;
      const unit = span > 0 ? (value - row.min) / span : 0.5;
      const x = (clamped / Math.max(1, row.values.length - 1)) * SPARK_WIDTH * ratio;
      const y = (2 + (1 - unit) * (SPARK_HEIGHT - 4)) * ratio;
      context.fillStyle = "#f0b46a";
      context.beginPath();
      context.arc(x, y, 2 * ratio, 0, Math.PI * 2);
      context.fill();
    }
  }

  return {
    element,
    setTrajectory,
    update,
    show() {
      if (rows.length > 0) {
        element.hidden = false;
      }
    },
    hide() {
      element.hidden = true;
    },
    dispose() {
      element.remove();
    },
  };
}
