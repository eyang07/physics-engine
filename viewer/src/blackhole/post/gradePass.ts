import * as THREE from "three";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

/**
 * Final cinematic grade, applied after tone mapping: vignette, fine film
 * grain, a danger-driven red edge pulse, a gravitational-redshift tint during
 * capture, and the global fade used by the intro and the reset.
 */

const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.34 },
    uDanger: { value: 0 },
    uRedshift: { value: 0 },
    uFade: { value: 0 },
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
    uniform float uTime;
    uniform float uVignette;
    uniform float uDanger;
    uniform float uRedshift;
    uniform float uFade;
    varying vec2 vUv;

    float grain(vec2 uv, float t) {
      return fract(sin(dot(uv * (t + 13.7), vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec3 color = texture2D(tDiffuse, vUv).rgb;

      vec2 centered = vUv - 0.5;
      float edge = dot(centered, centered) * 2.0;

      // Vignette.
      color *= 1.0 - uVignette * smoothstep(0.18, 1.05, edge);

      // Danger: a slow red pulse bleeding in from the frame edge.
      float pulse = 0.6 + 0.4 * sin(uTime * 4.2);
      color += vec3(0.32, 0.02, 0.0) * uDanger * pulse * smoothstep(0.16, 0.85, edge);

      // Capture: everything reddens and dims as the signal dies.
      color = mix(color, color.rrr * vec3(1.0, 0.28, 0.14), uRedshift * 0.8);
      color *= 1.0 - uRedshift * 0.35;

      // Fine grain, kept subtle so it reads as texture, not noise.
      color += (grain(vUv, fract(uTime)) - 0.5) * 0.028;

      // Global fade (intro reveal, capture blackout).
      color *= 1.0 - uFade;

      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

export class GradePass extends ShaderPass {
  constructor() {
    // ShaderPass clones the uniforms, so instances never share state.
    super(GRADE_SHADER);
  }

  set(time: number, danger: number, redshift: number, fade: number): void {
    const uniforms = (this.material as THREE.ShaderMaterial).uniforms;
    uniforms.uTime.value = time;
    uniforms.uDanger.value = danger;
    uniforms.uRedshift.value = redshift;
    uniforms.uFade.value = fade;
  }
}
