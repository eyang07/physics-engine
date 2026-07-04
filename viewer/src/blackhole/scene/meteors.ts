import * as THREE from "three";
import { FadingStreak, glowSprite } from "./primitives";

/**
 * Transient sky life:
 * - a small pool of shooting stars — fast bright streaks far out, spawning
 *   every few seconds so the sky is never fully still, and
 * - one comet on a Kepler-kinematics ellipse around the hole (equal-area
 *   pacing, θ̇ ∝ 1/r²) trailing a long cold tail. Decorative motion — the
 *   rigorous orbits in the scene remain the backend geodesics.
 */

interface Meteor {
  streak: FadingStreak;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  life: number;
  cooldown: number;
}

export interface Meteors {
  object: THREE.Group;
  update(dt: number): void;
}

export function createMeteors(poolSize = 3): Meteors {
  const group = new THREE.Group();
  const meteors: Meteor[] = [];

  for (let i = 0; i < poolSize; i += 1) {
    const streak = new FadingStreak(46, 0xdff0ff, 0.9);
    group.add(streak.object);
    meteors.push({
      streak,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      life: 0,
      cooldown: 2 + Math.random() * 6,
    });
  }

  const axis = new THREE.Vector3();
  function spawn(meteor: Meteor): void {
    // Start far out on a random bearing, cross the sky on a tangent.
    axis.set(Math.random() * 2 - 1, Math.random() * 0.8 - 0.25, Math.random() * 2 - 1).normalize();
    meteor.position.copy(axis).multiplyScalar(300 + Math.random() * 220);
    meteor.velocity
      .set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1)
      .cross(axis)
      .normalize()
      .multiplyScalar(150 + Math.random() * 130);
    meteor.life = 1.2 + Math.random() * 0.9;
    meteor.streak.clear();
  }

  return {
    object: group,
    update(dt: number) {
      for (const meteor of meteors) {
        if (meteor.life <= 0) {
          meteor.cooldown -= dt;
          if (meteor.cooldown <= 0) {
            meteor.cooldown = 3 + Math.random() * 5;
            spawn(meteor);
          }
          continue;
        }
        meteor.life -= dt;
        meteor.position.addScaledVector(meteor.velocity, dt);
        meteor.streak.push(meteor.position);
        if (meteor.life <= 0) meteor.streak.clear();
      }
    },
  };
}

export interface Comet {
  object: THREE.Group;
  update(dt: number): void;
}

export function createComet(
  glowMap: THREE.Texture,
  semiLatusRectum = 48,
  eccentricity = 0.6,
): Comet {
  const group = new THREE.Group();
  const head = new THREE.Group();
  head.add(glowSprite(glowMap, 0xbdf2ec, 3.4, 0.9));
  head.add(glowSprite(glowMap, 0xe8fffb, 1.2, 1));
  group.add(head);
  const tail = new FadingStreak(620, 0x7fd8cc, 0.5);
  group.add(tail.object);

  // Slight inclination so the comet dives through the disk plane.
  group.rotation.x = 0.22;
  group.rotation.y = 1.3;

  let theta = 0;
  let emitClock = 0;
  const areal = 240; // r²·θ̇, the equal-area pacing constant

  return {
    object: group,
    update(dt: number) {
      const r = semiLatusRectum / (1 + eccentricity * Math.cos(theta));
      theta += (areal / (r * r)) * dt;
      head.position.set(Math.cos(theta) * r, 0, Math.sin(theta) * r);
      emitClock += dt;
      if (emitClock > 0.05) {
        emitClock = 0;
        tail.push(head.position);
      }
    },
  };
}
