import * as THREE from "three";
import { theme } from "../../design/theme";
import { FlowField } from "../../flow";
import type { RendererHints, Trajectory } from "../../data/trajectory";
import {
  contextLine,
  flowRange,
  makeLabel,
  referenceHint,
  symbolicFlowField,
  trajectoryEvery,
  vectorArrow,
} from "../primitives";
import type {
  AdapterContext,
  AdapterFrame,
  CameraDefaultSpec,
  SystemAdapter,
} from "../SystemAdapter";

/**
 * FE-084 — the charged-particle (electron in a magnetic field) lens as a
 * system adapter, moved verbatim from `threeScene.ts`: guide rings, the
 * uniform-B field-line comb, tangent glyphs on the exported helix, and the
 * advected rotation flow (preferring the exported symbolic descriptor).
 */

function makeChargedParticleGroup(data: Trajectory, hints: RendererHints): THREE.Group {
  const group = new THREE.Group();
  const points = data.states.map((state) => new THREE.Vector3(state[0], state[2] * 0.62, state[1]));
  group.add(contextLine(points, 0.36));
  const fieldHint = referenceHint(hints, "magneticField");
  const ringRadius = fieldHint?.radii?.[0] ?? 0.86;
  const ringYValues = fieldHint?.yValues ?? [-0.7, 0.05, 0.8];
  const fieldStartY = fieldHint?.start?.[1] ?? -1.05;
  const fieldEndY = fieldHint?.end?.[1] ?? 1.05;
  const [fieldXMin, fieldXMax] = flowRange(hints, "x", [-1.2, 1.2]);
  const [fieldZMin, fieldZMax] = flowRange(hints, "z", [-1.2, 1.2]);

  const guideMaterial = new THREE.LineBasicMaterial({
    color: new THREE.Color(theme.textFaint),
    transparent: true,
    opacity: 0.18,
  });
  for (const y of ringYValues) {
    const ring = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 129 }, (_, index) => {
          const angle = (index / 128) * Math.PI * 2;
          return new THREE.Vector3(Math.cos(angle) * ringRadius, y, Math.sin(angle) * ringRadius);
        }),
      ),
      guideMaterial,
    );
    group.add(ring);
  }

  const fieldMaterial = new THREE.LineBasicMaterial({
    color: new THREE.Color(theme.cool),
    transparent: true,
    opacity: 0.24,
  });
  const coneMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color(theme.cool),
    transparent: true,
    opacity: 0.42,
  });
  const xStep = Math.max(0.2, (fieldXMax - fieldXMin) / 4);
  const zStep = Math.max(0.2, (fieldZMax - fieldZMin) / 4);
  for (let x = fieldXMin; x <= fieldXMax + 1e-6; x += xStep) {
    for (let z = fieldZMin; z <= fieldZMax + 1e-6; z += zStep) {
      const start = new THREE.Vector3(x, fieldStartY, z);
      const end = new THREE.Vector3(x, fieldEndY, z);
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([start, end]), fieldMaterial));
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.12, 12), coneMaterial);
      cone.position.copy(end);
      group.add(cone);
    }
  }

  for (const point of trajectoryEvery(points, 14)) {
    const tangent = new THREE.Vector3(-point.z, 0, point.x).normalize().multiplyScalar(0.16);
    group.add(vectorArrow(point.clone().setY(point.y + 0.04), tangent, new THREE.Color(theme.textFaint), 0.26));
  }

  const label = makeLabel("B");
  label.position.set(fieldXMax + 0.28, fieldEndY + 0.15, fieldZMax + 0.02);
  group.add(label);
  return group;
}

export class ChargedParticleAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    ctx.root.add(makeChargedParticleGroup(ctx.data, ctx.hints));
    ctx.setMotionTrail(
      ctx.data.states.map((state) => new THREE.Vector3(state[0], state[2] * 0.62, state[1])),
      110,
    );
    ctx.marker.scale.setScalar(0.82);
    const [flowXMin, flowXMax] = flowRange(ctx.hints, "x", [-1.28, 1.28]);
    const [flowZMin, flowZMax] = flowRange(ctx.hints, "z", [-1.28, 1.28]);
    ctx.setFlow(
      new FlowField({
        field: symbolicFlowField(ctx.hints, (x, z) => [-z, x]),
        bounds: { xMin: flowXMin, xMax: flowXMax, yMin: flowZMin, yMax: flowZMax },
        toPosition: (x, z) => new THREE.Vector3(x, -0.58, z),
        count: 240,
        rate: 0.24,
        life: 3.2,
        size: 0.026,
        intensity: 0.46,
      }),
    );
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    this.ctx.marker.position.set(frame.state[0], frame.state[2] * 0.62, frame.state[1]);
    this.ctx.root.rotation.y = Math.sin(frame.elapsed * 0.1) * 0.08;
  }

  cameraDefault(): CameraDefaultSpec {
    return { position: [3.0, 2.0, 3.4], target: [0, 0, 0] };
  }

  dispose(): void {
    this.ctx = null;
  }
}
