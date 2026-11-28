import * as THREE from "three";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

/**
 * Final cinematic grade, applied after tone mapping: vignette, fine film
 * grain, a danger-driven red edge pulse, a gravitational-redshift tint during
 * capture, hull-stress telemetry damage (interference lines and noise as the
 * hull fails), and the global fade used by the intro and the reset.
 */

const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.34 },
    uDanger: { value: 0 },
    uRedshift: { value: 0 },
    uFade: { value: 0 },
    uStress: { value: 0 },
    uWarp: { value: 0 },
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
    uniform float uStress;
    uniform float uWarp;
    varying vec2 vUv;

    float grain(vec2 uv, float t) {
      return fract(sin(dot(uv * (t + 13.7), vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      // Hull stress: the camera feed itself degrades — rare horizontal tear
      // lines shear the sample sideways, gated by random pulses.
      vec2 uv = vUv;
      if (uStress > 0.01) {
        float row = floor(vUv.y * 160.0);
        float pulse = step(1.0 - uStress * 0.06,
                           grain(vec2(row * 0.013, floor(uTime * 14.0)), 1.0));
        uv.x += (grain(vec2(row, floor(uTime * 14.0)), 2.0) - 0.5) * 0.05 * pulse;
      }
      vec2 centered = vUv - 0.5;
      float edge = dot(centered, centered) * 2.0;

      // Speed warp: radial chromatic split plus a faint smeared echo toward
      // the frame edge, so a hot periapsis pass feels fast without blurring
      // the center of the frame.
      vec2 warpDir = centered * uWarp * smoothstep(0.06, 0.9, edge) * 0.045;
      vec3 color;
      color.r = texture2D(tDiffuse, uv + warpDir).r;
      color.g = texture2D(tDiffuse, uv).g;
      color.b = texture2D(tDiffuse, uv - warpDir).b;
      color += texture2D(tDiffuse, uv + warpDir * 2.6).rgb
        * uWarp * 0.16 * smoothstep(0.12, 0.9, edge);

      // Vignette.
      color *= 1.0 - uVignette * smoothstep(0.18, 1.05, edge);

      // Danger: a slow red pulse bleeding in from the frame edge.
      float pulse = 0.6 + 0.4 * sin(uTime * 4.2);
      color += vec3(0.32, 0.02, 0.0) * uDanger * pulse * smoothstep(0.16, 0.85, edge);

      // Capture: everything reddens and dims as the signal dies.
      color = mix(color, color.rrr * vec3(1.0, 0.28, 0.14), uRedshift * 0.8);
      color *= 1.0 - uRedshift * 0.35;

      // Fine grain, kept subtle so it reads as texture, not noise; hull
      // stress lets the noise floor rise like a failing sensor.
      color += (grain(vUv, fract(uTime)) - 0.5) * (0.028 + uStress * 0.11);
      // Stress also drains saturation at the frame edge — a dying feed.
      float gray = dot(color, vec3(0.299, 0.587, 0.114));
      color = mix(color, vec3(gray), uStress * 0.35 * smoothstep(0.1, 0.8, edge));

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

  set(
    time: number,
    danger: number,
    redshift: number,
    fade: number,
    stress = 0,
    warp = 0,
  ): void {
    const uniforms = (this.material as THREE.ShaderMaterial).uniforms;
    uniforms.uTime.value = time;
    uniforms.uDanger.value = danger;
    uniforms.uRedshift.value = redshift;
    uniforms.uFade.value = fade;
    uniforms.uStress.value = stress;
    uniforms.uWarp.value = warp;
  }
}
