"""Phase 1 review fixes on the legacy IR: vacuity records and exact thresholds."""

from __future__ import annotations

import copy
import dataclasses

import pytest
import sympy as sp

from engine.smt import STANDING_CLOSED_BY_BOTH, STANDING_OPEN, build_query, decide
from labs.legacy.verification import VerificationProblem
from labs.legacy.verification.ir import AssumptionSpec, RegionSpec, exact_rational_text, exact_threshold
from labs.legacy.verification.smt_obligations import claim_records, obligation_condition, with_smt_claims
from labs.legacy.verification.sympy_codec import expression_spec
from labs.legacy.scripts.export_verification_problems import drone_geofence_problem, drone_obstacle_keepout_problem

x = sp.Symbol("x", real=True)
R = sp.Rational


def test_contradictory_hypotheses_never_close_a_claim() -> None:
    query = build_query("vacuous", hypotheses=[x >= 1, x <= 0], claim=sp.Eq(x, 5), meaning="m")
    decided = decide([query])
    assert decided.condition("vacuous") == STANDING_CLOSED_BY_BOTH  # the bare condition
    assert decided.standing.standing == STANDING_OPEN
    assert decided.standing.vacuity == "vacuous"
    records = claim_records("vacuous-claim", statement="s", reduction="r", decided=decided)
    assert records.claim.standing == STANDING_OPEN and records.claim.vacuity == "vacuous"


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
