"""verification-result/v1: round trip, and tampering is rejected on read."""

from __future__ import annotations

import json

import pytest
import sympy as sp

from engine.dynamics import FirstOrderSystem
from engine.package import Study, describe_system, read_study, write_study
from engine.verify import Conserved, GlobalStability, verify

x, y = sp.symbols("x y", real=True)
SYSTEM = FirstOrderSystem((x, y), (-x + y, -x - y))


@pytest.fixture(scope="module")
def study() -> Study:
    results = (
        verify(GlobalStability("stable", SYSTEM, x**2 + y**2, {x: 0, y: 0})),
        verify(Conserved("not-conserved", SYSTEM, x**2 + y**2)),
    )
    info = describe_system(SYSTEM, kind="polynomial-vector-field")
    return Study("spiral", "Spiral sink", info, results)


def _write(study, tmp_path):
    write_study(study, tmp_path)
    return json.loads((tmp_path / "result.json").read_text())


def _rewrite(tmp_path, payload):
    (tmp_path / "result.json").write_text(json.dumps(payload))


def test_round_trip(study, tmp_path) -> None:
    payload = _write(study, tmp_path)
    assert read_study(tmp_path) == payload
    assert [c["standing"] for c in payload["claims"]] == ["closed-by-both", "refuted"]
    assert payload["system"]["state"] == ["x", "y"]
    assert all((tmp_path / q["path"]).exists() for c in payload["claims"] for q in c["queries"])


def test_tampered_standing_is_rejected(study, tmp_path) -> None:
    payload = _write(study, tmp_path)
    payload["claims"][1]["standing"] = "closed-by-both"
    _rewrite(tmp_path, payload)
    with pytest.raises(ValueError, match="records"):
        read_study(tmp_path)


def test_tampered_vacuity_is_rejected(study, tmp_path) -> None:
    payload = _write(study, tmp_path)
    payload["claims"][0]["vacuity"] = "unchecked"
    _rewrite(tmp_path, payload)
    with pytest.raises(ValueError, match="records"):
        read_study(tmp_path)


def test_tampered_verdict_is_rejected(study, tmp_path) -> None:
    payload = _write(study, tmp_path)
    verdict = next(v for v in payload["claims"][0]["verdicts"] if v["result"] == "unsat")
    verdict.update(result="sat", model={"x": "1", "y": "0"}, modelValidated=True)
    _rewrite(tmp_path, payload)
    with pytest.raises(ValueError):
        read_study(tmp_path)


def test_tampered_smt_file_is_rejected(study, tmp_path) -> None:
    payload = _write(study, tmp_path)
    path = tmp_path / payload["claims"][0]["queries"][0]["path"]
    path.write_text(path.read_text() + "(assert false)\n")
    with pytest.raises(ValueError, match="sha256"):
        read_study(tmp_path)


def test_missing_and_stray_smt_files_are_rejected(study, tmp_path) -> None:
    payload = _write(study, tmp_path)
    (tmp_path / "smt" / "extra.smt2").write_text("(check-sat)\n")
    with pytest.raises(ValueError, match="no claim poses"):
        read_study(tmp_path)
    (tmp_path / "smt" / "extra.smt2").unlink()
    (tmp_path / payload["claims"][1]["queries"][0]["path"]).unlink()
    with pytest.raises(ValueError, match="missing"):
        read_study(tmp_path)
