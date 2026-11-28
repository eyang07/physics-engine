import { describe, expect, it } from "vitest";
import { contourLevels, contourSegments, sampleGrid } from "./contour";

// V = x^2 + y^2 on a grid over [-1, 1]^2, rows along y.
function radialGrid(n: number): number[][] {
  const rows: number[][] = [];
  for (let i = 0; i < n; i += 1) {
    const y = -1 + (2 * i) / (n - 1);
    const row: number[] = [];
    for (let j = 0; j < n; j += 1) {
      const x = -1 + (2 * j) / (n - 1);
      row.push(x * x + y * y);
    }
    rows.push(row);
  }
  return rows;
}

describe("contourSegments", () => {
  it("traces a circle close to its true radius", () => {
    const segments = contourSegments(radialGrid(41), 0.25, [-1, 1], [-1, 1]);
    expect(segments.length).toBeGreaterThan(20);
    for (const [a, b] of segments) {
      for (const [x, y] of [a, b]) expect(Math.hypot(x, y)).toBeCloseTo(0.5, 2);
    }
  });

  it("orients rows along y and columns along x", () => {
    // f = x: the level set f = 0.5 is the vertical line x = 0.5.
    const grid = [
      [0, 1],
      [0, 1],
    ];
    const segments = contourSegments(grid, 0.5, [0, 1], [0, 2]);
    expect(segments).toHaveLength(1);
    const [[x0], [x1]] = segments[0];
    expect(x0).toBeCloseTo(0.5);
    expect(x1).toBeCloseTo(0.5);
    const ys = [segments[0][0][1], segments[0][1][1]].sort();
    expect(ys).toEqual([0, 2]);
  });

  it("skips cells with missing values and levels outside the range", () => {
    expect(contourSegments([[0, null], [1, 1]], 0.5, [0, 1], [0, 1])).toEqual([]);
    expect(contourSegments(radialGrid(11), 5, [-1, 1], [-1, 1])).toEqual([]);
  });

  it("resolves a saddle into two separate segments", () => {
    // Corners: lower-left 1, lower-right 0, upper-right 1, upper-left 0; centre 0.5 + bias.
    const segments = contourSegments([[1, 0], [0, 1]], 0.4, [0, 1], [0, 1]);
    expect(segments).toHaveLength(2);
    // Centre (0.5) is above the level, on the side of the "1" corners: they join, so the
    // segments cut off the two "0" corners (lower-right and upper-left).
    const midpoints = segments.map(([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    const cutsLowerRight = midpoints.some(([x, y]) => x > 0.5 && y < 0.5);
    const cutsUpperLeft = midpoints.some(([x, y]) => x < 0.5 && y > 0.5);
    expect(cutsLowerRight && cutsUpperLeft).toBe(true);
  });
});

describe("levels and sampling", () => {
  it("spaces levels strictly inside the range", () => {
    expect(contourLevels(0, 4, 3)).toEqual([1, 2, 3]);
    expect(contourLevels(1, 1, 3)).toEqual([]);
  });

  it("interpolates bilinearly and refuses points outside", () => {
    const grid = radialGrid(3); // nodes at -1, 0, 1
    expect(sampleGrid(grid, 0, 0, [-1, 1], [-1, 1])).toBeCloseTo(0);
    expect(sampleGrid(grid, 0.5, 0, [-1, 1], [-1, 1])).toBeCloseTo(0.5);
    expect(sampleGrid(grid, 2, 0, [-1, 1], [-1, 1])).toBeNull();
  });
});
