/**
 * Step bookkeeping of a counterexample trace for the player. Display only:
 * where the trace leaves the safe set is exported (`trace.exit`), never inferred.
 */

import type { FigureTrace, Point } from "./contract.gen";

/** Steps 0..n-1 are the samples; a between-samples exit adds one final step. */
export function stepCount(trace: FigureTrace): number {
  return trace.samples.length + (trace.exit.at === "between" ? 1 : 0);
}

export function exitStep(trace: FigureTrace): number {
  return trace.exit.at === "sample" ? trace.exit.index : trace.samples.length;
}

export function clampStep(trace: FigureTrace, step: number): number {
  return Math.max(0, Math.min(stepCount(trace) - 1, Math.round(step)));
}

/** The 2-D point drawn for a step. */
export function stepPoint(trace: FigureTrace, step: number): Point | null {
  if (step < trace.samples.length) return trace.sampleAxes[step] ?? null;
  return trace.exit.at === "between" ? trace.exit.point : null;
}

export function exitPoint(trace: FigureTrace): Point | null {
  return trace.exit.at === "sample" ? (trace.sampleAxes[trace.exit.index] ?? null) : trace.exit.point;
}
