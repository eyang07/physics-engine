"""SMT claims for the nominal horizontal drone axis (default ``DroneParams``).

What the queries show, at sample times only (between-samples safety is a
later phase and is not claimed here):

1. ``exported-lemmas``: each exported obligation holds under its own stated
   region and assumptions.
2. ``speed-assumption-inductive``: the geofence step's speed assumption
   ``|v| <= 1/8`` is *not* preserved by the closed loop (validated model).
3. ``geofence-step-under-velocity-bound``: the geofence step fails on
   ``{q in [-1, 1], |v| <= 1/4}``, the set the velocity lemma does preserve
   (validated model). With 2 and 3 the exported lemmas do not compose.
4. ``sample-safety-dt-1-4``: an invariant proposed by Spacer and re-checked
   by both solvers closes sample-time safety from the inner start set.
5. ``sample-safety-dt-3-4``: at ``dt = 3/4`` BMC finds a counterexample trace
   that replays through the exact update as a real exit from ``[-1, 1]``.
"""

from __future__ import annotations

from functools import lru_cache

import sympy as sp

from engine.smt import bmc, decide, propose_and_check
from engine.smt.query import WITNESS_SUFFIX, build_condition
from engine.smt.transition import Disturbance, check_map, substitute, successor
from labs.legacy.verification import VerificationProblem
from labs.legacy.verification.smt_obligations import (
    ClaimRecords,
    claim_records,
    obligation_condition,
    with_smt_claims,
)
from systems.drone_point_mass import DroneParams, horizontal_axis_closed_loop

_R = sp.Rational
UNSAFE_TIMESTEP = 0.75
BMC_MAX_STEPS = 8


def _sets(q: sp.Symbol, v: sp.Symbol) -> tuple[sp.Basic, sp.Basic]:
    geofence = sp.And(-1 <= q, q <= 1)
    inner_start = sp.And(_R(-3, 4) <= q, q <= _R(3, 4), sp.Abs(v) <= _R(1, 4))
    return geofence, inner_start


def assumption_closure_query(
    system,
    *,
    assumption: sp.Basic,
    domain=(),
    disturbances: tuple[Disturbance, ...] = (),
    query_id: str,
    meaning: str | None = None,
):
    """Whether a domain assumption is preserved by one step on ``domain``: if
    ``A`` is assumed in an invariance step, ``A`` must itself be preserved by
    the dynamics, or the lemmas do not compose. (Moved here from
    ``engine/smt/induction.py`` in Phase 4; only these legacy claims use it.)"""

    check_map(system, disturbances)
    return build_condition(
        query_id,
        hypotheses=[assumption, *domain, *(d.constraint() for d in disturbances)],
        claim=substitute(assumption, successor(system)),
        meaning=meaning or "the domain assumption is preserved by one step of the map",
    )


@lru_cache(maxsize=1)
def drone_axis_claims() -> tuple[ClaimRecords, ...]:
    """Decide every drone-axis claim on Z3 and cvc5 (cached per process)."""

    from labs.legacy.scripts.export_verification_problems import drone_geofence_problem

    params = DroneParams()
    problem = drone_geofence_problem(params)
    system = horizontal_axis_closed_loop(params)
    q, v = system.state
    geofence, inner_start = _sets(q, v)
    barrier = sp.Max(-1 - q, q - 1)
    step = successor(system)

    lemma_queries = tuple(
        query for o in problem.obligations for query in obligation_condition(problem, o.id)
    )
    lemmas = claim_records(
        "exported-lemmas",
        statement="Each exported one-step lemma holds under its own stated region and assumptions.",
        reduction="One condition per obligation: region AND assumptions AND NOT claim is unsat.",
        decided=decide(lemma_queries),
        obligation_ids={
            f"lemma:{o.id}{suffix}": o.id
            for o in problem.obligations
            for suffix in ("", WITNESS_SUFFIX)
        },
    )

    speed = claim_records(
        "speed-assumption-inductive",
        statement=(
            "The geofence step's speed assumption |v1| <= 1/8 is preserved by one "
            "closed-loop step on the geofence."
        ),
        reduction="Assumption closure: |v| <= 1/8 AND q in [-1, 1] AND NOT |v'| <= 1/8 is unsat.",
        decided=decide(
            assumption_closure_query(
                system,
                assumption=sp.Abs(v) <= _R(1, 8),
                domain=[geofence],
                query_id="compose:speed-assumption-closure",
                meaning="|v1| <= 1/8 on the geofence implies |v1'| <= 1/8",
            )
        ),
        obligation_ids={},
    )

    step_quarter = claim_records(
        "geofence-step-under-velocity-bound",
        statement=(
            "One closed-loop step from {q1 in [-1, 1], |v1| <= 1/4} (the set the "
            "velocity lemma preserves) stays in the geofence."
        ),
        reduction="q in [-1, 1] AND |v| <= 1/4 AND NOT B(F(x)) <= 0 is unsat.",
        decided=decide(
            build_condition(
                "compose:geofence-step-quarter-speed",
                hypotheses=[barrier <= 0, sp.Abs(v) <= _R(1, 4)],
                claim=substitute(barrier, step) <= 0,
                meaning="q1 in [-1, 1] and |v1| <= 1/4 imply q1' in [-1, 1]",
            )
        ),
    )

    checked = propose_and_check(
        system, initial=inner_start, safe=geofence, prefix="dt-1-4:invariant"
    )
    if checked.checked is None:
        raise RuntimeError(f"Spacer proposed no invariant at dt = 1/4: {checked.proposal}")
    invariant = checked.proposal.invariant
    safe_quarter = claim_records(
        "sample-safety-dt-1-4",
        statement=(
            "At dt = 1/4, every sampled state reachable from the inner start set "
            "{q1 in [-3/4, 3/4], |v1| <= 1/4} lies in [-1, 1] (sample times only)."
        ),
        reduction=(
            "Inductive invariant K: Init => K, K => K o F, K => Safe. K was proposed "
            "by Z3 Spacer (untrusted) and re-checked by these queries."
        ),
        decided=checked.checked,
        evidence={
            "invariantProposer": f"z3 spacer {checked.proposal.z3_version}",
            "invariant": {"source": sp.srepr(invariant), "display": str(invariant)},
        },
    )

    unsafe_params = DroneParams(timestep=UNSAFE_TIMESTEP)
    unsafe_system = horizontal_axis_closed_loop(unsafe_params)
    result = bmc(
        unsafe_system,
        initial=inner_start,
        safe=geofence,
        max_steps=BMC_MAX_STEPS,
        prefix="dt-3-4:bmc",
    )
    if result.trace is None:
        raise RuntimeError("expected a counterexample trace at dt = 3/4")
    unsafe = claim_records(
        "sample-safety-dt-3-4",
        statement=(
            "At dt = 3/4 (same guard-band law), every sampled state reachable from "
            "the inner start set lies in [-1, 1]."
        ),
        reduction=(
            "Bounded model checking: for each depth k, Init AND k exact steps AND "
            "safe before k AND unsafe at k is unsat."
        ),
        decided=result.decided,
        evidence={"timestep": "3/4", "trace": result.trace.to_dict()},
    )
    return (lemmas, speed, step_quarter, safe_quarter, unsafe)


def drone_geofence_problem_with_smt() -> VerificationProblem:
    """The exported horizontal-axis problem plus its v4 SMT claims."""

    from labs.legacy.scripts.export_verification_problems import drone_geofence_problem

    return with_smt_claims(drone_geofence_problem(), drone_axis_claims())


__all__ = ["drone_axis_claims", "drone_geofence_problem_with_smt"]
