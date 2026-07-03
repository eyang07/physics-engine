# Demo: Kepler / Central Force

The cleanest "beautiful orbit" in the gallery: a glowing central body at the
focus, the exported orbit with a long fading trail, and an advected inward
flow — the demo that shows the render pipeline (ACES + IBL + bloom) doing its
work on mathematically honest content.

## What it shows

- **The orbit** — the exported trajectory (`viewer/public/data/kepler_problem.json`)
  with the live marker and a fat-line fading trail; focus chords and radial
  reference rings from exported render hints.
- **The central body** — emissive at the focus; under the FE-082 bloom pass it
  glows softly (bloom is thresholded so only clearly emissive elements bloom).
- **Central-force flow** — the ambient particle flow prefers the exported
  symbolic `centralAttraction` descriptor (BE-110 flow hints: `mu`,
  `softening`, `exponent`), falling back to a hardcoded 1/r² only when the
  export carries no flow hint.
- **Conserved-quantity HUD** — exported series `H`, `ell`, kinetic/potential
  energy split (BE-109) with sparklines; the near-flat H/ℓ lines read as
  measured conservation at a glance.

## Rigor

The orbit, series, and reference geometry are backend-exported. The flow
field is a *visual* advection of the exported (or fallback) closed-form
field, labeled by no rigor claim; conserved series are `measured` samples of
symbolically declared invariants.

## Files

- `viewer/src/render/adapters/kepler.ts` — the lens (`keplerOrbit`).
- `viewer/src/render/Trail.ts`, `viewer/src/flow.ts` — trail + flow primitives.
- `viewer/src/render/post.ts`, `viewer/src/render/environment.ts` — bloom/IBL.
- `scripts/generate_kepler_problem.py` — the generator (render-hints/v1 via
  BE-107).

## MVP vs stretch

- **Shipped**: hero framing with idle auto-orbit (FE-086), long fading trail,
  bloom on the emissive focus body, data-driven flow, energy/ℓ HUD, timeline
  scrub + slow-mo.
- **Stretch**: an eased multi-preset camera tour for capture (the CameraRig
  presets exist; a scripted sequence does not yet).
