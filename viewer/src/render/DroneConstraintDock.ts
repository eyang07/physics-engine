/**
 * FE-092 — the drone lens' self-contained constraint dock.
 *
 * A compact corner overlay listing the measured constraint regions the geofenced
 * rollout must respect — the geofence safe set, the obstacle keep-out, and the
 * Tier-3 disturbance-robustness fan — plus a top-down (q1, q2) phase inset that
 * tracks the playhead. Selecting a constraint emphasizes its 3D geometry (via the
 * adapter) and its inset locus.
 *
 * Honesty + separation contract: every entry reads the same backend export the
 * 3D lens does and is tagged "measured"; nothing here is recomputed or claims a
 * proof. It stays inside the Systems view — it does NOT link to the Verification
 * workbench's obligation table (the two domains are intentionally decoupled).
 */
import type { Trajectory } from "../data/trajectory";
import { theme } from "../design/theme";
import { DRONE_CONSTRAINT_IDS, type DroneConstraintId } from "./adapters/drone";

type Interval = [number, number];

type DroneModel = {
  geofence: { q1: Interval; q2: Interval };
  obstacle: { center: [number, number]; radius: number; standoffRadius: number | null };
  path: [number, number][];
  fan: { samples: { sampleIndex: number; vertices: [number, number][] }[] } | null;
  disturbanceBound: number | null;
};

type ConstraintDef = {
  id: DroneConstraintId;
  title: string;
  detail: string;
  color: string;
};

const CONSTRAINTS: ConstraintDef[] = [
  {
    id: "geofence",
    title: "Geofence safe set",
    detail: "Stay inside the exported box on every axis.",
    color: theme.cool,
  },
  {
    id: "keepout",
    title: "Obstacle keep-out",
    detail: "Hold outside the standoff annulus around the obstacle.",
    color: theme.accent,
  },
  {
    id: "disturbance",
    title: "Disturbance robustness",
    detail: "One-step reachable set under worst-case bounded wind.",
    color: theme.cool,
  },
];

const INSET = 168;

export interface DroneConstraintDock {
  readonly element: HTMLElement;
  /** Bind to a drone trajectory; returns false (and stays hidden) for others. */
  setTrajectory(trajectory: Trajectory | null): boolean;
  /** Redraw the phase inset for the exported sample at the playhead. */
  update(index: number): void;
  /** Register the selection handler (constraint id, or null when cleared). */
  onSelect(handler: (id: DroneConstraintId | null) => void): void;
  show(): void;
  hide(): void;
  dispose(): void;
}

function asInterval(value: unknown): Interval | null {
  return Array.isArray(value) && value.length === 2 && value.every((v) => typeof v === "number")
    ? [value[0], value[1]]
    : null;
}

// Parse the drone model from the exported metadata; null for non-drone data.
function droneModelOf(trajectory: Trajectory | null): DroneModel | null {
  const geometry = trajectory?.metadata?.droneGeometry as
    | {
        geofence?: { bounds?: Record<string, unknown> };
        obstacle?: { center?: unknown; radius?: unknown; standoffRadius?: unknown };
      }
    | undefined;
  const q1 = asInterval(geometry?.geofence?.bounds?.q1);
  const q2 = asInterval(geometry?.geofence?.bounds?.q2);
  const center = asInterval(geometry?.obstacle?.center);
  const radius = geometry?.obstacle?.radius;
  if (!q1 || !q2 || !center || typeof radius !== "number") {
    return null;
  }
  const standoff = geometry?.obstacle?.standoffRadius;
  const rawFan = trajectory?.metadata?.disturbanceFan as
    | { disturbanceBound?: number; samples?: { sampleIndex?: number; vertices?: number[][] }[] }
    | undefined;
  const fanSamples = Array.isArray(rawFan?.samples)
    ? rawFan!.samples.flatMap((sample) => {
        const vertices = sample.vertices;
        if (
          typeof sample.sampleIndex !== "number" ||
          !Array.isArray(vertices) ||
          vertices.length !== 4 ||
          !vertices.every((v) => Array.isArray(v) && v.length === 2)
        ) {
          return [];
        }
        return [
          {
            sampleIndex: sample.sampleIndex,
            vertices: vertices.map((v) => [v[0], v[1]] as [number, number]),
          },
        ];
      })
    : [];
  return {
    geofence: { q1, q2 },
    obstacle: { center: [center[0], center[1]], radius, standoffRadius: typeof standoff === "number" ? standoff : null },
    path: trajectory!.states.map((state) => [state[0], state[1]] as [number, number]),
    fan: fanSamples.length ? { samples: fanSamples } : null,
    disturbanceBound: typeof rawFan?.disturbanceBound === "number" ? rawFan.disturbanceBound : null,
  };
}

