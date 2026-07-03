import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * FE-081 — image-based lighting for the Systems stage.
 *
 * A neutral `RoomEnvironment` is pre-filtered into a PMREM environment map so
 * that `MeshStandardMaterial` metalness/roughness surfaces pick up soft
 * reflections and directional shading instead of reading flat under the single
 * hemisphere + key light. The baked texture is meant to be assigned to
 * `scene.environment` only — never `scene.background` — so the stage keeps its
 * transparent clear (and the CSS gradient behind the canvas) and only the
 * lighting response of materials changes.
 *
 * The generator and the source room scene are disposed once the map is baked;
 * the returned texture owns the GPU resource for the lifetime of the stage.
 */
export function buildEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();
  return environment;
}
