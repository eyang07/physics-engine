# physics-engine

A theory-first analytical mechanics and dynamical-systems engine with a browser
viewer. Python is the source of mathematical truth; the TypeScript viewer renders
exported trajectories, symbolic structure, diagnostics, and visual lenses without
re-deriving physics.

## Current Status

The project is a working v0.1 mechanics workbench with a growing v0.2 layer for
diagnostics, controlled dynamics, safety metadata, and verification artifacts.

- Python backend:
  - Lagrangian and Hamiltonian mechanics.
  - General first-order dynamical systems.
  - Controlled first-order systems with admissible boxes and deterministic
    rollouts, plus their discrete-time analogue
    `x_{k+1} = F(k, x_k, u_k, d_k)` with Euler discretization of autonomous
    continuous systems.
  - Cotangent Hamiltonian flow; ray bundles, parameterized media, and metric
    geometry helpers (in `labs/dynamics/`).
  - Diagnostics for invariants, Poincare sections, and finite-time Lyapunov
    exponents; ray travel time, caustic proximity, and wavefront envelopes in
    labs.
  - Safety/certificate candidate metadata: safe and unsafe sublevel sets,
    candidate Lyapunov/barrier functions, continuous and discrete proof
    obligations, and measured sampling checks, plus event-based unsafe-set
    entry detection with integrator-located (not grid-snapped) entry times.
  - Candidate generation: quadratic Lyapunov candidates from a Hurwitz
    linearization, sublevel barrier candidates, and measured level
    suggestions — proposals only, never certification.
  - SMT core (`engine/smt/`): fail-closed SymPy to SMT-LIB 2 lowering, Z3 and
    cvc5 runners under deterministic resource limits, exact re-validation of
    every `sat` model, bounded model checking with exact trace replay, 1- and
    k-induction, and Z3 Spacer as an untrusted invariant proposer. Claim
    standing (`refuted` / `closed` / `closed-by-both` / `open`) is computed in
    Python from the verdicts; a claim is closed only with a validated
    non-vacuity witness.
  - Sampled-data safety (`engine/sampled/`, `engine/properties/sampled.py`,
    `engine/smt/{bmc_between,infer,envelope}.py`): exact zero-order-hold sample
    maps and in-between flows for plants with polynomial flow, continuous-time
    safety conditions (between samples included, disturbance quantified),
    between-samples counterexample search, example-guided invariant inference
    and a safe-parameter envelope. The drone flagship is decided with them.
  - Continuous-time lane (`engine/properties/{lyapunov,barrier,conserved}.py`,
    `engine/stability/`, `engine/smt/recast.py`): Lagrangian/Hamiltonian to
    first-order bridge with Rayleigh dissipation, exact trig-to-polynomial
    recast, exact rational Lyapunov equation, regions of attraction by
    level bisection (compared against a measured simulation estimate),
    LaSalle and barrier forms, conserved quantities, and counterexample-guided
    Lyapunov synthesis. Worked: controlled spring, damped pendulum, reversed
    Van der Pol, Lorenz (`scripts/continuous_smt.py`).
  - Backend-agnostic verification-problem IR v4 encoding continuous and
    discrete dynamics, control/disturbance channels, explicit assumptions,
    candidate certificates, and obligations for external inspection/discharge,
    plus a stub inspection adapter that writes canonical problem JSON and a
    human-readable report. Viewer-facing verification exports are
    self-contained: each problem carries measured `regionGeometry` scalar-field
    grids and boundary polylines for safe/unsafe/initial/domain sets, a
    controlled trajectory, time-aligned candidate-certificate series, and
    sampled `proofStatuses`. All of it is measured evidence: the engine does
    not certify or prove safety.
- Viewer:
  - Three-domain Vite/TypeScript workbench — Systems, Verification, and the
    Fourier Learning Lab — with playback controls, structure panels, invariant
    lanes, diagnostics, 2D canvas lenses, and Three.js scenes.
  - A Fourier Learning Lab at `#fourier`, driven by a deterministic Python
    export bundle. Four animations connect coefficients and series, convolution
    and good kernels, transforms and decrease, and mean-square projection in
    Hilbert space.
  - A read-only verification inspector for the exported IR, with a measured
    proof-status surface, and Systems↔Verification cross-link navigation.
  - Safety surfaces for the linked pendulum pair: a phase-plane safe/unsafe-set
    overlay and candidate-certificate diagnostics lanes, all honestly labeled by
    rigor and never recomputing physics in TypeScript.
  - A full-stage Poincaré-section lens, a wavefront/ray-bundle lens, and
    fit-to-system camera reset for renderer-hint-backed scenes.

## Repository Layout

Core (the verification path):

- `engine/mechanics/` - Lagrangian/Hamiltonian mechanics, symmetries,
  constraints, coordinates, Poisson/symplectic utilities.
