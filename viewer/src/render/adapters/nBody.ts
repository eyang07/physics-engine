import * as THREE from "three";
import { bodyColor } from "../../design/colormaps";
import { theme } from "../../design/theme";
import { nBodyConfig, type NBodyConfig, type Trajectory } from "../../data/trajectory";
import { lineFromPoints } from "../primitives";
import { Trail } from "../Trail";
import type {
  AdapterContext,
  AdapterFrame,
  CameraDefaultSpec,
  SystemAdapter,
} from "../SystemAdapter";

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

export class NBodyOrbitsAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;
  private markers: THREE.Mesh[] = [];
  private paths: THREE.Vector3[][] = [];
  private trails: Trail[] = [];

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    const config = nBodyConfig(ctx.data);
    if (!config) {
      return;
    }
    const { group, markers, paths } = makeNBodyGroup(ctx.data, config);
    ctx.root.add(group);
    this.markers = markers;
    this.paths = paths;
    // Per-body markers stand in for the single shared marker here.
    ctx.marker.visible = false;
    // FE-085: a bright fading trail follows each body over its faint full
    // orbit line, in the same per-body palette color as its marker.
    this.trails = paths.map(
      (path, body) => new Trail({ path, length: 90, color: bodyColor(body), width: 2.5 }),
    );
    for (const trail of this.trails) {
      ctx.addTrail(trail);
    }
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    for (let body = 0; body < this.markers.length; body += 1) {
      const path = this.paths[body];
      if (path.length > 0) {
        const index = Math.min(Math.max(0, frame.index), path.length - 1);
        this.markers[body].position.copy(path[index]);
      }
      this.trails[body]?.update(frame.index);
    }
    this.ctx.root.rotation.y = Math.sin(frame.elapsed * 0.05) * 0.04;
  }

  cameraDefault(): CameraDefaultSpec {
    // The orbits are normalized to a fixed on-stage size, so frame them with a
    // steady camera rather than the raw (per-preset) exported bounds.
    return {
      position: [2.4, 2.05, 2.95],
      target: [0, 0, 0],
      useHints: false,
      minDistance: 2.0,
      maxDistance: 9.0,
    };
  }

  dispose(): void {
    this.markers = [];
    this.paths = [];
    this.trails = [];
    this.ctx = null;
  }
}
