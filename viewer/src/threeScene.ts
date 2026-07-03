import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { AttitudeBody } from "./attitudeBody";
import { Stage } from "./render/stage";
import { Trail } from "./render/Trail";
import { bodyColor, scalarScale, viridis } from "./design/colormaps";
import { theme } from "./design/theme";
import { FieldSurface } from "./fieldSurface";
import { FlowField } from "./flow";
import {
  nBodyConfig,
  orientationChannel,
  rendererHints,
  rigidBodyGeometry,
  surfaceFieldSeriesList,
  surfaceGeodesicGeometry,
  surfaceParallelTransport,
  wormholeGeodesicGeometry,
  type NBodyConfig,
  type Orientation,
  type ReferenceGeometryHint,
  type RendererHints,
  type RigidBodyGeometry,
  type SurfaceFieldSeries,
  type SurfaceGeodesicGeometry,
  type SurfaceParallelTransport,
  type Trajectory,
  type Vector3Tuple,
} from "./data/trajectory";

export type { Trajectory };

export type ThreeMode =
  | "pendulumHamiltonian"
  | "sphereGeodesic"
  | "surfaceGeodesic"
  | "wormholeGeodesic"
  | "chargedParticle"
  | "uniformGravity"
  | "idealSpring"
  | "keplerOrbit"
  | "beadHoop"
  | "lorenzAttractor"
  | "henonHeilesFlow"
  | "symmetricTopAxis"
  | "freeRigidBodyPolhode"
  | "nBodyOrbits"
  | "membraneModes";

const PENDULUM_GRAVITY = 9.81;
// Seconds for one full loop through a membrane displacement series.
const MEMBRANE_PERIOD = 6;

type LorenzTransform = {
  center: THREE.Vector3;
  scale: number;
};

type PotentialSurfaceMetadata = {
  xValues: number[];
  yValues: number[];
  values: number[][];
  energy?: number;
};

function vectorFromTuple(value: Vector3Tuple): THREE.Vector3 {
  return new THREE.Vector3(value[0], value[1], value[2]);
}

function referenceHint(hints: RendererHints, kind: string): ReferenceGeometryHint | undefined {
  return hints.referenceGeometry?.find((item) => item.kind === kind);
}

function axisRange(hints: RendererHints, axis: "x" | "y" | "z", fallback: [number, number]): [number, number] {
  return hints.bounds?.[axis] ?? fallback;
}

function flowRange(hints: RendererHints, axis: "x" | "z", fallback: [number, number]): [number, number] {
  return hints.flow?.bounds?.[axis] ?? fallback;
}

function flowParameter(hints: RendererHints, name: string, fallback: number): number {
  return hints.flow?.parameters?.[name] ?? fallback;
}

function symbolicFlowField(
  hints: RendererHints,
  fallback: (x: number, y: number) => [number, number],
): (x: number, y: number) => [number, number] {
  if (hints.flow?.evaluation !== "symbolic") {
    return fallback;
  }
  if (hints.flow.kind === "pendulumHamiltonian") {
    const gravity = flowParameter(hints, "g", PENDULUM_GRAVITY);
    return (theta, momentum) => [momentum, -gravity * Math.sin(theta)];
  }
  if (hints.flow.kind === "magneticRotation") {
    const omega = flowParameter(hints, "omega", 1);
    return (x, z) => [-omega * z, omega * x];
  }
  if (hints.flow.kind === "centralAttraction") {
    const mu = flowParameter(hints, "mu", 1);
    const softening = flowParameter(hints, "softening", 0.18);
    const exponent = flowParameter(hints, "exponent", 1.25);
    return (x, z) => {
      const radiusSquared = x * x + z * z + softening;
      const scale = mu / Math.pow(radiusSquared, exponent);
      return [-x * scale, -z * scale];
    };
  }
  return fallback;
}

function makeLabel(text: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Unable to create label canvas.");
  }

  context.font = '700 42px "Space Grotesk", "IBM Plex Sans", system-ui, sans-serif';
  context.fillStyle = theme.textPrimary;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, canvas.width / 2, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
    }),
  );
  sprite.scale.set(0.52, 0.2, 1);
  return sprite;
}

function lineFromPoints(
  points: THREE.Vector3[],
  color: THREE.ColorRepresentation,
  opacity = 1,
): THREE.Line {
  return new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
    }),
  );
}

function vectorArrow(
  start: THREE.Vector3,
  vector: THREE.Vector3,
  color: THREE.ColorRepresentation,
  opacity = 0.55,
): THREE.Group {
  const group = new THREE.Group();
  const length = vector.length();
  if (length < 1e-6) {
    return group;
  }

  const end = start.clone().add(vector);
  const material = new THREE.LineBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
  });
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([start, end]), material));

  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.026, 0.095, 14),
    new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
    }),
  );
  cone.position.copy(end);
  cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vector.clone().normalize());
  group.add(cone);
  return group;
}

function contextLine(points: THREE.Vector3[], opacity = 0.28): THREE.Line {
  return lineFromPoints(points, new THREE.Color(theme.cool), opacity);
}

function trajectoryEvery<T>(items: T[], count: number): T[] {
  if (items.length <= count) {
    return items;
  }
  const step = Math.max(1, Math.floor(items.length / count));
  return items.filter((_item, index) => index % step === 0);
}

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

/**
 * FE-049 — the surface-geodesic lens. Renders the exported surface-of-revolution
 * embedding mesh (BE-100/BE-101) with the geodesic drawn on the surface in
 * embedded coordinates. Both the mesh and the geodesic polyline come straight
 * from `metadata.surfaceGeometry`; nothing about the surface or the geodesic is
 * recomputed here, so a sphere's geodesics read as great circles, a torus's wind
 * around the tube, etc. — whatever Python integrated and embedded.
 *
 * FE-050 — when the export carries a curvature scalar field (BE-105), the mesh is
 * tinted per-vertex through the shared scalar scale (FE-038): saddle (K<0) reads
 * dark, flat (K≈0) mid-ramp, and dome (K>0) bright, so curvature is visible on the
 * surface. The colors are the exported curvature, never recomputed here; the
 * matching legend is keyed in `main.ts`.
 */
