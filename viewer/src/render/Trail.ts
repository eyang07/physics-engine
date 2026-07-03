import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";

export type TrailOptions = {
  /** The full sample path the trail head rides along (one point per sample). */
  path: THREE.Vector3[];
  /** Trail window in samples: how much history the trail shows. */
  length: number;
  /** Base color at the (brightest) head. */
  color: THREE.ColorRepresentation;
  /** On-screen line width in pixels (this is the whole point of Line2). */
  width?: number;
  opacity?: number;
};

/**
 * FE-085 — the reusable motion-trail primitive.
 *
 * A fat-line (`Line2`/`LineMaterial`) trail with a quadratic head fade,
 * replacing `makeFadingTrail`'s `LineBasicMaterial` line whose `linewidth` is
 * ignored on most platforms (so the old trails drew 1px thin and aliased).
 *
 * The fade lives in static per-vertex colors (slot i always represents the same
 * age behind the head), so a frame update only rewrites positions: the window's
 * points are pulled from the sample path around `currentIndex` and written in
 * place into the instanced segment buffer — no per-frame allocation, no GPU
 * buffer churn. The trail renders what the exported trajectory contains; it
 * never extrapolates.
 */
export class Trail {
  readonly object: Line2;
  private readonly geometry: LineGeometry;
  private readonly material: LineMaterial;
  private readonly path: THREE.Vector3[];
  private readonly window: number;

  constructor(options: TrailOptions) {
    this.path = options.path;
    this.window = Math.max(2, Math.floor(options.length));

    // Static fade ramp: brightness rises quadratically toward the head (the
    // last point), matching the old makeFadingTrail look but on a thick line.
    const base = new THREE.Color(options.color);
    const colors = new Float32Array(this.window * 3);
    for (let index = 0; index < this.window; index += 1) {
      const alpha = index / (this.window - 1);
      const brightness = alpha * alpha;
      colors[index * 3] = base.r * brightness;
      colors[index * 3 + 1] = base.g * brightness;
      colors[index * 3 + 2] = base.b * brightness;
    }

    this.geometry = new LineGeometry();
    this.geometry.setPositions(new Float32Array(this.window * 3));
    this.geometry.setColors(colors);

    this.material = new LineMaterial({
      vertexColors: true,
      linewidth: options.width ?? 3,
      transparent: true,
      opacity: options.opacity ?? 0.95,
      worldUnits: false,
      // Participate in the stage fog like the LineBasicMaterial trail did.
      fog: true,
    });

    this.object = new Line2(this.geometry, this.material);
    // Positions are rewritten every frame; the initial bounding volume would be
    // stale (and all-zero), so never frustum-cull the trail.
    this.object.frustumCulled = false;
    this.update(0);
  }

  /** Points in the trail window (for sizing/tests). */
  get pointCount(): number {
    return this.window;
  }

  /**
   * Slide the trail window so its head sits at `currentIndex` on the path,
   * clamping at the start (early samples repeat the first point, drawing
   * degenerate segments) exactly like the old updateMotionTrail.
   */
  update(currentIndex: number): void {
    if (this.path.length === 0) {
      return;
    }
    const nearest = Math.min(Math.max(0, currentIndex), this.path.length - 1);

    // LineGeometry stores segments as an interleaved instance buffer
    // (instanceStart at offset 0, instanceEnd at offset 3, stride 6). Write the
    // window's segment pairs straight into it.
    const attribute = this.geometry.getAttribute("instanceStart") as THREE.InterleavedBufferAttribute;
    const buffer = attribute.data as THREE.InstancedInterleavedBuffer;
    const array = buffer.array as Float32Array;

    for (let segment = 0; segment < this.window - 1; segment += 1) {
      const start = this.pointAt(nearest, segment);
      const end = this.pointAt(nearest, segment + 1);
      array[segment * 6] = start.x;
      array[segment * 6 + 1] = start.y;
      array[segment * 6 + 2] = start.z;
      array[segment * 6 + 3] = end.x;
      array[segment * 6 + 4] = end.y;
      array[segment * 6 + 5] = end.z;
    }
    buffer.needsUpdate = true;
  }

  /** The `slot`-th point of the window ending at `head` (slot window-1 = head). */
  private pointAt(head: number, slot: number): THREE.Vector3 {
    const sourceIndex = Math.max(0, head - (this.window - 1 - slot));
    return this.path[sourceIndex] ?? this.path[head];
  }

  /**
   * LineMaterial computes pixel width in clip space, so it needs the canvas
   * CSS size; call whenever the stage resizes.
   */
  setResolution(width: number, height: number): void {
    this.material.resolution.set(width, height);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
