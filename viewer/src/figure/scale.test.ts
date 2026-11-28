import { describe, expect, it } from "vitest";
import { extent, formatTick, linearScale, niceTicks, tickStep } from "./scale";

describe("linearScale", () => {
  it("maps the domain onto the range and inverts", () => {
    const s = linearScale([-1, 1], [0, 200]);
    expect(s(-1)).toBe(0);
    expect(s(0)).toBe(100);
    expect(s(1)).toBe(200);
    expect(s.invert(50)).toBeCloseTo(-0.5);
  });

  it("supports a flipped range (screen y grows downward)", () => {
    const s = linearScale([0, 10], [300, 0]);
    expect(s(0)).toBe(300);
    expect(s(10)).toBe(0);
    expect(s.invert(150)).toBeCloseTo(5);
  });

  it("does not divide by zero on an empty domain", () => {
    const s = linearScale([2, 2], [0, 100]);
    expect(Number.isFinite(s(2))).toBe(true);
  });
});

describe("ticks", () => {
  it("chooses 1-2-5 steps", () => {
    expect(tickStep(0, 10, 5)).toBe(2);
    expect(tickStep(0, 1, 4)).toBe(0.2);
    expect(tickStep(0, 100, 2)).toBe(50);
    expect(tickStep(0, 0.07, 7)).toBe(0.01);
  });

  it("returns round multiples inside the interval", () => {
    expect(niceTicks(-1.25, 1.25, 5)).toEqual([-1, -0.5, 0, 0.5, 1]);
    expect(niceTicks(-0.6, 0.6, 4)).toEqual([-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6]);
    expect(niceTicks(-5, 95, 5)).toEqual([0, 20, 40, 60, 80]);
  });

  it("formats without binary noise", () => {
    expect(niceTicks(0, 0.3, 3)).toContain(0.3);
    expect(formatTick(0.30000000000000004)).toBe("0.3");
    expect(formatTick(35000)).toBe("35000");
    expect(formatTick(0)).toBe("0");
  });
});

describe("extent", () => {
  it("skips nulls and non-finite values", () => {
    expect(extent([[1, null], [Number.NaN, -3]])).toEqual([-3, 1]);
    expect(extent([[null]])).toBeNull();
  });
});
