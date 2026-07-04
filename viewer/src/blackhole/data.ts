/**
 * Data contract for the black-hole demo bundle exported by
 * `scripts/generate_blackhole_demo.py`. The bundle carries everything
 * genuinely relativistic in the scene: reference radii and geodesic rollouts
 * for both regimes — Schwarzschild and the a = 0.9 Kerr "SPIN" showcase.
 * If the bundle has not been generated the demo still boots with the
 * analytic constants below (geometrized units, M = 1; the Kerr numbers are
 * backend-computed literals, nothing is derived here) and simply omits the
 * geodesic set pieces.
 */

export type OrbitSense = "prograde" | "retrograde";

export interface CompanionOrbit {
  name: string;
  properTime: number[];
  xy: [number, number][];
  radialRange: [number, number];
  precessionPerOrbit: number;
  sense?: OrbitSense;
}

export interface PhotonFlyby {
  affineParameter: number[];
  xy: [number, number][];
  closestApproach: number;
  bendingAngle: number;
}

export interface SenseSplit {
  prograde: number;
  retrograde: number;
}

export interface FrameDragTable {
  r: number[];
  omega: number[];
}

export interface KerrData {
  spin: number;
  outerHorizonRadius: number;
  ergosphereEquatorialRadius: number;
  photonOrbitRadii: SenseSplit;
  iscoRadii: SenseSplit;
  criticalImpactParameters: SenseSplit;
  horizonAngularVelocity: number;
  frameDragging: FrameDragTable | null;
  companions: CompanionOrbit[];
  photonFlyby: PhotonFlyby | null;
}

export interface DemoBundle {
  schwarzschildRadius: number;
  photonSphereRadius: number;
  iscoRadius: number;
  companions: CompanionOrbit[];
  photonFlyby: PhotonFlyby | null;
  kerr: KerrData;
  fromFallback: boolean;
}

// Backend-computed reference values for a = 0.9, M = 1 (see systems/kerr.py);
// pasted literals so the fallback never re-derives physics client-side.
const KERR_FALLBACK: KerrData = {
  spin: 0.9,
  outerHorizonRadius: 1.4358898943540672,
  ergosphereEquatorialRadius: 2.0,
  photonOrbitRadii: { prograde: 1.5578546274233829, retrograde: 3.910267939103037 },
  iscoRadii: { prograde: 2.320883041761887, retrograde: 8.717352279606489 },
  criticalImpactParameters: { prograde: 2.8444214034761695, retrograde: 6.832319230446667 },
  horizonAngularVelocity: 0.3133945031366293,
  frameDragging: null,
  companions: [],
  photonFlyby: null,
};

const FALLBACK: DemoBundle = {
  schwarzschildRadius: 2,
  photonSphereRadius: 3,
  iscoRadius: 6,
  companions: [],
  photonFlyby: null,
  kerr: KERR_FALLBACK,
  fromFallback: true,
};

function asPairs(raw: unknown): [number, number][] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (p): p is [number, number] =>
      Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v)),
  );
}

function asCompanions(raw: unknown): CompanionOrbit[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry: Record<string, unknown>) => ({
    name: String(entry.name ?? "companion"),
    properTime: (entry.properTime as number[]) ?? [],
    xy: asPairs(entry.xy),
    radialRange: (entry.radialRange as [number, number]) ?? [0, 0],
    precessionPerOrbit: Number(
      (entry.periapsisPrecession as Record<string, unknown> | undefined)
        ?.precessionPerOrbit ?? 0,
    ),
    sense:
      entry.sense === "prograde" || entry.sense === "retrograde"
        ? entry.sense
        : undefined,
  }));
}

function asFlyby(raw: unknown): PhotonFlyby | null {
  const flyby = raw as Record<string, unknown> | undefined;
  if (!flyby) return null;
  return {
    affineParameter: (flyby.affineParameter as number[]) ?? [],
    xy: asPairs(flyby.xy),
    closestApproach: Number(flyby.closestApproach ?? 0),
    bendingAngle: Number(
      (flyby.lightBending as Record<string, unknown> | undefined)?.bendingAngle ??
        flyby.azimuthSweep ??
        0,
    ),
  };
}

function asSenseSplit(raw: unknown, fallback: SenseSplit): SenseSplit {
  const split = raw as Record<string, unknown> | undefined;
  if (!split) return fallback;
  return {
    prograde: Number(split.prograde ?? fallback.prograde),
    retrograde: Number(split.retrograde ?? fallback.retrograde),
  };
}

function asKerr(raw: unknown): KerrData {
  const kerr = raw as Record<string, unknown> | undefined;
  if (!kerr) return KERR_FALLBACK;
  const drag = kerr.frameDragging as Record<string, unknown> | undefined;
  const dragTable =
    drag && Array.isArray(drag.r) && Array.isArray(drag.omega)
      ? { r: drag.r as number[], omega: drag.omega as number[] }
      : null;
  return {
    spin: Number(kerr.spin ?? KERR_FALLBACK.spin),
    outerHorizonRadius: Number(
      kerr.outerHorizonRadius ?? KERR_FALLBACK.outerHorizonRadius,
    ),
    ergosphereEquatorialRadius: Number(
      kerr.ergosphereEquatorialRadius ?? KERR_FALLBACK.ergosphereEquatorialRadius,
    ),
    photonOrbitRadii: asSenseSplit(kerr.photonOrbitRadii, KERR_FALLBACK.photonOrbitRadii),
    iscoRadii: asSenseSplit(kerr.iscoRadii, KERR_FALLBACK.iscoRadii),
    criticalImpactParameters: asSenseSplit(
      kerr.criticalImpactParameters,
      KERR_FALLBACK.criticalImpactParameters,
    ),
    horizonAngularVelocity: Number(
      kerr.horizonAngularVelocity ?? KERR_FALLBACK.horizonAngularVelocity,
    ),
    frameDragging: dragTable,
    companions: asCompanions(kerr.companions),
    photonFlyby: asFlyby(kerr.photonFlyby),
  };
}

export async function loadDemoBundle(url = "data/blackhole_demo.json"): Promise<DemoBundle> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const raw = (await response.json()) as Record<string, unknown>;
    return {
      schwarzschildRadius: Number(raw.schwarzschildRadius ?? FALLBACK.schwarzschildRadius),
      photonSphereRadius: Number(raw.photonSphereRadius ?? FALLBACK.photonSphereRadius),
      iscoRadius: Number(raw.iscoRadius ?? FALLBACK.iscoRadius),
      companions: asCompanions(raw.companions),
      photonFlyby: asFlyby(raw.photonFlyby),
      kerr: asKerr(raw.kerr),
      fromFallback: false,
    };
  } catch (error) {
    console.warn(
      "blackhole demo: data bundle unavailable, using analytic fallback " +
        "(run `python -m scripts.generate_blackhole_demo`):",
      error,
    );
    return FALLBACK;
  }
}
