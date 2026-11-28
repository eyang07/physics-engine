import * as THREE from "three";
import { theme } from "../../design/theme";
import type { Trajectory } from "../../data/trajectory";
import { vectorArrow } from "../../render/primitives";
import { regionBox, regionCylinder } from "../../render/RegionMesh";
import type {
  AdapterContext,
  AdapterFrame,
  CameraDefaultSpec,
  SystemAdapter,
} from "../../render/SystemAdapter";

/**
 * FE-090 — the geofenced-drone flagship lens (MVP): the exported safe-set
 * geofence box and obstacle keep-out cylinder as translucent region meshes,
 * the guard-band controlled rollout as a live glowing body with a fading
 * trail, and thrust glyphs at the exported guard-band control events.
 *
 * Honesty contract: every piece of geometry, every event, and every series
 * shown here is backend-exported and tagged `measured` (BE-108/BE-109). The
 * labels say "safe set (measured)" / "keep-out (measured)" — nothing on this
 * stage claims proof or certification; the verification view's obligation
 * table is where the same shared artifacts meet their proof obligations.
 * The viewer maps exported q-coordinates to the scene (x=q1, y=q3 up, z=q2)
 * and never integrates the drone dynamics.
 */

type DroneGeometry = {
  geofence: { bounds: { q1: [number, number]; q2: [number, number]; q3: [number, number] } };
  obstacle: {
    center: [number, number];
    radius: number;
    standoffRadius?: number;
    height: [number, number];
  };
};

type GuardBandEvent = {
  sampleIndex: number;
  control: [number, number, number];
  label: string;
};

type DisturbanceFanSample = {
  sampleIndex: number;
  nominalSuccessor: [number, number];
  vertices: [number, number][];
};

type DisturbanceFan = {
  disturbanceBound: number;
  altitude: number;
  samples: DisturbanceFanSample[];
};

// Parse the exported drone geometry (metadata.droneGeometry, BE-108). Returns
// null when absent so the lens degrades to just the rollout.
function droneGeometryOf(data: Trajectory): DroneGeometry | null {
  const raw = data.metadata?.droneGeometry as
    | {
        geofence?: { bounds?: Record<string, [number, number]> };
        obstacle?: {
          center?: [number, number];
          radius?: number;
          standoffRadius?: number;
          height?: [number, number];
        };
      }
    | undefined;
  const bounds = raw?.geofence?.bounds;
  const obstacle = raw?.obstacle;
  if (
    !bounds?.q1 ||
    !bounds.q2 ||
    !bounds.q3 ||
    !obstacle?.center ||
    typeof obstacle.radius !== "number" ||
    !obstacle.height
  ) {
    return null;
  }
  return {
    geofence: { bounds: { q1: bounds.q1, q2: bounds.q2, q3: bounds.q3 } },
    obstacle: {
      center: obstacle.center,
      radius: obstacle.radius,
      standoffRadius: obstacle.standoffRadius,
      height: obstacle.height,
    },
  };
}

// Exported guard-band control events (metadata.events, BE-109): where the
// backend controller applied corrective thrust on this rollout.
function guardBandEventsOf(data: Trajectory): GuardBandEvent[] {
  const events = data.metadata?.events;
  if (!Array.isArray(events)) {
    return [];
  }
  return events.flatMap((item) => {
    const event = item as {
      kind?: string;
      sampleIndex?: number;
      label?: string;
      values?: { control?: number[] };
    };
    const control = event.values?.control;
    if (
      event.kind !== "guard-band-control" ||
      typeof event.sampleIndex !== "number" ||
      !Array.isArray(control) ||
      control.length !== 3
    ) {
      return [];
    }
    return [
      {
        sampleIndex: event.sampleIndex,
        control: [control[0], control[1], control[2]] as [number, number, number],
        label: event.label ?? "guard-band control",
      },
    ];
  });
}

