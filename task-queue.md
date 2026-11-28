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
     Lab view showing state-space figure, trace player, per-query condition
     table (Z3 and cvc5 verdicts side by side) and envelope strip.
   - Scope: `viewer/src/` (shell, router, plot kit, typed contract), new
     `viewer/src/lab/`; remove the physics still computed in core TypeScript.
   - Acceptance: every case-study package renders its queries, verdicts and
     traces from exported data only; a contract test fails on schema drift;
     Playwright screenshot baselines exist.
   - Check: `make viewer`, `cd viewer && npm run test:visual`.

## Backend Queue

1. **BE-200: Phase 1 - SMT core (`engine/smt/`)**
   - Goal: Lower SymPy conditions to canonical SMT-LIB 2, run Z3 and cvc5
     deterministically, and compute claim standing (refuted / closed / closed
     by both / open) in Python; package v4 ships the query files.
   - Scope: `engine/smt/{lowering,query,solvers,bmc,induction,chc}.py`,
     `engine/verification/`, `docs/verification-ir.md`.
   - Acceptance: fail-closed lowering; byte-identical `.smt2` golden files;
     every `sat` model re-validated by exact substitution; the drone axis
     shown refuted as exported, then closed with an invariant.
   - Check: `make test`.
2. **BE-201: Phase 2 - sampled-data safety with between-samples checks**
   - Goal: Exact zero-order-hold maps, invariant inference that also proves
     safety between samples, counterexample traces, and a safe-`dt` envelope.
   - Scope: `engine/sampled/`, `engine/properties/sampled.py`,
     `engine/smt/{infer,envelope}.py`; repair the drone flagship.
   - Acceptance: planning measurements reproduce as regression tests
     (`dt = 1/8` between-samples violation, `dt = 3/4` four-step trace);
     every trace replays in the simulator.
   - Check: `make test`.
3. **BE-202: Phase 3 - continuous-time lane**
   - Goal: Lagrangian/Hamiltonian to first-order bridge, exact trig recast,
     Lyapunov candidates and synthesis, regions of attraction by bisection.
   - Scope: `engine/mechanics/`, `engine/stability/`, `engine/properties/`.
   - Acceptance: `B = x^2, x' = 1` refuted as a barrier; Lie derivative
     commutes with the recast; certified regions of attraction lie inside the
     measured ones.
   - Check: `make test`.
4. **BE-203: Phase 4 - case studies CLI**
   - Goal: `python -m casestudies [id]` for double-integrator geofence, drone,
     controlled spring, damped pendulum, reversed Van der Pol and Lorenz.
   - Scope: `casestudies/`; supersede `scripts/export_verification_problems.py`
     after parity.
   - Acceptance: Z3 and cvc5 agree on every case study; an injected
     disagreement reports `open`; verdicts identical across two runs.
   - Check: `make test`, `uv run python -m casestudies`.
