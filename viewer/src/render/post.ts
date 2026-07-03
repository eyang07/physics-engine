import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";

/**
 * A final full-screen pass that premultiplies RGB by alpha. The composer works
 * in straight (non-premultiplied) alpha, but the WebGL canvas is composited over
 * the page as premultiplied, so without this every translucent surface (orbital
 * planes, reference shells, guide rings) would read far too bright/opaque. This
 * restores the transparent-canvas look of the plain `renderer.render` path.
 * Fully-opaque pixels (a=1) and fully-transparent ones (a=0) are unchanged, so
 * the page gradient still shows through and bloom over solid bodies survives.
 */
const PremultiplyAlphaShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      gl_FragColor = vec4(color.rgb * color.a, color.a);
    }
  `,
};

/**
 * FE-082 — the post-processing composer for the Systems stage.
 *
 * An `EffectComposer` runs the scene through a `RenderPass`, a deliberately
 * low-strength / high-threshold `UnrealBloomPass` (so only clearly emissive
 * elements — the live marker, glowing central bodies — pick up a soft halo,
 * never the reference geometry), an `SMAAPass` for clean edges, and an
 * `OutputPass` that applies the renderer's ACES tone mapping + sRGB conversion.
 *
 * Tone mapping is applied exactly once: `RenderPass` renders into the composer's
 * HDR (half-float) target in linear space, and `OutputPass` performs the tone
 * map + color-space conversion at the end — the same single ACES map the plain
 * `renderer.render` path applies when post-processing is toggled off. The
 * transparent clear is preserved so the CSS gradient still shows behind glow.
 */
export class PostPipeline {
  private readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  private readonly fxaa: ShaderPass;
  private readonly renderer: THREE.WebGLRenderer;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    this.renderer = renderer;
    const size = renderer.getSize(new THREE.Vector2());

    this.composer = new EffectComposer(renderer);
    // Preserve the transparent background through the composed target so the
    // page gradient behind the canvas still shows.
    const renderPass = new RenderPass(scene, camera);
    renderPass.clearAlpha = 0;
    this.composer.addPass(renderPass);

    // strength 0.3, radius 0.4, threshold 0.9: subtle, and gated high so only
    // the clearly emissive elements (live marker, glowing central bodies) bloom
    // — faint reference geometry stays in its low visual register. Bloom runs at
    // half resolution (the result is blurred anyway) to keep the per-frame cost
    // down at dpr ≤ 2.
    this.bloom = new UnrealBloomPass(size.clone().multiplyScalar(0.5), 0.3, 0.4, 0.9);
    this.composer.addPass(this.bloom);

    // FXAA (a single pass) smooths edges more cheaply than SMAA's three passes,
    // which matters because bloom already adds several passes per frame.
    this.fxaa = new ShaderPass(FXAAShader);
    this.composer.addPass(this.fxaa);

    // OutputPass applies ACES tone mapping + sRGB; it is not the final pass, so
    // it renders to an intermediate target and the premultiply pass writes the
    // canvas (already display-encoded, so no further color conversion).
    this.composer.addPass(new OutputPass());
    this.composer.addPass(new ShaderPass(PremultiplyAlphaShader));
    this.setSize(size.x, size.y);
  }

  setSize(width: number, height: number): void {
    this.composer.setSize(width, height);
    const pixelRatio = this.renderer.getPixelRatio();
    const deviceWidth = width * pixelRatio;
    const deviceHeight = height * pixelRatio;
    // FXAA needs the device-pixel resolution to sample neighbouring texels.
    this.fxaa.material.uniforms.resolution.value.set(1 / deviceWidth, 1 / deviceHeight);
    // composer.setSize sized bloom to full device resolution; halve it (bloom is
    // blurred, so half res is indistinguishable and ~4x cheaper).
    this.bloom.setSize(Math.max(1, deviceWidth * 0.5), Math.max(1, deviceHeight * 0.5));
  }

  render(): void {
    this.composer.render();
  }

  dispose(): void {
    this.composer.dispose();
  }
}

/**
 * The default post-processing quality: off when the viewer has asked to reduce
 * motion (bloom reads as extra visual motion / brightness), on otherwise.
 */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
