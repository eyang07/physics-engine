# EVENT HORIZON — cinematic black-hole exploration demo

A browser-based, cinematic exploration scene: a small probe drifting through a
star field around a Schwarzschild black hole with a luminous accretion disk,
companion stars on precessing relativistic orbits, and a repeating light pulse
bending past the photon sphere. It lives alongside the analytical-mechanics
workbench as a second Vite page (`viewer/blackhole.html`).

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
generated the demo still boots with analytic fallback constants and simply
omits the geodesic set pieces.

## Controls

| Input | Action |
| --- | --- |
| `W` / `S`, `A` / `D`, `Q` / `E` | thrust in the camera frame |
| `Space` | retro-brake |
| drag / wheel | orbit camera / zoom |
| `C` | camera mode: probe chase / observatory |
| `P` | toggle predicted ballistic path |
| `T` | toggle the survey target marker |
| `R` | reset the probe |
| `H` | help overlay |

Crossing the horizon ends the telemetry ("SIGNAL LOST") and auto-resets.

## The science survey

The one gameplay loop, kept quiet and diegetic: nine survey targets — the
photon-sphere graze, the accretion-disk/ISCO band, the three geodesic
companions, and four named celestial bodies. Drift within range and hold
position for about a second to scan. A corner chip tracks `SURVEY n/9`, a
faint marker points at the nearest unscanned target, and each scan raises a
one-line toast. Toasts for relativistic targets quote real numbers from the
backend bundle (measured periapsis advance per rosette, the exact reference
radii); decorative bodies get flavor text that claims nothing. Progress
survives resets and captures.

## What is honest physics and what is approximation

Following the repository's rigor discipline, the scene separates its claims:

- **Backend geodesics (exact equations, measured rollouts).**
  `scripts/generate_blackhole_demo.py` integrates equatorial Schwarzschild
  geodesics with the existing `systems/schwarzschild.py` machinery
  (geometrized units, `M = 1`, `r_s = 2`): three timelike bound orbits in
  Darwin's `p, e` parameterization whose measured periapsis precession draws
  the companion-star rosettes, and one null geodesic near the critical impact
  parameter (`b_c = 3√3 M`) rendered as the repeating photon pulse, with its
  quadrature bending angle. Every rollout is horizon-guarded. The exported
  reference radii (horizon, photon sphere at `1.5 r_s`, ISCO at `3 r_s`) are
  symbolic-exact.
- **Client probe (labeled approximation).** The interactive probe cannot be a
  precomputed rollout, so it integrates the pseudo-Newtonian Paczyński–Wiita
  potential `Φ(r) = −M/(r − r_s)` (fixed-substep semi-implicit Euler). This
  reproduces the diverging pull at the horizon and the ISCO at `3 r_s`, but it
  is not general relativity; the bundle records this under `probeModel` with
  `rigor: "approximation"`. The HUD's time-dilation readout is the
  Schwarzschild static factor `√(1 − r_s/r)` evaluated at the probe radius.
- **Pure cinematography (no physics claim).** The accretion-disk shader
  (Keplerian differential rotation, temperature ramp, Doppler-beaming
  asymmetry), the fresnel photon-ring shell, and the screen-space lensing
  pass (point-mass deflection `β = θ − θ_E²/θ` around the hole's projected
  position, shadow sized by `b_c`) are lensing-inspired visual effects, not
  ray-traced GR. Likewise the mid-field set dressing: the asteroid belt,
  shooting stars, the comet (Kepler-kinematics ellipse with equal-area
  pacing), and the named celestial bodies (blue giant, red dwarf, rogue ice
  wanderer, beam-sweeping pulsar) are landmarks for exploration, not
  simulated systems.

## Code layout

```
scripts/generate_blackhole_demo.py   data bundle generator (geodesics + radii)
tests/test_blackhole_demo_export.py  bundle regression tests
viewer/blackhole.html                page shell + HUD DOM
viewer/src/blackhole/
  main.ts                            bootstrap, frame loop, post chain
  data.ts                            bundle contract + fallback
  sim.ts                             Paczyński–Wiita probe integrator
  cameraRig.ts                       intro sweep / chase / observatory camera
  input.ts, hud.ts                   controls and telemetry overlay
  survey.ts                          science-survey gameplay (targets, marker, toasts)
  scene/                             sky, black hole, disk, companions, probe,
                                     celestials, asteroid belt, meteors/comet
  post/                              lensing + film-grade shader passes
viewer/tests/blackhole.spec.ts       Playwright smoke test
```

The demo deliberately does not touch the workbench viewer (`src/main.ts` and
`src/render/*`); it is a parallel page with its own renderer so the cinematic
post chain (lensing → bloom → grade) cannot regress the scientific views.

## QA

```sh
pytest -q tests/test_blackhole_demo_export.py
cd viewer && npm run build
cd viewer && npx playwright test tests/blackhole.spec.ts   # needs `npm run dev` running
```
