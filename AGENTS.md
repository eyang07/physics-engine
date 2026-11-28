# AGENTS.md - Repository Instructions

Codex and other coding agents may plan, edit, test, and document code directly
in this repository. There is no special planner/executor split between agents.
Follow the same engineering rules as any coding agent working here.

## Project Overview

`physics-engine` is a theory-first analytical mechanics and dynamical-systems
engine with a browser viewer.

- Python is the source of mathematical truth.
- TypeScript renders generated data and must not re-derive physics.
- Generated trajectories and manifests are deterministic and regenerable.
- Verification is in-engine with Z3 and cvc5 only (no proof assistants):
  `engine/verify.py` is the front door, `engine/package.py` writes
  `verification-result/v1`. A `closed` standing is a solver result on the
  stated queries, not a proof; see `docs/VISION.md`.

Important directories:

- `engine/mechanics/` - Lagrangian/Hamiltonian mechanics and symbolic structure.
- `engine/dynamics/` - first-order, controlled, discrete, cotangent, Kepler
  orbit, diagnostics, and safety-candidate tools.
- `engine/smt/`, `engine/sampled/`, `engine/properties/`, `engine/stability/`
  - the verification core; `engine/verify.py` (claims and `verify`),
  `engine/package.py` (compact package), `engine/figures.py` (figure data).
  `engine/` is general code only: no case-study or system names
  (`tests/test_engine_names.py`).
- `engine/numerics/` - integration and exact-rational intervals.
- `engine/export/` - trajectory, manifest and render-hint JSON contracts.
- `casestudies/` - one small declarative file per case study;
  `python -m casestudies`. May import `engine` and `systems`, never `labs`.
- `systems/` - pure symbolic definitions of core systems.
- `scripts/` - core registry (`example_specs.py`), combined registry
  (`registry.py`), generators.
- `tests/` - core backend and export regression tests.
- `labs/` - relativity, electrodynamics, fields, field theory, Fourier
  analysis, media/metric/ray optics, with `labs/systems/`, `labs/scripts/`
  and `labs/tests/`. `labs/legacy/` holds the verification-problem v3/v4 IR,
  its packaging and exporters (read only by the legacy dossier under the
  viewer's Labs). Labs may import
  `engine`; `engine/` must never import `labs` (`tests/test_import_direction.py`).
- `schemas/` - JSON Schema of `verification-result/v1` and its index
  (`engine/package_schema.py`, `make schemas`); checked in.
- `viewer/` - Vite/TypeScript viewer: `src/shell/` (navigation, routing,
  theme), `src/lab/` (the Lab, generic over any package; types generated into
  `src/lab/contract.gen.ts`), `src/figure/` (the 2-D plot kit), `src/main.ts`
  (the Gallery); lab-only and system-specific views in `viewer/src/labs/`.

## Working Principles

- Preserve the Python-to-TypeScript boundary: Python computes and exports;
  TypeScript renders.
- Prefer reusable backend abstractions over one-off generator logic.
- Keep manifest/export schema changes deliberate and documented.
- Never claim proof or certification from simulation or sampling.
- Distinguish symbolic identities, measured numerical evidence, externally
  required obligations, and certified/proved results.
- Match existing style; avoid unrelated refactors and mass formatting.
- Do not commit generated data under `data/generated/` or
  `viewer/public/data/*.json`.

## Common Commands

```sh
make test        # uv run pytest -q (tests/, labs/tests/, labs/legacy/tests/)
make test-core   # uv run pytest -q tests
make data        # make casestudies, then uv run python -m scripts.generate_all_examples
make casestudies # uv run python -m casestudies (+ viewer/public/data/casestudies)
make schemas     # JSON Schema of the package
make legacy-data # legacy verification files the current viewer reads
make viewer      # cd viewer && npm run build
make check       # test + viewer
cd viewer && npm run dev
cd viewer && npm run test:unit
cd viewer && npm run test:visual   # starts the dev server itself
```

The Python environment is the `uv` project in `pyproject.toml`/`uv.lock`
(Python 3.12).

Use focused checks for small changes. Run broad backend/viewer checks when the
change touches shared contracts, generated output, or release-critical behavior.

## Shared Task Queue

- Use `task-queue.md` as the shared implementation queue.
- Pick one frontend or backend task at a time, keep its acceptance checks
  visible while working, and remove the task from the queue when complete.
- If a queue drops below two items, add coherent next tasks that match the
  current repository state and preserve the same priority ordering.

## Editing Guidance

Python:

- Use `from __future__ import annotations`.
- Prefer modern typing (`tuple[...]`, `X | None`, `Mapping`, `Sequence`).
- Use frozen dataclasses for value objects and validate invariants in
  `__post_init__`.
- Use SymPy for symbolic math and NumPy/SciPy for numerics.
- Keep `systems/` definitions symbolic and thin.
- Keep reusable logic in `engine/`; keep `scripts/` as thin generation entry
  points.

TypeScript:

- Keep rendering logic in the viewer and physics logic out of it.
- Consume manifest/trajectory data directly.
- Reuse existing viewer primitives before adding parallel rendering paths.

Docs:

- Keep `README.md`, `docs/BACKEND.md`, `docs/FRONTEND.md`, and
  `docs/VISION.md` accurate when capabilities or direction change.
- Remove completed itinerary churn instead of preserving stale checklists.

## Verification Discipline

- Never fabricate test/build results.
- Do not skip, xfail, or loosen tests just to get green unless explicitly asked.
- If a mathematical invariant test fails, assume the code is wrong until proven
  otherwise.
- If a requested change requires a major abstraction or schema shift, make that
  decision explicit in docs and tests.
