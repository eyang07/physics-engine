# Demo: Curved-Geometry Geodesics (Schwarzschild / Wormhole / Surfaces)

The black-hole-video-inspired demo done honestly: exported embedding surfaces
re-lit by the render pipeline, with geodesics drawn exactly where Python
integrated them. No lensing shaders, no photon rings, no physics the export
does not contain (`docs/VISION.md` §6, §14).

## What it shows

- **Surface geodesics** — the `surfaceGeodesic` lens renders the exported
  surface-of-revolution embedding mesh with the geodesic polyline on it
  (BE-100/BE-101), tinted per-vertex by exported Gaussian curvature (BE-105,
  saddle → dome on the shared viridis scale) and carrying the exported
  parallel-transport frame comb (BE-104) whose end-to-start gap *is* the
  holonomy angle.
- **Ellis wormhole** — the `wormholeGeodesic` lens reuses the same surface
  primitive for the funnel, highlights the throat ring, and rides the marker
  along the exported embedded geodesic; reflected vs traversing geodesics read
  directly off the curve (variant data files).
- **Schwarzschild** — the exported effective-potential lens
  (`schwarzschildEffectivePotential`, 2D) plots the backend's V_eff curve,
  energy level, and turning points; conserved E/L and the metric-norm check
  render in the invariant HUD.
- **Pipeline polish** — under FE-081/082 the embedding surfaces pick up soft
  IBL sheen and the marker blooms gently; the idle auto-orbit (FE-086) drifts
  the funnel slowly when the viewer is idle.

## Rigor

Meshes, geodesics, curvature values, transport frames, and conserved series
are all backend exports; the viewer draws them verbatim (`measured` /
symbolically-derived, per channel). Anything cinematic beyond that (lensing,
volumetric disks) is explicitly out of scope unless visibly labeled
stylization — none is shipped.

## Files

- `viewer/src/render/adapters/surfaceGeodesic.ts` — surface + transport lens.
- `viewer/src/render/adapters/wormhole.ts` — funnel + throat lens.
- `viewer/src/effectivePotentialCanvas.ts` — exported V_eff curves.
- `labs/systems/schwarzschild.py`, `labs/systems/wormhole.py` — the backend sources.

## MVP vs stretch

- **Shipped**: curvature-colored torus/surface geodesics with holonomy comb,
  wormhole funnel with throat ring and reflected/traversing variants,
  Schwarzschild effective-potential lens, E/L/metric-norm HUD.
- **Stretch**: a 3D Schwarzschild orbit lens on the exported Flamm embedding
  (`schwarzschildOrbit` is currently a graceful fallback) with the
  curvature-ramp funnel re-lit as the hero shot.