// Parse the exported Tier-3 disturbance fan (metadata.disturbanceFan, FE-092):
// the measured one-step reachable successor set from each rollout sample. Absent
// on trajectories without the export, so the lens degrades to the rollout.
function disturbanceFanOf(data: Trajectory): DisturbanceFan | null {
  const raw = data.metadata?.disturbanceFan as
    | {
        disturbanceBound?: number;
        altitude?: number;
        samples?: {
          sampleIndex?: number;
          nominalSuccessor?: number[];
          vertices?: number[][];
        }[];
      }
    | undefined;
  if (
    !raw ||
    typeof raw.disturbanceBound !== "number" ||
    typeof raw.altitude !== "number" ||
    !Array.isArray(raw.samples)
  ) {
    return null;
  }
  const samples = raw.samples.flatMap((sample) => {
    const successor = sample.nominalSuccessor;
    const vertices = sample.vertices;
    if (
      typeof sample.sampleIndex !== "number" ||
      !Array.isArray(successor) ||
      successor.length !== 2 ||
      !Array.isArray(vertices) ||
      vertices.length !== 4 ||
      !vertices.every((vertex) => Array.isArray(vertex) && vertex.length === 2)
    ) {
      return [];
    }
    return [
      {
        sampleIndex: sample.sampleIndex,
        nominalSuccessor: [successor[0], successor[1]] as [number, number],
        vertices: vertices.map((vertex) => [vertex[0], vertex[1]] as [number, number]),
      },
    ];
  });
  if (!samples.length) {
    return null;
  }
  return { disturbanceBound: raw.disturbanceBound, altitude: raw.altitude, samples };
}

// Exported q-state -> scene point: x = q1, y = q3 (altitude up), z = q2.
function dronePoint(state: number[]): THREE.Vector3 {
  return new THREE.Vector3(state[0], state[2], state[1]);
}

// A reachable-set vertex [q1, q2] lives at the fan altitude q3 in the plane.
function fanVertexPoint(vertex: [number, number], altitude: number): THREE.Vector3 {
  return new THREE.Vector3(vertex[0], altitude, vertex[1]);
}

// Rigor labels here are longer than the shared makeLabel's 256px canvas fits,
// so this local variant sizes the canvas to the text (same face and register).
function makeRigorLabel(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 72;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Unable to create label canvas.");
  }
  context.font = '600 34px "IBM Plex Sans", system-ui, sans-serif';
  context.fillStyle = color;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, opacity: 0.85 }),
  );
  sprite.scale.set(1.15, 0.108, 1);
  return sprite;
}

// The four reachable-set corners wind CCW, so [0,1,2, 0,2,3] triangulates the
// rectangle exported for each sample.
const FAN_QUAD_INDEX = [0, 1, 2, 0, 2, 3];

type DisturbanceFanRender = {
  group: THREE.Group;
  samples: DisturbanceFanSample[];
  altitude: number;
  quadGeometry: THREE.BufferGeometry;
  quadPositions: Float32Array;
  corners: THREE.Mesh[];
  spokeGeometry: THREE.BufferGeometry;
  spokePositions: Float32Array;
};

// The self-contained constraint ids the drone lens can emphasize (FE-092). The
// dock and the adapter share these; they name exported regions, not Verification
// obligations, so the highlight stays inside the Systems view.
export const DRONE_CONSTRAINT_IDS = ["geofence", "keepout", "disturbance"] as const;
export type DroneConstraintId = (typeof DRONE_CONSTRAINT_IDS)[number];

// A material plus its as-built opacity, so emphasis can dim/restore without
// accumulating rounding drift across selections.
type EmphasisTarget = { material: THREE.Material & { opacity: number }; baseOpacity: number };

function collectEmphasisTargets(object: THREE.Object3D): EmphasisTarget[] {
  const targets: EmphasisTarget[] = [];
  object.traverse((child) => {
    const material = (child as Partial<THREE.Mesh>).material;
    const list = Array.isArray(material) ? material : material ? [material] : [];
    for (const entry of list) {
      if ("opacity" in entry) {
        entry.transparent = true;
        targets.push({ material: entry as THREE.Material & { opacity: number }, baseOpacity: entry.opacity });
      }
    }
  });
  return targets;
}

