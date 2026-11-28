import type * as THREE from "three";
import type { FlowField } from "../flow";
import type { Trail } from "./Trail";
import type { RendererHints, Trajectory, Vector3Tuple } from "../data/trajectory";

/**
 * FE-083 — the per-system visual-adapter interface.
 *
 * Each Three.js lens ("mode") becomes one adapter: `build` assembles the scene
 * content for an exported trajectory, `update` advances it to a sampled frame,
 * `cameraDefault` declares the fallback framing (exported camera hints still
 * win), and `dispose` releases anything the shared stage does not own. The
 * registry in `render/adapters` maps mode ids to adapter factories, replacing
 * the mode `if/else` chains in `ThreeScene.setVisualization()`/`render()`.
 *
 * Shared facilities stay owned by the scene and are reached through the
 * context: the root group (cleared on every swap), the accent playback marker,
 * the fading motion trail, and the advected flow field. Adapters render what
 * the export contains; they must not integrate dynamics.
 */

export type AdapterContext = {
  readonly data: Trajectory;
  readonly hints: RendererHints;
  /** Scene-graph parent for everything the adapter builds. */
  readonly root: THREE.Group;
  /** The shared glowing playback marker (already parented; visible, scale 1). */
  readonly marker: THREE.Mesh;
  /** Install the standard fading motion trail; the scene slides it per frame. */
  setMotionTrail(points: THREE.Vector3[], length: number): void;
  /**
   * Register an adapter-built trail (e.g. per-body N-body trails): the scene
   * parents it, feeds it the canvas size each frame, and disposes it on swap.
   * The adapter still advances it in `update`.
   */
  addTrail(trail: Trail): void;
  /** Install a particle flow field; the scene advects and disposes it. */
  setFlow(flow: FlowField): void;
};

export type AdapterFrame = {
  /** The interpolated state vector at the playhead. */
  state: number[];
  /** Wall-clock seconds of animation, for ambient motion. */
  elapsed: number;
  /** Nearest exported sample index at the playhead. */
  index: number;
};

export type CameraDefaultSpec = {
  position: Vector3Tuple;
  target: Vector3Tuple;
  /**
   * When true (the default), exported camera hints and bounds override the
   * fallback framing via the shared hint pipeline.
   */
  useHints?: boolean;
  minDistance?: number;
  maxDistance?: number;
};

export interface SystemAdapter {
  /** Build scene content into `ctx.root`; called once per visualization swap. */
  build(ctx: AdapterContext): void;
  /** Advance the adapter's animated elements to a sampled frame. */
  update(frame: AdapterFrame): void;
  /** Fallback camera framing for this system. */
  cameraDefault(): CameraDefaultSpec;
  /** Release adapter-owned resources (shared root content is scene-owned). */
  dispose(): void;
  /**
   * Optional: switch between exported sub-surfaces without reloading (the
   * membrane's rectangular/circular families). No-op when absent.
   */
  selectSurface?(index: number): void;
  /**
   * Optional (FE-092): emphasize one exported constraint region by id (or clear
   * with null), keeping the highlight self-contained in the Systems lens. Used
   * by a lens panel (render/lensPanels.ts); a no-op for adapters without regions.
   */
  highlightConstraint?(id: string | null): void;
}
