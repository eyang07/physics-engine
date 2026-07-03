import { expect, test } from "@playwright/test";
import * as THREE from "three";
import { Trail } from "../src/render/Trail";

// FE-085 — node-side unit tests on the Trail primitive's buffer layout: the
// segment window has the requested length, update() slides the window along
// the sample path (clamping at the start), and the fade ramp brightens
// quadratically toward the head. No browser/WebGL needed: Line2 geometry and
// materials are plain typed arrays until first render.

function makePath(length: number): THREE.Vector3[] {
  return Array.from({ length }, (_item, index) => new THREE.Vector3(index, 0, 0));
}

function segmentArray(trail: Trail): Float32Array {
  const attribute = trail.object.geometry.getAttribute(
    "instanceStart",
  ) as THREE.InterleavedBufferAttribute;
  return attribute.data.array as Float32Array;
}

test("trail window has length-1 segments interleaved start/end", () => {
  const trail = new Trail({ path: makePath(20), length: 5, color: 0xffffff });
  expect(trail.pointCount).toBe(5);
  const start = trail.object.geometry.getAttribute("instanceStart");
  expect(start.count).toBe(4);
  trail.dispose();
});

test("update slides the window so the head sits at the current index", () => {
  const trail = new Trail({ path: makePath(20), length: 5, color: 0xffffff });
  trail.update(9);
  const segments = segmentArray(trail);
  // Window covers samples 5..9: first segment starts at x=5, last ends at x=9.
  expect(segments[0]).toBe(5);
  expect(segments[3]).toBe(6);
  expect(segments[3 * 6 + 3]).toBe(9);
  trail.dispose();
});

test("update clamps at the start of the path (repeated first point)", () => {
  const trail = new Trail({ path: makePath(20), length: 5, color: 0xffffff });
  trail.update(1);
  const segments = segmentArray(trail);
  // Head at sample 1: everything older than the first sample repeats x=0.
  expect(segments[0]).toBe(0);
  expect(segments[2 * 6]).toBe(0);
  expect(segments[3 * 6 + 3]).toBe(1);
  trail.dispose();
});

test("fade ramp brightens quadratically toward the head", () => {
  const window = 5;
  const trail = new Trail({ path: makePath(20), length: window, color: 0xffffff });
  const colorStart = trail.object.geometry.getAttribute(
    "instanceColorStart",
  ) as THREE.InterleavedBufferAttribute;
  const colors = colorStart.data.array as Float32Array;
  // Point i has brightness (i / (window-1))^2 on a white base.
  for (let point = 0; point < window - 1; point += 1) {
    const alpha = point / (window - 1);
    expect(colors[point * 6]).toBeCloseTo(alpha * alpha, 5);
  }
  // The head (end of the last segment, offset 3 in the interleaved stride).
  expect(colors[(window - 2) * 6 + 3]).toBeCloseTo(1, 5);
  trail.dispose();
});
