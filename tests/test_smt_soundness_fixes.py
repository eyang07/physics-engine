"""Phase 1 review fixes: name collisions, vacuous truth, exact thresholds."""

from __future__ import annotations

import copy
import dataclasses

import pytest
import sympy as sp

from engine.dynamics.discrete import DiscreteSystem
from engine.smt import (
    STANDING_CLOSED_BY_BOTH,
    STANDING_OPEN,
    UnsupportedSmtNodeError,
    build_query,
    check_invariant,
    decide,
    validate_model,
)
from engine.smt.query import build_witness
from engine.verification import VerificationProblem
from engine.verification.ir import AssumptionSpec, RegionSpec, exact_rational_text, exact_threshold
from engine.verification.smt_obligations import claim_records, obligation_condition, with_smt_claims
from engine.verification.sympy_codec import expression_spec
from scripts.export_verification_problems import drone_geofence_problem, drone_obstacle_keepout_problem

x = sp.Symbol("x", real=True)
R = sp.Rational


# --- 1. two distinct symbols with one name -------------------------------


def test_same_name_distinct_symbols_are_rejected() -> None:
    a_real, a_plain = sp.Symbol("a", real=True), sp.Symbol("a")
    with pytest.raises(UnsupportedSmtNodeError, match="share the name"):
        build_query("collide", hypotheses=[], claim=sp.Eq(a_real, a_plain), meaning="a1 = a2")
    with pytest.raises(UnsupportedSmtNodeError, match="share the name"):
        build_query("dummy", hypotheses=[x >= 0], claim=sp.Dummy("x") >= 0, meaning="dummy")


def test_validate_model_refuses_an_ambiguous_name() -> None:
    a_real, a_plain = sp.Symbol("a", real=True), sp.Symbol("a")
    honest = build_query("honest", hypotheses=[a_real >= 0], claim=None, meaning="m")
    ambiguous = dataclasses.replace(honest, hypotheses=(a_real >= 0, a_plain <= 1))
    assert validate_model(honest, {"a": "0"})
    assert not validate_model(ambiguous, {"a": "0"})


# --- 2. vacuous truth ----------------------------------------------------


def test_contradictory_hypotheses_never_close_a_claim() -> None:
    query = build_query("vacuous", hypotheses=[x >= 1, x <= 0], claim=sp.Eq(x, 5), meaning="m")
    decided = decide([query])
    assert decided.condition("vacuous") == STANDING_CLOSED_BY_BOTH  # the bare condition
    assert decided.standing.standing == STANDING_OPEN
    assert decided.standing.vacuity == "vacuous"
    records = claim_records("vacuous-claim", statement="s", reduction="r", decided=decided)
    assert records.claim.standing == STANDING_OPEN and records.claim.vacuity == "vacuous"


def test_non_vacuous_claim_carries_a_validated_witness_model() -> None:
    decided = decide([build_query("fine", hypotheses=[x >= 1], claim=x >= 0, meaning="m")])
    assert decided.standing.standing == STANDING_CLOSED_BY_BOTH
    assert decided.standing.vacuity == "non-vacuous"
    (witness,) = decided.witnesses
    models = [v for v in decided.verdicts_for(witness.id) if v.model_validated]
    assert models and all(R(v.rational_model()["x"]) >= 1 for v in models)


def test_invariant_claim_on_an_empty_initial_set_is_open() -> None:
    system = DiscreteSystem(state=(x,), update=(x / 2,))
    empty = sp.And(x >= 1, x <= 0)
    decided = check_invariant(system, initial=empty, invariant=sp.Abs(x) <= 1, safe=sp.Abs(x) <= 2)
    assert all(c.standing == STANDING_CLOSED_BY_BOTH for c in decided.standing.conditions)
    assert decided.standing.standing == STANDING_OPEN
    assert decided.standing.vacuity == "vacuous"


def test_claim_without_witness_is_open_and_unchecked() -> None:
    decided = decide([build_query("w", hypotheses=[x >= 1], claim=x >= 0, meaning="m")], witnesses=())
    assert decided.standing.standing == STANDING_OPEN
    assert decided.standing.vacuity == "unchecked"


def _problem_with(records) -> dict:
    return with_smt_claims(drone_geofence_problem(), [records]).to_dict()


