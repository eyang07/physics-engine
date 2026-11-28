"""verification-problem/v4: v3 still reads, v4 round-trips, standing is recomputed."""

from __future__ import annotations

import copy
import hashlib
import json

import pytest

from labs.legacy.export import (
    read_package,
    validate_viewer_verification_problem_payload,
    write_package,
)
from labs.legacy.verification import (
    SCHEMA_VERSION,
    SCHEMA_VERSION_V3,
    VerificationProblem,
)
from labs.legacy.scripts.drone_axis_smt import drone_geofence_problem_with_smt
from labs.legacy.scripts.export_verification_problems import (
    drone_geofence_problem,
    drone_geofence_trajectory,
    viewer_verification_examples,
    controlled_trajectory_payload,
)


def _v3_payload() -> dict:
    payload = drone_geofence_problem().to_dict()
    for key in ("queries", "verdicts", "claims"):
        payload.pop(key)
    payload["schemaVersion"] = SCHEMA_VERSION_V3
    return payload


def test_writers_emit_v4() -> None:
    assert SCHEMA_VERSION == "verification-problem/v4"
    assert drone_geofence_problem().to_dict()["schemaVersion"] == SCHEMA_VERSION


def test_v3_payload_still_loads_and_validates() -> None:
    payload = _v3_payload()
    problem = VerificationProblem.from_dict(payload)
    assert problem == drone_geofence_problem()
    assert problem.queries == () and problem.claims == ()
    trajectory = {"trajectory": controlled_trajectory_payload(problem, _drone_example())}
    validate_viewer_verification_problem_payload({**payload, **trajectory})


def test_v3_payload_cannot_carry_smt_records() -> None:
    payload = drone_geofence_problem_with_smt().to_dict()
    payload["schemaVersion"] = SCHEMA_VERSION_V3
    with pytest.raises(ValueError, match="cannot carry SMT records"):
        VerificationProblem.from_dict(payload)


def test_unknown_schema_version_is_rejected() -> None:
    payload = _v3_payload()
    payload["schemaVersion"] = "verification-problem/v2"
    with pytest.raises(ValueError, match="schemaVersion must be one of"):
        VerificationProblem.from_dict(payload)


def _drone_example():
    return next(
        e for e in viewer_verification_examples() if e.trajectory_factory is drone_geofence_trajectory
    )


def test_v4_package_round_trips_with_query_files(tmp_path) -> None:
    problem = drone_geofence_problem_with_smt()
    trajectory = controlled_trajectory_payload(problem, _drone_example())
    write_package(problem, trajectory, tmp_path / "pkg")
    package = read_package(tmp_path / "pkg")
    assert package.problem == problem
    assert {c.id: c.standing for c in package.problem.claims} == {
        "exported-lemmas": "closed-by-both",
        "speed-assumption-inductive": "refuted",
        "geofence-step-under-velocity-bound": "refuted",
        "sample-safety-dt-1-4": "closed-by-both",
        "sample-safety-dt-3-4": "refuted",
    }
    for query in package.problem.queries:
        text = (tmp_path / "pkg" / query.path).read_text(encoding="utf-8")
        assert hashlib.sha256(text.encode("utf-8")).hexdigest() == query.sha256
        assert query.text == text
        assert text.startswith(f"; query: {query.id}\n")
    # JSON round trip of the IR alone (no text) is also exact.
    assert VerificationProblem.from_dict(json.loads(json.dumps(problem.to_dict()))) == problem


def _tampered(mutate) -> dict:
    payload = copy.deepcopy(drone_geofence_problem_with_smt().to_dict())
    mutate(payload)
    return payload


def _claim(payload: dict, claim_id: str) -> dict:
    return next(c for c in payload["claims"] if c["id"] == claim_id)


def test_tampered_claim_standing_is_rejected() -> None:
    def promote(payload: dict) -> None:
        _claim(payload, "speed-assumption-inductive")["standing"] = "closed-by-both"

    with pytest.raises(ValueError, match="records standing"):
        VerificationProblem.from_dict(_tampered(promote))


def test_tampered_condition_standing_is_rejected() -> None:
    def promote(payload: dict) -> None:
        claim = _claim(payload, "sample-safety-dt-3-4")
        claim["conditionStandings"]["dt-3-4:bmc:depth-4"] = "closed-by-both"

    with pytest.raises(ValueError, match="but its verdicts give"):
        VerificationProblem.from_dict(_tampered(promote))


def test_tampered_verdict_changes_the_recomputed_standing() -> None:
    def drop_model(payload: dict) -> None:
        for verdict in payload["verdicts"]:
            if verdict["queryId"] == "compose:speed-assumption-closure":
                verdict["modelValidated"] = False
                verdict["reason"] = "tampered"

    with pytest.raises(ValueError, match="records"):
        VerificationProblem.from_dict(_tampered(drop_model))


def test_injected_disagreement_must_be_recorded_as_open() -> None:
    def disagree(payload: dict) -> None:
        for verdict in payload["verdicts"]:
            if verdict["queryId"] == "dt-1-4:invariant:safety" and verdict["solver"] == "cvc5":
                verdict.update(result="sat", model={"q1": "2", "v1": "0"}, modelValidated=True)

    with pytest.raises(ValueError, match="records"):
        VerificationProblem.from_dict(_tampered(disagree))


def test_tampered_query_file_is_rejected(tmp_path) -> None:
    problem = drone_geofence_problem_with_smt()
    trajectory = controlled_trajectory_payload(problem, _drone_example())
    write_package(problem, trajectory, tmp_path / "pkg")
    target = tmp_path / "pkg" / problem.queries[0].path
    target.write_text(target.read_text(encoding="utf-8") + "(assert false)\n", encoding="utf-8")
    with pytest.raises(ValueError, match="sha256"):
        read_package(tmp_path / "pkg")
