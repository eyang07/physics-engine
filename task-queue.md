# Task Queue

Shared implementation queue for coding agents. Pick one task (frontend or
backend), keep the Python-computes / TypeScript-renders boundary intact, and
remove the task from this file in the same change. Never queue generated data
under `data/generated/` or `viewer/public/data/*.json`.

## Task Format

```md
1. **TASK-ID: Short imperative title**
   - Goal: One sentence describing the outcome.
   - Scope: Main files or modules expected to change.
   - Acceptance: Concrete checks or visible behavior that prove it done.
   - Check: Commands to run (e.g. `pytest -q`, `cd viewer && npm run build`).
```

## Frontend Queue

1. **FE-101: Move the remaining hand-rolled 2-D plots onto the plot kit**
   - Goal: `phasePotentialCanvas.ts`, `labs/fourier/plot.ts` and the legacy
     dossier's `render/stateSpace.ts` draw through `viewer/src/figure/`.
   - Scope: those files and `viewer/src/figure/` (only additions the kit lacks).
   - Acceptance: no local scale/tick/DPR code left in them; their Playwright
     tests pass unchanged.
   - Check: `cd viewer && npm run build && npm run test:unit && npm run test:visual`.

2. **FE-102: Remove the last physics evaluated in Gallery TypeScript**
   - Goal: the pendulum H surface, the Hénon–Heiles force glyphs and the
     closed-form `symbolicFlowField` kinds draw exported grids instead.
   - Scope: the generators that would export the grids (backend), then
     `render/adapters/pendulumHamiltonian.ts`, `render/adapters/henonHeiles.ts`,
     `render/primitives.ts`; the debt list in `docs/FRONTEND.md`.
   - Acceptance: no closed-form dynamics in `viewer/src/render/`.
   - Check: `make data`, `cd viewer && npm run build && npm run test:visual`.

## Backend Queue

1. **BE-204: Retire the legacy verification path once the viewer has switched**
   - Goal: Nothing on a live path reads `labs/legacy/` output.
   - Scope: `scripts/generate_drone.py` (still imports the legacy drone export
     and problem builder), `labs/verification/` adapters, `labs/legacy/`.
   - Acceptance: `make data` and the viewer build do not import `labs.legacy`;
     `labs/legacy` keeps its own tests green.
   - Check: `make test`, `make data`, `make viewer`.

2. **BE-205: Tier-2 case studies on the front door**
   - Goal: Störmer-Verlet structure checks (symplecticity, discrete Noether
     charge as SMT identities), bead on a hoop and the free rigid body as
     case studies.
   - Scope: `casestudies/`, a claim type in `engine/verify.py` only if one is
     missing.
   - Acceptance: each study is one file of about 120 lines; standings are
     reproduced by `tests/test_casestudies.py`.
   - Check: `make test`, `make casestudies`.