export function createDroneConstraintDock(): DroneConstraintDock {
  const element = document.createElement("aside");
  element.className = "constraint-dock";
  element.hidden = true;

  const title = document.createElement("div");
  title.className = "constraint-dock__title";
  title.textContent = "Constraints · measured";
  element.appendChild(title);

  const list = document.createElement("div");
  list.className = "constraint-dock__list";
  element.appendChild(list);

  const canvas = document.createElement("canvas");
  canvas.className = "constraint-dock__inset";
  element.appendChild(canvas);

  const caption = document.createElement("div");
  caption.className = "constraint-dock__caption";
  caption.textContent = "Top-down (q1, q2) phase plane";
  element.appendChild(caption);

  const buttons = new Map<DroneConstraintId, HTMLButtonElement>();
  let model: DroneModel | null = null;
  let selected: DroneConstraintId | null = null;
  let lastIndex = 0;
  let selectHandler: (id: DroneConstraintId | null) => void = () => {};

  for (const constraint of CONSTRAINTS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "constraint-dock__item";
    button.dataset.constraint = constraint.id;
    button.style.setProperty("--constraint-color", constraint.color);

    const heading = document.createElement("span");
    heading.className = "constraint-dock__item-title";
    heading.textContent = constraint.title;
    const detail = document.createElement("span");
    detail.className = "constraint-dock__item-detail";
    detail.textContent = constraint.detail;
    button.append(heading, detail);

    button.addEventListener("click", () => {
      select(selected === constraint.id ? null : constraint.id);
    });
    buttons.set(constraint.id, button);
    list.appendChild(button);
  }

  function select(id: DroneConstraintId | null): void {
    selected = id;
    for (const [constraintId, button] of buttons) {
      button.classList.toggle("constraint-dock__item--active", constraintId === id);
    }
    draw();
    selectHandler(id);
  }

  // Map a (q1, q2) world point into inset pixels (q2 up), padded to the geofence.
  function projector(): (q1: number, q2: number) => [number, number] {
    const [x0, x1] = model!.geofence.q1;
    const [y0, y1] = model!.geofence.q2;
    const pad = 14;
    const spanX = x1 - x0 || 1;
    const spanY = y1 - y0 || 1;
    return (q1, q2) => [
      pad + ((q1 - x0) / spanX) * (INSET - 2 * pad),
      pad + (1 - (q2 - y0) / spanY) * (INSET - 2 * pad),
    ];
  }

  function draw(): void {
    const context = canvas.getContext("2d");
    if (!context || !model) {
      return;
    }
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== INSET * ratio) {
      canvas.width = INSET * ratio;
      canvas.height = INSET * ratio;
      canvas.style.width = `${INSET}px`;
      canvas.style.height = `${INSET}px`;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, INSET, INSET);
    const project = projector();
    const emphasized = (id: DroneConstraintId) => selected === null || selected === id;

    // Geofence rectangle.
    const [gx0, gy0] = project(model.geofence.q1[0], model.geofence.q2[1]);
    const [gx1, gy1] = project(model.geofence.q1[1], model.geofence.q2[0]);
    context.lineWidth = selected === "geofence" ? 2 : 1;
    context.strokeStyle = theme.cool;
    context.globalAlpha = emphasized("geofence") ? 0.9 : 0.2;
    context.strokeRect(gx0, gy0, gx1 - gx0, gy1 - gy0);

    // Obstacle keep-out disc + standoff ring.
    const [ox, oy] = project(model.obstacle.center[0], model.obstacle.center[1]);
    const scale = (INSET - 28) / (model.geofence.q1[1] - model.geofence.q1[0] || 1);
    context.globalAlpha = emphasized("keepout") ? 0.85 : 0.18;
    context.fillStyle = theme.accent;
    context.beginPath();
    context.arc(ox, oy, model.obstacle.radius * scale, 0, Math.PI * 2);
    context.fill();
    if (model.obstacle.standoffRadius !== null) {
      context.strokeStyle = theme.accent;
      context.lineWidth = 1;
      context.setLineDash([3, 3]);
      context.beginPath();
      context.arc(ox, oy, model.obstacle.standoffRadius * scale, 0, Math.PI * 2);
      context.stroke();
      context.setLineDash([]);
    }

    // Rollout path.
    context.globalAlpha = 0.5;
    context.strokeStyle = theme.textFaint;
    context.lineWidth = 1;
    context.beginPath();
    model.path.forEach((point, index) => {
      const [px, py] = project(point[0], point[1]);
      if (index === 0) {
        context.moveTo(px, py);
      } else {
        context.lineTo(px, py);
      }
    });
    context.stroke();

    // Current reachable rectangle (the disturbance fan at the playhead).
    if (model.fan) {
      const sample = model.fan.samples[Math.min(Math.max(lastIndex, 0), model.fan.samples.length - 1)];
      if (sample) {
        context.globalAlpha = emphasized("disturbance") ? 0.85 : 0.2;
        context.fillStyle = theme.cool;
        context.strokeStyle = theme.cool;
        context.lineWidth = selected === "disturbance" ? 1.5 : 1;
        context.beginPath();
        sample.vertices.forEach((vertex, index) => {
          const [px, py] = project(vertex[0], vertex[1]);
          if (index === 0) {
            context.moveTo(px, py);
          } else {
            context.lineTo(px, py);
          }
        });
        context.closePath();
        context.fill();
        context.stroke();
      }
    }

    // Playhead dot (the live drone position).
    const current = model.path[Math.min(Math.max(lastIndex, 0), model.path.length - 1)];
    if (current) {
      const [px, py] = project(current[0], current[1]);
      context.globalAlpha = 1;
      context.fillStyle = theme.accentStrong;
      context.beginPath();
      context.arc(px, py, 3.2, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
  }

  return {
    element,
    setTrajectory(trajectory) {
      model = droneModelOf(trajectory);
      selected = null;
      for (const button of buttons.values()) {
        button.classList.remove("constraint-dock__item--active");
      }
      const disturbance = buttons.get("disturbance");
      if (disturbance) {
        disturbance.hidden = model?.fan == null;
      }
      if (model) {
        draw();
      }
      return model !== null;
    },
    update(index) {
      if (!model) {
        return;
      }
      lastIndex = index;
      draw();
    },
    onSelect(handler) {
      selectHandler = handler;
    },
    show() {
      element.hidden = false;
    },
    hide() {
      element.hidden = true;
      if (selected !== null) {
        select(null);
      }
    },
    dispose() {
      element.remove();
    },
  };
}

export { DRONE_CONSTRAINT_IDS };
