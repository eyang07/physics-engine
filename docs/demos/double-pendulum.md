# Demo: Double Pendulum

The iconic chaotic system. The gallery ships the double pendulum with
backend-generated parameter variants and its exported Hamiltonian series;
the presentation leans on the shared playback engine rather than a bespoke
scene.

## What it shows

- **Phase portrait** — the `doublePendulumPhase` lens (2D canvas,
  `viewer/src/phasePotentialCanvas.ts` via the generic `drawPhaseScene`
  dispatch) renders the exported configuration-phase projection.
- **Parameter family** — manifest `variants` (near-linear and unequal-link
  presets, `viewer/public/data/double_pendulum_*.json`) load in place from the
  inspector, so the transition from regular to chaotic motion is a
  side-by-side comparison of backend-generated data.
- **Slow-mo divergence** — the FE-087 timeline's 0.25× toggle
  (`viewer/src/playback/Timeline.ts`) slows playback to watch trajectories
  wander; scrubbing seeks the exported samples directly.
- **Energy HUD** — the exported `H` series in the invariant HUD: a flat
  sparkline for a chaotic system is the honest headline ("chaos conserves
  energy").

## Rigor

Everything drawn is the exported trajectory and series (`measured` samples of
the symbolically declared Hamiltonian). Chaos is *shown*, not claimed: no
Lyapunov exponent is asserted beyond what the backend exports (the
Hénon–Heiles and Lorenz systems export measured FTLE series; the double
pendulum currently does not).

## Files

- `viewer/src/main.ts` — phase-lens dispatch; `viewer/src/rendererRegistry.ts`
  registers `doublePendulumPhase` as a 2D lens.
- `viewer/src/playback/Timeline.ts`, `viewer/src/playback.ts` — scrub/slow-mo.
- `viewer/src/render/InvariantHUD.ts` — the H readout.

## MVP vs stretch

- **Shipped**: phase lens, variants, slow-mo scrub, energy HUD.
- **Stretch**: a dedicated 3D bob-and-arm motion lens with fading bob trails
  (`doublePendulumMotion` is currently a graceful fallback), and a two-nearby-
  initial-conditions overlay for *measured* sensitive dependence — the latter
  needs a backend export of the paired rollout.
