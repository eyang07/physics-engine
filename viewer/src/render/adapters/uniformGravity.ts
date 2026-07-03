import * as THREE from "three";
import { theme } from "../../design/theme";
import { FlowField } from "../../flow";
import type { RendererHints, Trajectory } from "../../data/trajectory";
import {
  contextLine,
  flowRange,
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
 * FE-084 — the uniform-gravity projectile lens as a system adapter, moved
 * verbatim from `threeScene.ts`: the ground wire plane, downward field arrows,
 * velocity glyphs along the exported arc, and the constant downward flow.
 */

function makeUniformGravityGroup(data: Trajectory, hints: RendererHints): THREE.Group {
  const group = new THREE.Group();
  const points = data.states.map((state) => new THREE.Vector3(state[0] - 0.9, state[1] * 0.42 - 0.65, 0));
  group.add(contextLine(points, 0.34));
  const groundHint = referenceHint(hints, "groundPlane");
  const gravityHint = referenceHint(hints, "gravityField");
  const groundScale = groundHint?.scale ?? [3.8, 1.4, 1.0];
  const groundPosition = groundHint?.position ?? [0.28, -0.74, 0.0];
  const fieldLength = gravityHint?.length ?? 0.42;
  const [fieldXMin, fieldXMax] = flowRange(hints, "x", [-1.45, 1.95]);
  const [fieldYMin, fieldYMax] = flowRange(hints, "z", [-0.56, 1.1]);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(groundScale[0], groundScale[1], 18, 3),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(theme.textFaint),
      wireframe: true,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.copy(vectorFromTuple(groundPosition));
  group.add(ground);

  const xStep = Math.max(0.25, (fieldXMax - fieldXMin) / 7);
  const zStep = 0.55;
  for (let x = fieldXMin + 0.15; x <= fieldXMax - 0.15 + 1e-6; x += xStep) {
    for (let z = fieldYMin; z <= Math.min(0.56, fieldYMax) + 1e-6; z += zStep) {
      group.add(
        vectorArrow(
          new THREE.Vector3(x, fieldYMax - 0.12, z),
          new THREE.Vector3(0, -fieldLength, 0),
          new THREE.Color(theme.cool),
          0.3,
        ),
      );
    }
  }

  for (const state of trajectoryEvery(data.states, 12)) {
    const position = new THREE.Vector3(state[0] - 0.9, state[1] * 0.42 - 0.65, 0.04);
    const velocity = new THREE.Vector3(state[2], state[3] * 0.42, 0).normalize().multiplyScalar(0.17);
    group.add(vectorArrow(position, velocity, new THREE.Color(theme.textFaint), 0.32));
  }

  const label = makeLabel("g");
  label.position.set(fieldXMax - 0.53, fieldYMax - 0.24, fieldYMin + 0.01);
  group.add(label);
  return group;
}

export class UniformGravityAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    ctx.root.add(makeUniformGravityGroup(ctx.data, ctx.hints));
    ctx.setMotionTrail(
      ctx.data.states.map((state) => new THREE.Vector3(state[0] - 0.9, state[1] * 0.42 - 0.65, 0)),
      90,
    );
    ctx.marker.scale.setScalar(0.92);
    const [flowXMin, flowXMax] = flowRange(ctx.hints, "x", [-1.45, 1.95]);
    const [flowYMin, flowYMax] = flowRange(ctx.hints, "z", [-0.56, 1.1]);
    ctx.setFlow(
      new FlowField({
        field: (_x, _z) => [0, -1],
        bounds: { xMin: flowXMin, xMax: flowXMax, yMin: flowYMin, yMax: flowYMax },
        toPosition: (x, z) => new THREE.Vector3(x, z, -0.58),
        count: 180,
        rate: 0.34,
        life: 2.5,
        size: 0.026,
        intensity: 0.42,
      }),
    );
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    this.ctx.marker.position.set(frame.state[0] - 0.9, frame.state[1] * 0.42 - 0.65, 0);
    this.ctx.root.rotation.y = Math.sin(frame.elapsed * 0.1) * 0.08;
  }

  cameraDefault(): CameraDefaultSpec {
    return { position: [2.65, 1.65, 3.25], target: [0.25, 0.1, 0] };
  }

  dispose(): void {
    this.ctx = null;
  }
}
