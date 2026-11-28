"""The repaired flagship: continuous-time claims exported in the v4 packages."""

from __future__ import annotations

import sympy as sp

from engine.smt import STANDING_CLOSED_BY_BOTH, STANDING_REFUTED, Trace, replay_trace
from labs.legacy.verification import VerificationProblem
from labs.legacy.verification.smt_obligations import region_formula
from labs.legacy.scripts.drone_keepout_smt import keepout_claims, keepout_problem_with_smt
from labs.legacy.scripts.drone_sampled_smt import axis_loop, drone_sampled_claims, problem_with_sampled_claims
from labs.legacy.scripts.export_verification_problems import drone_disturbed_geofence_problem
from systems.drone_point_mass import DEFAULT_DISTURBANCE

R = sp.Rational


def _claims(name: str) -> dict:
    return {records.claim.id: records.claim for records in drone_sampled_claims(name)}


def _replay(trace: dict, loop, initial, safe) -> None:
    rebuilt = Trace(
        state_names=tuple(trace["stateNames"]),
        states=tuple(tuple(R(v) for v in s) for s in trace["states"]),
        disturbance_names=tuple(trace["disturbanceNames"]),
        disturbances=tuple(tuple(R(v) for v in w) for w in trace["disturbances"]),
    )
    replay_trace(loop.closed_map(), rebuilt, initial=initial, safe=safe, disturbances=loop.disturbances)


def test_horizontal_axis_is_safe_at_all_times_with_an_inferred_invariant() -> None:
    claim = _claims("drone_geofence_problem")["continuous-safety-dt-1-4"]
    assert claim.standing == STANDING_CLOSED_BY_BOTH and claim.vacuity == "non-vacuous"
    assert [q.rsplit(":", 1)[1] for q in claim.query_ids] == ["initiation", "consecution", "between-samples"]
    inference = claim.evidence["inference"]
    assert inference["iterations"] and inference["iterations"][-1]["failedCondition"] is None
    outcomes = {p["value"]: p["outcome"] for p in claim.evidence["envelope"]["probes"]}
    assert outcomes["1/4"] == "safe" and outcomes["3/4"] == "unsafe"
    assert outcomes["1/8"] == "safe" and outcomes["1/2"] == "unsafe"
    assert "not proved" in claim.evidence["envelope"]["bisection"]["assumption"]


def test_envelope_traces_replay() -> None:
    claim = _claims("drone_geofence_problem")["continuous-safety-dt-1-4"]
    problem = VerificationProblem.from_dict(problem_with_sampled_claims("drone_geofence_problem").to_dict())
    initial, safe = region_formula(problem, "initial"), region_formula(problem, "safe")
    for p in claim.evidence["envelope"]["probes"]:
        if p["outcome"] == "unsafe" and p["traceKind"] == "sample-time":
            _replay(p["trace"], axis_loop(1, R(p["value"])), initial, safe)
    kinds = {p["value"]: p.get("traceKind") for p in claim.evidence["envelope"]["probes"]}
    assert kinds["3/4"] == "sample-time" and kinds["1/2"] == "between-samples"


def test_explicit_k_claims_in_the_package() -> None:
    claims = _claims("drone_geofence_problem")
    assert claims["sample-safety-dt-1-8-explicit-k"].standing == STANDING_CLOSED_BY_BOTH
    refuted = claims["between-samples-dt-1-8-explicit-k"]
    assert refuted.standing == STANDING_REFUTED
    assert dict(refuted.condition_standings)["dt-1-8-explicit-k:continuous:between-samples"] == STANDING_REFUTED
    assert refuted.evidence["betweenSamplesCounterexamples"]


def test_vertical_axis_is_safe_at_all_times() -> None:
    claim = _claims("drone_vertical_geofence_problem")["continuous-safety-vertical-dt-1-4"]
    assert claim.standing == STANDING_CLOSED_BY_BOTH and claim.vacuity == "non-vacuous"


def test_three_d_geofence_by_composition() -> None:
    claim = _claims("drone_geofence_problem")["geofence-3d-composition"]
    assert claim.standing == STANDING_CLOSED_BY_BOTH
    assert len(claim.query_ids) == 9
    assert claim.evidence["decoupling"]["decoupled"] is True
    assert set(claim.evidence["invariants"]) == {"axis1", "axis2", "axis3"}


def test_disturbed_axes_are_refuted_with_the_wind_quantified() -> None:
    problem = drone_disturbed_geofence_problem()
    initial, safe = region_formula(problem, "initial"), region_formula(problem, "safe")
    claim = _claims("drone_disturbed_geofence_problem")["continuous-safety-disturbed"]
    assert claim.standing == STANDING_REFUTED and claim.evidence["disturbanceBound"] == "1/2"
    assert "learner infeasible" in claim.evidence["inferenceAttempt"]["outcome"]
    _replay(claim.evidence["trace"], axis_loop(1, R(1, 4), DEFAULT_DISTURBANCE), initial, safe)
    vertical = _claims("drone_vertical_disturbed_geofence_problem")["continuous-safety-disturbed"]
    assert vertical.standing == STANDING_REFUTED


def test_keepout_outcome() -> None:
    standings = {r.claim.id: r.claim.standing for r in keepout_claims()}
    assert standings == {
        "keepout-exported-lemmas": STANDING_CLOSED_BY_BOTH,
        "keepout-standoff-assumption-inductive": STANDING_REFUTED,
        "keepout-set-rewrite": STANDING_CLOSED_BY_BOTH,
        "keepout-one-step-true-distance": STANDING_CLOSED_BY_BOTH,
        "keepout-continuous-safety": STANDING_REFUTED,
    }
    problem = keepout_problem_with_smt()
    assert VerificationProblem.from_dict(problem.to_dict()) == problem
