import * as THREE from "three";
import { glowSprite } from "./scene/primitives";

/**
 * Resonance-scan visual events: when the probe locks a scan, spacetime
 * "rings" — expanding equatorial ripple rings burst from the scanned
 * phenomenon, a glowing orbit glyph traces the exact backend reference
 * radius for a few seconds, and the lensing pass shimmers (the caller feeds
 * `shimmer()` into the post chain). Pure cinematography celebrating honest
 * numbers; nothing here computes physics.
 */

const RIPPLE_COUNT = 6; // pooled; a trigger claims up to 3
const RIPPLE_LIFE = 2.6;
const GLYPH_LIFE = 7.0;
const GLYPH_SEGMENTS = 256;

interface Ripple {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  delay: number;
  active: boolean;
  startRadius: number;
}

interface Glyph {
  line: THREE.Line;
  material: THREE.LineBasicMaterial;
  age: number;
  active: boolean;
}

export interface ResonanceEvent {
  /** World anchor of the burst. */
  anchor: THREE.Vector3;
  /** Exact reference radius to trace as an origin-centered orbit glyph. */
  glyphRadius?: number;
  color?: number;
  /** Smaller, quieter burst for an empty-handed ping. */
  ping?: boolean;
}

export class ResonanceFX {
  readonly object = new THREE.Group();
  private readonly ripples: Ripple[] = [];
  private readonly glyphs: Glyph[] = [];
  private readonly flash: THREE.Sprite;
  private flashAge = 99;
  private shimmerLevel = 0;

  constructor(glowMap: THREE.Texture) {
    const ringGeometry = new THREE.RingGeometry(0.94, 1.0, 96);
    for (let i = 0; i < RIPPLE_COUNT; i += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: 0x9fe8ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeometry, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.object.add(mesh);
      this.ripples.push({ mesh, material, age: 0, delay: 0, active: false, startRadius: 1 });
    }

    const circle = new Float32Array((GLYPH_SEGMENTS + 1) * 3);
    for (let i = 0; i <= GLYPH_SEGMENTS; i += 1) {
      const angle = (i / GLYPH_SEGMENTS) * Math.PI * 2;
      circle[i * 3] = Math.cos(angle);
      circle[i * 3 + 1] = 0;
      circle[i * 3 + 2] = Math.sin(angle);
    }
    const circleGeometry = new THREE.BufferGeometry();
    circleGeometry.setAttribute("position", new THREE.BufferAttribute(circle, 3));
    for (let i = 0; i < 3; i += 1) {
      const material = new THREE.LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const line = new THREE.Line(circleGeometry, material);
      line.visible = false;
      line.renderOrder = 4;
      this.object.add(line);
      this.glyphs.push({ line, material, age: 0, active: false });
    }

    this.flash = glowSprite(glowMap, 0xbfeaff, 1, 0);
    this.flash.visible = false;
    this.object.add(this.flash);
  }

  trigger(event: ResonanceEvent): void {
    const burst = event.ping ? 1 : 3;
    let claimed = 0;
    for (const ripple of this.ripples) {
      if (claimed >= burst) break;
      if (ripple.active) continue;
      ripple.active = true;
      ripple.age = 0;
      ripple.delay = claimed * 0.22;
      ripple.startRadius = event.ping ? 0.6 : 1.2;
      ripple.mesh.position.copy(event.anchor);
      ripple.material.color.set(event.color ?? 0x9fe8ff);
      ripple.mesh.visible = false;
      claimed += 1;
    }

    if (event.glyphRadius && event.glyphRadius > 0) {
      const slot =
        this.glyphs.find((glyph) => !glyph.active) ??
        this.glyphs.reduce((a, b) => (a.age > b.age ? a : b));
      slot.active = true;
      slot.age = 0;
      slot.line.scale.setScalar(event.glyphRadius);
      slot.material.color.set(event.color ?? 0xbfeaff);
      slot.line.visible = true;
    }

    this.flashAge = 0;
    this.flash.position.copy(event.anchor);
    this.flash.material.color.set(event.color ?? 0xbfeaff);
    this.shimmerLevel = Math.min(1, this.shimmerLevel + (event.ping ? 0.35 : 1));
  }

  /** Current spacetime-shimmer level for the lensing pass (0..1, decaying). */
  shimmer(): number {
    return this.shimmerLevel;
  }

  update(dt: number): void {
    this.shimmerLevel = Math.max(0, this.shimmerLevel - dt / 2.4);

    for (const ripple of this.ripples) {
      if (!ripple.active) continue;
      ripple.age += dt;
      const life = ripple.age - ripple.delay;
      if (life < 0) continue;
      if (life >= RIPPLE_LIFE) {
        ripple.active = false;
        ripple.mesh.visible = false;
        continue;
      }
      const t = life / RIPPLE_LIFE;
      ripple.mesh.visible = true;
      ripple.mesh.scale.setScalar(ripple.startRadius + t * t * 26);
      ripple.material.opacity = 0.55 * (1 - t) * (1 - t);
    }

    for (const glyph of this.glyphs) {
      if (!glyph.active) continue;
      glyph.age += dt;
      if (glyph.age >= GLYPH_LIFE) {
        glyph.active = false;
        glyph.line.visible = false;
        continue;
      }
      const t = glyph.age / GLYPH_LIFE;
      // Quick bloom in, long breathe out.
      const gate = Math.min(glyph.age * 4, 1);
      glyph.material.opacity =
        gate * (0.7 * (1 - t) + 0.12 * Math.sin(glyph.age * 5) * (1 - t));
    }

    this.flashAge += dt;
    if (this.flashAge < 1.4) {
      const t = this.flashAge / 1.4;
      this.flash.visible = true;
      this.flash.scale.setScalar(2 + t * 9);
      (this.flash.material as THREE.SpriteMaterial).opacity = 0.8 * (1 - t) ** 2;
    } else {
      this.flash.visible = false;
    }
  }
}
