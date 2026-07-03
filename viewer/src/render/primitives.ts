import * as THREE from "three";
import { theme } from "../design/theme";
import type {
  ReferenceGeometryHint,
  RendererHints,
  Vector3Tuple,
} from "../data/trajectory";

/**
 * FE-083 — shared scene-building helpers, moved verbatim out of `threeScene.ts`
 * so system adapters (`render/adapters/*`) and the remaining legacy scene code
 * build from the same primitives: hint lookups, faint context lines, labelled
 * sprites, and small arrow glyphs.
 */

export function vectorFromTuple(value: Vector3Tuple): THREE.Vector3 {
  return new THREE.Vector3(value[0], value[1], value[2]);
}

export function referenceHint(hints: RendererHints, kind: string): ReferenceGeometryHint | undefined {
  return hints.referenceGeometry?.find((item) => item.kind === kind);
}

export function axisRange(
  hints: RendererHints,
  axis: "x" | "y" | "z",
  fallback: [number, number],
): [number, number] {
  return hints.bounds?.[axis] ?? fallback;
}

export function flowRange(
  hints: RendererHints,
  axis: "x" | "z",
  fallback: [number, number],
): [number, number] {
  return hints.flow?.bounds?.[axis] ?? fallback;
}

export function flowParameter(hints: RendererHints, name: string, fallback: number): number {
  return hints.flow?.parameters?.[name] ?? fallback;
}

/**
 * BE-110 — build a flow-field evaluator from an exported symbolic flow
 * descriptor. When the trajectory carries `flow.evaluation: "symbolic"` with a
 * known kind, the field evaluates the exported closed-form parameters;
 * otherwise the caller's hardcoded fallback keeps the legacy behaviour until
 * every generator exports its flow.
 */
export function symbolicFlowField(
  hints: RendererHints,
  fallback: (x: number, y: number) => [number, number],
): (x: number, y: number) => [number, number] {
  if (hints.flow?.evaluation !== "symbolic") {
    return fallback;
  }
  if (hints.flow.kind === "pendulumHamiltonian") {
    const gravity = flowParameter(hints, "g", 9.81);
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

export function makeLabel(text: string): THREE.Sprite {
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

export function lineFromPoints(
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

export function vectorArrow(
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

export function contextLine(points: THREE.Vector3[], opacity = 0.28): THREE.Line {
  return lineFromPoints(points, new THREE.Color(theme.cool), opacity);
}

export function trajectoryEvery<T>(items: T[], count: number): T[] {
  if (items.length <= count) {
    return items;
  }
  const step = Math.max(1, Math.floor(items.length / count));
  return items.filter((_item, index) => index % step === 0);
}
