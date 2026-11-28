"""Every case study reproduces its standings, writes a package that re-checks, deterministically."""

from __future__ import annotations

import json
from functools import lru_cache

import pytest
import sympy as sp

from casestudies import STUDIES, load, run
from engine.package import read_study, study_payload

R = sp.Rational
EXPECTED = {
    "double_integrator": {
        "safety-dt-1-4": "closed-by-both",
        "dt-envelope": "surveyed",
        "explicit-k-samples-dt-1-8": "closed-by-both",
        "explicit-k-between-dt-1-8": "refuted",
    },
    "drone": {
        "vertical-dt-1-4": "closed-by-both",
        "geofence-3d": "closed-by-both",
        "wind-horizontal": "refuted",
        "wind-vertical": "refuted",
        "keep-out": "refuted",
    },
    "controlled_spring": {"global-stability": "closed-by-both"},
    "damped_pendulum": {
        "region-of-attraction": "closed-by-both",
        "separatrix-level": "refuted",
        "undamped-energy": "closed-by-both",
    },
    "van_der_pol": {"region-of-attraction": "closed-by-both", "level-3": "refuted"},
    "lorenz": {"absorbing-ellipsoid": "closed-by-both"},
}
LEVELS = {
    ("damped_pendulum", "region-of-attraction"): "511/256",
    ("damped_pendulum", "separatrix-level"): "2",
    ("van_der_pol", "region-of-attraction"): "589/256",
    ("van_der_pol", "level-3"): "3",
    ("lorenz", "absorbing-ellipsoid"): "4281875/128",
}


@lru_cache(maxsize=None)
def _payload(study_id: str) -> dict:
    return study_payload(load(study_id).study())[0]


def _claims(study_id: str) -> dict:
    return {c["id"]: c for c in _payload(study_id)["claims"]}


def test_every_study_is_listed() -> None:
    assert set(STUDIES) == set(EXPECTED)


@pytest.mark.parametrize("study_id", STUDIES)
def test_study_reproduces_its_standings(study_id: str) -> None:
    claims = _claims(study_id)
    assert {cid: c["standing"] for cid, c in claims.items()} == EXPECTED[study_id]
    for cid, claim in claims.items():
        assert claim["vacuity"] == "non-vacuous" and not claim["disagreement"]
        if (study_id, cid) in LEVELS:
            assert claim["evidence"]["level"] == LEVELS[(study_id, cid)]
        if claim["standing"] == "refuted":
            assert claim["counterexample"] is not None


def test_double_integrator_envelope_and_explicit_set() -> None:
    claims = _claims("double_integrator")
    assert claims["dt-envelope"]["evidence"]["outcomes"] == {
        "1/8": "safe", "1/4": "safe", "3/8": "safe", "1/2": "unsafe", "3/4": "unsafe",
    }
    assert "not proved" in claims["dt-envelope"]["evidence"]["bisection"]["assumption"]
    probes = claims["dt-envelope"]["evidence"]["probes"]
    assert [p["value"] for p in probes] == ["1/8", "1/4", "3/8", "1/2", "3/4"]
    assert [p["claim"] for p in probes] == [p["id"] for p in claims["dt-envelope"]["parts"]]
    assert claims["dt-envelope"]["standing"] == "surveyed"
    assert "each probed value is decided separately" in claims["dt-envelope"]["statement"]
    parts = {p["id"]: p for p in claims["dt-envelope"]["parts"]}
    assert parts["dt-envelope:3-4"]["counterexample"]["kind"] == "sample-time-trace"
    assert parts["dt-envelope:1-2"]["counterexample"]["kind"] == "between-samples-trace"
    between = claims["explicit-k-between-dt-1-8"]
    refuted = [c["query"] for c in between["conditions"] if c["standing"] == "refuted"]
    assert refuted == ["explicit-k-between-dt-1-8:between-samples"]
    assert between["counterexample"]["kind"] == "between-samples-point"
    figure = between["figure"]
    assert figure["traces"] and figure["traces"][0]["arcs"] and "not evidence" in figure["note"]


def test_drone_composition_and_traces() -> None:
    claims = _claims("drone")
    geofence = claims["geofence-3d"]
    assert len([q for q in geofence["queries"] if q["role"] == "condition"]) == 9
    assert geofence["evidence"]["decoupling"]["decoupled"] is True
    wind = claims["wind-horizontal"]
    assert "learner infeasible" in wind["evidence"]["inference"]["outcome"]
    assert claims["keep-out"]["counterexample"]["kind"] == "sample-time-trace"


def test_written_package_reads_back(tmp_path) -> None:
    path = run("controlled_spring", tmp_path)
    payload = read_study(path.parent)
    assert payload["schema"] == "verification-result/v1"
    assert payload["system"]["dynamics"][0]["latex"]


@pytest.mark.parametrize("study_id", ["double_integrator", "lorenz"])
def test_running_twice_is_byte_identical(study_id: str, tmp_path) -> None:
    first, second = run(study_id, tmp_path / "a").parent, run(study_id, tmp_path / "b").parent
    files = sorted(p.relative_to(first) for p in first.rglob("*") if p.is_file())
    assert files == sorted(p.relative_to(second) for p in second.rglob("*") if p.is_file())
    for name in files:
        assert (first / name).read_bytes() == (second / name).read_bytes(), name
    json.loads((first / "result.json").read_text())
