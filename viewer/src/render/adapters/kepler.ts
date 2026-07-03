import * as THREE from "three";
import { theme } from "../../design/theme";
import { FlowField } from "../../flow";
import type { RendererHints, Trajectory } from "../../data/trajectory";
import {
  contextLine,
  flowRange,
  lineFromPoints,
  makeLabel,
  referenceHint,
  symbolicFlowField,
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
 * FE-083 — the Kepler-orbit lens as a system adapter, moved verbatim from
 * `threeScene.ts`: the glowing central body at the focus, the orbital plane and
 * radial reference rings, inward central-force sample arrows, focus chords, the
 * exported orbit with the live marker + fading trail, and the advected inward
 * flow.
 *
 * The ambient flow prefers the exported symbolic central-attraction descriptor
 * (BE-110), falling back to the hardcoded 1/r² falloff only when the export
 * carries no flow hint. The exported orbit itself is never recomputed.
 */

function makeKeplerGroup(data: Trajectory, hints: RendererHints): THREE.Group {
  const group = new THREE.Group();
  const points = data.states.map((state) => new THREE.Vector3(state[4], 0, state[5]));
  group.add(contextLine(points, 0.36));
  const centralBody = referenceHint(hints, "centralBody");
  const orbitalPlane = referenceHint(hints, "orbitalPlane");
  const radialRings = referenceHint(hints, "radialRings");
  const forceSamples = referenceHint(hints, "centralForceSamples");
  const centralRadius = centralBody?.radius ?? 0.105;
  const centralPosition = centralBody?.position ? vectorFromTuple(centralBody.position) : new THREE.Vector3(0, 0, 0);
  const planeRadius = orbitalPlane?.radius ?? 1.72;

  const focus = new THREE.Mesh(
    new THREE.SphereGeometry(centralRadius, 32, 18),
    new THREE.MeshStandardMaterial({
      color: 0xf0b44c,
      emissive: 0x8b4a16,
      emissiveIntensity: 0.28,
      roughness: 0.35,
    }),
  );
  focus.position.copy(centralPosition);
  group.add(focus);

  const plane = new THREE.Mesh(
    new THREE.CircleGeometry(planeRadius, 96),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(theme.textFaint),
      transparent: true,
      opacity: 0.07,
      side: THREE.DoubleSide,
    }),
  );
  plane.rotation.x = -Math.PI / 2;
  group.add(plane);

  const ringRadii = radialRings?.radii ?? [0.45, 0.77, 1.09, 1.41];
  for (const radius of ringRadii) {
    const ring = lineFromPoints(
      Array.from({ length: 129 }, (_, index) => {
        const angle = (index / 128) * Math.PI * 2;
        return new THREE.Vector3(Math.cos(angle) * radius, 0.005, Math.sin(angle) * radius);
      }),
      new THREE.Color(theme.textFaint),
      0.16,
    );
    group.add(ring);
  }

  const forceRadii = forceSamples?.radii ?? [0.55, 0.97, 1.39];
  const forceAngles = Math.max(3, Math.floor(forceSamples?.angles ?? 8));
  for (const radius of forceRadii) {
    for (let angleIndex = 0; angleIndex < forceAngles; angleIndex += 1) {
      const angle = (angleIndex / forceAngles) * Math.PI * 2;
      const start = new THREE.Vector3(Math.cos(angle) * radius, 0.08, Math.sin(angle) * radius);
      const inward = start.clone().multiplyScalar(-0.13 / Math.max(0.55, radius));
      inward.y = 0;
      group.add(vectorArrow(start, inward, new THREE.Color(theme.cool), 0.26));
    }
  }

  for (const point of trajectoryEvery(points, 10)) {
    group.add(lineFromPoints([new THREE.Vector3(0, 0.015, 0), point.clone().setY(0.015)], new THREE.Color(theme.textFaint), 0.18));
  }

  const label = makeLabel("μ");
  label.position.copy(
    centralPosition.clone().add(new THREE.Vector3(centralRadius * 2.3, centralRadius * 3, centralRadius * 1.5)),
  );
  group.add(label);
  return group;
}

export class KeplerOrbitAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    ctx.root.add(makeKeplerGroup(ctx.data, ctx.hints));
    ctx.setMotionTrail(
      ctx.data.states.map((state) => new THREE.Vector3(state[4], 0, state[5])),
      100,
    );
    ctx.marker.scale.setScalar(0.88);

    const [flowXMin, flowXMax] = flowRange(ctx.hints, "x", [-1.55, 1.55]);
    const [flowZMin, flowZMax] = flowRange(ctx.hints, "z", [-1.55, 1.55]);
    ctx.setFlow(
      new FlowField({
        field: symbolicFlowField(ctx.hints, (x, z) => {
          const radiusSquared = x * x + z * z + 0.18;
          const scale = 1 / Math.pow(radiusSquared, 1.25);
          return [-x * scale, -z * scale];
        }),
        bounds: { xMin: flowXMin, xMax: flowXMax, yMin: flowZMin, yMax: flowZMax },
        toPosition: (x, z) => new THREE.Vector3(x, 0.12, z),
        count: 260,
        rate: 0.12,
        life: 3.8,
        size: 0.024,
        intensity: 0.42,
      }),
    );
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    this.ctx.marker.position.set(frame.state[4], 0, frame.state[5]);
    this.ctx.root.rotation.y = Math.sin(frame.elapsed * 0.08) * 0.08;
  }

  cameraDefault(): CameraDefaultSpec {
    return { position: [2.35, 1.55, 2.85], target: [0, 0, 0] };
  }

  dispose(): void {
    this.ctx = null;
  }
}
