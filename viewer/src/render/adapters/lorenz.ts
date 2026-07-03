import * as THREE from "three";
import { theme } from "../../design/theme";
import type { RendererHints, Trajectory } from "../../data/trajectory";
import {
  contextLine,
  lineFromPoints,
  referenceHint,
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
 * FE-084 — the Lorenz-attractor lens as a system adapter, moved verbatim from
 * `threeScene.ts`: the full exported attractor curve, guide rings, tangent
 * glyphs, and the exported fixed-point markers, all framed by the exported (or
 * computed) center/scale transform.
 */

type LorenzTransform = {
  center: THREE.Vector3;
  scale: number;
};

function rawLorenzPoint(state: number[]): THREE.Vector3 {
  return new THREE.Vector3(state[0], state[2], state[1]);
}

function lorenzPoint(state: number[], transform: LorenzTransform): THREE.Vector3 {
  return rawLorenzPoint(state).sub(transform.center).multiplyScalar(transform.scale);
}

function lorenzTransform(data: Trajectory, hints: RendererHints): LorenzTransform {
  const center = hints.transform?.center;
  const scale = hints.transform?.scale;
  if (center && typeof scale === "number") {
    return { center: vectorFromTuple(center), scale };
  }

  const rawPoints = data.states.map(rawLorenzPoint);
  const box = new THREE.Box3().setFromPoints(rawPoints);
  const size = new THREE.Vector3();
  const computedCenter = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(computedCenter);
  const computedScale = 3.1 / Math.max(size.x, size.y, size.z, 1);
  return { center: computedCenter, scale: computedScale };
}

function fixedPointCoordinates(data: Trajectory): number[][] {
  const fixedPoints = data.metadata?.fixedPoints;
  if (!Array.isArray(fixedPoints)) {
    return [];
  }

  return fixedPoints.flatMap((item) => {
    if (!item || typeof item !== "object" || !("coordinates" in item)) {
      return [];
    }
    const coordinates = (item as { coordinates?: Record<string, unknown> }).coordinates;
    const x = coordinates?.x;
    const y = coordinates?.y;
    const z = coordinates?.z;
    return typeof x === "number" && typeof y === "number" && typeof z === "number" ? [[x, y, z]] : [];
  });
}

function makeLorenzAttractorGroup(data: Trajectory, transform: LorenzTransform, hints: RendererHints): THREE.Group {
  const group = new THREE.Group();
  const points = data.states.map((state) => lorenzPoint(state, transform));
  const guideHint = referenceHint(hints, "guideRings");
  const fixedPointHint = referenceHint(hints, "fixedPointMarkers");

  group.add(contextLine(points, 0.26));
  group.add(lineFromPoints(points, new THREE.Color(theme.textFaint), 0.1));

  const box = new THREE.Box3().setFromPoints(points);
  const size = new THREE.Vector3();
  box.getSize(size);
  const guideRadius = guideHint?.radius ?? Math.max(size.x, size.z) * 0.36;
  const guideScale = guideHint?.scale ?? [1.0, 1.0, 0.7];
  const guideYValues = guideHint?.yValues ?? [-0.68, 0, 0.68];
  for (const y of guideYValues) {
    const guide = lineFromPoints(
      Array.from({ length: 129 }, (_item, index) => {
        const angle = (index / 128) * Math.PI * 2;
        return new THREE.Vector3(
          Math.cos(angle) * guideRadius * guideScale[0],
          y * guideScale[1],
          Math.sin(angle) * guideRadius * guideScale[2],
        );
      }),
      new THREE.Color(theme.textFaint),
      0.12,
    );
    group.add(guide);
  }

  const step = Math.max(1, Math.floor(points.length / 34));
  for (let index = step; index < points.length - step; index += step) {
    const tangent = points[index + 1].clone().sub(points[index - 1]);
    if (tangent.length() < 1e-5) {
      continue;
    }
    group.add(
      vectorArrow(
        points[index].clone(),
        tangent.normalize().multiplyScalar(0.16),
        new THREE.Color(theme.textFaint),
        0.28,
      ),
    );
  }

  const fixedMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(theme.cool),
    emissive: new THREE.Color(theme.cool),
    emissiveIntensity: 0.16,
    transparent: true,
    opacity: 0.72,
    roughness: 0.45,
  });
  for (const point of fixedPointCoordinates(data)) {
    const marker = new THREE.Mesh(new THREE.SphereGeometry(fixedPointHint?.radius ?? 0.04, 18, 12), fixedMaterial);
    marker.position.copy(lorenzPoint(point, transform));
    group.add(marker);
  }

  return group;
}

export class LorenzAttractorAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;
  private transform: LorenzTransform = { center: new THREE.Vector3(), scale: 1 };

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    this.transform = lorenzTransform(ctx.data, ctx.hints);
    // The attractor's hero angle: the old sway oscillated around -0.35; the
    // static base framing stays now that FE-086's camera rig owns idle motion.
    ctx.root.rotation.y = -0.35;
    ctx.root.add(makeLorenzAttractorGroup(ctx.data, this.transform, ctx.hints));
    ctx.setMotionTrail(
      ctx.data.states.map((state) => lorenzPoint(state, this.transform)),
      180,
    );
    ctx.marker.scale.setScalar(0.72);
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    this.ctx.marker.position.copy(lorenzPoint(frame.state, this.transform));
  }

  cameraDefault(): CameraDefaultSpec {
    return { position: [3.0, 2.05, 4.4], target: [0, 0.05, 0] };
  }

  dispose(): void {
    this.ctx = null;
  }
}