export class DroneGeofenceAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;
  private path: THREE.Vector3[] = [];
  private fan: DisturbanceFanRender | null = null;
  // Emphasis targets per constraint id, so highlightConstraint can dim the rest.
  private readonly emphasis = new Map<DroneConstraintId, EmphasisTarget[]>();

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    const geometry = droneGeometryOf(ctx.data);
    if (geometry) {
      // Safe-set geofence: the exported axis-aligned box, walls facing inward.
      const { q1, q2, q3 } = geometry.geofence.bounds;
      const geofenceGroup = new THREE.Group();
      geofenceGroup.add(regionBox({ x: q1, y: q3, z: q2 }, theme.cool));
      // At the top edge nearest the default camera so the rigor label is in
      // frame on first paint.
      const safeLabel = makeRigorLabel("safe set (measured)", theme.cool);
      safeLabel.position.set(q1[1] - 0.38, q3[1] + 0.1, q2[1] - 0.04);
      geofenceGroup.add(safeLabel);
      ctx.root.add(geofenceGroup);
      this.emphasis.set("geofence", collectEmphasisTargets(geofenceGroup));

      // Obstacle keep-out: the exported cylinder plus its faint standoff shell
      // (the guard band the controller defends).
      const keepoutGroup = new THREE.Group();
      keepoutGroup.add(
        regionCylinder(
          {
            center: geometry.obstacle.center,
            radius: geometry.obstacle.radius,
            height: geometry.obstacle.height,
          },
          theme.accent,
          0.2,
        ),
      );
      if (typeof geometry.obstacle.standoffRadius === "number") {
        keepoutGroup.add(
          regionCylinder(
            {
              center: geometry.obstacle.center,
              radius: geometry.obstacle.standoffRadius,
              height: geometry.obstacle.height,
            },
            theme.accent,
            0.05,
          ),
        );
      }
      // Beside the cylinder at mid-height so it reads attached to the obstacle
      // and clear of the safe-set label at the box's top edge.
      const keepOutLabel = makeRigorLabel("keep-out (measured)", theme.accent);
      const standoff = geometry.obstacle.standoffRadius ?? geometry.obstacle.radius;
      keepOutLabel.position.set(
        geometry.obstacle.center[0] + standoff + 0.34,
        (geometry.obstacle.height[0] + geometry.obstacle.height[1]) * 0.42,
        geometry.obstacle.center[1] + 0.12,
      );
      keepoutGroup.add(keepOutLabel);
      ctx.root.add(keepoutGroup);
      this.emphasis.set("keepout", collectEmphasisTargets(keepoutGroup));
    }

    // The rollout: live glowing body + fading trail over the exported samples.
    this.path = ctx.data.states.map(dronePoint);
    ctx.setMotionTrail(this.path, 46);
    ctx.marker.scale.setScalar(0.62);

    // Thrust glyphs at the exported guard-band events: the corrective thrust
    // direction the backend controller applied at that sample.
    for (const event of guardBandEventsOf(ctx.data)) {
      const at = this.path[Math.min(event.sampleIndex, this.path.length - 1)];
      if (!at) {
        continue;
      }
      const thrust = new THREE.Vector3(event.control[0], event.control[2], event.control[1]);
      if (thrust.lengthSq() < 1e-9) {
        continue;
      }
      this.ctx?.root.add(
        vectorArrow(at.clone(), thrust.normalize().multiplyScalar(0.28), new THREE.Color(theme.cool), 0.85),
      );
    }

    // Tier-3 disturbance fan: the measured one-step reachable successor set at
    // the playhead, so the spread of admissible next states under worst-case
    // wind moves with the drone (FE-092). Reads only the backend export.
    const fan = disturbanceFanOf(ctx.data);
    if (fan) {
      this.fan = this.buildFan(fan);
      ctx.root.add(this.fan.group);
      this.emphasis.set("disturbance", collectEmphasisTargets(this.fan.group));
    }
  }

  // FE-092 — emphasize one exported constraint region (or clear with null),
  // dimming the others. Self-contained in the Systems lens; the dock drives it.
  highlightConstraint(id: string | null): void {
    for (const [constraintId, targets] of this.emphasis) {
      const emphasized = id === null || id === constraintId;
      for (const target of targets) {
        target.material.opacity = target.baseOpacity * (emphasized ? 1 : 0.14);
        target.material.needsUpdate = true;
      }
    }
  }

  // Assemble the reusable fan geometry once; updateFan repositions it per frame.
  private buildFan(fan: DisturbanceFan): DisturbanceFanRender {
    const group = new THREE.Group();
    const color = new THREE.Color(theme.cool);

    const quadPositions = new Float32Array(4 * 3);
    const quadGeometry = new THREE.BufferGeometry();
    quadGeometry.setAttribute("position", new THREE.BufferAttribute(quadPositions, 3));
    quadGeometry.setIndex(FAN_QUAD_INDEX);
    const quad = new THREE.Mesh(
      quadGeometry,
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    group.add(quad);

    const corners: THREE.Mesh[] = [];
    const cornerGeometry = new THREE.SphereGeometry(0.018, 12, 8);
    for (let i = 0; i < 4; i += 1) {
      const corner = new THREE.Mesh(
        cornerGeometry,
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }),
      );
      corners.push(corner);
      group.add(corner);
    }

    const spokePositions = new Float32Array(4 * 2 * 3);
    const spokeGeometry = new THREE.BufferGeometry();
    spokeGeometry.setAttribute("position", new THREE.BufferAttribute(spokePositions, 3));
    const spokes = new THREE.LineSegments(
      spokeGeometry,
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.5 }),
    );
    group.add(spokes);

    return {
      group,
      samples: fan.samples,
      altitude: fan.altitude,
      quadGeometry,
      quadPositions,
      corners,
      spokeGeometry,
      spokePositions,
    };
  }

  // Move the fan to the reachable set of the sample at the playhead, spokes
  // radiating from the drone's current position to the four reachable corners.
  private updateFan(index: number, from: THREE.Vector3): void {
    const fan = this.fan;
    if (!fan) {
      return;
    }
    const sample = fan.samples[Math.min(Math.max(index, 0), fan.samples.length - 1)];
    if (!sample) {
      return;
    }
    for (let i = 0; i < 4; i += 1) {
      const point = fanVertexPoint(sample.vertices[i], fan.altitude);
      fan.quadPositions[i * 3] = point.x;
      fan.quadPositions[i * 3 + 1] = point.y;
      fan.quadPositions[i * 3 + 2] = point.z;
      fan.corners[i].position.copy(point);
      fan.spokePositions[i * 6] = from.x;
      fan.spokePositions[i * 6 + 1] = from.y;
      fan.spokePositions[i * 6 + 2] = from.z;
      fan.spokePositions[i * 6 + 3] = point.x;
      fan.spokePositions[i * 6 + 4] = point.y;
      fan.spokePositions[i * 6 + 5] = point.z;
    }
    fan.quadGeometry.getAttribute("position").needsUpdate = true;
    fan.quadGeometry.computeBoundingSphere();
    fan.spokeGeometry.getAttribute("position").needsUpdate = true;
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    const point = dronePoint(frame.state);
    this.ctx.marker.position.copy(point);
    this.updateFan(frame.index, point);
  }

  cameraDefault(): CameraDefaultSpec {
    // Fallback matches the exported render hint; hints win when present.
    return { position: [2.25, 2.15, 2.65], target: [0, 1, 0] };
  }

  dispose(): void {
    if (this.fan) {
      this.fan.group.traverse((object) => {
        const withGeometry = object as Partial<THREE.Mesh>;
        withGeometry.geometry?.dispose();
        const material = (object as Partial<THREE.Mesh>).material;
        if (Array.isArray(material)) {
          material.forEach((entry) => entry.dispose());
        } else {
          material?.dispose();
        }
      });
      this.fan = null;
    }
    this.emphasis.clear();
    this.ctx = null;
    this.path = [];
  }
}
