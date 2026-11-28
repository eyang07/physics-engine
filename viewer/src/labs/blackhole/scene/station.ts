import * as THREE from "three";
import { glowSprite } from "./primitives";

/**
 * HAVEN STATION: a small procedural ring habitat (hub, torus,
 * spokes, mast, panels) parked on a circular orbit in the calm mid-field.
 * Pure set dressing plus a gameplay dock point — the orbit uses the same
 * pseudo-Newtonian circular speed as the probe model so rendezvous feels
 * consistent, and it claims no physics beyond that labeled approximation.
 * Strobing beacons make it findable from across the field.
 */

export interface StationOptions {
  orbitRadius: number;
  horizonRadius: number;
  /** Pseudo-potential mass, matching the probe sim (rs / 2 = 1). */
  mass?: number;
  /** Initial orbital phase in radians. */
  phase?: number;
}

export interface Station {
  object: THREE.Group;
  /** Station center, sim units; updated every frame. */
  readonly position: THREE.Vector3;
  /** Orbital velocity in sim units per sim second. */
  readonly velocity: THREE.Vector3;
  /** Parking slot on the outward side of the hub, clear of the ring. */
  readonly dockPoint: THREE.Vector3;
  readonly orbitRadius: number;
  /** Advance the orbit and animations by `simDt` sim-seconds. */
  update(simDt: number): void;
}

export function createStation(glowMap: THREE.Texture, options: StationOptions): Station {
  const group = new THREE.Group();

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0xb9c4d8,
    metalness: 0.8,
    roughness: 0.38,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x3c465c,
    metalness: 0.7,
    roughness: 0.45,
  });
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x1d3a6e,
    metalness: 0.6,
    roughness: 0.4,
    emissive: 0x0a1e40,
    emissiveIntensity: 0.4,
    side: THREE.DoubleSide,
  });
  const windowMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });

  // Hub and habitat ring.
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.9, 10), hullMat);
  group.add(hub);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.13, 10, 40), hullMat);
  ring.rotation.x = Math.PI / 2;
  group.add(ring);
  const spinner = new THREE.Group();
  spinner.add(ring);
  for (let i = 0; i < 4; i += 1) {
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 6), darkMat);
    spoke.rotation.z = Math.PI / 2;
    spoke.rotation.y = (i / 4) * Math.PI;
    spinner.add(spoke);
  }
  // Lit habitat windows dotted around the ring.
  for (let i = 0; i < 10; i += 1) {
    const angle = (i / 10) * Math.PI * 2;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 4), windowMat);
    dot.position.set(Math.cos(angle) * 1.15, 0, Math.sin(angle) * 1.15);
    dot.position.y = 0.12;
    spinner.add(dot);
  }
  group.add(spinner);

  // Comms mast with strobes, solar wings, and the docking cradle.
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.7, 6), darkMat);
  group.add(mast);
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 1.4), panelMat);
    wing.position.set(side * 0.55, 0.32, 0);
    wing.rotation.z = side * 0.2;
    group.add(wing);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 5), darkMat);
    strut.rotation.z = Math.PI / 2;
    strut.position.set(side * 0.3, 0.32, 0);
    group.add(strut);
  }
  const cradle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.3, 8, 1, true), darkMat);
  cradle.rotation.z = Math.PI / 2;
  cradle.position.x = 0.55;
  group.add(cradle);

  const beaconTop = glowSprite(glowMap, 0x7fd4ff, 0.5, 0.9);
  beaconTop.position.y = 0.95;
  group.add(beaconTop);
  const beaconBottom = glowSprite(glowMap, 0xffb266, 0.5, 0.9);
  beaconBottom.position.y = -0.95;
  group.add(beaconBottom);
  const beaconLight = new THREE.PointLight(0x9fd0ff, 0.0, 9, 1.6);
  group.add(beaconLight);

  group.rotation.z = 0.22; // slight rake so the silhouette never reads flat

  // Circular orbit in the pseudo-potential, same closed form as the probe.
  const r = options.orbitRadius;
  const mass = options.mass ?? 1;
  const vCirc = Math.sqrt(mass * r) / (r - options.horizonRadius);
  const omega = vCirc / r;
  let phase = options.phase ?? 0.8;
  let spin = 0;
  let strobe = 0;

  const position = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  const dockPoint = new THREE.Vector3();

  const station: Station = {
    object: group,
    position,
    velocity,
    dockPoint,
    orbitRadius: r,
    update(simDt: number) {
      phase += omega * simDt;
      position.set(Math.cos(phase) * r, 1.4, Math.sin(phase) * r);
      velocity.set(-Math.sin(phase), 0, Math.cos(phase)).multiplyScalar(vCirc);
      group.position.copy(position);
      // Park slot: outward-radial of the hub, clear of the spinning ring.
      dockPoint.copy(position).multiplyScalar(1 + 2.0 / position.length());

      spin += simDt * 0.03;
      spinner.rotation.y = spin;
      strobe += simDt;
      const pulse = 0.5 + 0.5 * Math.sin(strobe * 0.55);
      (beaconTop.material as THREE.SpriteMaterial).opacity = 0.25 + 0.75 * pulse;
      (beaconBottom.material as THREE.SpriteMaterial).opacity = 1 - 0.75 * pulse;
      beaconLight.intensity = 0.5 + 1.3 * pulse;
    },
  };
  station.update(0);
  return station;
}
