/**
 * Linear scales and "nice" ticks for the 2-D plot kit. Pure functions: no DOM.
 */

export interface LinearScale {
  (value: number): number;
  readonly domain: readonly [number, number];
  readonly range: readonly [number, number];
  invert(pixel: number): number;
  ticks(count?: number): number[];
}

export function linearScale(domain: readonly [number, number], range: readonly [number, number]): LinearScale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0 || 1;
  const map = ((value: number) => r0 + ((value - d0) / span) * (r1 - r0)) as LinearScale;
  Object.defineProperties(map, {
    domain: { value: [d0, d1] as const },
    range: { value: [r0, r1] as const },
  });
  map.invert = (pixel: number) => d0 + ((pixel - r0) / (r1 - r0 || 1)) * span;
  map.ticks = (count = 5) => niceTicks(Math.min(d0, d1), Math.max(d0, d1), count);
  return map;
}

/** Step of 1, 2 or 5 times a power of ten, so that about `count` ticks span [lo, hi]. */
export function tickStep(lo: number, hi: number, count: number): number {
  const raw = (hi - lo) / Math.max(1, count);
  if (!(raw > 0) || !Number.isFinite(raw)) return 0;
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  const fraction = raw / power;
  const nice = fraction >= 7.5 ? 10 : fraction >= 3.5 ? 5 : fraction >= 1.5 ? 2 : 1;
  return nice * power;
}

/** Multiples of `tickStep` inside [lo, hi] (inclusive, up to rounding). */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  const step = tickStep(lo, hi, count);
  if (step === 0) return Number.isFinite(lo) ? [lo] : [];
  const first = Math.ceil(lo / step - 1e-9);
  const last = Math.floor(hi / step + 1e-9);
  const ticks: number[] = [];
  for (let k = first; k <= last; k += 1) {
    // Round away binary noise (0.30000000000000004 -> 0.3).
    ticks.push(Number((k * step).toPrecision(12)));
  }
  return ticks;
}

/** A short label for a tick value: no trailing zeros, at most 4 significant digits. */
export function formatTick(value: number): string {
  if (value === 0) return "0";
  const abs = Math.abs(value);
  if (abs >= 1e5 || abs < 1e-3) return value.toExponential(1).replace("e+", "e");
  return String(Number(value.toPrecision(4)));
}

/** [min, max] of the finite values in a grid (null when there are none). */
export function extent(grid: ReadonlyArray<ReadonlyArray<number | null>>): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const row of grid) {
    for (const value of row) {
      if (value === null || !Number.isFinite(value)) continue;
      if (value < lo) lo = value;
      if (value > hi) hi = value;
    }
  }
  return lo <= hi ? [lo, hi] : null;
}