- `engine/dynamics/` - first-order, controlled, discrete, cotangent, Kepler
  orbit, diagnostics, and safety-candidate tools.
- `engine/verification/` - versioned verification-problem IR and adapters.
- `engine/numerics/` - fixed-step RK4, adaptive, symplectic, event-located
  integration, and exact-rational intervals.
- `engine/export/` - trajectory, manifest, render-hint and verification
  package JSON contracts.
- `systems/` - pure symbolic definitions of the core systems.
- `scripts/` - core registry (`example_specs.py`), combined gallery registry
  (`registry.py`), generators, and the `generate_all_examples` entry point.
- `tests/` - core backend tests, including the import-direction test.

Labs (kept, outside the core path; may import `engine`, never the reverse):

- `labs/relativity/`, `labs/electrodynamics/`, `labs/fields/`,
  `labs/fieldtheory/`, `labs/analysis/` (Fourier), `labs/dynamics/` (media,
  metric geometry, ray bundles, Schwarzschild orbits), `labs/export/`,
  `labs/verification/` (relativity/EM obligation adapters).
- `labs/systems/`, `labs/scripts/`, `labs/tests/` - lab systems, generators
  (including the black-hole demo and Fourier Lab) and tests.
- `labs/stardrift/` - standalone `stardrift.html` page.

Viewer: `viewer/` (Vite/TypeScript/Three.js/KaTeX); lab-only views live under
`viewer/src/labs/`.

## Examples

The gallery lists 31 systems.

Core: simple pendulum, geodesic on a sphere, electron in a magnetic field,
uniform gravitational field, ideal spring (stiffness variants), coupled
oscillators, Kepler problem, bead on a rotating hoop, double pendulum
(variants), geofenced drone, N-body gravity (figure-eight and Sun-plus-planets
variants), free asymmetric top, heavy symmetric top, Lorenz attractor (rho
variants), Hénon-Heiles, vibrating string, membrane modes, dispersive wave
packet, relativistic particle in a potential.

Labs: geodesic on a surface of revolution, Schwarzschild geodesic, Ellis
wormhole geodesic, electromagnetic field, scalar field density, variable-speed
wavefront, relativistic free particle, relativistic cyclotron, crossed E x B
drift, relativistic charged particle, twin paradox, uniform proper
acceleration.

Backend-only: controlled pendulum and controlled spring verification cases and
the 12 exported verification problems.

### EVENT HORIZON demo

A standalone cinematic black-hole exploration page built on the Schwarzschild
and Kerr geodesic machinery: pilot a probe near the horizon among companion
stars on precessing relativistic orbits. The default SPIN regime is a rapidly
rotating Kerr hole (`a = 0.9 M`) with an ergosphere, frame dragging, and
prograde/retrograde ISCO asymmetry; a Resonance Scan (`F`) locks nearby
phenomena and quotes backend-exact numbers. Generate the data bundle and open
`http://127.0.0.1:5173/blackhole.html`:

```sh
uv run python -m labs.scripts.generate_blackhole_demo
cd viewer && npm run dev
```

See `docs/BLACKHOLE_DEMO.md` for controls and the honest-physics boundary.

## Development

The Python environment is a `uv` project (Python 3.12, locked in `uv.lock`;
runtime deps include `z3-solver` and `cvc5`). The `Makefile` is the command
surface:

```sh
make test       # uv run pytest -q   (tests/ and labs/tests/, 1139 tests)
make test-core  # uv run pytest -q tests
make data       # uv run python -m scripts.generate_all_examples
make viewer     # cd viewer && npm run build
make check      # test, then viewer
```

Install viewer dependencies once with `cd viewer && npm install`; run it with
`cd viewer && npm run dev`. Generate only the Fourier lesson bundle before
opening `http://127.0.0.1:5173/#fourier`:

```sh
uv run python -m labs.scripts.generate_fourier_lab
```

Visual tests expect the Vite dev server at `http://127.0.0.1:5173/`:

```sh
cd viewer
npm run test:visual
```

For small changes, run the narrowest relevant test/build first. Use the full
backend and viewer baseline for broad changes or release-style checks.
CI (`.github/workflows/ci.yml`) runs the Python tests and the viewer build.

## Direction

Verification is moving into the engine, centred on Z3 and cvc5: claims are
limited to what an SMT query can close or refute, with no proof assistants.
The drone horizontal axis is the first problem decided in-engine: its exported
lemmas close alone but are refuted as a composed argument, a re-checked
invariant closes sample-time safety at `dt = 1/4`, and `dt = 3/4` has a
replayed counterexample trace. A `closed` standing means the named solver(s)
returned `unsat` on the shipped queries; it is not a kernel-checked proof.
Obligations keep their `external-required` label, and simulation is never
presented as proof. See `docs/VISION.md` and `task-queue.md`.
