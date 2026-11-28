import * as THREE from "three";

/** Soft radial-gradient sprite texture, shared by every glow in the scene. */
export function glowTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(
    size / 2, size / 2, 0,
    size / 2, size / 2, size / 2,
  );
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.25, "rgba(255,255,255,0.55)");
  gradient.addColorStop(0.6, "rgba(255,255,255,0.12)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function glowSprite(
  texture: THREE.Texture,
  color: THREE.ColorRepresentation,
  scale: number,
  opacity = 1,
): THREE.Sprite {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  sprite.scale.setScalar(scale);
  return sprite;
}

/**
 * A fading motion streak: a line whose vertex colors ramp from the head color
 * down to black, drawn additively so the tail melts into space. `push` feeds
 * new head positions; the streak keeps the most recent `capacity` of them.
 */
export class FadingStreak {
  readonly object: THREE.Line;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly geometry: THREE.BufferGeometry;
  private readonly head = new THREE.Color();
  private count = 0;

  constructor(
    private readonly capacity: number,
    color: THREE.ColorRepresentation,
    private readonly intensity = 1,
  ) {
    this.head.set(color);
    this.positions = new Float32Array(capacity * 3);
    this.colors = new Float32Array(capacity * 3);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute("color", new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setDrawRange(0, 0);
    this.object = new THREE.Line(
      this.geometry,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.object.frustumCulled = false;
  }

  push(point: THREE.Vector3): void {
    if (this.count < this.capacity) {
      this.count += 1;
    } else {
      this.positions.copyWithin(0, 3);
    }
    const last = (this.count - 1) * 3;
    this.positions[last] = point.x;
    this.positions[last + 1] = point.y;
    this.positions[last + 2] = point.z;
    this.refreshColors();
  }

  /** Replace the whole streak with a slice of a precomputed path. */
  setFromPath(path: Float32Array, endIndex: number, length: number): void {
    const start = Math.max(0, endIndex - length);
    this.count = endIndex - start;
    for (let i = 0; i < this.count; i += 1) {
      const src = (start + i) * 3;
      this.positions[i * 3] = path[src];
      this.positions[i * 3 + 1] = path[src + 1];
      this.positions[i * 3 + 2] = path[src + 2];
    }
    this.refreshColors();
  }

  clear(): void {
    this.count = 0;
    this.geometry.setDrawRange(0, 0);
    this.geometry.attributes.position.needsUpdate = true;
  }

  private refreshColors(): void {
    const n = this.count;
    for (let i = 0; i < n; i += 1) {
      const fade = n > 1 ? (i / (n - 1)) ** 2 * this.intensity : this.intensity;
      this.colors[i * 3] = this.head.r * fade;
      this.colors[i * 3 + 1] = this.head.g * fade;
      this.colors[i * 3 + 2] = this.head.b * fade;
    }
    this.geometry.setDrawRange(0, n);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
  }
}

/** Flatten backend equatorial `[x, y]` samples into scene xz-plane triples. */
export function pathToXZPlane(xy: [number, number][]): Float32Array {
  const out = new Float32Array(xy.length * 3);
  for (let i = 0; i < xy.length; i += 1) {
    out[i * 3] = xy[i][0];
    out[i * 3 + 1] = 0;
    out[i * 3 + 2] = xy[i][1];
  }
  return out;
}
