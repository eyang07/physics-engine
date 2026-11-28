import type { SystemAdapter } from "../SystemAdapter";
import { BeadHoopAdapter } from "./beadHoop";
import { ChargedParticleAdapter } from "./chargedParticle";
import { FreeRigidBodyAdapter } from "./freeRigidBody";
import { HenonHeilesAdapter } from "./henonHeiles";
import { IdealSpringAdapter } from "./idealSpring";
import { KeplerOrbitAdapter } from "./kepler";
import { LorenzAttractorAdapter } from "./lorenz";
import { MembraneModesAdapter } from "./membrane";
import { NBodyOrbitsAdapter } from "./nBody";
import { PendulumHamiltonianAdapter } from "./pendulumHamiltonian";
import { SphereGeodesicAdapter } from "./sphereGeodesic";
import { SurfaceGeodesicAdapter } from "./surfaceGeodesic";
import { SymmetricTopAdapter } from "./symmetricTop";
import { UniformGravityAdapter } from "./uniformGravity";
import { WormholeGeodesicAdapter } from "./wormhole";

/**
 * FE-083/FE-084 — the system-adapter registry: Three.js mode id → adapter
 * factory. Every mode routes through here; `ThreeScene` is a thin facade over
 * the stage, the shared marker/trail/flow plumbing, and this table. A fresh
 * adapter is built per visualization swap; adapters must not share state
 * across swaps.
 */
const ADAPTER_FACTORIES = new Map<string, () => SystemAdapter>([
  ["pendulumHamiltonian", () => new PendulumHamiltonianAdapter()],
  ["sphereGeodesic", () => new SphereGeodesicAdapter()],
  ["surfaceGeodesic", () => new SurfaceGeodesicAdapter()],
  ["wormholeGeodesic", () => new WormholeGeodesicAdapter()],
  ["chargedParticle", () => new ChargedParticleAdapter()],
  ["uniformGravity", () => new UniformGravityAdapter()],
  ["idealSpring", () => new IdealSpringAdapter()],
  ["keplerOrbit", () => new KeplerOrbitAdapter()],
  ["beadHoop", () => new BeadHoopAdapter()],
  ["lorenzAttractor", () => new LorenzAttractorAdapter()],
  ["henonHeilesFlow", () => new HenonHeilesAdapter()],
  ["symmetricTopAxis", () => new SymmetricTopAdapter()],
  ["freeRigidBodyPolhode", () => new FreeRigidBodyAdapter()],
  ["nBodyOrbits", () => new NBodyOrbitsAdapter()],
  ["membraneModes", () => new MembraneModesAdapter()],
]);

/** Add an adapter for a lens id exported by a lab (labs/galleryExtensions.ts). */
export function registerSystemAdapter(mode: string, factory: () => SystemAdapter): void {
  ADAPTER_FACTORIES.set(mode, factory);
}

export function systemAdapterFor(mode: string): (() => SystemAdapter) | undefined {
  return ADAPTER_FACTORIES.get(mode);
}