function makeSurfaceGeodesicGroup(geometry: SurfaceGeodesicGeometry): THREE.Group {
  const group = new THREE.Group();
  const { points, triangles, shape } = geometry.mesh;

  const positions = new Float32Array(points.length * 3);
  for (let i = 0; i < points.length; i += 1) {
    positions[i * 3] = points[i][0];
    positions[i * 3 + 1] = points[i][1];
    positions[i * 3 + 2] = points[i][2];
  }
  const indices: number[] = [];
  for (const [a, b, c] of triangles) {
    indices.push(a, b, c);
  }
  const meshGeometry = new THREE.BufferGeometry();
  meshGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  meshGeometry.setIndex(indices);
  meshGeometry.computeVertexNormals();

  // FE-050: paint each vertex by its exported curvature (when present). The
  // surface goes more opaque when colored so the field reads, rather than the
  // faint neutral shell used when no curvature is exported.
  const curvature = geometry.curvature;
  const colored = curvature !== undefined && curvature.values.length === points.length;
  if (colored && curvature) {
    const scale = scalarScale(viridis, curvature.range);
    const colors = new Float32Array(points.length * 3);
    for (let i = 0; i < points.length; i += 1) {
      const [r, g, b] = scale.atUnit(curvature.values[i]);
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    }
    meshGeometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  }

  const surface = new THREE.Mesh(
    meshGeometry,
    new THREE.MeshStandardMaterial({
      color: colored ? 0xffffff : 0xdbe8f0,
      vertexColors: colored,
      transparent: true,
      opacity: colored ? 0.74 : 0.4,
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  group.add(surface);

  // Coarse parameter curves (every few u / phi grid lines) make the surface's
  // shape legible without drawing the full dense triangle wireframe.
  group.add(makeSurfaceGuideLines(points, shape));

  // The geodesic, drawn on the surface from the exported embedded polyline. It
  // renders on top of the (opaque, curvature-colored) surface so the curve stays
  // legible; a near-white line keeps contrast across the whole viridis ramp.
  const geodesicLine = lineFromPoints(
    geometry.geodesic.map(vectorFromTuple),
    new THREE.Color(colored ? theme.textPrimary : theme.accentStrong),
    0.95,
  );
  drawOnTop(geodesicLine, 2);
  group.add(geodesicLine);

  return group;
}

// Locate the embedding [x, y, z] state columns by name, falling back to the last
// three columns. Used to ride the live marker along the exported geodesic surface.
function embeddingColumnsOf(data: Trajectory): [number, number, number] {
  const ix = data.state_names.indexOf("x");
  const iy = data.state_names.indexOf("y");
  const iz = data.state_names.indexOf("z");
  if (ix >= 0 && iy >= 0 && iz >= 0) {
    return [ix, iy, iz];
  }
  const width = data.states[0]?.length ?? 3;
  return [width - 3, width - 2, width - 1];
}

/**
 * FE-053 — the Ellis-wormhole embedding lens. Reuses the surface-geodesic mesh
 * primitive (FE-049) for the funnel surface + geodesic-on-surface, then highlights
 * the throat: the narrowest circle of the funnel, where a reflected geodesic turns
 * back and a traversing one passes through to the far sheet. Whether the exported
 * geodesic reflects or traverses reads straight off the curve on the surface.
 */
function makeWormholeEmbeddingGroup(geometry: SurfaceGeodesicGeometry): THREE.Group {
  const group = makeSurfaceGeodesicGroup(geometry);
  const throat = makeWormholeThroatRing(geometry.mesh.points, geometry.mesh.shape);
  if (throat) {
    group.add(throat);
  }
  return group;
}

// Find the funnel's throat — the mesh row (constant u) with the smallest mean
// cylindrical radius — and draw it as a closed ring, so the narrowest circle the
// geodesic must cross to traverse the wormhole is visible on the surface.
function makeWormholeThroatRing(
  points: Vector3Tuple[],
  shape: [number, number],
): THREE.Line | null {
  const [uCount, phiCount] = shape;
  if (uCount < 1 || phiCount < 2) {
    return null;
  }
  let throatRow = 0;
  let throatRadius = Infinity;
  for (let u = 0; u < uCount; u += 1) {
    let sum = 0;
    for (let phi = 0; phi < phiCount; phi += 1) {
      const [x, y] = points[u * phiCount + phi];
      sum += Math.hypot(x, y);
    }
    const meanRadius = sum / phiCount;
    if (meanRadius < throatRadius) {
      throatRadius = meanRadius;
      throatRow = u;
    }
  }
  const ring: THREE.Vector3[] = [];
  for (let phi = 0; phi < phiCount; phi += 1) {
    ring.push(vectorFromTuple(points[throatRow * phiCount + phi]));
  }
  ring.push(ring[0].clone());
  const line = lineFromPoints(ring, new THREE.Color(theme.accent), 0.95);
  drawOnTop(line, 3);
  return line;
}

// Force an object (and its children) to render over the surface regardless of
// depth, so curves and frames drawn on an opaque surface stay visible.
function drawOnTop(object: THREE.Object3D, renderOrder: number): void {
  object.renderOrder = renderOrder;
  object.traverse((node) => {
    const candidate = node as THREE.Mesh | THREE.Line;
    const material = candidate.material;
    if (!material) {
      return;
    }
    for (const entry of Array.isArray(material) ? material : [material]) {
      entry.depthTest = false;
      entry.transparent = true;
    }
  });
}

// Build faint u/phi parameter curves from the flattened (u outer, phi inner)
// mesh grid so a translucent surface reads as a shaped surface, not a blob.
function makeSurfaceGuideLines(points: Vector3Tuple[], shape: [number, number]): THREE.LineSegments {
  const [uCount, phiCount] = shape;
  const at = (u: number, phi: number): THREE.Vector3 => vectorFromTuple(points[u * phiCount + phi]);
  const segments: THREE.Vector3[] = [];
  const uStep = Math.max(1, Math.floor(uCount / 12));
  const phiStep = Math.max(1, Math.floor(phiCount / 12));
  for (let u = 0; u < uCount; u += uStep) {
    for (let phi = 0; phi < phiCount - 1; phi += 1) {
      segments.push(at(u, phi), at(u, phi + 1));
    }
  }
  for (let phi = 0; phi < phiCount; phi += phiStep) {
    for (let u = 0; u < uCount - 1; u += 1) {
      segments.push(at(u, phi), at(u + 1, phi));
    }
  }
  return new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(segments),
    new THREE.LineBasicMaterial({
      color: new THREE.Color(theme.textFaint),
      transparent: true,
      opacity: 0.16,
    }),
  );
}

// On-stage display length for the (unit-length) transported frame vectors.
const TRANSPORT_ARROW_LENGTH = 0.62;

/**
 * FE-051 — the parallel-transport frame overlay for the surface-geodesic lens.
 * Draws the exported transported frame (BE-104) as a faint comb of vectors along
 * the whole curve plus an anchored arrow at the start, and returns a live arrow
 * the scene glides along the curve as playback advances. Because the vectors are
 * rendered exactly as exported, the frame's turning reflects the surface's
 * curvature: it locks to a straight path on a flat surface (no rotation) and the
 * gap between the start anchor and the curve's end frame is the holonomy angle
 * (directly legible when the curve closes into a loop).
 */
function makeParallelTransportGroup(
  positions: THREE.Vector3[],
  transport: SurfaceParallelTransport,
): { group: THREE.Group; arrow: THREE.ArrowHelper; positions: THREE.Vector3[]; vectors: THREE.Vector3[] } {
  const group = new THREE.Group();
  const allVectors = transport.embeddedVectors.map(vectorFromTuple);
  const count = Math.min(positions.length, allVectors.length);
  const curve = positions.slice(0, count);
  const vectors = allVectors.slice(0, count);
  const color = new THREE.Color(theme.cool);

  // Comb: the transported field sampled along the curve, so the frame's turning
  // along the path reads at a glance.
  const step = Math.max(1, Math.floor(count / 20));
  for (let i = 0; i < count; i += step) {
    group.add(vectorArrow(curve[i], vectors[i].clone().multiplyScalar(TRANSPORT_ARROW_LENGTH), color, 0.45));
  }
  // The initial transported frame, anchored at the start as the holonomy
  // reference the end frame is compared against.
  group.add(vectorArrow(curve[0], vectors[0].clone().multiplyScalar(TRANSPORT_ARROW_LENGTH), color, 0.9));

  // The live transported frame that glides along the curve during playback —
  // larger and fully opaque so it reads as the active frame against the comb.
  const arrow = new THREE.ArrowHelper(
    vectors[0].clone().normalize(),
    curve[0].clone(),
    TRANSPORT_ARROW_LENGTH,
    color.getHex(),
    0.22,
    0.14,
  );
  group.add(arrow);

  // The transported frame sits on the surface; draw it over the (opaque) mesh so
  // the comb and the live arrow stay legible.
  drawOnTop(group, 3);
  return { group, arrow, positions: curve, vectors };
}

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

function potentialSurfaceMetadata(data: Trajectory): PotentialSurfaceMetadata | null {
  const surface = data.metadata?.potentialSurface;
  if (!surface || typeof surface !== "object") {
    return null;
  }
  const candidate = surface as Partial<PotentialSurfaceMetadata>;
  if (!Array.isArray(candidate.xValues) || !Array.isArray(candidate.yValues) || !Array.isArray(candidate.values)) {
    return null;
  }
  return candidate as PotentialSurfaceMetadata;
}

function henonPotential(x: number, y: number, data: Trajectory): number {
  const metadata = data.metadata as { stiffness?: number; coupling?: number } | undefined;
  const stiffness = metadata?.stiffness ?? 1;
  const coupling = metadata?.coupling ?? 1;
  return 0.5 * stiffness * (x * x + y * y) + coupling * (x * x * y - (y * y * y) / 3);
}

function henonSurfaceTransform(hints: RendererHints): { scale: Vector3Tuple; offset: Vector3Tuple } {
  const surface = referenceHint(hints, "potentialSurface");
  return {
    scale: surface?.scale ?? [1.38, 0.95, 1.38],
    offset: surface?.offset ?? [0.0, -0.36, 0.0],
  };
}

function henonPoint(state: number[], data: Trajectory, hints: RendererHints): THREE.Vector3 {
  const x = state[0];
  const y = state[1];
  const transform = henonSurfaceTransform(hints);
  return new THREE.Vector3(
    x * transform.scale[0] + transform.offset[0],
    henonPotential(x, y, data) * transform.scale[1] + transform.offset[1],
    y * transform.scale[2] + transform.offset[2],
  );
}

function makeHenonSurface(data: Trajectory, hints: RendererHints): THREE.Group {
  const surface = potentialSurfaceMetadata(data);
  if (!surface) {
    return new THREE.Group();
  }
  // The potential surface is the static-mesh consumer of the shared field
  // primitive (FE-039): a scalar grid lifted into a height surface and tinted
  // through the shared viridis scale, with faint reference grid lines.
  const fieldSurface = new FieldSurface({
    grid: { xValues: surface.xValues, yValues: surface.yValues, values: surface.values },
    transform: henonSurfaceTransform(hints),
    colormap: viridis,
    gridLines: true,
    opacity: 0.5,
  });
  return fieldSurface.object;
}

function makeHenonHeilesGroup(data: Trajectory, hints: RendererHints): THREE.Group {
  const group = new THREE.Group();
  group.rotation.y = -0.24;
  group.add(makeHenonSurface(data, hints));
  const transform = henonSurfaceTransform(hints);

  const trajectory = data.states.map((state) => henonPoint(state, data, hints));
  group.add(contextLine(trajectory, 0.28));
  group.add(lineFromPoints(trajectory, new THREE.Color(theme.textFaint), 0.1));

  const metadata = data.metadata as { stiffness?: number; coupling?: number } | undefined;
  const stiffness = metadata?.stiffness ?? 1;
  const coupling = metadata?.coupling ?? 1;
  const [sampleXMin, sampleXMax] = flowRange(hints, "x", [-0.85, 0.86]);
  const [sampleYMin, sampleYMax] = flowRange(hints, "z", [-0.78, 0.79]);
  const xStep = Math.max(0.12, (sampleXMax - sampleXMin) / 5);
  const yStep = Math.max(0.12, (sampleYMax - sampleYMin) / 5);
  for (let x = sampleXMin; x <= sampleXMax + 1e-6; x += xStep) {
    for (let y = sampleYMin; y <= sampleYMax + 1e-6; y += yStep) {
      const value = henonPotential(x, y, data);
      const forceX = -(stiffness * x + 2 * coupling * x * y);
      const forceY = -(stiffness * y + coupling * (x * x - y * y));
      const force = new THREE.Vector3(forceX, 0, forceY);
      if (force.length() < 1e-5) {
        continue;
      }
      const start = new THREE.Vector3(
        x * transform.scale[0] + transform.offset[0],
        value * transform.scale[1] + transform.offset[1] + 0.12,
        y * transform.scale[2] + transform.offset[2],
      );
      group.add(vectorArrow(start, force.normalize().multiplyScalar(0.12), new THREE.Color(theme.textFaint), 0.22));
    }
  }

  const label = makeLabel("H");
  label.position.set(-1.3, 0.72, -1.25);
  group.add(label);
  return group;
}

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
  // orientation, with the live tip tracked by the motion trail in render().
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

/** The index of the intermediate principal moment — the unstable spin axis. */
function intermediateMomentAxis(moments: Vector3Tuple): number {
  const order = [0, 1, 2].sort((a, b) => moments[a] - moments[b]);
  return order[1];
}

/**
 * FE-041 — the Poinsot construction for the free asymmetric top: the
 * body-frame angular-momentum sphere, the kinetic-energy ellipsoid, and the
 * polhode where they intersect. The momentum curve is drawn straight from the
 * exported geometry (body-angular-momentum space), normalized so the sphere has
 * unit radius. The intermediate principal axis is highlighted so the wide swing
 * of near-separatrix motion — the intermediate-axis instability — reads clearly.
 * The tumbling body reuses `AttitudeBody` rather than re-rolling a shell.
 */
function makePolhodeGroup(
  geometry: RigidBodyGeometry,
  orientation: Orientation | null,
): { group: THREE.Group; body: AttitudeBody | null; curve: THREE.Vector3[] } {
  const group = new THREE.Group();
  const targetRadius = 1;
  const scale = geometry.sphereRadius > 1e-9 ? targetRadius / geometry.sphereRadius : 1;

  // Angular-momentum sphere |L| = const — the faint reference surface.
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(targetRadius, 40, 24),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(theme.textFaint),
      wireframe: true,
      transparent: true,
      opacity: 0.12,
    }),
  );
  group.add(sphere);

  // Kinetic-energy ellipsoid L1^2/I1 + L2^2/I2 + L3^2/I3 = 2H.
  const [ea, eb, ec] = geometry.ellipsoidSemiAxes;
  const ellipsoid = new THREE.Mesh(
    new THREE.SphereGeometry(1, 40, 24),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(theme.cool),
      wireframe: true,
      transparent: true,
      opacity: 0.22,
    }),
  );
  ellipsoid.scale.set(ea * scale, eb * scale, ec * scale);
  group.add(ellipsoid);

  // Principal axes; highlight the intermediate-moment axis (the unstable one).
  const intermediate = intermediateMomentAxis(geometry.principalMoments);
  const axisExtent = targetRadius * 1.18;
  for (let axis = 0; axis < 3; axis += 1) {
    const dir = new THREE.Vector3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0);
    const highlighted = axis === intermediate;
    group.add(
      lineFromPoints(
        [dir.clone().multiplyScalar(-axisExtent), dir.clone().multiplyScalar(axisExtent)],
        new THREE.Color(highlighted ? theme.accentStrong : theme.textFaint),
        highlighted ? 0.6 : 0.26,
      ),
    );
    const label = makeLabel(String(axis + 1));
    label.position.copy(dir.clone().multiplyScalar(axisExtent + 0.14));
    group.add(label);
  }

  // The polhode: the sphere ∩ energy-ellipsoid intersection, from exported data.
  const curve = geometry.angularMomentumCurve.map(
    (point) => new THREE.Vector3(point[0] * scale, point[1] * scale, point[2] * scale),
  );
  group.add(lineFromPoints(curve, new THREE.Color(theme.accent), 0.9));

  // The tumbling body at the centre, oriented from the exported quaternion.
  let body: AttitudeBody | null = null;
  if (orientation) {
    body = new AttitudeBody({ halfExtents: [0.14, 0.14, 0.26], triadLength: 0.4, opacity: 0.26 });
    group.add(body.object);
  }

  return { group, body, curve };
}

