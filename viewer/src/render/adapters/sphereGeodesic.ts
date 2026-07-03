import * as THREE from "three";
import { theme } from "../../design/theme";
import type { RendererHints, Trajectory } from "../../data/trajectory";
import { contextLine, makeLabel, referenceHint, vectorFromTuple } from "../primitives";
import type {
  AdapterContext,
  AdapterFrame,
  CameraDefaultSpec,
  SystemAdapter,
} from "../SystemAdapter";

/**
 * FE-084 — the sphere-geodesic lens as a system adapter, moved verbatim from
 * `threeScene.ts`: the translucent reference sphere + faint wire shell, the
 * exported great-circle path, and the live marker riding the embedded [x,y,z]
 * state columns.
 */

function makeSphereGeodesicGroup(data: Trajectory, hints: RendererHints): THREE.Group {
  const group = new THREE.Group();
  const sphereHint = referenceHint(hints, "sphere");
  const northHint = referenceHint(hints, "northPoleLabel");
  const radius = sphereHint?.radius ?? (typeof data.metadata?.radius === "number" ? data.metadata.radius : 1);
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 64, 36),
    new THREE.MeshStandardMaterial({
      color: 0xdbe8f0,
      transparent: true,
      opacity: 0.42,
      roughness: 0.72,
      metalness: 0.02,
    }),
  );
  group.add(sphere);

  const wire = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.003, 32, 16),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(theme.textFaint),
      wireframe: true,
      transparent: true,
      opacity: 0.16,
    }),
  );
  group.add(wire);

  group.add(
    contextLine(data.states.map((state) => new THREE.Vector3(state[4], state[5], state[6])), 0.36),
  );

  const north = makeLabel("N");
  north.position.copy(northHint?.position ? vectorFromTuple(northHint.position) : new THREE.Vector3(0, 1.28 * radius, 0));
  group.add(north);
  return group;
}

export class SphereGeodesicAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    ctx.root.add(makeSphereGeodesicGroup(ctx.data, ctx.hints));
    ctx.setMotionTrail(
      ctx.data.states.map((state) => new THREE.Vector3(state[4], state[5], state[6])),
      90,
    );
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    this.ctx.marker.position.set(frame.state[4], frame.state[5], frame.state[6]);
    this.ctx.root.rotation.y = Math.sin(frame.elapsed * 0.12) * 0.12;
  }

  cameraDefault(): CameraDefaultSpec {
    return { position: [2.5, 1.6, 3.2], target: [0, 0, 0] };
  }

  dispose(): void {
    this.ctx = null;
  }
}
