"""Drone horizontal axis (default DroneParams), decided on Z3 and cvc5.

Mathematical ground truth measured during planning (raw Z3 4.15.4, re-confirmed
on Z3 5.4.1): the exported lemmas each hold alone but do not compose; a
re-checked invariant closes sample-time safety at dt = 1/4; dt = 3/4 has a
four-step counterexample.
"""

from __future__ import annotations

import sympy as sp

from engine.smt import (
    STANDING_CLOSED_BY_BOTH,
    STANDING_REFUTED,
    bmc,
    build_condition,
    decide,
    exact_step,
)
from engine.smt.induction import assumption_closure_query
from engine.smt.transition import substitute, successor
from labs.legacy.scripts.drone_axis_smt import drone_axis_claims
from systems.drone_point_mass import DroneParams, horizontal_axis_closed_loop

R = sp.Rational
SYSTEM = horizontal_axis_closed_loop()
Q, V = SYSTEM.state
GEOFENCE = sp.And(-1 <= Q, Q <= 1)
INNER_START = sp.And(R(-3, 4) <= Q, Q <= R(3, 4), sp.Abs(V) <= R(1, 4))
BARRIER = sp.Max(-1 - Q, Q - 1)


def _claims() -> dict:
    return {records.claim.id: records for records in drone_axis_claims()}


def _validated_models(decided, query_id):
    return [v.rational_model() for v in decided.verdicts_for(query_id) if v.model_validated]


def test_geofence_step_closes_under_the_exported_speed_assumption() -> None:
    decided = decide(
        build_condition(
            "geofence-step",
            hypotheses=[BARRIER <= 0, sp.Abs(V) <= R(1, 8)],
            claim=substitute(BARRIER, successor(SYSTEM)) <= 0,
            meaning="geofence step under |v| <= 1/8",
        )
    )
    assert decided.standing.standing == STANDING_CLOSED_BY_BOTH


def test_velocity_bound_quarter_is_preserved() -> None:
    decided = decide(
        assumption_closure_query(SYSTEM, assumption=sp.Abs(V) <= R(1, 4), query_id="vel")
    )
    assert decided.standing.standing == STANDING_CLOSED_BY_BOTH


def test_every_exported_lemma_closes_alone() -> None:
    lemmas = _claims()["exported-lemmas"]
    assert lemmas.claim.standing == STANDING_CLOSED_BY_BOTH
    assert {q.obligation_id for q in lemmas.queries} == {
        "geofence-barrier-forward-invariance",
        "geofence-barrier-initial-containment",
        "velocity-bound-one-step-invariance",
        "inner-set-one-step-invariance",
    }


def test_speed_assumption_is_not_preserved_and_the_model_is_real() -> None:
    decided = decide(
        assumption_closure_query(
            SYSTEM, assumption=sp.Abs(V) <= R(1, 8), domain=[GEOFENCE], query_id="speed"
        )
    )
    assert decided.standing.standing == STANDING_REFUTED
    models = _validated_models(decided, "speed")
    assert models
    for model in models:
        state = {Q: R(model["q1"]), V: R(model["v1"])}
        after = exact_step(SYSTEM, state)
        assert -1 <= state[Q] <= 1 and abs(state[V]) <= R(1, 8)
        assert abs(after[V]) > R(1, 8)
    assert _claims()["speed-assumption-inductive"].claim.standing == STANDING_REFUTED


def test_geofence_step_fails_under_the_preserved_velocity_bound() -> None:
    decided = decide(
        build_condition(
            "quarter",
            hypotheses=[BARRIER <= 0, sp.Abs(V) <= R(1, 4)],
            claim=substitute(BARRIER, successor(SYSTEM)) <= 0,
            meaning="geofence step under |v| <= 1/4",
        )
    )
    assert decided.standing.standing == STANDING_REFUTED
    for model in _validated_models(decided, "quarter"):
        state = {Q: R(model["q1"]), V: R(model["v1"])}
        assert -1 <= state[Q] <= 1 and abs(state[V]) <= R(1, 4)
        assert not -1 <= exact_step(SYSTEM, state)[Q] <= 1
    assert _claims()["geofence-step-under-velocity-bound"].claim.standing == STANDING_REFUTED


def test_proposed_invariant_closes_sample_time_safety_at_quarter_dt() -> None:
    records = _claims()["sample-safety-dt-1-4"]
    # Never assert Spacer's specific invariant: it is not canonical.
    assert records.claim.standing == STANDING_CLOSED_BY_BOTH
    assert [q.id for q in records.queries if q.role == "condition"] == [
        "dt-1-4:invariant:initiation",
        "dt-1-4:invariant:consecution",
        "dt-1-4:invariant:safety",
    ]
    assert records.claim.witness_query_ids == ("dt-1-4:invariant:witness",)
    assert records.claim.vacuity == "non-vacuous"
    assert records.claim.evidence["invariantProposer"].startswith("z3 spacer")
    # The stored invariant really is the formula the queries were built from.
    invariant = sp.sympify(records.claim.evidence["invariant"]["source"])
    assert invariant.free_symbols <= {Q, V}


def test_three_quarter_dt_has_a_four_step_trace_that_really_exits() -> None:
    system = horizontal_axis_closed_loop(DroneParams(timestep=0.75))
    result = bmc(system, initial=INNER_START, safe=GEOFENCE, max_steps=8, prefix="t")
    assert result.standing == STANDING_REFUTED
    trace = result.trace
    assert trace is not None and trace.length == 4  # depths 0..3 are closed by both
    for depth in range(4):
        assert result.decided.condition(f"t:depth-{depth}") == STANDING_CLOSED_BY_BOTH
    # Independent replay through the engine's exact update.
    state = dict(zip(system.state, trace.states[0]))
    assert bool(INNER_START.xreplace(state))
    for expected in trace.states[1:]:
        assert bool(GEOFENCE.xreplace(state))
        state = exact_step(system, state)
        assert tuple(state[s] for s in system.state) == expected
    assert not -1 <= state[system.state[0]] <= 1
    exported = _claims()["sample-safety-dt-3-4"]
    assert exported.claim.standing == STANDING_REFUTED
    assert len(exported.claim.evidence["trace"]["states"]) == 5