/**
 * FE-042 — per-body orbit trails for the N-body gravity systems, framed on the
 * center of mass. The bodies' planar positions are the leading state columns
 * (already COM-shifted by the backend); each body draws its full orbit trail and
 * a live marker in a distinct palette color. The orbits are normalized to a
 * consistent on-stage size from the exported bounds so the figure-eight and
 * Sun–planets presets frame alike. The viewer plots the exported trajectory; it
 * never integrates the gravitational N-body problem.
 */
function makeNBodyGroup(
  data: Trajectory,
  config: NBodyConfig,
): { group: THREE.Group; markers: THREE.Mesh[]; paths: THREE.Vector3[][] } {
  const group = new THREE.Group();

  const xBound = config.bounds?.x ?? [-1, 1];
  const yBound = config.bounds?.y ?? [-1, 1];
  const maxExtent = Math.max(
    Math.abs(xBound[0]),
    Math.abs(xBound[1]),
    Math.abs(yBound[0]),
    Math.abs(yBound[1]),
    1e-6,
  );
  const scale = 1.3 / maxExtent;

  // The center of mass sits at the origin in the COM frame — mark it faintly.
  group.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(0.03, 16, 12),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(theme.textFaint),
        transparent: true,
        opacity: 0.6,
      }),
    ),
  );

  const markers: THREE.Mesh[] = [];
  const paths: THREE.Vector3[][] = [];
  for (let body = 0; body < config.bodyCount; body += 1) {
    const color = new THREE.Color(bodyColor(body));
    const path = data.states.map(
      (state) => new THREE.Vector3(state[2 * body] * scale, 0, state[2 * body + 1] * scale),
    );
    paths.push(path);
    group.add(lineFromPoints(path, color, 0.6));

    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 24, 16),
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.34,
        metalness: 0.1,
        emissive: color.clone().multiplyScalar(0.35),
      }),
    );
    marker.position.copy(path[0]);
    group.add(marker);
    markers.push(marker);
  }

  return { group, markers, paths };
}

