import * as THREE from "three";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

/**
 * Screen-space gravitational lensing, inspired by the point-mass lens
 * equation β = θ − θ_E²/θ: pixels are pulled toward (and swung around) the
 * hole's projected position, the region inside the critical curve is
 * swallowed into the shadow, and a faint annulus of gathered light brightens
 * the ring. A trig-free UV-space approximation for cinematic effect — the
 * honest deflection numbers live in the backend bundle.
 */

const LENSING_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uAspect: { value: 1.777 },
    uThetaE: { value: 0.0 }, // Einstein-radius analogue in view-height units
    uShadow: { value: 0.0 }, // apparent shadow radius in view-height units
    uStrength: { value: 1.0 }, // fades to 0 when the hole leaves the view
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
    varying vec2 vUv;

    void main() {
      vec2 offset = vUv - uCenter;
      offset.x *= uAspect;
      float r = length(offset);

      float thetaE2 = uThetaE * uThetaE * uStrength;
      float pulled = r - thetaE2 / max(r, 1e-4);

      vec2 dir = offset / max(r, 1e-5);
      float shadow = uShadow * uStrength;

      if (pulled < shadow * 0.985) {
        // Inside the critical curve: light that never escaped.
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
      }

      vec2 warped = dir * pulled;
      warped.x /= uAspect;
      vec2 sampleUv = uCenter + warped;

      // Chromatic spread near the ring: sample channels at slightly
      // different deflections.
      float spread = 0.012 * uStrength * smoothstep(shadow * 3.0, shadow * 1.0, r);
      vec2 uvR = uCenter + warped * (1.0 + spread);
      vec2 uvB = uCenter + warped * (1.0 - spread);

      float red = texture2D(tDiffuse, clamp(uvR, 0.0, 1.0)).r;
      vec4 base = texture2D(tDiffuse, clamp(sampleUv, 0.0, 1.0));
      float blue = texture2D(tDiffuse, clamp(uvB, 0.0, 1.0)).b;
      vec3 color = vec3(red, base.g, blue);

      // Photon-ring brightening just outside the shadow edge.
      float ring = exp(-pow((r - shadow * 1.06) / (shadow * 0.16 + 1e-4), 2.0));
      color += vec3(1.0, 0.72, 0.42) * ring * 0.32 * uStrength;

      // Soft darkening approaching the shadow so the edge never aliases.
      color *= smoothstep(shadow * 0.985, shadow * 1.2, pulled);

      gl_FragColor = vec4(color, base.a);
    }
  `,
};

const SHADOW_IMPACT_FACTOR = 2.598; // b_crit = 3*sqrt(3)*M = 2.598 r_s

export class LensingPass extends ShaderPass {
  private readonly holeWorld = new THREE.Vector3(0, 0, 0);
  private readonly projected = new THREE.Vector3();
  private readonly toHole = new THREE.Vector3();

  constructor(private readonly schwarzschildRadius: number) {
    // ShaderPass clones the uniforms, so instances never share state.
    super(LENSING_SHADER);
  }

  /** Recompute the hole's projected position + apparent size each frame. */
  updateFromCamera(camera: THREE.PerspectiveCamera): void {
    const uniforms = (this.material as THREE.ShaderMaterial).uniforms;

    this.toHole.copy(this.holeWorld).sub(camera.position);
    const distance = this.toHole.length();
    camera.getWorldDirection(this.projected);
    const facing = this.projected.dot(this.toHole) / Math.max(distance, 1e-6);

    // Fade the whole effect as the hole leaves the frustum or gets close
    // enough that the screen-space approximation would tear.
    const fade =
      THREE.MathUtils.smoothstep(facing, 0.2, 0.55) *
      THREE.MathUtils.smoothstep(distance, this.schwarzschildRadius * 1.6, this.schwarzschildRadius * 3.2);
    uniforms.uStrength.value = fade;
    if (fade <= 0.001) return;

    this.projected.copy(this.holeWorld).project(camera);
    uniforms.uCenter.value.set(
      (this.projected.x + 1) / 2,
      (this.projected.y + 1) / 2,
    );
    uniforms.uAspect.value = camera.aspect;

    // Apparent angular radius of the shadow (impact parameter b_crit),
    // expressed in view-height units to match the aspect-corrected UVs.
    const shadowAngle = Math.atan(
      (SHADOW_IMPACT_FACTOR * this.schwarzschildRadius * 0.5) / Math.max(distance, 1e-3),
    );
    const viewHalfAngle = THREE.MathUtils.degToRad(camera.fov / 2);
    const shadowUv = Math.tan(shadowAngle) / (2 * Math.tan(viewHalfAngle));
    uniforms.uShadow.value = shadowUv;
    uniforms.uThetaE.value = shadowUv * 1.15;
  }
}
