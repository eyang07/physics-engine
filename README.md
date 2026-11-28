# physics-engine

A theory-first analytical mechanics and dynamical-systems engine with a browser
viewer. Python is the source of mathematical truth; the TypeScript viewer renders
exported trajectories, symbolic structure, diagnostics, and visual lenses without
re-deriving physics.

## The front door

State a claim about a system, call `verify`, read the standing. Nothing in
`engine/` knows any particular system:

```python
import sympy as sp
from engine.dynamics import FirstOrderSystem
from engine.verify import GlobalStability, verify

x, y = sp.symbols("x y", real=True)
sink = FirstOrderSystem((x, y), (-x + y, -x - y))                  # a system
claim = GlobalStability("sink", sink, x**2 + y**2, {x: 0, y: 0})   # a claim
result = verify(claim)                                              # Z3 and cvc5
print(result.standing, result.vacuity)        # closed-by-both non-vacuous
for query in result.decided.queries:
    print(query.id, query.logic, query.meaning)
```

Claims (`engine/verify.py`): `BoundedSafety` and `Invariance` of a discrete
map; `SampledSafety` of a sampled loop, between samples included (invariant
given, or inferred, else a replayed counterexample trace), `Envelope` over one
rational parameter and `Composition` of decoupled groups;
`RegionOfAttraction` (strict or LaSalle form, level given or bisected),
`GlobalStability`, `Barrier` (strict or exponential form) and `Conserved` for
polynomial vector fields. A `Result` carries the statement, the reduction and
its side conditions, the standing (`refuted` / `closed` / `closed-by-both` /
`open`) and vacuity computed from the verdicts, every query and verdict, any
counterexample, and the evidence. `closed` means the named solver(s) returned
`unsat` on the stated queries; it is not a kernel-checked proof.

`engine/package.py` writes one `result.json` plus its `smt/*.smt2` files per
study (`verification-result/v1`, `docs/verification-result.md`); its reader
re-checks every file hash and recomputes every standing.

## Case studies

Every example is an equal, small, declarative file under `casestudies/`:

| Study | Claims (standing) |
|---|---|
| `double_integrator` | inferred invariant at `dt = 1/4` (closed by both); `dt` envelope, surveyed (1/8, 1/4, 3/8 safe; 1/2, 3/4 unsafe); an explicit set inductive at the samples of `dt = 1/8` (closed by both) but refuted between them |
| `drone` | vertical axis (closed by both); 3-D geofence by composition (closed by both); wind `\|w\| <= 1/2` on either axis and the obstacle keep-out (refuted, replayed traces) |
| `controlled_spring` | global asymptotic stability (closed by both) |
| `damped_pendulum` | from its Lagrangian: LaSalle region of attraction `V <= 511/256` (closed by both); the separatrix level `2` (refuted); undamped energy conserved |
| `van_der_pol` | region of attraction `V <= 589/256` (closed by both); `V <= 3` (refuted); synthesis opt-in (`--synthesis`) |
| `lorenz` | absorbing ellipsoid, smallest certified level `4281875/128` (closed by both) |

```sh
uv run python -m casestudies --list
uv run python -m casestudies drone --out /tmp/results   # default: data/generated/casestudies/
make casestudies   # all six, also copied to viewer/public/data/casestudies/ with index.json
```

To browse them in the **Lab** (the viewer's default view: claims, condition
tables, counterexample traces, state-space figures, the `dt` envelope):

```sh
make casestudies
cd viewer && npm install && npm run dev   # http://127.0.0.1:5173/
```

## Engine

- `engine/mechanics/` - Lagrangian/Hamiltonian mechanics, symmetries,
  constraints, coordinates, Poisson/symplectic utilities, and the bridge to
  first-order systems (with Rayleigh dissipation).
- `engine/dynamics/` - first-order, controlled, discrete, cotangent, Kepler
  orbit, diagnostics, and safety-candidate tools.
- `engine/smt/` - fail-closed SymPy to SMT-LIB 2 lowering, Z3 and cvc5 under
  deterministic resource limits, exact re-validation of every `sat` model,
  standing and vacuity, bounded search (at samples and between samples) with
  exact trace replay, induction, Spacer as an untrusted proposer, invariant
  inference, envelope probes, exact trig recast, package records.
