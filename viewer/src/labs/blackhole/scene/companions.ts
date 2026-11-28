import * as THREE from "three";
import type { CompanionOrbit, PhotonFlyby } from "../data";
import { FadingStreak, glowSprite, pathToXZPlane } from "./primitives";

/**
 * The genuinely relativistic set pieces, animated straight from the backend
 * bundle: companion stars riding precomputed timelike Schwarzschild geodesics
 * (their streaks trace the periapsis-precession rosettes), and a repeating
 * photon pulse racing along the exported null geodesic and visibly bending
 * around the hole. No physics is re-derived here — playback only.
 */

const COMPANION_STYLES: { color: number; size: number }[] = [
  { color: 0xffd9a0, size: 0.34 },
  { color: 0xa8c8ff, size: 0.42 },
  { color: 0xf4eeff, size: 0.5 },
];

// SPIN mode color language: prograde riders burn warm gold, the counter-
// rotating star reads cold ice-blue so the two senses are legible at a glance.
const SENSE_STYLES: Record<string, { color: number; size: number }> = {
  prograde: { color: 0xffc878, size: 0.4 },
  retrograde: { color: 0x8fc4ff, size: 0.46 },
};

class PathRider {
  index = 0;
  constructor(
    readonly path: Float32Array,
    readonly time: number[],
    private readonly loopPause = 0,
  ) {}

  /** Advance to the exported sample at or before `t` (looping playback). */
  positionAt(t: number, out: THREE.Vector3): { index: number; visible: boolean } {
    const span = this.time[this.time.length - 1] - this.time[0];
    const cycle = span + this.loopPause;
    const local = ((t % cycle) + cycle) % cycle;
    if (local > span) {
      return { index: this.index, visible: false };
    }
    const target = this.time[0] + local;
    // Times are monotone; walk from the cached index (fast for playback),
    // rewinding on loop.
    if (this.time[this.index] > target) this.index = 0;
    while (this.index + 1 < this.time.length && this.time[this.index + 1] <= target) {
      this.index += 1;
    }
    const i = this.index;
    const j = Math.min(i + 1, this.time.length - 1);
    const t0 = this.time[i];
    const t1 = this.time[j];
    const blend = t1 > t0 ? (target - t0) / (t1 - t0) : 0;
    out.set(
      this.path[i * 3] + (this.path[j * 3] - this.path[i * 3]) * blend,
      this.path[i * 3 + 1] + (this.path[j * 3 + 1] - this.path[i * 3 + 1]) * blend,
      this.path[i * 3 + 2] + (this.path[j * 3 + 2] - this.path[i * 3 + 2]) * blend,
    );
    return { index: i, visible: true };
  }
}

interface CompanionActor {
  rider: PathRider;
  body: THREE.Group;
  streak: FadingStreak;
  streakLength: number;
}

export interface Companions {
  object: THREE.Group;
  /** Live world positions of the companion stars, keyed by orbit name. */
  bodies: {
    name: string;
    position: THREE.Vector3;
    precessionPerOrbit: number;
    sense?: string;
  }[];
  update(simTime: number): void;
}

export function createCompanions(
  companions: CompanionOrbit[],
  photon: PhotonFlyby | null,
  glowMap: THREE.Texture,
): Companions {
  const group = new THREE.Group();
  const scratch = new THREE.Vector3();
  const actors: CompanionActor[] = [];
  const exposedBodies: Companions["bodies"] = [];

  companions.forEach((orbit, i) => {
    if (orbit.xy.length < 2 || orbit.properTime.length !== orbit.xy.length) return;
    const style =
      (orbit.sense && SENSE_STYLES[orbit.sense]) ||
      COMPANION_STYLES[i % COMPANION_STYLES.length];
    const path = pathToXZPlane(orbit.xy);

    const body = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(style.size * 0.42, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    body.add(core);
    body.add(glowSprite(glowMap, style.color, style.size * 4.6, 0.68));
    group.add(body);

    const streak = new FadingStreak(560, style.color, 0.6);
    group.add(streak.object);

    actors.push({
      rider: new PathRider(path, orbit.properTime),
      body,
      streak,
      streakLength: 460,
    });
    exposedBodies.push({
      name: orbit.name,
      position: body.position,
      precessionPerOrbit: orbit.precessionPerOrbit,
      sense: orbit.sense,
    });
  });

  // The photon pulse: a bright bead with a short bent streak, then a pause.
  let photonActor: CompanionActor | null = null;
  if (photon && photon.xy.length > 2) {
    const path = pathToXZPlane(photon.xy);
    const body = new THREE.Group();
    body.add(glowSprite(glowMap, 0xd8f2ff, 1.9, 1));
    group.add(body);
    const streak = new FadingStreak(200, 0xbfe6ff, 0.9);
    group.add(streak.object);
    photonActor = {
      rider: new PathRider(path, photon.affineParameter, 90),
      body,
      streak,
      streakLength: 160,
    };
  }

  return {
    object: group,
    bodies: exposedBodies,
    update(simTime: number) {
      for (const actor of actors) {
        const { index } = actor.rider.positionAt(simTime, scratch);
        actor.body.position.copy(scratch);
        actor.streak.setFromPath(actor.rider.path, index + 1, actor.streakLength);
      }
      if (photonActor) {
        // Photons ride the affine parameter faster than companion proper time.
        const { index, visible } = photonActor.rider.positionAt(simTime * 2.4, scratch);
        photonActor.body.visible = visible;
        photonActor.streak.object.visible = visible;
        if (visible) {
          photonActor.body.position.copy(scratch);
          photonActor.streak.setFromPath(
            photonActor.rider.path,
            index + 1,
            photonActor.streakLength,
          );
        }
      }
    },
  };
}
