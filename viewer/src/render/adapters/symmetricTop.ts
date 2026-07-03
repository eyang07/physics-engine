import * as THREE from "three";
import { AttitudeBody } from "../../attitudeBody";
import { theme } from "../../design/theme";
import {
  orientationChannel,
  type Orientation,
  type RendererHints,
  type Trajectory,
} from "../../data/trajectory";
import { contextLine, referenceHint, vectorFromTuple } from "../primitives";
import type {
  AdapterContext,
  AdapterFrame,
  CameraDefaultSpec,
  SystemAdapter,
} from "../SystemAdapter";

/**
 * FE-040/FE-084 — the precessing symmetric-top lens as a system adapter, moved
 * verbatim from `threeScene.ts`: the reference tip sphere, the exported
 * axis-tip path (precession + nutation), and the `AttitudeBody` oriented from
 * the exported quaternion series.
 */

// The symmetry-axis tip in world coordinates at one frame, on the sphere of
// radius `radius`. Prefers the exported body triad (e3); falls back to rotating
// the body-z basis by the exported quaternion when no triad was exported.
function topAxisTip(orientation: Orientation, index: number, radius: number): THREE.Vector3 {
  const clamped = Math.min(Math.max(0, index), orientation.quaternion.length - 1);
  const e3 = orientation.bodyAxes?.e3[clamped];
  if (e3) {
    return new THREE.Vector3(e3[0], e3[1], e3[2]).multiplyScalar(radius);
  }
  const [w, x, y, z] = orientation.quaternion[clamped];
  return new THREE.Vector3(0, 0, 1)
    .applyQuaternion(new THREE.Quaternion(x, y, z, w))
    .multiplyScalar(radius);
}

function makeSymmetricTopGroup(
  data: Trajectory,
  hints: RendererHints,
  orientation: Orientation,
  tipRadius: number,
): { group: THREE.Group; body: AttitudeBody } {
  const group = new THREE.Group();

  // A faint reference sphere the precessing/nutating axis tip traces across.
  const wire = new THREE.Mesh(
    new THREE.SphereGeometry(tipRadius, 32, 16),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(theme.textFaint),
      wireframe: true,
      transparent: true,
      opacity: 0.14,
    }),
  );
  group.add(wire);

  // The full axis-tip path (precession + nutation) drawn from the exported
  // orientation, with the live tip tracked by the motion trail in update().
  const tip = orientation.quaternion.map((_quaternion, index) => topAxisTip(orientation, index, tipRadius));
  group.add(contextLine(tip, 0.32));

  const axisHint = referenceHint(hints, "rotationAxis");
  const body = new AttitudeBody({
    axis:
      axisHint?.start && axisHint?.end ? { start: axisHint.start, end: axisHint.end } : undefined,
    halfExtents: [0.16, 0.16, 0.3],
    triadLength: 0.46,
    opacity: 0.3,
  });
  group.add(body.object);

  return { group, body };
}

export class SymmetricTopAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;
  private body: AttitudeBody | null = null;
  private orientation: Orientation | null = null;
  private tipRadius = 1;

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    const orientation = orientationChannel(ctx.data);
    if (!orientation) {
      return;
    }
    const axisHint = referenceHint(ctx.hints, "rotationAxis");
    const tipRadius = axisHint?.end ? vectorFromTuple(axisHint.end).length() : 0.625;
    this.orientation = orientation;
    this.tipRadius = tipRadius;
    const { group, body } = makeSymmetricTopGroup(ctx.data, ctx.hints, orientation, tipRadius);
    ctx.root.add(group);
    this.body = body;
    body.setQuaternion(orientation.quaternion[0]);
    ctx.setMotionTrail(
      orientation.quaternion.map((_quaternion, index) => topAxisTip(orientation, index, tipRadius)),
      120,
    );
    ctx.marker.scale.setScalar(0.46);
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx || !this.orientation) {
      return;
    }
    const orientation = this.orientation;
    const index = Math.min(Math.max(0, frame.index), orientation.quaternion.length - 1);
    this.body?.setQuaternion(orientation.quaternion[index]);
    this.ctx.marker.position.copy(topAxisTip(orientation, index, this.tipRadius));
    this.ctx.root.rotation.y = Math.sin(frame.elapsed * 0.08) * 0.06;
  }

  cameraDefault(): CameraDefaultSpec {
    return { position: [1.2, 0.8, 1.3], target: [0, 0, 0] };
  }

  dispose(): void {
    this.body?.dispose();
    this.body = null;
    this.orientation = null;
    this.ctx = null;
  }
}
