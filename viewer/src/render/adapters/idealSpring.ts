import * as THREE from "three";
import { theme } from "../../design/theme";
import type { Trajectory } from "../../data/trajectory";
import { contextLine, lineFromPoints, vectorArrow } from "../primitives";
import type {
  AdapterContext,
  AdapterFrame,
  CameraDefaultSpec,
  SystemAdapter,
} from "../SystemAdapter";

/**
 * FE-084 — the ideal-spring lens as a system adapter, moved verbatim from
 * `threeScene.ts`: the wall + rail + equilibrium line + restoring-force arrows
 * + potential parabola, plus the live coiled spring rebuilt each frame between
 * the wall and the exported mass position.
 */

function makeIdealSpringGroup(data: Trajectory): THREE.Group {
  const group = new THREE.Group();
  const xValues = data.states.map((state) => state[0]);
  const span = Math.max(1.1, ...xValues.map(Math.abs));
  const pointTrace = xValues.map((x, index) => new THREE.Vector3(x, -0.04, Math.sin(index * 0.032) * 0.045));
  group.add(contextLine(pointTrace, 0.28));

  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 1.05, 0.1),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(theme.cool),
      transparent: true,
      opacity: 0.82,
      roughness: 0.72,
    }),
  );
  wall.position.set(-1.42, 0, 0);
  group.add(wall);

  const rail = lineFromPoints(
    [new THREE.Vector3(-1.42, -0.34, 0), new THREE.Vector3(1.42, -0.34, 0)],
    new THREE.Color(theme.textFaint),
    0.4,
  );
  group.add(rail);

  const equilibrium = lineFromPoints([new THREE.Vector3(0, -0.48, 0), new THREE.Vector3(0, 0.48, 0)], new THREE.Color(theme.cool), 0.32);
  group.add(equilibrium);

  for (let x = -span; x <= span + 1e-6; x += span / 3) {
    if (Math.abs(x) < 0.08) {
      continue;
    }
    const direction = new THREE.Vector3(-Math.sign(x) * 0.18, 0, 0);
    group.add(vectorArrow(new THREE.Vector3(x, 0.42, 0), direction, new THREE.Color(theme.cool), 0.28));
  }

  const potential = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(
      Array.from({ length: 96 }, (_, index) => {
        const x = -span + (index / 95) * span * 2;
        return new THREE.Vector3(x, 0.015 * x * x - 0.56, 0);
      }),
    ),
    new THREE.LineBasicMaterial({
      color: new THREE.Color(theme.textFaint),
      transparent: true,
      opacity: 0.24,
    }),
  );
  group.add(potential);
  return group;
}

export class IdealSpringAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;
  private dynamicSpring: THREE.Line | null = null;

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    ctx.root.add(makeIdealSpringGroup(ctx.data));
    ctx.setMotionTrail(
      ctx.data.states.map((state) => new THREE.Vector3(state[0], 0, 0)),
      80,
    );
    this.dynamicSpring = lineFromPoints([], new THREE.Color(theme.cool), 0.82);
    ctx.root.add(this.dynamicSpring);
    ctx.marker.scale.setScalar(1.35);
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    const x = frame.state[0];
    this.ctx.marker.position.set(x, 0, 0);
    if (this.dynamicSpring) {
      const left = -1.29;
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= 42; i += 1) {
        const alpha = i / 42;
        const sx = left + (x - left) * alpha;
        const sy = Math.sin(alpha * Math.PI * 16) * 0.105;
        const taper = Math.sin(alpha * Math.PI);
        points.push(new THREE.Vector3(sx, 0.02 + sy * taper, 0.03 * Math.cos(alpha * Math.PI * 16) * taper));
      }
      this.dynamicSpring.geometry.dispose();
      this.dynamicSpring.geometry = new THREE.BufferGeometry().setFromPoints(points);
    }
    this.ctx.root.rotation.y = Math.sin(frame.elapsed * 0.08) * 0.06;
  }

  cameraDefault(): CameraDefaultSpec {
    return { position: [2.25, 1.08, 2.75], target: [0, 0, 0], useHints: false };
  }

  dispose(): void {
    this.dynamicSpring?.geometry.dispose();
    this.dynamicSpring = null;
    this.ctx = null;
  }
}