/**
 * FE-047 — a 2D membrane mode as an animated displacement surface. The exported
 * displacement series (a modal superposition over time, BE-095) is lifted into the
 * shared `FieldSurface` (FE-039): each frame's grid becomes a height field tinted
 * through the scalar scale, and `update(elapsed)` loops the surface through the
 * frames. Scene-x maps to the surface's second axis and scene-z to the first, so
 * the grid drops onto FieldSurface's row/col convention without transposing the
 * exported data. The viewer plays the exported frames; it never solves the
 * membrane wave equation.
 */
function makeMembraneSurface(series: SurfaceFieldSeries): FieldSurface {
  const xs = series.axes[1];
  const zs = series.axes[0];
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const zMin = Math.min(...zs);
  const zMax = Math.max(...zs);
  const extent = Math.max(xMax - xMin, zMax - zMin, 1e-6);
  const planar = 2.2 / extent;

  // Peak displacement sets both the height exaggeration and a symmetric color
  // domain, so the oscillating field reads crest-bright / trough-dark.
  let amplitude = 0;
  for (const frame of series.frames) {
    for (const row of frame) {
      for (const value of row) {
        const magnitude = Math.abs(value);
        if (Number.isFinite(magnitude) && magnitude > amplitude) {
          amplitude = magnitude;
        }
      }
    }
  }
  const heightScale = amplitude > 1e-6 ? 0.5 / amplitude : 1;
  const domain: [number, number] = amplitude > 1e-6 ? [-amplitude, amplitude] : [-1, 1];

  return new FieldSurface({
    grid: { xValues: xs, yValues: zs, values: series.frames[0] },
    frames: series.frames,
    transform: {
      scale: [planar, heightScale, planar],
      offset: [-((xMin + xMax) / 2) * planar, 0, -((zMin + zMax) / 2) * planar],
    },
    colormap: viridis,
    colorDomain: domain,
    gridLines: true,
    opacity: 0.62,
    period: MEMBRANE_PERIOD,
  });
}