def test_recorded_vacuity_is_recomputed_from_witness_verdicts() -> None:
    decided = decide([build_query("ok", hypotheses=[x >= 1], claim=x >= 0, meaning="m")])
    records = claim_records("ok-claim", statement="s", reduction="r", decided=decided)
    payload = _problem_with(records)
    VerificationProblem.from_dict(payload)

    lying = copy.deepcopy(payload)
    for verdict in lying["verdicts"]:
        if verdict["queryId"] == "ok:witness":
            verdict.update(result="unsat", model=None, modelValidated=False)
    with pytest.raises(ValueError, match="records"):
        VerificationProblem.from_dict(lying)

    no_witness = copy.deepcopy(payload)
    no_witness["claims"][-1]["witnessQueryIds"] = []
    no_witness["queries"] = [q for q in no_witness["queries"] if q["id"] != "ok:witness"]
    no_witness["verdicts"] = [v for v in no_witness["verdicts"] if v["queryId"] != "ok:witness"]
    with pytest.raises(ValueError, match="records"):
        VerificationProblem.from_dict(no_witness)


def test_witness_query_cannot_pose_as_a_condition() -> None:
    witness = build_witness("only", hypotheses=[x >= 0], meaning="m")
    decided = decide([witness], witnesses=())
    # As a condition, the satisfiable witness is a "refutation" of a claim of false.
    assert decided.standing.standing == "refuted"


# --- 3. exact thresholds -------------------------------------------------


def test_exact_rational_text() -> None:
    assert exact_rational_text(0.25) == "1/4"
    assert exact_rational_text(0.1) is None
    assert exact_rational_text(R(1, 10)) == "1/10"
    assert exact_rational_text(sp.sqrt(2) / 4) is None
    assert exact_rational_text(-3) == "-3"


def test_non_dyadic_float_without_exact_field_is_refused() -> None:
    with pytest.raises(ValueError, match="refusing"):
        exact_threshold(0.1, None, "t")
    assert exact_threshold(0.1, "1/10", "t") == R(1, 10)
    assert exact_threshold(0.375, None, "t") == R(3, 8)


def test_exact_field_must_match_its_float() -> None:
    expr = expression_spec(x)
    with pytest.raises(ValueError, match="disagrees"):
        AssumptionSpec(id="a", name="a", expression=expr, comparison="<=", rhs=0.1, rhs_exact="1/8")
    with pytest.raises(ValueError, match="lowest terms"):
        RegionSpec(
            id="r", name="r", kind="sublevel", role="safe", variables=("x",),
            expression=expr, level=0.5, level_exact="2/4",
        )


def _with_assumption_rhs(problem, assumption_id: str, rhs: float, rhs_exact: str | None):
    assumptions = tuple(
        dataclasses.replace(a, rhs=rhs, rhs_exact=rhs_exact) if a.id == assumption_id else a
        for a in problem.assumptions
    )
    return dataclasses.replace(problem, assumptions=assumptions)


def test_obligation_condition_uses_exact_thresholds() -> None:
    problem = drone_geofence_problem()
    assumption = "velocity-within-self-reproducing-bound"
    obligation = "velocity-bound-one-step-invariance"
    assert {a.id: a.rhs_exact for a in problem.assumptions}[assumption] == "1/4"
    (query,) = obligation_condition(problem, obligation)
    assert "(/ 1 4)" in query.text
    tenth = _with_assumption_rhs(problem, assumption, 0.1, None)
    with pytest.raises(ValueError, match="refusing"):
        obligation_condition(tenth, obligation)
    exact_tenth = _with_assumption_rhs(problem, assumption, 0.1, "1/10")
    (query,) = obligation_condition(exact_tenth, obligation)
    assert "(/ 1 10)" in query.text


def test_irrational_threshold_needs_an_explicit_exact_value() -> None:
    problem = drone_obstacle_keepout_problem()
    obligation = "obstacle-keepout-one-step-avoidance"
    speed = "planar-speed-within-velocity-bound"
    assert {a.id: a.rhs_exact for a in problem.assumptions}[speed] is None
    with pytest.raises(ValueError, match="free parameters"):
        obligation_condition(problem, obligation)
    with pytest.raises(ValueError, match="refusing"):
        obligation_condition(problem, obligation, universal_parameters=True)
    with pytest.raises(ValueError, match="does not match"):
        obligation_condition(
            problem, obligation, exact_rhs={speed: R(1, 3)}, universal_parameters=True
        )
    queries = obligation_condition(
        problem, obligation, exact_rhs={speed: sp.sqrt(2) / 4}, universal_parameters=True
    )
    assert queries[0].id == f"lemma:{obligation}"
