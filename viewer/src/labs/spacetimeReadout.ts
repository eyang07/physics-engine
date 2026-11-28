import { invariantResiduals, type Trajectory } from "../data/trajectory";
import type { Sample } from "../playback";
import { clamp } from "../util";

type NumberSeries = readonly number[];

export type SpacetimeReadoutSnapshot = {
  properPhase: number;
  coordinatePhase: number;
  properTrend: string;
  coordinateTrend: string;
  intervalTrend: string;
  measuredLabel: string;
};

export type SpacetimeReadout = {
  readonly element: HTMLElement;
  update(snapshot: SpacetimeReadoutSnapshot | null): void;
  hide(): void;
  dispose(): void;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function numberSeries(value: unknown): NumberSeries | null {
  return Array.isArray(value) && value.length > 1 && value.every((item) => typeof item === "number")
    ? (value as number[])
    : null;
}

function firstFiniteDelta(series: NumberSeries, index: number): number {
  const current = series[clamp(index, 0, series.length - 1)];
  const origin = series[0];
  return Number.isFinite(current) && Number.isFinite(origin) ? Math.abs(current - origin) : 0;
}

function finalFiniteDelta(series: NumberSeries): number {
  return firstFiniteDelta(series, series.length - 1);
}

function wordForPhase(phase: number): string {
  if (phase < 0.08) return "beginning";
  if (phase < 0.36) return "early";
  if (phase < 0.68) return "midway";
  if (phase < 0.94) return "late";
  return "complete";
}

function intervalTrend(data: Trajectory, seriesName: string | undefined): string {
  const residual = invariantResiduals(data).find(
    (item) => item.series === seriesName || item.name === seriesName,
  );
  const relative = residual?.maxRelative;
  const absolute = residual?.maxAbs;
  if (relative === 0 || absolute === 0) {
    return "flat along the exported worldline";
  }
  if ((relative !== undefined && relative < 1e-9) || (absolute !== undefined && absolute < 1e-9)) {
    return "steady within rollout precision";
  }
  if ((relative !== undefined && relative < 1e-6) || (absolute !== undefined && absolute < 1e-6)) {
    return "small measured drift";
  }
  return "measured drift visible";
}

export function spacetimeReadoutSnapshot(
  data: Trajectory,
  sample: Sample,
): SpacetimeReadoutSnapshot | null {
  const metadata = asRecord(data.metadata);
  const worldline = asRecord(metadata?.worldline);
  if (!worldline) {
    return null;
  }
  const pointCoordinateTime = Array.isArray(worldline.points)
    ? worldline.points.map((point) => (Array.isArray(point) ? point[0] : undefined))
    : undefined;

  const proper =
    numberSeries(worldline.properTime) ??
    numberSeries(data.series?.proper_time) ??
    numberSeries(data.time);
  const coordinate =
    numberSeries(worldline.coordinateTimeSamples) ??
    numberSeries(data.series?.coordinate_time) ??
    numberSeries(pointCoordinateTime);
  if (!proper || !coordinate) {
    return null;
  }

  const index = clamp(sample.index, 0, Math.min(proper.length, coordinate.length) - 1);
  const properDelta = firstFiniteDelta(proper, index);
  const coordinateDelta = firstFiniteDelta(coordinate, index);
  const finalScale = Math.max(finalFiniteDelta(coordinate), finalFiniteDelta(proper), 1e-9);
  const properPhase = clamp(properDelta / finalScale, 0, 1);
  const coordinatePhase = clamp(coordinateDelta / finalScale, 0, 1);
  const intervalSeries =
    typeof worldline.intervalRateSeries === "string" ? worldline.intervalRateSeries : "proper_interval_rate";

  return {
    properPhase,
    coordinatePhase,
    properTrend: wordForPhase(properPhase),
    coordinateTrend: wordForPhase(coordinatePhase),
    intervalTrend: intervalTrend(data, intervalSeries),
    measuredLabel: "measured conserved",
  };
}

function buildLane(labelText: string, className: string) {
  const lane = document.createElement("div");
  lane.className = `spacetime-readout__lane ${className}`;

  const label = document.createElement("span");
  label.className = "spacetime-readout__lane-label";
  label.textContent = labelText;

  const track = document.createElement("span");
  track.className = "spacetime-readout__track";
  track.setAttribute("aria-hidden", "true");

  const fill = document.createElement("span");
  fill.className = "spacetime-readout__fill";
  track.append(fill);

  const state = document.createElement("span");
  state.className = "spacetime-readout__state";

  lane.append(label, track, state);
  return { lane, fill, state };
}

export function createSpacetimeReadout(): SpacetimeReadout {
  const element = document.createElement("aside");
  element.className = "spacetime-readout";
  element.hidden = true;
  element.setAttribute("aria-label", "Spacetime measured readout");

  const head = document.createElement("div");
  head.className = "spacetime-readout__head";

  const title = document.createElement("p");
  title.className = "spacetime-readout__title";
  title.textContent = "Invariant interval";

  const measured = document.createElement("span");
  measured.className = "spacetime-readout__measured";

  head.append(title, measured);

  const interval = document.createElement("p");
  interval.className = "spacetime-readout__interval";

  const coordinate = buildLane("coordinate time", "spacetime-readout__lane--coordinate");
  const proper = buildLane("proper time", "spacetime-readout__lane--proper");
  const lanes = document.createElement("div");
  lanes.className = "spacetime-readout__lanes";
  lanes.append(coordinate.lane, proper.lane);

  element.append(head, interval, lanes);

  return {
    element,
    update(snapshot: SpacetimeReadoutSnapshot | null): void {
      if (!snapshot) {
        element.hidden = true;
        return;
      }
      measured.textContent = snapshot.measuredLabel;
      interval.textContent = snapshot.intervalTrend;
      coordinate.fill.style.transform = `scaleX(${snapshot.coordinatePhase})`;
      proper.fill.style.transform = `scaleX(${snapshot.properPhase})`;
      coordinate.state.textContent = snapshot.coordinateTrend;
      proper.state.textContent = snapshot.properTrend;
      element.hidden = false;
    },
    hide(): void {
      element.hidden = true;
    },
    dispose(): void {
      element.remove();
    },
  };
}