export class ThreeScene {
  // FE-080: the renderer/scene/camera/controls/lights now live in Stage; these
  // getters keep the per-system scene-graph code below reaching through to them
  // unchanged while the shared pipeline evolves in one place.
  private readonly stage: Stage;
  private get scene(): THREE.Scene {
    return this.stage.scene;
  }
  private get camera(): THREE.PerspectiveCamera {
    return this.stage.camera;
  }
  private get controls(): OrbitControls {
    return this.stage.controls;
  }
  private readonly root = new THREE.Group();
  private readonly marker: THREE.Mesh;
  private dynamicSpring: THREE.Line | null = null;
  private beadHoop: THREE.Group | null = null;
  private beadHoopOmega = 0;
  private lorenzTransform: LorenzTransform = { center: new THREE.Vector3(), scale: 1 };
  private henonData: Trajectory | null = null;
  private henonHints: RendererHints = {};
  private attitudeBody: AttitudeBody | null = null;
  private attitudeOrientation: Orientation | null = null;
  private attitudeTipRadius = 1;
  private polhodeCurve: THREE.Vector3[] = [];
  private nBodyMarkers: THREE.Mesh[] = [];
  private nBodyPaths: THREE.Vector3[][] = [];
  private membraneSeries: SurfaceFieldSeries[] = [];
  private membraneSurface: FieldSurface | null = null;
  private membraneIndex = 0;
  private transportArrow: THREE.ArrowHelper | null = null;
  private transportPositions: THREE.Vector3[] = [];
  private transportVectors: THREE.Vector3[] = [];
  private motionTrail: Trail | null = null;
  // FE-085: per-body fading trails for the N-body lens, one per marker.
  private nBodyTrails: Trail[] = [];
  // Scratch for feeding the canvas CSS size to the fat-line trail materials.
  private readonly viewSize = new THREE.Vector2();
  // The state columns holding the embedding [x, y, z] of the wormhole geodesic, so
  // the live marker rides the funnel surface without assuming a fixed layout.
  private embeddingColumns: [number, number, number] = [0, 1, 2];
  private flow: FlowField | null = null;
  private active = false;
  private mode: ThreeMode | null = null;
  // The exported "home" framing for the current scene, captured after
  // setVisualization applies camera hints. resetCamera() restores it.
  private readonly homeCameraPosition = new THREE.Vector3();
  private readonly homeTarget = new THREE.Vector3();
  private homeMinDistance = 2.8;
  private homeMaxDistance = 9.0;
  private hasHomeCamera = false;

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas);
    this.stage.add(this.root);

    this.marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.105, 28, 18),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(theme.accentStrong),
        roughness: 0.3,
        metalness: 0.1,
        emissive: new THREE.Color(theme.accent),
        emissiveIntensity: 0.5,
      }),
    );
  }

  setActive(active: boolean) {
    this.active = active;
    if (active) {
      this.resize();
      this.stage.render();
    }
  }

  // FE-082 — toggle the bloom/SMAA post-processing composer. Off restores the
  // plain renderer path (same single ACES tone map, no bloom); the cinematic
  // mode (FE-089) drives this.
  setQuality(on: boolean) {
    this.stage.setQuality(on);
    if (this.active) {
      this.stage.render();
    }
  }

  get qualityEnabled(): boolean {
    return this.stage.qualityEnabled;
  }

  setVisualization(mode: ThreeMode, data: Trajectory) {
    this.mode = mode;
    const hints = rendererHints(data);
    this.root.clear();
    this.dynamicSpring = null;
    this.beadHoop = null;
    this.beadHoopOmega = 0;
    this.lorenzTransform = { center: new THREE.Vector3(), scale: 1 };
    this.henonData = null;
    this.henonHints = {};
    this.attitudeBody?.dispose();
    this.attitudeBody = null;
    this.attitudeOrientation = null;
    this.attitudeTipRadius = 1;
    this.polhodeCurve = [];
    this.nBodyMarkers = [];
    this.nBodyPaths = [];
    this.membraneSurface?.dispose();
    this.membraneSurface = null;
    this.membraneSeries = [];
    this.membraneIndex = 0;
    this.transportArrow = null;
    this.transportPositions = [];
    this.transportVectors = [];
    this.marker.visible = true;
    this.motionTrail?.dispose();
    this.motionTrail = null;
    for (const trail of this.nBodyTrails) {
      trail.dispose();
    }
    this.nBodyTrails = [];
    this.flow?.dispose();
    this.flow = null;
    this.marker.scale.setScalar(1);
    this.controls.minDistance = 2.8;
    this.controls.maxDistance = 9.0;

    if (mode === "pendulumHamiltonian") {
      this.root.add(makePendulumHamiltonianGroup(data));
      this.setMotionTrail(data.states.map((state) => pendulumPoint(state[0], state[1], 0.22)), 90);
      this.flow = makePendulumFlow(hints);
      this.root.add(this.flow.object);
      this.camera.position.set(4.3, 2.55, 5.3);
      this.controls.target.set(0, 0.72, 0);
    } else if (mode === "sphereGeodesic") {
      this.root.add(makeSphereGeodesicGroup(data, hints));
      this.setMotionTrail(data.states.map((state) => new THREE.Vector3(state[4], state[5], state[6])), 90);
      this.applyCameraHints(hints, [2.5, 1.6, 3.2], [0, 0, 0]);
    } else if (mode === "surfaceGeodesic") {
      const geometry = surfaceGeodesicGeometry(data);
      if (geometry) {
        this.root.add(makeSurfaceGeodesicGroup(geometry));
      }
      const transport = surfaceParallelTransport(data);
      if (transport) {
        const positions = data.states.map((state) => new THREE.Vector3(state[4], state[5], state[6]));
        const built = makeParallelTransportGroup(positions, transport);
        this.root.add(built.group);
        this.transportArrow = built.arrow;
        this.transportPositions = built.positions;
        this.transportVectors = built.vectors;
      }
      this.setMotionTrail(data.states.map((state) => new THREE.Vector3(state[4], state[5], state[6])), 110);
      this.applyCameraHints(hints, [3.4, -3.6, 2.8], [0, 0, 0]);
    } else if (mode === "wormholeGeodesic") {
      const geometry = wormholeGeodesicGeometry(data);
      if (geometry) {
        this.root.add(makeWormholeEmbeddingGroup(geometry));
      }
      // The geodesic's embedding [x, y, z] is the trajectory's named columns; the
      // marker rides those so it stays on the funnel surface.
      const [ix, iy, iz] = embeddingColumnsOf(data);
      this.embeddingColumns = [ix, iy, iz];
      this.setMotionTrail(
        data.states.map((state) => new THREE.Vector3(state[ix], state[iy], state[iz])),
        130,
      );
      this.controls.maxDistance = 32;
      this.applyCameraHints(hints, [9.6, -11.0, 5.5], [0, 0, 0]);
    } else if (mode === "chargedParticle") {
      this.root.add(makeChargedParticleGroup(data, hints));
      this.setMotionTrail(data.states.map((state) => new THREE.Vector3(state[0], state[2] * 0.62, state[1])), 110);
      this.marker.scale.setScalar(0.82);
      const [flowXMin, flowXMax] = flowRange(hints, "x", [-1.28, 1.28]);
      const [flowZMin, flowZMax] = flowRange(hints, "z", [-1.28, 1.28]);
      this.flow = new FlowField({
        field: symbolicFlowField(hints, (x, z) => [-z, x]),
        bounds: { xMin: flowXMin, xMax: flowXMax, yMin: flowZMin, yMax: flowZMax },
        toPosition: (x, z) => new THREE.Vector3(x, -0.58, z),
        count: 240,
        rate: 0.24,
        life: 3.2,
        size: 0.026,
        intensity: 0.46,
      });
      this.root.add(this.flow.object);
      this.applyCameraHints(hints, [3.0, 2.0, 3.4], [0, 0, 0]);
    } else if (mode === "uniformGravity") {
      this.root.add(makeUniformGravityGroup(data, hints));
      this.setMotionTrail(data.states.map((state) => new THREE.Vector3(state[0] - 0.9, state[1] * 0.42 - 0.65, 0)), 90);
      this.marker.scale.setScalar(0.92);
      const [flowXMin, flowXMax] = flowRange(hints, "x", [-1.45, 1.95]);
      const [flowYMin, flowYMax] = flowRange(hints, "z", [-0.56, 1.1]);
      this.flow = new FlowField({
        field: (_x, _z) => [0, -1],
        bounds: { xMin: flowXMin, xMax: flowXMax, yMin: flowYMin, yMax: flowYMax },
        toPosition: (x, z) => new THREE.Vector3(x, z, -0.58),
        count: 180,
        rate: 0.34,
        life: 2.5,
        size: 0.026,
        intensity: 0.42,
      });
      this.root.add(this.flow.object);
      this.applyCameraHints(hints, [2.65, 1.65, 3.25], [0.25, 0.1, 0]);
    } else if (mode === "idealSpring") {
      this.root.add(makeIdealSpringGroup(data));
      this.setMotionTrail(data.states.map((state) => new THREE.Vector3(state[0], 0, 0)), 80);
      this.dynamicSpring = lineFromPoints([], new THREE.Color(theme.cool), 0.82);
      this.root.add(this.dynamicSpring);
      this.marker.scale.setScalar(1.35);
      this.camera.position.set(2.25, 1.08, 2.75);
      this.controls.target.set(0, 0, 0);
    } else if (mode === "keplerOrbit") {
      this.root.add(makeKeplerGroup(data, hints));
      this.setMotionTrail(data.states.map((state) => new THREE.Vector3(state[4], 0, state[5])), 100);
      this.marker.scale.setScalar(0.88);
      const [flowXMin, flowXMax] = flowRange(hints, "x", [-1.55, 1.55]);
      const [flowZMin, flowZMax] = flowRange(hints, "z", [-1.55, 1.55]);
      this.flow = new FlowField({
        field: symbolicFlowField(hints, (x, z) => {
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
      });
      this.root.add(this.flow.object);
      this.applyCameraHints(hints, [2.35, 1.55, 2.85], [0, 0, 0]);
    } else if (mode === "beadHoop") {
      const { group, hoop } = makeBeadHoopGroup(data, hints);
      this.root.add(group);
      this.beadHoop = hoop;
      this.beadHoopOmega = typeof data.metadata?.angular_speed === "number" ? data.metadata.angular_speed : 0;
      this.setMotionTrail(data.states.map(beadPoint), 90);
      this.marker.scale.setScalar(0.9);
      this.applyCameraHints(hints, [2.35, 1.35, 2.65], [0, 0, 0]);
    } else if (mode === "lorenzAttractor") {
      this.lorenzTransform = lorenzTransform(data, hints);
      this.root.add(makeLorenzAttractorGroup(data, this.lorenzTransform, hints));
      this.setMotionTrail(data.states.map((state) => lorenzPoint(state, this.lorenzTransform)), 180);
      this.marker.scale.setScalar(0.72);
      this.applyCameraHints(hints, [3.0, 2.05, 4.4], [0, 0.05, 0]);
    } else if (mode === "symmetricTopAxis") {
      const orientation = orientationChannel(data);
      if (orientation) {
        const axisHint = referenceHint(hints, "rotationAxis");
        const tipRadius = axisHint?.end ? vectorFromTuple(axisHint.end).length() : 0.625;
        this.attitudeOrientation = orientation;
        this.attitudeTipRadius = tipRadius;
        const { group, body } = makeSymmetricTopGroup(data, hints, orientation, tipRadius);
        this.root.add(group);
        this.attitudeBody = body;
        body.setQuaternion(orientation.quaternion[0]);
        this.setMotionTrail(
          orientation.quaternion.map((_quaternion, index) => topAxisTip(orientation, index, tipRadius)),
          120,
        );
        this.marker.scale.setScalar(0.46);
      }
      this.applyCameraHints(hints, [1.2, 0.8, 1.3], [0, 0, 0]);
    } else if (mode === "freeRigidBodyPolhode") {
      const geometry = rigidBodyGeometry(data);
      if (geometry) {
        const orientation = orientationChannel(data);
        const { group, body, curve } = makePolhodeGroup(geometry, orientation);
        this.root.add(group);
        this.polhodeCurve = curve;
        this.attitudeBody = body;
        this.attitudeOrientation = orientation;
        if (orientation && body) {
          body.setQuaternion(orientation.quaternion[0]);
        }
        this.setMotionTrail(curve, 140);
        this.marker.scale.setScalar(0.34);
      }
      this.applyCameraHints(hints, [2.5, 1.7, 2.9], [0, 0, 0]);
    } else if (mode === "nBodyOrbits") {
      const config = nBodyConfig(data);
      if (config) {
        const { group, markers, paths } = makeNBodyGroup(data, config);
        this.root.add(group);
        this.nBodyMarkers = markers;
        this.nBodyPaths = paths;
        // Per-body markers stand in for the single shared marker here.
        this.marker.visible = false;
        // FE-085: a bright fading trail follows each body over its faint full
        // orbit line, in the same per-body palette color as its marker.
        this.nBodyTrails = paths.map(
          (path, body) =>
            new Trail({ path, length: 90, color: bodyColor(body), width: 2.5 }),
        );
        for (const trail of this.nBodyTrails) {
          this.root.add(trail.object);
        }
      }
      // The orbits are normalized to a fixed on-stage size, so frame them with a
      // steady camera rather than the raw (per-preset) exported bounds.
      this.camera.position.set(2.4, 2.05, 2.95);
      this.controls.target.set(0, 0, 0);
      this.controls.minDistance = 2.0;
      this.controls.maxDistance = 9.0;
    } else if (mode === "membraneModes") {
      this.membraneSeries = surfaceFieldSeriesList(data);
      this.membraneIndex = 0;
      // The membrane is a surface, not a point — its own animated mesh stands in
      // for the shared playback marker.
      this.marker.visible = false;
      const series = this.membraneSeries[this.membraneIndex];
      if (series) {
        this.membraneSurface = makeMembraneSurface(series);
        this.root.add(this.membraneSurface.object);
      }
      this.camera.position.set(2.6, 2.1, 2.9);
      this.controls.target.set(0, 0, 0);
      this.controls.minDistance = 1.6;
      this.controls.maxDistance = 8.0;
    } else {
      this.henonData = data;
      this.henonHints = hints;
      this.root.add(makeHenonHeilesGroup(data, hints));
      this.setMotionTrail(data.states.map((state) => henonPoint(state, data, hints)), 150);
      this.marker.scale.setScalar(0.78);
      this.applyCameraHints(hints, [2.7, 1.75, 3.45], [0, 0.05, 0]);
    }

    this.root.add(this.marker);
    this.homeCameraPosition.copy(this.camera.position);
    this.homeTarget.copy(this.controls.target);
    this.homeMinDistance = this.controls.minDistance;
    this.homeMaxDistance = this.controls.maxDistance;
    this.hasHomeCamera = true;
    this.controls.update();
  }

  // Reapply the current scene's exported camera framing and distance bounds
  // without reloading the trajectory, leaving OrbitControls interaction intact.
  resetCamera() {
    if (!this.hasHomeCamera) {
      return;
    }
    this.camera.position.copy(this.homeCameraPosition);
    this.controls.target.copy(this.homeTarget);
    this.controls.minDistance = this.homeMinDistance;
    this.controls.maxDistance = this.homeMaxDistance;
    this.controls.update();
    if (this.active) {
      this.stage.render();
    }
  }

  // FE-047 — switch the membrane between its exported shape families (rectangular
  // / circular) without reloading the trajectory. Rebuilds the displacement
  // surface for the chosen series; a no-op for any other lens.
  selectMembraneSurface(index: number) {
    if (this.mode !== "membraneModes" || this.membraneSeries.length === 0) {
      return;
    }
    const clamped = Math.min(Math.max(0, index), this.membraneSeries.length - 1);
    if (clamped === this.membraneIndex && this.membraneSurface) {
      return;
    }
    this.membraneIndex = clamped;
    if (this.membraneSurface) {
      this.root.remove(this.membraneSurface.object);
      this.membraneSurface.dispose();
      this.membraneSurface = null;
    }
    const series = this.membraneSeries[clamped];
    if (series) {
      this.membraneSurface = makeMembraneSurface(series);
      this.root.add(this.membraneSurface.object);
    }
    if (this.active) {
      this.stage.render();
    }
  }

  private applyCameraHints(
    hints: RendererHints,
    fallbackPosition: Vector3Tuple,
    fallbackTarget: Vector3Tuple,
  ) {
    this.camera.position.copy(vectorFromTuple(hints.camera?.position ?? fallbackPosition));
    this.controls.target.copy(vectorFromTuple(hints.camera?.target ?? fallbackTarget));

    const xRange = axisRange(hints, "x", [-1, 1]);
    const yRange = axisRange(hints, "y", [-1, 1]);
    const zRange = axisRange(hints, "z", [-1, 1]);
    const span = Math.max(
      xRange[1] - xRange[0],
      yRange[1] - yRange[0],
      zRange[1] - zRange[0],
      1,
    );
    this.controls.minDistance = Math.max(1.2, span * 0.9);
    this.controls.maxDistance = Math.max(5.5, span * 4.4);
  }

  resize() {
    this.stage.resize();
  }

  render(state: number[], elapsed: number, sampleIndex: number) {
    if (!this.active || !this.mode) {
      return;
    }

    this.resize();
    if (this.mode === "pendulumHamiltonian") {
      this.marker.position.copy(pendulumPoint(state[0], state[1], 0.22));
      this.root.rotation.y = Math.sin(elapsed * 0.16) * 0.08;
    } else if (this.mode === "sphereGeodesic") {
      this.marker.position.set(state[4], state[5], state[6]);
      this.root.rotation.y = Math.sin(elapsed * 0.12) * 0.12;
    } else if (this.mode === "surfaceGeodesic") {
      this.marker.position.set(state[4], state[5], state[6]);
      // FE-051: glide the live transported frame along the curve, keeping its
      // exported direction so the holonomy turning reads off the data.
      if (this.transportArrow && this.transportVectors.length > 0) {
        const index = Math.min(Math.max(0, sampleIndex), this.transportVectors.length - 1);
        this.transportArrow.position.copy(this.transportPositions[index]);
        this.transportArrow.setDirection(this.transportVectors[index].clone().normalize());
      }
      this.root.rotation.y = Math.sin(elapsed * 0.1) * 0.12;
    } else if (this.mode === "wormholeGeodesic") {
      const [ix, iy, iz] = this.embeddingColumns;
      this.marker.position.set(state[ix], state[iy], state[iz]);
      this.root.rotation.y = Math.sin(elapsed * 0.08) * 0.1;
    } else if (this.mode === "chargedParticle") {
      this.marker.position.set(state[0], state[2] * 0.62, state[1]);
      this.root.rotation.y = Math.sin(elapsed * 0.1) * 0.08;
    } else if (this.mode === "uniformGravity") {
      this.marker.position.set(state[0] - 0.9, state[1] * 0.42 - 0.65, 0);
      this.root.rotation.y = Math.sin(elapsed * 0.1) * 0.08;
    } else if (this.mode === "idealSpring") {
      const x = state[0];
      this.marker.position.set(x, 0, 0);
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
      this.root.rotation.y = Math.sin(elapsed * 0.08) * 0.06;
    } else if (this.mode === "keplerOrbit") {
      this.marker.position.set(state[4], 0, state[5]);
      this.root.rotation.y = Math.sin(elapsed * 0.08) * 0.08;
    } else if (this.mode === "beadHoop") {
      this.marker.position.copy(beadPoint(state));
      if (this.beadHoop) {
        this.beadHoop.rotation.y = -this.beadHoopOmega * elapsed;
      }
      this.root.rotation.y = Math.sin(elapsed * 0.08) * 0.07;
    } else if (this.mode === "lorenzAttractor") {
      const point = lorenzPoint(state, this.lorenzTransform);
      this.marker.position.copy(point);
      this.root.rotation.y = -0.35 + Math.sin(elapsed * 0.065) * 0.08;
    } else if (this.mode === "symmetricTopAxis" && this.attitudeOrientation) {
      const orientation = this.attitudeOrientation;
      const index = Math.min(Math.max(0, sampleIndex), orientation.quaternion.length - 1);
      this.attitudeBody?.setQuaternion(orientation.quaternion[index]);
      this.marker.position.copy(topAxisTip(orientation, index, this.attitudeTipRadius));
      this.root.rotation.y = Math.sin(elapsed * 0.08) * 0.06;
    } else if (this.mode === "freeRigidBodyPolhode") {
      if (this.polhodeCurve.length > 0) {
        const index = Math.min(Math.max(0, sampleIndex), this.polhodeCurve.length - 1);
        this.marker.position.copy(this.polhodeCurve[index]);
      }
      if (this.attitudeOrientation && this.attitudeBody) {
        const qIndex = Math.min(
          Math.max(0, sampleIndex),
          this.attitudeOrientation.quaternion.length - 1,
        );
        this.attitudeBody.setQuaternion(this.attitudeOrientation.quaternion[qIndex]);
      }
      this.root.rotation.y = Math.sin(elapsed * 0.06) * 0.05;
    } else if (this.mode === "nBodyOrbits") {
      for (let body = 0; body < this.nBodyMarkers.length; body += 1) {
        const path = this.nBodyPaths[body];
        if (path.length > 0) {
          const index = Math.min(Math.max(0, sampleIndex), path.length - 1);
          this.nBodyMarkers[body].position.copy(path[index]);
        }
        this.nBodyTrails[body]?.update(sampleIndex);
      }
      this.root.rotation.y = Math.sin(elapsed * 0.05) * 0.04;
    } else if (this.mode === "membraneModes") {
      // Loop the exported displacement frames; a slow turntable keeps the surface
      // legible without implying any motion the data does not contain.
      this.membraneSurface?.update(elapsed);
      this.root.rotation.y = Math.sin(elapsed * 0.08) * 0.18;
    } else if (this.henonData) {
      const point = henonPoint(state, this.henonData, this.henonHints);
      this.marker.position.copy(point);
      this.root.rotation.y = Math.sin(elapsed * 0.07) * 0.07;
    }

    this.updateMotionTrail(sampleIndex);
    this.updateTrailResolutions();
    this.flow?.update();
    this.controls.update();
    this.stage.render();
  }

  private setMotionTrail(points: THREE.Vector3[], length: number) {
    this.motionTrail = new Trail({
      path: points,
      length,
      color: theme.accentStrong,
      width: 3,
    });
    this.root.add(this.motionTrail.object);
  }

  private updateMotionTrail(currentIndex: number) {
    this.motionTrail?.update(currentIndex);
  }

  // Fat-line materials need the canvas CSS size to compute their pixel width.
  private updateTrailResolutions() {
    this.stage.renderer.getSize(this.viewSize);
    this.motionTrail?.setResolution(this.viewSize.x, this.viewSize.y);
    for (const trail of this.nBodyTrails) {
      trail.setResolution(this.viewSize.x, this.viewSize.y);
    }
  }
}
