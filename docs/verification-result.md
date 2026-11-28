# `verification-result/v1`

One package per case study: `result.json` plus the SMT-LIB 2 files it names
under `smt/`. Written by `engine/package.py` (`write_study`), read and
re-checked by `read_study`. Output is deterministic: sorted keys, exact
rationals as strings (`"589/256"`), solver resource counts instead of
wall-clock times. Generated under `data/generated/casestudies/<id>/`, never
committed.

## `result.json`

```text
{
  "schema": "verification-result/v1",
  "study":  { "id", "title", "summary" },
  "system": { "kind", "description", "state": [name...],
              "dynamics": [{ "lhs", "text", "latex" }...],   # x' = f, x+ = F, u = law(x)
              "parameters": { name: "p/q" } },               # bound parameters
  "claims": [ claim... ]
}
```

A **claim** (one `engine.verify.Result`):

| key | meaning |
|---|---|
| `id`, `kind` | claim id (query prefix) and claim type, e.g. `sampled-safety`, `region-of-attraction`, `barrier-strict`, `envelope` |
| `statement`, `reduction`, `sideConditions` | what is claimed, the lemma that reduces it to the queries, and the side conditions it rests on |
| `standing` | a claim: `refuted` / `closed` / `closed-by-both` / `open`; a survey (a claim with `parts`): `surveyed` / `open`; recomputed on read |
| `vacuity` | `non-vacuous` / `vacuous` / `unchecked`, recomputed on read; only a non-vacuous claim can be closed |
| `disagreement` | a solver returned `unsat` and another `sat` on one query (the claim is then `open`) |
| `conditions` | `[{ query, standing, detail }]` per condition query, in order |
| `queries` | `[{ id, role, logic, sha256, path, meaning, unsatMeans }]`; `role` is `condition` (`unsat` means it holds) or `witness` (a validated `sat` model shows the hypotheses are non-empty) |
| `verdicts` | `[{ queryId, solver, version, result, model, modelValidated, resourceUsage, reason }]`, one per query and solver |
| `counterexample` | `null`, or `{ kind, ... }`: `model` (the validated model of a refuted condition), `sample-time-trace` / `between-samples-trace` (exact states, held inputs, disturbances, exit `tau` and exit state; replayed exactly before export), `between-samples-point` (states of the invariant whose exact flow exits) |
| `evidence` | claim-specific: `invariant` (`source` srepr and `display`), `inference` (template, every iteration and its example), `proposer`, `level` and `search` (bisection probes), `parameter` / `outcomes` / `bisection` (envelope), `decoupling` and per-group `invariants` (composition) |
| `parts` | sub-claims, each a full claim record (the probes of an envelope) |
| `figure` | `null` or a figure block (below) |

**Standing of a claim with conditions** is `engine.smt.standing.claim_standing`
over its condition and witness verdicts. **A claim with parts** (an envelope)
is a survey, not a claim: it has no queries of its own and asserts nothing
beyond its parts. Each part keeps its own claim standing (a value decided
safe is `closed`/`closed-by-both`; a value decided unsafe is `refuted` by a
replayed trace). The survey's standing is `surveyed` when every part is
decided and `open` otherwise (or when any part is not non-vacuous); it is
never `closed` or `refuted` (`engine.smt.standing.compound_standing`).
Bisection assumes one safe/unsafe boundary; that assumption is stated in
`evidence.bisection.assumption` and is not proved.

The reader rejects the package if any `.smt2` file is missing, extra, or does
not match its `sha256`; if a query id repeats; or if any recorded condition
standing, standing, vacuity or disagreement differs from the one recomputed
from the stored verdicts.

## `smt/<query id>.smt2`

The exact text each solver ran (`:` in ids becomes `--`). Re-run with
`z3 smt/<file>` or `cvc5 smt/<file>`.

## Figure block (illustration only, not evidence)

Floats rounded to six significant digits; grids and integrations are
numerical; nothing here enters a standing.

```text
{
  "note": "illustration only: ...",
  "axes": [{ "name", "range": [lo, hi] }, { ... }],   # the 2-D slice
  "embedding": { state name: expression in the axes }, # e.g. sin_theta: sin(theta), v1: 0
  "resolution": n,                                      # n x n grid, rows along the second axis
  "fields": { name: n x n grid },                       # e.g. V, Vdot, B, safe / invariant membership (1/0)
  "vectorField": [n x n, n x n],                        # optional: the two axis components
  "curves": [{ "label", "kind": "level-set" | "polygon", "polylines": [[[x, y]...]...] }],
  "trajectories": [{ "label": "measured" | "simulated", "points" | "arcs", ... }],
  "traces": [{ "label": "counterexample", "samples": [[p/q...]...],   # exact sample states
               "sampleAxes": [[x, y]...], "arcs": [[[x, y]...]...],    # exact flow, densely sampled
               "exitTau": "p/q" | null }]
}
```

`measured` trajectories are RK4 integrations; `simulated` runs are exact
sampled-loop runs drawn as flow arcs. A counterexample's `samples` are the
exact rational states of the trace; its `arcs` evaluate the exact flow between
them (the last one up to the exit time).
