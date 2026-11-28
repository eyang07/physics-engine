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

1. **FE-100: Phase 5 - one shell and the Lab view for SMT results**
   - Goal: One React/canvas shell with deep links and one design system, and a
     Lab view that reads `verification-result/v1` packages
     (`docs/verification-result.md`): state-space figure from the exported
     figure blocks, trace player, per-query condition table (Z3 and cvc5
     verdicts side by side, `.smt2` download) and envelope strip.
   - Scope: `viewer/src/` (shell, router, plot kit, typed contract), new
     `viewer/src/lab/`; remove the physics still computed in core TypeScript;
     drone-only views become generic or move to `viewer/src/labs/`.
   - Acceptance: every case-study package from `make casestudies` renders its
     claims, queries, verdicts, traces and figures from exported data only; a
     contract test fails on schema drift; Playwright screenshot baselines exist.
   - Check: `make casestudies`, `make viewer`, `cd viewer && npm run test:visual`.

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