- `engine/sampled/` - exact zero-order-hold maps and in-between flows,
  sampled loops, structural decoupling.
- `engine/properties/` - claim to conditions: sampled safety, Lyapunov,
  barrier, conserved quantity.
- `engine/stability/` - exact rational Lyapunov equation, energy candidates,
  level bisection (with a measured comparison), Lyapunov synthesis.
- `engine/verify.py`, `engine/package.py`, `engine/figures.py` - the front
  door, the compact package, figure data for the viewer.
- `engine/numerics/`, `engine/export/` - integration and exact intervals;
  trajectory, manifest and render-hint JSON for the gallery.

## Repository Layout

- `engine/` - general code only (a test fails if it names a case study or a
  system).
- `casestudies/` - the six case studies and the CLI; may import `engine` and
  `systems`, never `labs`.
- `systems/` - pure symbolic definitions of the core systems.
- `scripts/` - gallery registry (`example_specs.py`, `registry.py`),
  generators, and the `generate_all_examples` entry point.
- `tests/` - core backend tests, including import-direction and engine-names
  tests.
- `labs/` - kept, outside the core path; may import `engine`, never the
  reverse: relativity, electrodynamics, fields, field theory, Fourier
  analysis, media/metric/ray optics, Schwarzschild orbits, their systems,
  generators and tests, `labs/stardrift/`.
- `labs/legacy/` - the verification-problem v3/v4 IR, its package writer,
  stub adapters, reachability hand-off and exporters
  (`python -m labs.legacy.scripts.generate_verification_problems`, `make
  legacy-data`), read only by the legacy Verification dossier under the
  viewer's Labs.
- `schemas/` - JSON Schema of `verification-result/v1` and its index, written
  by `engine/package_schema.py` (`make schemas`); the viewer's types are
  generated from it.
- `viewer/` - Vite/TypeScript/React/Three.js/KaTeX: the Lab (verification
  results, the default view), the Gallery (the systems) and the Labs;
  lab-only code under `viewer/src/labs/`. See `docs/FRONTEND.md`.

## Examples

The gallery lists 31 systems.

Core: simple pendulum, geodesic on a sphere, electron in a magnetic field,
uniform gravitational field, ideal spring (stiffness variants), coupled
oscillators, Kepler problem, bead on a rotating hoop, double pendulum
(variants), point-mass drone, N-body gravity (figure-eight and Sun-plus-planets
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
make test       # uv run pytest -q   (tests/, labs/tests/, labs/legacy/tests/)
make test-core  # uv run pytest -q tests
make data       # case studies, then uv run python -m scripts.generate_all_examples
make casestudies  # uv run python -m casestudies --viewer viewer/public/data/casestudies
make schemas    # JSON Schema of the package (checked in)
make viewer     # cd viewer && npm run build
make check      # test, then viewer
```

Install viewer dependencies once with `cd viewer && npm install`; run it with
`cd viewer && npm run dev` (Lab at `#/lab`, Gallery at `#/gallery`, Labs at
`#/labs`). Generate only the Fourier lesson bundle before opening
`http://127.0.0.1:5173/#/labs/fourier`:

```sh
uv run python -m labs.scripts.generate_fourier_lab
```

Viewer tests (Playwright starts the dev server itself; the Lab tests need
`make casestudies` first):

```sh
cd viewer
npm run test:unit    # vitest (plot kit)
npm run test:visual  # Playwright, with screenshot baselines
```

For small changes, run the narrowest relevant test/build first. Use the full
backend and viewer baseline for broad changes or release-style checks.
CI (`.github/workflows/ci.yml`) runs the Python tests and the viewer build.

## Direction

Verification lives in the engine, centred on Z3 and cvc5: claims are limited
to what an SMT query can close or refute, with no proof assistants. The
framework is small and general; each case study is one test case of it. The
viewer's Lab renders every `verification-result/v1` package from the exported
data alone. Simulation is never presented as proof. See `docs/VISION.md` and `task-queue.md`.
