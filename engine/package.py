"""The compact package ``verification-result/v1``: one ``result.json`` plus ``smt/*.smt2``.

:func:`write_study` serialises a :class:`Study` (its system and the
:class:`~engine.verify.Result` of every claim, with optional figure data)
deterministically: exact rationals as strings, sorted keys, no wall-clock
times. :func:`read_study` loads a package and **re-checks it**: every
``.smt2`` file must match its recorded sha256, and every standing and
vacuity is recomputed from the stored verdicts (``engine.smt.standing``);
any mismatch is rejected. Schema: ``docs/verification-result.md``.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping, Sequence

import sympy as sp

from engine.smt.query import sha256_text, validate_query_id
from engine.smt.records import ROLE_CONDITION, ROLE_WITNESS, QuerySpec, VerdictSpec, query_path
from engine.smt.standing import claim_standing, compound_standing

SCHEMA = "verification-result/v1"
INDEX_SCHEMA = "verification-index/v1"
RESULT_FILENAME = "result.json"
INDEX_FILENAME = "index.json"


@dataclass(frozen=True)
class SystemInfo:
    """What the study is about: kind, state, dynamics as text and LaTeX, bound parameters."""

    kind: str
    state: tuple[str, ...]
    dynamics: tuple[tuple[str, str, str], ...]  # (lhs, text, latex)
    parameters: Mapping[str, str] = field(default_factory=dict)
    description: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "kind": self.kind,
            "description": self.description,
            "state": list(self.state),
            "dynamics": [{"lhs": l, "text": t, "latex": x} for l, t, x in self.dynamics],
            "parameters": dict(self.parameters),
        }


def describe(kind: str, lhs: Sequence[sp.Basic], rhs: Sequence[sp.Basic], *, state=None,
             parameters: Mapping[str, object] | None = None, description: str = "") -> SystemInfo:
    """A :class:`SystemInfo` from left- and right-hand sides (``x'``, ``x+`` ... as SymPy)."""

    names = tuple(s.name for s in (state if state is not None else lhs))
    dynamics = tuple((str(l), str(r), f"{sp.latex(l)} = {sp.latex(r)}") for l, r in zip(lhs, rhs, strict=True))
    return SystemInfo(kind, names, dynamics, {k: str(sp.sympify(v)) for k, v in (parameters or {}).items()}, description)


def describe_system(system: Any, *, kind: str, parameters: Mapping[str, object] | None = None,
                    description: str = "") -> SystemInfo:
    """Text and LaTeX of a vector field (``x' = f``), a map (``x+ = F``) or a
    sampled loop (its plant ``x' = f(x, u, w)`` and law ``u = law(x)``)."""

    plant = getattr(getattr(system, "zoh", None), "plant", None)
    if plant is not None:
        state = plant.state
        lhs = [sp.Symbol(f"{s.name}'") for s in state] + list(plant.controls)
        rhs = list(plant.rhs) + [system.law[u] for u in plant.controls]
    elif hasattr(system, "rhs"):
        state, rhs = system.state, list(system.rhs)
        lhs = [sp.Symbol(f"{s.name}'") for s in state]
    else:
        state, rhs = system.state, list(system.update)
        lhs = [sp.Symbol(f"{s.name}+") for s in state]
    return describe(kind, lhs, rhs, state=state, parameters=parameters, description=description)


@dataclass(frozen=True)
class Study:
    id: str
    title: str
    system: SystemInfo
    results: tuple[Any, ...]  # engine.verify.Result
    figures: Mapping[str, Mapping[str, Any]] = field(default_factory=dict)
    summary: str = ""


def _queries(result) -> list[tuple[Any, str]]:
    if result.decided is None:
        return []
    return [(q, ROLE_CONDITION) for q in result.decided.queries] + [(q, ROLE_WITNESS) for q in result.decided.witnesses]


def _claim(result, figures: Mapping[str, Any], files: dict[str, str]) -> dict[str, Any]:
    queries = []
    for query, role in _queries(result):
        spec = QuerySpec(query.id, result.id, query.logic, query.sha256, query_path(query.id),
                         query.meaning, query.unsat_means, text=query.text, role=role)
        if spec.path in files and files[spec.path] != query.text:
            raise ValueError(f"two different queries share the id {query.id}")
        files[spec.path] = query.text
        payload = spec.to_dict()
        del payload["claimId"]
        queries.append(payload)
    decided = result.decided
    return {
        "id": result.id,
        "kind": result.kind,
        "statement": result.statement,
        "reduction": result.reduction,
        "sideConditions": list(result.side_conditions),
        "standing": result.standing,
        "vacuity": result.vacuity,
        "disagreement": False if decided is None else decided.standing.disagreement,
        "conditions": [] if decided is None else [
            {"query": c.query_id, "standing": c.standing, "detail": c.detail} for c in decided.standing.conditions
        ],
        "queries": queries,
        "verdicts": [] if decided is None else [VerdictSpec.from_verdict(v).to_dict() for v in decided.verdicts],
        "counterexample": None if result.counterexample is None else dict(result.counterexample),
        "evidence": dict(result.evidence),
        "parts": [_claim(p, figures, files) for p in result.parts],
        "figure": figures.get(result.id),
    }


def study_payload(study: Study) -> tuple[dict[str, Any], dict[str, str]]:
    """``(result.json payload, {smt path: text})``."""

    files: dict[str, str] = {}
    def ids(results):
        return {i for r in results for i in (r.id, *ids(r.parts))}

    unknown = set(study.figures) - ids(study.results)
    if unknown:
        raise ValueError(f"figures for unknown claims: {sorted(unknown)}")
    payload = {
        "schema": SCHEMA,
        "study": {"id": study.id, "title": study.title, "summary": study.summary},
        "system": study.system.to_dict(),
        "claims": [_claim(r, study.figures, files) for r in study.results],
    }
    validate_payload(payload, files)
    return payload, files


def _json(payload: Any) -> str:
    return json.dumps(payload, indent=1, sort_keys=True, ensure_ascii=False) + "\n"


def write_study(study: Study, directory: Path) -> Path:
    """Write ``directory/result.json`` and ``directory/smt/*.smt2``; returns the json path."""

    payload, files = study_payload(study)
    directory = Path(directory)
    (directory / "smt").mkdir(parents=True, exist_ok=True)
    for old in (directory / "smt").glob("*.smt2"):
        if f"smt/{old.name}" not in files:
            old.unlink()
    for path, text in sorted(files.items()):
        (directory / path).write_text(text, encoding="utf-8")
    target = directory / RESULT_FILENAME
    target.write_text(_json(payload), encoding="utf-8")
    return target


class _Verdict:
    """Duck-typed verdict for :func:`engine.smt.standing.claim_standing`."""

    def __init__(self, spec: VerdictSpec) -> None:
        self.query_id, self.solver, self.result, self.model_validated = (
            spec.query_id, spec.solver, spec.result, spec.model_validated)


def _check_claim(claim: Mapping[str, Any], files: Mapping[str, str], seen: set[str]) -> tuple[str, str]:
    cid = claim["id"]
    validate_query_id(cid)
    queries = [QuerySpec.from_dict({**q, "claimId": cid}) for q in claim["queries"]]
    verdicts = [VerdictSpec.from_dict(v) for v in claim["verdicts"]]
    for q in queries:
        if q.id in seen:
            raise ValueError(f"query {q.id} appears twice in the package")
        seen.add(q.id)
        text = files.get(q.path)
        if text is None or sha256_text(text) != q.sha256:
            raise ValueError(f"query file {q.path} is missing or does not match its sha256")
    ids = {q.id for q in queries}
    if any(v.query_id not in ids for v in verdicts):
        raise ValueError(f"claim {cid} has a verdict for a query it does not pose")
    conditions = [q.id for q in queries if q.role == ROLE_CONDITION]
    witnesses = [q.id for q in queries if q.role == ROLE_WITNESS]
    parts = [_check_claim(p, files, seen) for p in claim["parts"]]
    if conditions:
        if parts:
            raise ValueError(f"claim {cid} has both conditions and parts")
        computed = claim_standing(conditions, [_Verdict(v) for v in verdicts], witnesses)
        expected = (computed.standing, computed.vacuity, computed.disagreement)
        recorded_conditions = [(c["query"], c["standing"]) for c in claim["conditions"]]
        if recorded_conditions != [(c.query_id, c.standing) for c in computed.conditions]:
            raise ValueError(f"claim {cid} records condition standings its verdicts do not give")
    else:
        if witnesses or verdicts or claim["conditions"]:
            raise ValueError(f"claim {cid} has verdicts but no conditions")
        expected = (*compound_standing(parts), False)
    recorded = (claim["standing"], claim["vacuity"], claim["disagreement"])
    if recorded != expected:
        raise ValueError(f"claim {cid} records {recorded} but its verdicts give {expected}")
    return claim["standing"], claim["vacuity"]


def validate_payload(payload: Mapping[str, Any], files: Mapping[str, str]) -> None:
    """Reject a payload whose files, standings or vacuity do not reconstruct."""

    if payload.get("schema") != SCHEMA:
        raise ValueError(f"expected schema {SCHEMA!r}, got {payload.get('schema')!r}")
    seen: set[str] = set()
    for claim in payload["claims"]:
        _check_claim(claim, files, seen)
    stray = set(files) - {query_path(q) for q in seen}
    if stray:
        raise ValueError(f"package has query files no claim poses: {sorted(stray)}")


def read_study(directory: Path) -> dict[str, Any]:
    """Load ``result.json`` and its ``.smt2`` files, re-checking everything."""

    directory = Path(directory)
    payload = json.loads((directory / RESULT_FILENAME).read_text(encoding="utf-8"))
    files = {f"smt/{p.name}": p.read_text(encoding="utf-8") for p in sorted((directory / "smt").glob("*.smt2"))}
    validate_payload(payload, files)
    return payload


def write_index(directory: Path, study_ids: Sequence[str], *, regenerate: str = "") -> Path:
    """Write ``directory/index.json`` listing the packages ``directory/<id>/`` (each re-checked on read).

    One entry per study in ``study_ids`` order that has a package: id, title,
    summary, path, number of top-level claims and how many have each standing.
    """

    directory = Path(directory)
    studies = []
    for study_id in study_ids:
        if not (directory / study_id / RESULT_FILENAME).exists():
            continue
        payload = read_study(directory / study_id)
        counts: dict[str, int] = {}
        for claim in payload["claims"]:
            counts[claim["standing"]] = counts.get(claim["standing"], 0) + 1
        studies.append({
            **payload["study"],
            "path": f"{study_id}/{RESULT_FILENAME}",
            "claims": len(payload["claims"]),
            "standings": counts,
        })
    target = directory / INDEX_FILENAME
    target.write_text(_json({"schema": INDEX_SCHEMA, "regenerate": regenerate, "studies": studies}), encoding="utf-8")
    return target


__all__ = ["INDEX_FILENAME", "INDEX_SCHEMA", "RESULT_FILENAME", "SCHEMA", "Study", "SystemInfo", "describe", "describe_system", "read_study",
           "study_payload", "validate_payload", "write_index", "write_study"]
