import * as THREE from "three";
import { theme } from "../../design/theme";
import type { RendererHints, Trajectory } from "../../data/trajectory";
import {
  lineFromPoints,
  makeLabel,
  referenceHint,
  trajectoryEvery,
  vectorArrow,
  vectorFromTuple,
} from "../primitives";
import type {
  AdapterContext,
  AdapterFrame,
  CameraDefaultSpec,
  SystemAdapter,
} from "../SystemAdapter";

/**
 * FE-084 — the rotating bead-on-hoop lens as a system adapter, moved verbatim
 * from `threeScene.ts`: the constraint hoop (spun live at the exported angular
 * speed), faint echo hoops marking the swept surface, centrifugal glyphs along
 * the exported path, and the rotation axis.
 */

function beadPoint(state: number[]): THREE.Vector3 {
  return new THREE.Vector3(state[2], state[4], state[3]);
}

function makeHoopLine(radius = 1, opacity = 0.38): THREE.Line {
  return lineFromPoints(
    Array.from({ length: 161 }, (_, index) => {
      const theta = (index / 160) * Math.PI * 2;
      return new THREE.Vector3(radius * Math.sin(theta), -radius * Math.cos(theta), 0);
    }),
    new THREE.Color(theme.cool),
    opacity,
  );
}

function makeBeadHoopGroup(data: Trajectory, hints: RendererHints): { group: THREE.Group; hoop: THREE.Group } {
  const group = new THREE.Group();
  const hoop = new THREE.Group();
  const constraint = referenceHint(hints, "constraintHoop");
  const rotationAxis = referenceHint(hints, "rotationAxis");
  const radius = constraint?.radius ?? (typeof data.metadata?.radius === "number" ? data.metadata.radius : 1);
  const echoAngles = constraint?.echoAngles ?? [
    Math.PI / 5,
    (2 * Math.PI) / 5,
    (3 * Math.PI) / 5,
    (4 * Math.PI) / 5,
  ];

  hoop.add(makeHoopLine(radius, 0.58));
  hoop.add(lineFromPoints([new THREE.Vector3(0, -radius, 0), new THREE.Vector3(0, radius, 0)], new THREE.Color(theme.textFaint), 0.2));
  hoop.add(lineFromPoints([new THREE.Vector3(-radius, 0, 0), new THREE.Vector3(radius, 0, 0)], new THREE.Color(theme.textFaint), 0.16));
  group.add(hoop);

  for (const angle of echoAngles) {
    const echo = makeHoopLine(radius, 0.12);
    echo.rotation.y = angle;
    group.add(echo);
  }

  const trajectory = data.states.map(beadPoint);

  for (const point of trajectoryEvery(trajectory, 12)) {
    const radial = new THREE.Vector3(point.x, 0, point.z);
    if (radial.length() > 1e-4) {
      radial.normalize().multiplyScalar(0.12 * radius);
      group.add(vectorArrow(point.clone().setY(point.y + 0.04), radial, new THREE.Color(theme.textFaint), 0.24));
    }
  }

  const axisStart = rotationAxis?.start ? vectorFromTuple(rotationAxis.start) : new THREE.Vector3(0, -1.18 * radius, 0);
  const axisEnd = rotationAxis?.end ? vectorFromTuple(rotationAxis.end) : new THREE.Vector3(0, 1.18 * radius, 0);
  const axis = lineFromPoints([axisStart, axisEnd], new THREE.Color(theme.textFaint), 0.24);
  group.add(axis);

  const label = makeLabel("Ω");
  label.position.set(0.26 * radius, 1.22 * radius, 0.18 * radius);
  group.add(label);
  return { group, hoop };
}

export class BeadHoopAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;
  private hoop: THREE.Group | null = null;
  private omega = 0;

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    const { group, hoop } = makeBeadHoopGroup(ctx.data, ctx.hints);
    ctx.root.add(group);
    this.hoop = hoop;
    this.omega =
      typeof ctx.data.metadata?.angular_speed === "number" ? ctx.data.metadata.angular_speed : 0;
    ctx.setMotionTrail(ctx.data.states.map(beadPoint), 90);
    ctx.marker.scale.setScalar(0.9);
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    this.ctx.marker.position.copy(beadPoint(frame.state));
    if (this.hoop) {
      this.hoop.rotation.y = -this.omega * frame.elapsed;
    }
    this.ctx.root.rotation.y = Math.sin(frame.elapsed * 0.08) * 0.07;
  }

  cameraDefault(): CameraDefaultSpec {
    return { position: [2.35, 1.35, 2.65], target: [0, 0, 0] };
  }

  dispose(): void {
    this.ctx = null;
    this.hoop = null;
  }
}
