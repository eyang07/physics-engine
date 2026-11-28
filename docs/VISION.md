# Project Vision

## 1. Thesis

`physics-engine` is a theory-first mechanics engine that is becoming an
**SMT-centred verification prototype for mechanical systems**. Analytical
structure — Lagrangians, Hamiltonians, constraints, controllers, sample
periods, safe sets — is the source of truth. From it the engine derives
dynamics, simulates and visualizes them, and states safety and stability
claims as small, reproducible SMT queries that Z3 and cvc5 decide inside the
engine.

The pipeline in one line:

```text
Hamiltonian (+ dissipation, controller, sample period)
-> symbolic dynamics
-> transition system or polynomial vector field
-> verification conditions as SMT-LIB files
-> Z3 and cvc5
-> verdict, model or trace
-> package and viewer
```

Numerical integration remains a derived tool for exploration and rendering.

## 2. Direction Change

Earlier versions of this document shelved in-engine checking: the engine was
to *generate* proof obligations and leave discharge to external tools, and an
in-engine decrease-condition checker was postponed indefinitely. **That
decision is reversed.** In-engine discharge is now the point of the project,
with these limits:

- Verification is centred on **Z3 and cvc5**. No proof assistants, no SOS
  pipelines, no external-prover adapters.
- Only claim types that an SMT query can **close** (`unsat` of the negated
  condition) or **refute** (a model, re-validated by exact substitution and
  replayed in the simulator) are supported. Everything is deterministic,
  compact and fast: canonical SMT-LIB text, pinned solver versions, resource
  limits rather than wall-clock timeouts.
- Side content (relativity, electrodynamics, fields, field theory, Fourier
  analysis, optics/metric geometry, the black-hole demo) is kept but lives in
  `labs/`, out of the core path.

The SMT core (`engine/smt/`, package v4) and the sampled-data lane have
landed. The drone flagship is decided at **all times**, samples and
between samples: exact zero-order-hold flows (`engine/sampled/`), an
example-guided inference loop that feeds between-samples counterexamples
back into the template, a safe-`dt` envelope, the 3-D geofence by
composition, and replayable traces where safety fails (under the exported
wind model and for the obstacle keep-out). Obligations keep their
`rigor="external-required"` label; claim standings sit beside them.

## 3. Claim Types

Each claim reduces, by a fixed textbook lemma documented once, to
quantifier-free queries whose `unsat` means "holds".

| Lane | Claim | Logic |
|---|---|---|
| Sampled | bounded safety for N steps | QF_LRA / QF_NRA |
| Sampled | inductive invariant (1- and k-induction) | QF_LRA / QF_NRA |
| Sampled | invariant inference for piecewise-affine maps (Horn clauses, Spacer) | LRA |
| Sampled | safety **between** samples for a held input | QF_NRA |
| Sampled | robustness to a bounded disturbance; safe-parameter envelope | same |
| Continuous | Lyapunov positivity and decrease on a compact set | QF_NRA |
| Continuous | region of attraction `{V <= c}` (strict or LaSalle form); global stability (quadratic `V`) | QF_NRA |
| Continuous | barrier (strict boundary or exponential form); conserved quantity | QF_NRA |
| Continuous | Lyapunov synthesis: linear learner, both-solver verifier | QF_LRA + QF_NRA |

Not supported, by design: quantifier alternation over nonlinear terms,
unbounded liveness, general transcendental flows in the sampled lane, and
anything requiring a proof assistant. Trigonometric dynamics are recast
exactly to polynomials (`s`, `c`, `s^2 + c^2 = 1`); cvc5's native `sin`/`cos`
is only an independent second encoding where it decides the query.

## 4. Honesty Rule and Standing

The engine must never present a numerical simulation as a proof. Every claim
carries its standing, and these are never conflated:

1. **Measured.** Observed in numerical runs (residuals, sampled checks,
   rollouts). Evidence only.
2. **Certified numeric.** Exact-rational interval enclosures over recorded
   assumption boxes (the existing narrow lane; no new work goes into it).
3. **Closed.** Every verification condition of the claim returned `unsat` from
   a solver, under the stated encoding and side conditions; "closed by both"
   when Z3 and cvc5 agree.
4. **Refuted.** A solver model that re-validates exactly and replays as a real
   violation.

`unknown`, a resource-limit stop, or solver disagreement leaves a claim
**open**, and disagreement is surfaced loudly. A claim's standing is the
weakest of its conditions. A finite-time Lyapunov *exponent* (chaos
diagnostic) is not a Lyapunov *function* (stability certificate); the code and
docs keep them distinct.

## 5. Architecture

Python computes; TypeScript renders. The boundary is the manifest, trajectory
and verification-package JSON contracts.

- Core (`engine/`, `systems/`, `scripts/`, `tests/`): mechanics, dynamics,
  numerics, export contracts and the verification-problem IR, with the
  mechanical, controlled and drone systems.
- Labs (`labs/`): relativity, electrodynamics, fields, field theory, Fourier
  analysis, media/metric/ray-bundle optics, Schwarzschild orbits, and their
  systems, generators and tests. Labs may import `engine`; nothing under
  `engine/` imports `labs` (enforced by `tests/test_import_direction.py`).
- Viewer (`viewer/src/`, lab-only views under `viewer/src/labs/`).

Core packages: `engine/smt/` (lowering, solvers, queries, BMC and
between-samples BMC, induction, Horn clauses, inference, envelope),
`engine/properties/` (claim to conditions: sampled, Lyapunov, barrier,
conserved), `engine/sampled/` (exact ZOH, sampled loops, decoupling),
`engine/stability/` (exact Lyapunov equation, energy candidates, level
bisection, synthesis). Planned: `casestudies/`.

## 6. Roadmap

Execution is tracked in `task-queue.md`, one phase at a time:

1. **SMT core** (done) — SymPy to SMT-LIB lowering, Z3/cvc5 runners,
   verdicts and standing in Python, package v4 carrying the query files; the
   drone axis shown refuted as exported, then closed with an invariant.
2. **Sampled-data safety** (done) — exact zero-order-hold maps, invariant
   inference with between-samples safety, counterexample traces, a safe-`dt`
   envelope; the drone flagship repaired (see `docs/BACKEND.md`).
3. **Continuous-time lane** (done) — Lagrangian/Hamiltonian to first-order
   bridge, exact trig recast, Lyapunov candidates and synthesis, regions of
   attraction by bisection, LaSalle and barrier forms, conserved quantities.
4. **Case studies** — one CLI (`python -m casestudies`) for double-integrator
   geofence, drone, controlled spring, damped pendulum, reversed Van der Pol
   and Lorenz.
5. **Frontend** — one shell and design system, typed contract, and the Lab
   view: state-space figure, trace player, condition table, envelope strip.

## 7. Non-Goals

- Generic physics, robotics or CPS tooling for arbitrary systems.
- Non-physical verification (protocols, distributed systems, databases).
- Proof assistants or competing with mature verification tools.
- Browser-side physics or arbitrary user-supplied executable systems.
- More visual demos that add no new mathematical structure.

## Definition of Success

A user starts from a mechanical system's Hamiltonian, a controller and a sample
period, and gets back — deterministically and in seconds — either a closed
safety or stability claim with the exact SMT queries that closed it, or a
concrete counterexample trace they can replay in the viewer, with every claim
labelled by its standing.
