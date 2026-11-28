/**
 * Marching squares on an exported grid, for drawing only.
 *
 * The grid is `values[row][col]` with rows along the second axis (y) and
 * columns along the first (x), sampled at evenly spaced points spanning
 * `xRange` x `yRange` inclusive (the `verification-result/v1` figure layout).
 * Cells with a missing (null / non-finite) corner are skipped. The result is a
 * list of line segments in data coordinates.
 */

export type Segment = [[number, number], [number, number]];
export type GridValues = ReadonlyArray<ReadonlyArray<number | null>>;

export function contourSegments(
  values: GridValues,
  level: number,
  xRange: readonly [number, number],
  yRange: readonly [number, number],
): Segment[] {
  const rows = values.length;
  const cols = rows ? values[0].length : 0;
  if (rows < 2 || cols < 2) return [];
  const x = (j: number) => xRange[0] + (j / (cols - 1)) * (xRange[1] - xRange[0]);
  const y = (i: number) => yRange[0] + (i / (rows - 1)) * (yRange[1] - yRange[0]);
  const segments: Segment[] = [];
  for (let i = 0; i < rows - 1; i += 1) {
    for (let j = 0; j < cols - 1; j += 1) {
      // Corners counter-clockwise from the lower left.
      const corners: Array<[number, number]> = [
        [i, j],
        [i, j + 1],
        [i + 1, j + 1],
        [i + 1, j],
      ];
      const vals = corners.map(([r, c]) => values[r][c]);
      if (vals.some((v) => v === null || !Number.isFinite(v))) continue;
      const v = vals as number[];
      const points: Array<[number, number]> = [];
      for (let k = 0; k < 4; k += 1) {
        const a = v[k] - level;
        const b = v[(k + 1) % 4] - level;
        if (a < 0 !== b < 0) {
          const t = a / (a - b);
          const [r0, c0] = corners[k];
          const [r1, c1] = corners[(k + 1) % 4];
          points.push([x(c0) + t * (x(c1) - x(c0)), y(r0) + t * (y(r1) - y(r0))]);
        }
      }
      if (points.length === 2) {
        segments.push([points[0], points[1]]);
      } else if (points.length === 4) {
        // Saddle: disambiguate by the cell-centre average.
        const centre = (v[0] + v[1] + v[2] + v[3]) / 4 - level;
        const below = v[0] - level < 0;
        // Centre on corner 0's side: corners 0 and 2 join, so cut off 1 and 3.
        if (centre < 0 === below) {
          segments.push([points[0], points[1]], [points[2], points[3]]);
        } else {
          segments.push([points[3], points[0]], [points[1], points[2]]);
        }
      }
    }
  }
  return segments;
}

/** `count` evenly spaced levels strictly inside [lo, hi]. */
export function contourLevels(lo: number, hi: number, count: number): number[] {
  if (!(hi > lo) || count < 1) return [];
  const levels: number[] = [];
  for (let k = 1; k <= count; k += 1) levels.push(lo + ((hi - lo) * k) / (count + 1));
  return levels;
}

/** Bilinear value of the grid at a data point (null outside or near a gap); for readouts only. */
export function sampleGrid(
  values: GridValues,
  px: number,
  py: number,
  xRange: readonly [number, number],
  yRange: readonly [number, number],
): number | null {
  const rows = values.length;
  const cols = rows ? values[0].length : 0;
  if (rows < 2 || cols < 2) return null;
  const fx = ((px - xRange[0]) / (xRange[1] - xRange[0])) * (cols - 1);
  const fy = ((py - yRange[0]) / (yRange[1] - yRange[0])) * (rows - 1);
  if (fx < 0 || fy < 0 || fx > cols - 1 || fy > rows - 1) return null;
  const j = Math.min(cols - 2, Math.floor(fx));
  const i = Math.min(rows - 2, Math.floor(fy));
  const tx = fx - j;
  const ty = fy - i;
  const q = [values[i][j], values[i][j + 1], values[i + 1][j], values[i + 1][j + 1]];
  if (q.some((v) => v === null || !Number.isFinite(v))) return null;
  const [a, b, c, d] = q as number[];
  return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
}
