# EVENT HORIZON — cinematic black-hole exploration demo

A browser-based, cinematic exploration scene: a small probe drifting through a
star field around a black hole with a luminous accretion disk, companion stars
on precessing relativistic orbits, and a repeating light pulse bending past
the photon region. It lives alongside the analytical-mechanics workbench as a
second Vite page (`viewer/blackhole.html`).

The demo has two regimes:

- **SPIN (default)** — the exterior of a rapidly rotating Kerr black hole
  (`a = 0.9 M`, Boyer–Lindquist equatorial chart): a translucent ergosphere
  threaded with frame-dragged filaments, an accretion disk hugging the
  prograde ISCO at `r ≈ 2.32 M`, prograde/retrograde companion rosettes, and
  a prograde photon flyby that wraps more than a full turn around the hole.
- **Schwarzschild** — the original non-rotating regime (`?mode=schw`, or
  press `G` in-scene to swap; the page reloads with the other regime).

## Run it

```sh
# 1. Generate the data bundle (from the repository root)
python -m scripts.generate_blackhole_demo

# 2. Start the viewer
cd viewer
npm install        # first time only
npm run dev
```

Open <http://127.0.0.1:5173/blackhole.html>. If the bundle has not been
generated the demo still boots with analytic fallback constants (the Kerr
numbers are backend-computed literals) and simply omits the geodesic set
pieces.

## Controls

| Input | Action |
| --- | --- |
| `W` / `S`, `A` / `D`, `Q` / `E` | thrust in the camera frame |
| `Space` | retro-brake |
| `F` | resonance scan |
| `G` | regime: SPIN (Kerr) / Schwarzschild |
| drag / wheel | orbit camera / zoom |
| `C` | camera mode: probe chase / observatory |
| `P` | toggle predicted ballistic path |
| `T` | toggle the survey target marker |
| `R` | reset the probe |
| `H` | help overlay |

Crossing the horizon ends the telemetry ("SIGNAL LOST") and auto-resets.

## The science survey and the Resonance Scan

The one gameplay loop, kept quiet and diegetic: survey targets — in SPIN mode
the prograde light ring, the ergosphere, both ISCOs, the disk, the three Kerr
companions, and four named celestial bodies (twelve in all; nine in
Schwarzschild). Drift within range and hold position to scan, or press `F` to
fire a **Resonance Scan** that locks the nearest in-range phenomenon
instantly — essential near the hole, where a periapsis pass lasts a fraction
of a second. A successful lock "rings" spacetime: expanding ripple rings burst
from the target, a glowing glyph traces the exact backend reference radius for
a few seconds, the lensing pass shimmers, and a toast quotes real numbers from
the bundle (measured periapsis advances, the exact ISCO/photon-ring radii,
`Ω_H`). Pressing `F` with nothing in range answers with a quiet ripple ping.
Progress survives resets and captures. In SPIN mode the inner targets are
dives: the probe's toy potential has no stable orbits there, so you sweep in,
lock, and climb out (or don't).

## What is honest physics and what is approximation

Following the repository's rigor discipline, the scene separates its claims:

- **Backend geodesics (exact equations, measured rollouts).**
  `scripts/generate_blackhole_demo.py` integrates equatorial geodesics with
  the `systems/schwarzschild.py` and `systems/kerr.py` machinery (geometrized
  units, `M = 1`), both built on the same symbolic `MetricGeometry`
  Levi-Civita derivation — the Kerr system is the Boyer–Lindquist equatorial
  metric with its `g_tφ` frame-dragging coupling, and Schwarzschild is its
  `a = 0` special case. Exported per regime: bound orbits whose measured
  periapsis precession draws the companion rosettes (in SPIN mode the inner
  prograde rosette rides at `p = 5.4` — inside the Schwarzschild stability
  bound — advancing `≈ 4.0 rad/orbit`, and the retrograde star counter-
  rotates), a null flyby near the critical impact parameter, and
  symbolic-exact reference radii: horizon `r_+ = M + √(M² − a²)`, equatorial
  ergosphere `2M`, Bardeen–Press–Teukolsky ISCOs, photon orbit radii,
  critical impact parameters, `Ω_H`, and the ZAMO frame-dragging rate
  `ω(r) = −g_tφ/g_φφ` as a sampled table. Every rollout is horizon-guarded,
  and Kerr `(E, L)` for bound orbits is an fsolve root of the radial
  potential (labeled measured, not closed-form).
- **Client probe (labeled approximation).** The interactive probe cannot be a
  precomputed rollout, so it integrates the pseudo-Newtonian potential
  `Φ(r) = −M/(r − r_h)` (fixed-substep semi-implicit Euler) with `r_h` the
  active regime's horizon. In SPIN mode an azimuthal advection at the
  exported ZAMO rate, gated to the ergosphere neighborhood, makes hovering
  inside the static limit impossible. This is not general relativity — the
  toy potential's own marginal orbit sits at `3 r_h`, while the exact Kerr
  ISCOs are the exported radii — and the bundle records it under
  `probeModel` with `rigor: "approximation"`. The HUD readouts stay honest:
  `√(1 − 2M/r)` is the static-observer factor (0 at the static limit) and
  the `drag ω` figure is the exact ZAMO rate at the probe radius.
- **Pure cinematography (no physics claim).** The accretion-disk shader
  (Keplerian differential rotation, temperature ramp, Doppler-beaming
  asymmetry, frame-drag spiral twist), the fresnel photon-ring shell with its
  spin-asymmetric limb, the ergosphere membrane's flow filaments, the
  resonance ripples/glyphs, and the screen-space lensing pass (point-mass
  deflection sized by the critical impact parameter, an azimuthal swirl near
  the silhouette, and a near-field relaxation of the shadow so the interior
  set pieces stay visible up close) are lensing-inspired visual effects, not
  ray-traced GR. Likewise the mid-field set dressing: the asteroid belt,
  shooting stars, the comet, and the named celestial bodies are landmarks for
  exploration, not simulated systems.

## Code layout

```
scripts/generate_blackhole_demo.py   data bundle generator (both regimes)
systems/kerr.py                      equatorial Kerr system + reference radii
tests/test_blackhole_demo_export.py  Schwarzschild bundle regression tests
tests/test_kerr_demo_export.py       Kerr system + bundle regression tests
viewer/blackhole.html                page shell + HUD DOM
viewer/src/blackhole/
  main.ts                            bootstrap, regime plumbing, frame loop
  data.ts                            bundle contract + fallback (incl. kerr)
  sim.ts                             pseudo-potential probe + gated ZAMO drag
  cameraRig.ts                       intro sweep / chase / observatory camera
  input.ts, hud.ts                   controls and telemetry overlay
  survey.ts                          science survey + resonance-scan locking
  resonance.ts                       ripple rings, orbit glyphs, shimmer
  scene/                             sky, black hole, ergosphere, disk,
                                     companions, probe, celestials, belt,
                                     meteors/comet
  post/                              lensing (swirl + shimmer) + grade passes
viewer/tests/blackhole.spec.ts       Playwright smoke tests (both regimes)
```

The demo deliberately does not touch the workbench viewer (`src/main.ts` and
`src/render/*`); it is a parallel page with its own renderer so the cinematic
post chain (lensing → bloom → grade) cannot regress the scientific views.

## QA

```sh
pytest -q tests/test_blackhole_demo_export.py tests/test_kerr_demo_export.py
cd viewer && npm run build
cd viewer && npx playwright test tests/blackhole.spec.ts   # needs `npm run dev` running
```
