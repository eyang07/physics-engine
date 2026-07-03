import type { SystemAdapter } from "../SystemAdapter";
import { KeplerOrbitAdapter } from "./kepler";
import { PendulumHamiltonianAdapter } from "./pendulumHamiltonian";

/**
 * FE-083 — the system-adapter registry: Three.js mode id → adapter factory.
 * `ThreeScene` consults this before its legacy mode chain, so systems migrate
 * here one at a time (FE-084) until the chain is gone. A fresh adapter is
 * built per visualization swap; adapters must not share state across swaps.
 */
const ADAPTER_FACTORIES = new Map<string, () => SystemAdapter>([
  ["pendulumHamiltonian", () => new PendulumHamiltonianAdapter()],
  ["keplerOrbit", () => new KeplerOrbitAdapter()],
]);

export function systemAdapterFor(mode: string): (() => SystemAdapter) | undefined {
  return ADAPTER_FACTORIES.get(mode);
}
