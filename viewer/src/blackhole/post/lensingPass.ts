import * as THREE from "three";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

/**
 * Screen-space gravitational lensing, inspired by the point-mass lens
 * equation β = θ − θ_E²/θ: pixels are pulled toward (and swung around) the
 * hole's projected position, the region inside the critical curve is
 * swallowed into the shadow, and a faint annulus of gathered light brightens
 * the ring. With spin the warped background is additionally sheared
 * azimuthally near the silhouette — a frame-dragging swirl cue — and the
 * resonance-scan shimmer briefly boosts the chromatic spread and ripples the
 * deflection. A trig-free UV-space approximation for cinematic effect — the
 * honest deflection numbers and critical impact parameters live in the
 * backend bundle.
 */

const LENSING_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uAspect: { value: 1.777 },
    uThetaE: { value: 0.0 }, // Einstein-radius analogue in view-height units
    uShadow: { value: 0.0 }, // apparent shadow radius in view-height units
    uStrength: { value: 1.0 }, // fades to 0 when the hole leaves the view
    uSwirl: { value: 0.0 }, // frame-drag shear near the silhouette (spin)
    uShimmer: { value: 0.0 }, // resonance-scan spacetime shimmer 0..1
    uTime: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uCenter;
    uniform float uAspect;
    uniform float uThetaE;
    uniform float uShadow;
    uniform float uStrength;
    uniform float uSwirl;
    uniform float uShimmer;
    uniform float uTime;
    varying vec2 vUv;

    void main() {
      vec2 offset = vUv - uCenter;
      offset.x *= uAspect;
      float r = length(offset);

      float thetaE2 = uThetaE * uThetaE * uStrength;
      float pulled = r - thetaE2 / max(r, 1e-4);

      // Resonance shimmer: a fine radial ripple running outward.
      pulled += sin(r * 90.0 - uTime * 9.0) * 0.006 * uShimmer;

      vec2 dir = offset / max(r, 1e-5);
      float shadow = uShadow * uStrength;

      if (pulled < shadow * 0.985) {
        // Inside the critical curve: light that never escaped.
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
      }

      // Frame-drag swirl: shear the sampled background azimuthally, decaying
      // away from the silhouette (prograde sense = screen counter-clockwise).
      float twist = uSwirl * uStrength
        * exp(-max(r - shadow, 0.0) / max(shadow * 1.6, 1e-3));
      float cosT = cos(twist);
      float sinT = sin(twist);
      dir = vec2(dir.x * cosT - dir.y * sinT, dir.x * sinT + dir.y * cosT);

      vec2 warped = dir * pulled;
      warped.x /= uAspect;
      vec2 sampleUv = uCenter + warped;

      // Chromatic spread near the ring: sample channels at slightly
      // different deflections. Shimmer widens it everywhere.
      float spread = 0.012 * uStrength * smoothstep(shadow * 3.0, shadow * 1.0, r)
        + 0.0032 * uShimmer;
      vec2 uvR = uCenter + warped * (1.0 + spread);
      vec2 uvB = uCenter + warped * (1.0 - spread);

      float red = texture2D(tDiffuse, clamp(uvR, 0.0, 1.0)).r;
      vec4 base = texture2D(tDiffuse, clamp(sampleUv, 0.0, 1.0));
      float blue = texture2D(tDiffuse, clamp(uvB, 0.0, 1.0)).b;
      vec3 color = vec3(red, base.g, blue);

      // Photon-ring brightening just outside the shadow edge; with swirl the
      // approaching (left-of-spin) side glows harder.
      float ring = exp(-pow((r - shadow * 1.06) / (shadow * 0.16 + 1e-4), 2.0));
      float asym = 1.0 + clamp(uSwirl * 6.0, 0.0, 0.8) * dir.x;
      color += vec3(1.0, 0.72, 0.42) * ring * 0.32 * uStrength * asym;

      // Soft darkening approaching the shadow so the edge never aliases.
      color *= smoothstep(shadow * 0.985, shadow * 1.2, pulled);

      gl_FragColor = vec4(color, base.a);
    }
  `,
};

export interface LensingConfig {
  /** Critical impact parameter in units of M (3√3 for Schwarzschild; the
   *  pro/retro mean for Kerr). Sets the apparent shadow size. */
  criticalImpactParameter: number;
  /** Geometric horizon radius; the shadow relaxes toward it up close so the
   *  scene-space near-field (ergosphere, photon shell, inner disk) stays
   *  visible instead of being swallowed by the screen-space silhouette. */
  horizonRadius: number;
  mass?: number;
  /** Spin a/M; drives the screen-space frame-drag swirl. */
  spin?: number;
}

export class LensingPass extends ShaderPass {
  private readonly holeWorld = new THREE.Vector3(0, 0, 0);
  private readonly projected = new THREE.Vector3();
  private readonly toHole = new THREE.Vector3();
  private readonly shadowImpact: number;
  private readonly horizonRadius: number;
  private readonly nearFade: number;
  private readonly swirlStrength: number;

  constructor(config: LensingConfig) {
    // ShaderPass clones the uniforms, so instances never share state.
    super(LENSING_SHADER);
    const mass = config.mass ?? 1;
    this.shadowImpact = config.criticalImpactParameter * mass;
    this.horizonRadius = config.horizonRadius;
    this.nearFade = 2 * mass; // fade scale ~ the gravitational radius
    this.swirlStrength = (config.spin ?? 0) * 0.55;
  }

  /** Resonance-scan shimmer level (0..1), decays in the resonance system. */
  setShimmer(level: number): void {
    (this.material as THREE.ShaderMaterial).uniforms.uShimmer.value = level;
  }

  /** Recompute the hole's projected position + apparent size each frame. */
  updateFromCamera(camera: THREE.PerspectiveCamera, elapsed: number): void {
    const uniforms = (this.material as THREE.ShaderMaterial).uniforms;
    uniforms.uTime.value = elapsed;

    this.toHole.copy(this.holeWorld).sub(camera.position);
    const distance = this.toHole.length();
    camera.getWorldDirection(this.projected);
    const facing = this.projected.dot(this.toHole) / Math.max(distance, 1e-6);

    // Fade the whole effect as the hole leaves the frustum or gets close
    // enough that the screen-space approximation would tear.
    const fade =
      THREE.MathUtils.smoothstep(facing, 0.2, 0.55) *
      THREE.MathUtils.smoothstep(distance, this.nearFade * 1.6, this.nearFade * 3.2);
    uniforms.uStrength.value = fade;
    uniforms.uSwirl.value = this.swirlStrength;
    if (fade <= 0.001) return;

    this.projected.copy(this.holeWorld).project(camera);
    uniforms.uCenter.value.set(
      (this.projected.x + 1) / 2,
      (this.projected.y + 1) / 2,
    );
    uniforms.uAspect.value = camera.aspect;

    // Apparent angular radius of the shadow (critical impact parameter),
    // expressed in view-height units to match the aspect-corrected UVs.
    // Up close the screen-space silhouette relaxes toward the geometric
    // horizon so foreground set pieces inside b_c are not swallowed — a
    // cinematic concession, not ray-traced GR.
    const nearBlend = THREE.MathUtils.smoothstep(distance, 7, 20);
    const impact = THREE.MathUtils.lerp(
      this.horizonRadius * 1.05,
      this.shadowImpact,
      nearBlend,
    );
    const shadowAngle = Math.atan(impact / Math.max(distance, 1e-3));
    const viewHalfAngle = THREE.MathUtils.degToRad(camera.fov / 2);
    const shadowUv = Math.tan(shadowAngle) / (2 * Math.tan(viewHalfAngle));
    uniforms.uShadow.value = shadowUv;
    uniforms.uThetaE.value = shadowUv * 1.15;
  }
}
