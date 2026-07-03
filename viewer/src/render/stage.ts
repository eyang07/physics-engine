import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { theme } from "../design/theme";
import { buildEnvironmentMap } from "./environment";
import { PostPipeline, prefersReducedMotion } from "./post";

/**
 * FE-080 — the renderer "stage": the shared WebGL renderer, scene, camera,
 * OrbitControls, lights, and fog, extracted out of `ThreeScene` so the render
 * pipeline (tone mapping, IBL, post-processing — FE-081/FE-082) can evolve in
 * one place while `ThreeScene` keeps its per-system scene-graph logic.
 *
 * This is a pure refactor: every renderer / camera / light / fog setting here is
 * copied verbatim from the old `ThreeScene` constructor, so there is no visual
 * change. `ThreeScene` holds a `Stage` and reaches through to `scene`, `camera`,
 * and `controls`; scene content (the root group, marker, per-system groups)
 * stays in `ThreeScene`.
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  readonly controls: OrbitControls;

  // FE-082: optional bloom + SMAA composer, built lazily on first use and only
  // when the quality flag is on (off by default under prefers-reduced-motion).
  private post: PostPipeline | null = null;
  private quality: boolean;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.quality = !prefersReducedMotion();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    // FE-081: filmic tone mapping + explicit sRGB output so the HDR-ish lighting
    // from IBL/emissives lands in a calibrated display range instead of clipping.
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    // FE-081: image-based lighting. The PMREM'd RoomEnvironment gives
    // MeshStandardMaterial surfaces something to reflect (soft sheen on
    // reference geometry, specular on the live metallic markers). It lights
    // materials only — the background stays transparent. The intensity is kept
    // low because the env map adds on top of the analytic lights below: at
    // full strength, large bright standard-material surfaces (the pendulum
    // energy surface) blow out to white under the combined illumination.
    this.scene.environment = buildEnvironmentMap(this.renderer);
    this.scene.environmentIntensity = 0.45;

    this.scene.fog = new THREE.Fog(new THREE.Color(theme.ink800), 8, 18);
    this.camera.position.set(4.3, 2.55, 5.3);
    this.camera.lookAt(0, 0.72, 0);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 2.8;
    this.controls.maxDistance = 9.0;
    this.controls.target.set(0, 0.72, 0);

    // Rebalanced for IBL (FE-081 follow-up): the hemisphere drops from its
    // pre-IBL 2.1 so the env map + analytic lights together land near the old
    // total illumination instead of stacking to a blowout.
    const ambient = new THREE.HemisphereLight(0xffffff, 0xd7c7aa, 1.25);
    const key = new THREE.DirectionalLight(0xffffff, 1.7);
    key.position.set(3.2, 6.5, 4.4);
    this.scene.add(ambient, key);
  }

  /** Add scene-graph content managed by the caller (root group, marker, …). */
  add(object: THREE.Object3D): void {
    this.scene.add(object);
  }

  /** Match the drawing buffer + camera aspect to the canvas' CSS size. */
  resize(): void {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const drawingWidth = Math.max(1, Math.floor(width * pixelRatio));
    const drawingHeight = Math.max(1, Math.floor(height * pixelRatio));

    if (this.canvas.width !== drawingWidth || this.canvas.height !== drawingHeight) {
      this.renderer.setSize(width, height, false);
      this.post?.setSize(width, height);
      this.camera.aspect = width / Math.max(1, height);
      this.camera.updateProjectionMatrix();
    }
  }

  /** Draw the scene from the current camera, through the composer when on. */
  render(): void {
    if (this.quality) {
      this.ensurePost().render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  /** Whether the bloom/SMAA composer is currently driving the render. */
  get qualityEnabled(): boolean {
    return this.quality;
  }

  /**
   * FE-082 — toggle post-processing. Off restores the plain renderer path (the
   * same single ACES tone map, minus bloom/SMAA), which the cinematic/reduced
   * quality modes rely on.
   */
  setQuality(on: boolean): void {
    this.quality = on;
  }

  private ensurePost(): PostPipeline {
    if (!this.post) {
      this.resize();
      this.post = new PostPipeline(this.renderer, this.scene, this.camera);
      this.post.setSize(this.canvas.clientWidth, this.canvas.clientHeight);
    }
    return this.post;
  }
}
