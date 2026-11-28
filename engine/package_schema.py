"""JSON Schema (draft 2020-12) for ``verification-result/v1`` and its study index.

The schema is written by Python and checked in under ``schemas/``; the
viewer's TypeScript types are generated from it (``viewer/scripts/contract.mjs``).
``tests/test_package_schema.py`` fails when the checked-in files drift from
:func:`result_schema` / :func:`index_schema` or when a generated package does
not validate. Prose for every field: ``docs/verification-result.md``.

Regenerate with ``python -m engine.package_schema``.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from engine.package import INDEX_SCHEMA, SCHEMA

SCHEMA_DIR = Path(__file__).resolve().parent.parent / "schemas"
RESULT_SCHEMA_FILE = "verification-result.v1.schema.json"
INDEX_SCHEMA_FILE = "verification-index.v1.schema.json"

CLAIM_STANDINGS = ["refuted", "open", "closed", "closed-by-both"]
SURVEY_STANDINGS = ["surveyed", "open"]
STANDINGS = ["refuted", "open", "closed", "closed-by-both", "surveyed"]
VACUITIES = ["non-vacuous", "vacuous", "unchecked", "not-assessed"]


def _string(description: str | None = None, **extra: Any) -> dict[str, Any]:
    out: dict[str, Any] = {"type": "string", **extra}
    if description:
        out["description"] = description
    return out


def _array(items: dict[str, Any], description: str | None = None, **extra: Any) -> dict[str, Any]:
    out: dict[str, Any] = {"type": "array", "items": items, **extra}
    if description:
        out["description"] = description
    return out


def _object(properties: dict[str, Any], required: list[str] | None = None, *, description: str | None = None,
            closed: bool = True, title: str | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {"type": "object", "properties": properties,
                           "required": sorted(properties) if required is None else required,
                           "additionalProperties": not closed}
    if description:
        out["description"] = description
    if title:
        out["title"] = title
    return out


def _map(values: dict[str, Any], description: str | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {"type": "object", "additionalProperties": values}
    if description:
        out["description"] = description
    return out


def _nullable(schema: dict[str, Any]) -> dict[str, Any]:
    return {"anyOf": [schema, {"type": "null"}]}


RATIONAL = _string("an exact rational as a string, e.g. \"589/256\"")
FLOAT = {"type": ["number", "null"], "description": "a float rounded to six significant digits (null: not finite)"}
POINT = _array(FLOAT, minItems=2, maxItems=2)
POLYLINE = _array({"$ref": "#/$defs/point"})
GRID = _array(_array(FLOAT), "n x n values, rows along the second axis")
STATE = _array({"$ref": "#/$defs/rational"}, "an exact state vector, in stateNames order")
RATIONAL_MAP = _map({"$ref": "#/$defs/rational"})


def _defs() -> dict[str, Any]:
    ref = lambda name: {"$ref": f"#/$defs/{name}"}  # noqa: E731
    condition = _object({
        "query": _string("the condition query id"),
        "standing": {"enum": CLAIM_STANDINGS},
        "detail": _string(),
    }, title="ConditionStanding")
    query = _object({
        "id": _string(), "role": {"enum": ["condition", "witness"]}, "logic": _string(),
        "sha256": _string(), "path": _string("smt/<file>.smt2, relative to the package"),
        "meaning": _string(), "unsatMeans": _string(),
    }, title="QueryRecord")
    verdict = _object({
        "queryId": _string(), "solver": _string(), "version": _string(),
        "result": {"enum": ["sat", "unsat", "unknown"]}, "model": _nullable(RATIONAL_MAP),
        "modelValidated": {"type": "boolean"}, "resourceUsage": {"type": ["integer", "null"]},
        "reason": _string(),
    }, title="VerdictRecord")
    sample_trace = _object({
        "kind": {"const": "sample-time-trace"}, "solver": _string(), "stateNames": _array(_string()),
        "disturbanceNames": _array(_string()), "states": _array(STATE), "disturbances": _array(STATE),
    }, title="SampleTimeTrace", description="exact states; the last one is the first outside the safe set")
    between_trace = _object({
        "kind": {"const": "between-samples-trace"}, "solver": _string(), "stateNames": _array(_string()),
        "disturbanceNames": _array(_string()), "states": _array(STATE), "disturbances": _array(STATE),
        "heldInputs": _array(STATE), "tau": ref("rational"), "exitInterval": {"type": "integer"},
        "exitState": STATE, "exitDisturbance": STATE, "exitModes": _map({"type": "integer"}),
    }, title="BetweenSamplesTrace", description="exact states; the flow leaves the safe set at tau after the last state")
    point = _object({
        "state": RATIONAL_MAP, "tau": ref("rational"), "exitState": RATIONAL_MAP, "heldInput": RATIONAL_MAP,
        "disturbance": RATIONAL_MAP, "modes": _map({"type": "integer"}), "solver": _string(),
    }, title="BetweenSamplesPointRecord")
    counterexample = {"oneOf": [
        _object({"kind": {"const": "model"}, "query": _string(), "solver": _string(), "model": RATIONAL_MAP},
                title="ModelCounterexample"),
        sample_trace,
        between_trace,
        _object({"kind": {"const": "between-samples-point"}, "points": _array(point)},
                title="BetweenSamplesPoint"),
    ]}
    invariant = _object({"source": _string("SymPy srepr"), "display": _string()}, title="InvariantRecord")
    iteration = _object({
        "index": {"type": "integer"}, "source": _string(), "candidate": _string(),
        "offsets": _nullable(_array(ref("rational"))), "failedCondition": _nullable(_string()),
        "example": _nullable({"type": "object", "properties": {"kind": _string()}, "required": ["kind"],
                              "additionalProperties": True, "title": "InferenceExample"}),
    }, title="InferenceIteration")
    inference = _object({
        "method": _string(), "grid": {"type": "integer"}, "iterationCap": {"type": "integer"},
        "normals": _array(_array(ref("rational"))), "iterations": _array(iteration),
        "outcome": _string(), "spacerSeed": _string(),
    }, required=["iterations", "method", "outcome"], title="InferenceRecord")
    level_probe = _object({
        "level": ref("rational"), "standing": {"enum": CLAIM_STANDINGS},
        "conditions": _map({"enum": CLAIM_STANDINGS}),
    }, title="LevelProbe")
    search = _object({
        "bracket": _array(ref("rational"), minItems=2, maxItems=2), "certifiedLevel": _nullable(ref("rational")),
        "probes": _array(level_probe),
    }, title="LevelSearchRecord")
    decoupling_group = _object({
        "group": {"type": "integer"}, "state": _array(_string()),
        "dependencies": _array(_object({"component": _string(), "control": _string(), "reads": _array(_string())},
                                       required=["reads"])),
    }, title="DecouplingGroup")
    evidence = _object({
        "invariant": _nullable(ref("invariant")),
        "given": {"type": "boolean", "description": "the invariant was supplied, not inferred"},
        "outcome": {"enum": ["safe", "unsafe", "open"]},
        "detail": _string(),
        "inference": inference,
        "proposer": _string(),
        "level": ref("rational"),
        "search": search,
        "parameter": _string(),
        "outcomes": _map({"enum": ["safe", "unsafe", "open"]}, "probed value -> outcome"),
        "probes": _array(_object({"value": ref("rational"), "claim": _string("the part's claim id"),
                                  "outcome": {"enum": ["safe", "unsafe", "open"]}}, title="EnvelopeProbe"),
                         "the probed values in increasing order, each with its part"),
        "bisection": _nullable(_object({"assumption": _string(), "safeEnd": _nullable(ref("rational")),
                                        "unsafeEnd": _nullable(ref("rational")), "stopped": _string()},
                                       title="BisectionRecord")),
        "decoupling": _object({"decoupled": {"type": "boolean"}, "groups": _array(decoupling_group)},
                              required=["decoupled"], title="DecouplingRecord"),
        "invariants": _map(ref("invariant"), "per group"),
        "failed": _string(),
    }, required=[], title="Evidence", description="claim-specific; every key optional")
    trace_exit = {"oneOf": [
        _object({"at": {"const": "sample"}, "index": {"type": "integer"}}, title="ExitAtSample"),
        _object({"at": {"const": "between"}, "interval": {"type": "integer"}, "tau": ref("rational"),
                 "state": STATE, "point": ref("point")}, title="ExitBetweenSamples"),
    ]}
    figure = _object({
        "note": _string(),
        "axes": _array(_object({"name": _string(), "range": ref("point")}, title="FigureAxis"), minItems=2, maxItems=2),
        "embedding": _map(_string(), "state name -> expression in the axes"),
        "resolution": {"type": "integer"},
        "fields": _map(ref("grid")),
        "fieldKinds": _map({"enum": ["indicator", "scalar"]}, "indicator: 1 inside a set, 0 outside"),
        "vectorField": _array(ref("grid"), minItems=2, maxItems=2),
        "curves": _array(_object({"label": _string(), "kind": {"enum": ["level-set", "polygon"]},
                                  "polylines": _array(ref("polyline"))}, title="FigureCurve")),
        "trajectories": _array({"oneOf": [
            _object({"label": {"const": "measured"}, "start": _map(FLOAT), "points": ref("polyline")},
                    title="MeasuredTrajectory", description="fixed-step RK4 integration (floats)"),
            _object({"label": {"const": "simulated"}, "samples": _array(STATE), "sampleAxes": ref("polyline"),
                     "arcs": _array(ref("polyline")), "exitTau": {"type": "null"}},
                    title="SimulatedRun", description="an exact undisturbed sampled-loop run"),
        ]}),
        "traces": _array(_object({
            "label": {"const": "counterexample"}, "stateNames": _array(_string()),
            "disturbanceNames": _array(_string()), "disturbances": _array(STATE),
            "samples": _array(STATE), "sampleAxes": ref("polyline"), "arcs": _array(ref("polyline")),
            "exitTau": _nullable(ref("rational")), "exit": trace_exit,
        }, title="FigureTrace")),
    }, required=["note", "axes", "embedding", "resolution", "fields", "fieldKinds", "curves", "trajectories", "traces"],
        title="Figure", description="illustration only, not evidence")
    claim = _object({
        "id": _string(), "kind": _string(), "statement": _string(), "reduction": _string(),
        "sideConditions": _array(_string()),
        "standing": {"enum": STANDINGS, "description": "claims: refuted/closed/closed-by-both/open; surveys (claims "
                     "with parts): surveyed/open"},
        "vacuity": {"enum": VACUITIES}, "disagreement": {"type": "boolean"},
        "conditions": _array(condition), "queries": _array(query), "verdicts": _array(verdict),
        "counterexample": _nullable(ref("counterexample")), "evidence": evidence,
        "parts": _array(ref("claim")), "figure": _nullable(ref("figure")),
    }, title="Claim")
    return {
        "rational": RATIONAL, "point": POINT, "polyline": POLYLINE, "grid": GRID,
        "claim": claim, "counterexample": counterexample, "invariant": invariant, "figure": figure,
    }


def result_schema() -> dict[str, Any]:
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "verification-result.v1.schema.json",
        "title": "VerificationResult",
        "description": "One case-study package (result.json); see docs/verification-result.md.",
        **_object({
            "schema": {"const": SCHEMA},
            "study": _object({"id": _string(), "title": _string(), "summary": _string()}, title="StudyInfo"),
            "system": _object({
                "kind": _string(), "description": _string(), "state": _array(_string()),
                "dynamics": _array(_object({"lhs": _string(), "text": _string(), "latex": _string()},
                                           title="DynamicsLine")),
                "parameters": RATIONAL_MAP,
            }, title="SystemInfo"),
            "claims": _array({"$ref": "#/$defs/claim"}),
        }),
        "$defs": _defs(),
    }


def index_schema() -> dict[str, Any]:
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "verification-index.v1.schema.json",
        "title": "VerificationIndex",
        "description": "The list of case-study packages the viewer can load (index.json).",
        **_object({
            "schema": {"const": INDEX_SCHEMA},
            "regenerate": _string("the command that regenerates the packages"),
            "studies": _array(_object({
                "id": _string(), "title": _string(), "summary": _string(),
                "path": _string("<id>/result.json, relative to index.json"),
                "claims": {"type": "integer", "description": "number of top-level claims"},
                "standings": _map({"type": "integer"}, "top-level claim standing -> count"),
            }, title="IndexEntry")),
        }),
    }


def _text(schema: dict[str, Any]) -> str:
    return json.dumps(schema, indent=2, sort_keys=True) + "\n"


def schema_files() -> dict[str, str]:
    """``{file name: text}`` of every checked-in schema."""

    return {RESULT_SCHEMA_FILE: _text(result_schema()), INDEX_SCHEMA_FILE: _text(index_schema())}


def write_schemas(directory: Path = SCHEMA_DIR) -> list[Path]:
    directory.mkdir(parents=True, exist_ok=True)
    written = []
    for name, text in schema_files().items():
        (directory / name).write_text(text, encoding="utf-8")
        written.append(directory / name)
    return written


if __name__ == "__main__":
    for path in write_schemas():
        print(path)


__all__ = ["INDEX_SCHEMA_FILE", "RESULT_SCHEMA_FILE", "SCHEMA_DIR", "index_schema", "result_schema",
           "schema_files", "write_schemas"]
