"""The checked-in JSON Schema is current, and every package and index validates against it."""

from __future__ import annotations

import json
from functools import lru_cache

import pytest
from jsonschema import Draft202012Validator

from casestudies import STUDIES, load, publish, run
from engine.package import study_payload, write_index
from engine.package_schema import (
    INDEX_SCHEMA_FILE,
    RESULT_SCHEMA_FILE,
    SCHEMA_DIR,
    index_schema,
    result_schema,
    schema_files,
)


def test_checked_in_schemas_are_current() -> None:
    for name, text in schema_files().items():
        path = SCHEMA_DIR / name
        assert path.exists(), f"{path} is missing; run `make schemas`"
        assert path.read_text(encoding="utf-8") == text, f"{path} is stale; run `make schemas`"


def test_schemas_are_valid_json_schema() -> None:
    Draft202012Validator.check_schema(result_schema())
    Draft202012Validator.check_schema(index_schema())


@lru_cache(maxsize=None)
def _payload(study_id: str) -> dict:
    return study_payload(load(study_id).study())[0]


def _errors(schema: dict, payload: dict) -> list[str]:
    return [f"{'/'.join(map(str, e.absolute_path))}: {e.message}"[:300]
            for e in Draft202012Validator(schema).iter_errors(payload)]


@pytest.mark.parametrize("study_id", STUDIES)
def test_every_study_validates(study_id: str) -> None:
    assert _errors(json.loads((SCHEMA_DIR / RESULT_SCHEMA_FILE).read_text()), _payload(study_id)) == []


def test_schema_rejects_an_unknown_standing_and_an_unknown_key() -> None:
    schema = result_schema()
    payload = json.loads(json.dumps(_payload("lorenz")))
    payload["claims"][0]["standing"] = "proved"
    assert _errors(schema, payload)
    payload = json.loads(json.dumps(_payload("lorenz")))
    payload["claims"][0]["certified"] = True
    assert _errors(schema, payload)


def test_index_lists_packages_and_validates(tmp_path) -> None:
    run("controlled_spring", tmp_path / "out")
    index = json.loads(publish(tmp_path / "out", tmp_path / "viewer").read_text())
    assert _errors(json.loads((SCHEMA_DIR / INDEX_SCHEMA_FILE).read_text()), index) == []
    assert index["regenerate"] == "make casestudies"
    (entry,) = index["studies"]
    assert entry["id"] == "controlled_spring" and entry["path"] == "controlled_spring/result.json"
    assert entry["claims"] == 1 and entry["standings"] == {"closed-by-both": 1}
    assert (tmp_path / "viewer" / "controlled_spring" / "result.json").exists()
    assert write_index(tmp_path / "viewer", ["missing"]).exists()
