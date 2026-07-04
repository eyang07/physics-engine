import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Stage } from "./render/stage";
import { Trail } from "./render/Trail";
import { CameraRig, type CameraPreset } from "./render/CameraRig";
import { systemAdapterFor } from "./render/adapters";
import type { SystemAdapter } from "./render/SystemAdapter";
import { axisRange, vectorFromTuple } from "./render/primitives";
import { theme } from "./design/theme";
import type { FlowField } from "./flow";
import {
  rendererHints,
  type RendererHints,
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
  | "membraneModes"
  | "droneGeofence";

/**
 * FE-084 — `ThreeScene` is now a thin facade over the render stage and the
 * system-adapter registry. Per-system scene building and per-frame animation
 * live in `render/adapters/*`; this class owns only the shared plumbing: the
 * stage (renderer/camera/lights/post), the root group cleared on every swap,
 * the accent playback marker, the fading motion trail(s), the advected flow
 * field, and the exported-camera-hint framing with its home reset.
 */
export class ThreeScene {
  private readonly stage: Stage;
  private get camera(): THREE.PerspectiveCamera {
    return this.stage.camera;
  }
  private get controls(): OrbitControls {
    return this.stage.controls;
  }
  private readonly root = new THREE.Group();
  private readonly marker: THREE.Mesh;
  // The shared accent motion trail plus any adapter-registered trails (e.g.
  // per-body N-body trails): parented to the root, fed the canvas size each
  // frame, disposed on swap.
  private motionTrail: Trail | null = null;
  private adapterTrails: Trail[] = [];
  // Scratch for feeding the canvas CSS size to the fat-line trail materials.
  private readonly viewSize = new THREE.Vector2();
  private flow: FlowField | null = null;
  // The active system adapter (every mode routes through the registry).
  private adapter: SystemAdapter | null = null;
  private active = false;
  private mode: ThreeMode | null = null;
  // The exported "home" framing for the current scene, captured after
  // setVisualization applies camera hints. resetCamera() restores it.
  private readonly homeCameraPosition = new THREE.Vector3();
  private readonly homeTarget = new THREE.Vector3();
  private homeMinDistance = 2.8;
  private homeMaxDistance = 9.0;
  private hasHomeCamera = false;

  // FE-086: preset framing + damped transitions + idle auto-orbit (replaces
  // the old per-mode root.rotation.y sway).
  private readonly rig: CameraRig;
  private readonly focusScratch = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas);
    this.stage.add(this.root);
    this.rig = new CameraRig(this.stage.camera, this.stage.controls);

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

    // Reset the shared plumbing from the previous scene.
    this.root.clear();
    this.root.rotation.set(0, 0, 0);
    this.motionTrail?.dispose();
    this.motionTrail = null;
    for (const trail of this.adapterTrails) {
      trail.dispose();
    }
    this.adapterTrails = [];
    this.flow?.dispose();
    this.flow = null;
    this.adapter?.dispose();
    this.adapter = null;
    this.marker.visible = true;
    this.marker.scale.setScalar(1);
    this.controls.minDistance = 2.8;
    this.controls.maxDistance = 9.0;

    const adapterFactory = systemAdapterFor(mode);
    if (adapterFactory) {
      this.adapter = adapterFactory();
      this.adapter.build({
        data,
        hints,
        root: this.root,
        marker: this.marker,
        setMotionTrail: (points, length) => this.setMotionTrail(points, length),
        addTrail: (trail) => {
          this.adapterTrails.push(trail);
          this.root.add(trail.object);
        },
        setFlow: (flow) => {
          this.flow = flow;
          this.root.add(flow.object);
        },
      });
      const spec = this.adapter.cameraDefault();
      if (spec.useHints === false) {
        this.camera.position.copy(vectorFromTuple(spec.position));
        this.controls.target.copy(vectorFromTuple(spec.target));
      } else {
        this.applyCameraHints(hints, spec.position, spec.target);
      }
      if (spec.minDistance !== undefined) {
        this.controls.minDistance = spec.minDistance;
      }
      if (spec.maxDistance !== undefined) {
        this.controls.maxDistance = spec.maxDistance;
      }
    }

    this.root.add(this.marker);
    this.homeCameraPosition.copy(this.camera.position);
    this.homeTarget.copy(this.controls.target);
    this.homeMinDistance = this.controls.minDistance;
    this.homeMaxDistance = this.controls.maxDistance;
    this.hasHomeCamera = true;
    this.rig.setHome(this.homeCameraPosition, this.homeTarget);
    this.controls.update();
  }

  // FE-086 — smoothly transition to a named framing derived from the scene's
  // hero home (used by cinematic capture and future demos).
  goToPreset(preset: CameraPreset) {
    this.rig.goTo(preset);
  }

  // Pause/resume the ambient idle auto-orbit (cinematic capture may pin it).
  setAutoOrbit(on: boolean) {
    this.rig.setAutoOrbit(on);
  }

  // Reapply the current scene's exported camera framing and distance bounds
  // without reloading the trajectory, leaving OrbitControls interaction intact.
  // FE-086: the return to the hero framing is a damped rig transition now,
  // not an instant snap.
  resetCamera() {
    if (!this.hasHomeCamera) {
      return;
    }
    this.controls.minDistance = this.homeMinDistance;
    this.controls.maxDistance = this.homeMaxDistance;
    this.rig.goTo("hero");
    this.controls.update();
    if (this.active) {
      this.stage.render();
    }
  }

  // FE-047 — switch the membrane between its exported shape families
  // (rectangular / circular) without reloading the trajectory. Delegates to the
  // active adapter; a no-op for adapters without sub-surfaces.
  selectMembraneSurface(index: number) {
    if (!this.adapter?.selectSurface) {
      return;
    }
    this.adapter.selectSurface(index);
    if (this.active) {
      this.stage.render();
    }
  }

  // FE-092 — forward a constraint-region highlight to the active adapter (the
  // drone lens); a no-op for adapters without exported regions. Stays inside the
  // Systems view — no coupling to the Verification workbench.
  highlightConstraint(id: string | null) {
    if (!this.adapter?.highlightConstraint) {
      return;
    }
    this.adapter.highlightConstraint(id);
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
    this.adapter?.update({ state, elapsed, index: sampleIndex });
    this.motionTrail?.update(sampleIndex);
    this.updateTrailResolutions();
    this.flow?.update();
    // FE-086: the rig eases preset transitions / follow tracking / idle orbit
    // on wall-clock time, then OrbitControls applies its own damping.
    if (this.marker.visible) {
      this.rig.setFocus(this.marker.getWorldPosition(this.focusScratch));
    }
    this.rig.update();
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

  // Fat-line materials need the canvas CSS size to compute their pixel width.
  private updateTrailResolutions() {
    this.stage.renderer.getSize(this.viewSize);
    this.motionTrail?.setResolution(this.viewSize.x, this.viewSize.y);
    for (const trail of this.adapterTrails) {
      trail.setResolution(this.viewSize.x, this.viewSize.y);
    }
  }
}
