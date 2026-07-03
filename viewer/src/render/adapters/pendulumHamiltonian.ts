import * as THREE from "three";
import { FlowField } from "../../flow";
import type { RendererHints, Trajectory } from "../../data/trajectory";
import { contextLine, flowRange, makeLabel, symbolicFlowField } from "../primitives";
import type {
  AdapterContext,
  AdapterFrame,
  CameraDefaultSpec,
  SystemAdapter,
} from "../SystemAdapter";

/**
 * FE-083 — the pendulum Hamiltonian-flow lens as a system adapter, moved
 * verbatim from `threeScene.ts`: the H(θ, pθ) energy surface, the exported
 * trajectory drawn on it, the advected phase-space flow, and the live marker
 * riding the surface.
 *
 * The flow prefers the exported symbolic descriptor (BE-110) and only falls
 * back to the hardcoded ODE when the export carries none; the surface shape
 * still evaluates H in TypeScript (pre-existing boundary smell). The exported
 * trajectory itself is never recomputed.
 */

const PENDULUM_GRAVITY = 9.81;

function pendulumHamiltonian(theta: number, momentum: number): number {
  return 0.5 * momentum * momentum + PENDULUM_GRAVITY * (1 - Math.cos(theta));
}

function pendulumPoint(theta: number, momentum: number, energyOffset = 0): THREE.Vector3 {
  return new THREE.Vector3(
    theta * 0.62,
    (pendulumHamiltonian(theta, momentum) + energyOffset) * 0.1,
    momentum * 0.42,
  );
}

function makePendulumSurface(): THREE.Mesh {
  const thetaMin = -Math.PI;
  const thetaMax = Math.PI;
  const momentumMin = -3.2;
  const momentumMax = 3.2;
  const thetaSegments = 88;
  const momentumSegments = 54;
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const color = new THREE.Color();

  for (let i = 0; i <= thetaSegments; i += 1) {
    const theta = thetaMin + (i / thetaSegments) * (thetaMax - thetaMin);
    for (let j = 0; j <= momentumSegments; j += 1) {
      const momentum = momentumMin + (j / momentumSegments) * (momentumMax - momentumMin);
      const point = pendulumPoint(theta, momentum);
      positions.push(point.x, point.y, point.z);
      color.setHSL(0.52 - Math.min(0.38, pendulumHamiltonian(theta, momentum) / 42), 0.42, 0.58);
      colors.push(color.r, color.g, color.b);
    }
  }

  const row = momentumSegments + 1;
  for (let i = 0; i < thetaSegments; i += 1) {
    for (let j = 0; j < momentumSegments; j += 1) {
      const a = i * row + j;
      const b = (i + 1) * row + j;
      const c = (i + 1) * row + j + 1;
      const d = i * row + j + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  return new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  );
}

// Advected particles drifting along the Hamiltonian phase-space field, replacing
// the old discrete arrow grid. The same primitive is meant to scale to fluids.
function makePendulumFlow(hints: RendererHints): FlowField {
  const [flowXMin, flowXMax] = flowRange(hints, "x", [-2.9, 2.9]);
  const [flowZMin, flowZMax] = flowRange(hints, "z", [-3.05, 3.05]);
  return new FlowField({
    // theta_dot = p,  p_dot = -g sin(theta)
    field: symbolicFlowField(hints, (theta, momentum) => [momentum, -PENDULUM_GRAVITY * Math.sin(theta)]),
    bounds: { xMin: flowXMin, xMax: flowXMax, yMin: flowZMin, yMax: flowZMax },
    toPosition: (theta, momentum) => pendulumPoint(theta, momentum, 0.14),
    count: 900,
    rate: 0.16,
    life: 3.0,
    size: 0.05,
  });
}

function makePendulumHamiltonianGroup(data: Trajectory): THREE.Group {
  const group = new THREE.Group();
  group.rotation.y = -0.22;
  group.add(makePendulumSurface());
  group.add(
    contextLine(data.states.map((state) => pendulumPoint(state[0], state[1], 0.08)), 0.34),
  );

  const thetaLabel = makeLabel("θ");
  thetaLabel.position.copy(pendulumPoint(Math.PI + 0.4, 0, 0.2));
  group.add(thetaLabel);

  const momentumLabel = makeLabel("pθ");
  momentumLabel.position.copy(pendulumPoint(0, 3.55, 0.2));
  group.add(momentumLabel);

  const energyLabel = makeLabel("H");
  energyLabel.position.set(-2.75, 2.35, -1.95);
  group.add(energyLabel);

  return group;
}

export class PendulumHamiltonianAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    ctx.root.add(makePendulumHamiltonianGroup(ctx.data));
    ctx.setMotionTrail(
      ctx.data.states.map((state) => pendulumPoint(state[0], state[1], 0.22)),
      90,
    );
    ctx.setFlow(makePendulumFlow(ctx.hints));
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    this.ctx.marker.position.copy(pendulumPoint(frame.state[0], frame.state[1], 0.22));
    this.ctx.root.rotation.y = Math.sin(frame.elapsed * 0.16) * 0.08;
  }

  cameraDefault(): CameraDefaultSpec {
    return { position: [4.3, 2.55, 5.3], target: [0, 0.72, 0], useHints: false };
  }

  dispose(): void {
    this.ctx = null;
  }
}
