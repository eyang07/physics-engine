import * as THREE from "three";
import { theme } from "../../design/theme";
import type { Trajectory } from "../../data/trajectory";
import { vectorArrow } from "../primitives";
import { regionBox, regionCylinder } from "../RegionMesh";
import type {
  AdapterContext,
  AdapterFrame,
  CameraDefaultSpec,
  SystemAdapter,
} from "../SystemAdapter";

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

// Exported q-state -> scene point: x = q1, y = q3 (altitude up), z = q2.
function dronePoint(state: number[]): THREE.Vector3 {
  return new THREE.Vector3(state[0], state[2], state[1]);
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

export class DroneGeofenceAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;
  private path: THREE.Vector3[] = [];

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    const geometry = droneGeometryOf(ctx.data);
    if (geometry) {
      // Safe-set geofence: the exported axis-aligned box, walls facing inward.
      const { q1, q2, q3 } = geometry.geofence.bounds;
      ctx.root.add(regionBox({ x: q1, y: q3, z: q2 }, theme.cool));
      // At the top edge nearest the default camera so the rigor label is in
      // frame on first paint.
      const safeLabel = makeRigorLabel("safe set (measured)", theme.cool);
      safeLabel.position.set(q1[1] - 0.38, q3[1] + 0.1, q2[1] - 0.04);
      ctx.root.add(safeLabel);

      // Obstacle keep-out: the exported cylinder plus its faint standoff shell
      // (the guard band the controller defends).
      ctx.root.add(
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
        ctx.root.add(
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
      ctx.root.add(keepOutLabel);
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
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    this.ctx.marker.position.copy(dronePoint(frame.state));
  }

  cameraDefault(): CameraDefaultSpec {
    // Fallback matches the exported render hint; hints win when present.
    return { position: [2.25, 2.15, 2.65], target: [0, 1, 0] };
  }

  dispose(): void {
    this.ctx = null;
    this.path = [];
  }
}
