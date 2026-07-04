/**
 * Data contract for the black-hole demo bundle exported by
 * `scripts/generate_blackhole_demo.py`. The bundle carries everything
 * genuinely relativistic in the scene: reference radii and Schwarzschild
 * geodesic rollouts. If the bundle has not been generated the demo still
 * boots with the analytic constants below (geometrized units, M = 1) and
 * simply omits the geodesic set pieces.
 */

export interface CompanionOrbit {
  name: string;
  properTime: number[];
  xy: [number, number][];
  radialRange: [number, number];
  precessionPerOrbit: number;
}

export interface PhotonFlyby {
  affineParameter: number[];
  xy: [number, number][];
  closestApproach: number;
  bendingAngle: number;
}

export interface DemoBundle {
  schwarzschildRadius: number;
  photonSphereRadius: number;
  iscoRadius: number;
  companions: CompanionOrbit[];
  photonFlyby: PhotonFlyby | null;
  fromFallback: boolean;
}

const FALLBACK: DemoBundle = {
  schwarzschildRadius: 2,
  photonSphereRadius: 3,
  iscoRadius: 6,
  companions: [],
  photonFlyby: null,
  fromFallback: true,
};

function asPairs(raw: unknown): [number, number][] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (p): p is [number, number] =>
      Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v)),
  );
}

export async function loadDemoBundle(url = "data/blackhole_demo.json"): Promise<DemoBundle> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const raw = (await response.json()) as Record<string, unknown>;
    const companions: CompanionOrbit[] = Array.isArray(raw.companions)
      ? raw.companions.map((entry: Record<string, unknown>) => ({
          name: String(entry.name ?? "companion"),
          properTime: (entry.properTime as number[]) ?? [],
          xy: asPairs(entry.xy),
          radialRange: (entry.radialRange as [number, number]) ?? [0, 0],
          precessionPerOrbit: Number(
            (entry.periapsisPrecession as Record<string, unknown> | undefined)
              ?.precessionPerOrbit ?? 0,
          ),
        }))
      : [];
    const flyby = raw.photonFlyby as Record<string, unknown> | undefined;
    return {
      schwarzschildRadius: Number(raw.schwarzschildRadius ?? FALLBACK.schwarzschildRadius),
      photonSphereRadius: Number(raw.photonSphereRadius ?? FALLBACK.photonSphereRadius),
      iscoRadius: Number(raw.iscoRadius ?? FALLBACK.iscoRadius),
      companions,
      photonFlyby: flyby
        ? {
            affineParameter: (flyby.affineParameter as number[]) ?? [],
            xy: asPairs(flyby.xy),
            closestApproach: Number(flyby.closestApproach ?? 0),
            bendingAngle: Number(
              (flyby.lightBending as Record<string, unknown> | undefined)
                ?.bendingAngle ?? 0,
            ),
          }
        : null,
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
