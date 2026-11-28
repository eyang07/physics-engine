"""SMT claims for the planar obstacle keep-out (``drone_obstacle_keepout_problem``).

Findings, in order:

1. ``keepout-exported-lemmas``: the exported one-step avoidance lemma
   (triangle-inequality surrogate ``rho - |q| + dt*Vmax <= 0``) and the
   initial containment hold under their stated region and assumptions. The
   planar velocity is a problem parameter, read universally; the speed
   threshold ``sqrt(2)/4`` is irrational and is supplied exactly.
2. ``keepout-standoff-assumption-inductive``: the avoidance lemma assumes the
   standoff ``|q| >= R`` at every step, but the closed loop does not preserve
   it (validated model), so the lemmas do not compose.
3. ``keepout-set-rewrite``: the exported sqrt regions equal their squared
   forms, which the remaining claims use.
4. ``keepout-one-step-true-distance``: with the true squared successor
   distance (not the surrogate), one sample step and the whole interval from
   the standoff with ``|v_i| <= 1/4`` stay outside the obstacle.
5. ``keepout-continuous-safety``: from the standoff (inside the guard-band
   interior, ``|v_i| <= 1/4``) the 4-D closed loop reaches the obstacle -- a
   replayed counterexample trace. The guard-band law never steers around the
   obstacle, so no invariant can repair the claim; it is refuted, not open.
"""

from __future__ import annotations

from functools import lru_cache

import sympy as sp

from engine.sampled import exact_zoh, sampled_loop
from engine.smt import bmc, decide
from engine.smt.query import WITNESS_SUFFIX, build_condition
from engine.smt.transition import substitute
from labs.legacy.verification import VerificationProblem
from labs.legacy.verification.smt_obligations import (
    ClaimRecords,
    claim_records,
    obligation_condition,
    region_formula,
    with_smt_claims,
)
from systems import drone_point_mass as drone

R = sp.Rational
SPEED_ASSUMPTION = "planar-speed-within-velocity-bound"


def _problem() -> VerificationProblem:
    from labs.legacy.scripts.export_verification_problems import drone_obstacle_keepout_problem

    return drone_obstacle_keepout_problem()


def _loop():
    params = drone.DroneParams()
    return sampled_loop(
        exact_zoh(drone.horizontal_plane_plant(params), R(1, 4)),
        drone.horizontal_plane_control_law(params),
        name="drone-plane",
    )


@lru_cache(maxsize=1)
def keepout_claims() -> tuple[ClaimRecords, ...]:
    problem = _problem()
    loop = _loop()
    q1, q2, v1, v2 = loop.state
    obstacle, standoff = drone.DEFAULT_OBSTACLE.radius, drone.DEFAULT_OBSTACLE.standoff_radius
    rho, big_r = R(obstacle), R(standoff)
    r2 = q1**2 + q2**2
    outside, at_standoff = r2 >= rho**2, r2 >= big_r**2
    interior = sp.And(*(sp.And(-R(3, 4) <= x, x <= R(3, 4)) for x in (q1, q2)))
    speed = sp.And(sp.Abs(v1) <= R(1, 4), sp.Abs(v2) <= R(1, 4))
    held = loop.held_input()

    lemma_queries = tuple(
        query
        for o in problem.obligations
        for query in obligation_condition(
            problem,
            o.id,
            exact_rhs={SPEED_ASSUMPTION: sp.sqrt(2) / 4} if SPEED_ASSUMPTION in o.assumption_ids else None,
            universal_parameters=True,
        )
    )
    lemmas = claim_records(
        "keepout-exported-lemmas",
        statement="Each exported keep-out lemma holds under its own stated region and assumptions.",
        reduction=(
            "One condition per obligation (region AND assumptions AND NOT claim is unsat), the "
            "planar velocity read as a universally quantified parameter, plus sqrt definedness."
        ),
        decided=decide(lemma_queries),
        obligation_ids={
            f"lemma:{o.id}{suffix}": o.id for o in problem.obligations for suffix in ("", WITNESS_SUFFIX)
        },
    )
    standoff_closure = claim_records(
        "keepout-standoff-assumption-inductive",
        statement="The avoidance lemma's standoff assumption |q| >= R is preserved by one closed-loop step.",
        reduction="|q|^2 >= R^2 AND interior AND |v_i| <= 1/4 AND u = law(x) AND NOT |q'|^2 >= R^2 is unsat.",
        decided=decide(
            build_condition(
                "keepout:standoff-closure",
                hypotheses=[at_standoff, interior, speed, *held],
                claim=substitute(at_standoff, loop.successor()),
                meaning="one closed-loop step from the standoff region stays in it",
            )
        ),
    )
    safe_exported, initial_exported = region_formula(problem, "safe"), region_formula(problem, "initial")
    rewrite = claim_records(
        "keepout-set-rewrite",
        statement="The exported keep-out and standoff regions equal |q|^2 >= rho^2 and |q|^2 >= R^2.",
        reduction="Each direction of each equivalence is one condition.",
        decided=decide(
            [
                query
                for name, exported, squared in (("safe", safe_exported, outside), ("initial", initial_exported, at_standoff))
                for direction, (a, b) in (("to-squared", (exported, squared)), ("from-squared", (squared, exported)))
                for query in build_condition(
                    f"keepout:rewrite-{name}-{direction}", hypotheses=[a], claim=b,
                    meaning=f"the exported {name} region and its squared form agree ({direction})",
                )
            ]
        ),
    )
    true_distance = claim_records(
        "keepout-one-step-true-distance",
        statement=(
            "From the standoff region with |v_i| <= 1/4 in the guard-band interior, one sample "
            "step and every intermediate time stay outside the obstacle (true squared distance)."
        ),
        reduction="Sample step and between-samples conditions on the exact planar flow.",
        decided=decide(
            [
                *build_condition(
                    "keepout:true-distance-step",
                    hypotheses=[at_standoff, interior, speed, *held],
                    claim=substitute(outside, loop.successor()),
                    meaning="|q'|^2 >= rho^2 after one step from the standoff",
                ),
                *build_condition(
                    "keepout:true-distance-interval",
                    hypotheses=[at_standoff, interior, speed, *held, 0 <= loop.tau, loop.tau <= loop.dt],
                    claim=substitute(outside, loop.flow()),
                    meaning="|q(tau)|^2 >= rho^2 for tau in [0, dt] from the standoff",
                ),
            ]
        ),
    )
    initial = sp.And(at_standoff, interior, speed)
    search = bmc(loop.closed_map(), initial=initial, safe=outside, max_steps=6, prefix="keepout:bmc")
    if search.trace is None:
        raise RuntimeError("expected a keep-out counterexample trace")
    continuous = claim_records(
        "keepout-continuous-safety",
        statement=(
            "Every trajectory of the planar guard-band loop from the standoff region (guard-band "
            "interior, |v_i| <= 1/4) stays outside the obstacle at all times."
        ),
        reduction="Bounded model checking at sample times (a sample-time exit is a continuous-time exit).",
        decided=search.decided,
        evidence={"timestep": "1/4", "trace": search.trace.to_dict()},
    )
    return (lemmas, standoff_closure, rewrite, true_distance, continuous)


def keepout_problem_with_smt() -> VerificationProblem:
    return with_smt_claims(_problem(), keepout_claims())


__all__ = ["keepout_claims", "keepout_problem_with_smt"]
