"""verification-problem/v4 SMT records: queries, verdicts and claims.

Additive to v3. A :class:`QuerySpec` names one SMT-LIB 2 file shipped inside
the package (``path``, relative to the package directory, with its sha256).
A :class:`VerdictSpec` is one solver's stored answer. A :class:`ClaimSpec`
groups conditions and records the standing computed in Python by
:mod:`engine.smt.standing`; :func:`validate_smt_records` recomputes every
standing from the stored verdicts and rejects any mismatch, so a recorded
``closed`` or ``refuted`` is always reconstructible from the verdicts.

A claim also names witness queries (``role: "witness"``): its hypotheses
alone, whose validated ``sat`` model is the stored evidence that the claim is
non-vacuous. A claim is ``closed`` only when its recomputed ``vacuity`` is
``non-vacuous``.

Wall-clock time is deliberately not stored (generated packages must be
deterministic); ``resourceUsage`` is the solver's own deterministic count.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Mapping, Sequence

from engine.smt.query import is_rational_text, sha256_text, validate_query_id
from engine.smt.standing import STANDINGS, VACUITIES, VACUITY_NOT_ASSESSED, claim_standing

_LOGICS = ("QF_LRA", "QF_NRA")
_RESULTS = ("unsat", "sat", "unknown")
_SOLVERS = ("z3", "cvc5")
ROLE_CONDITION = "condition"
ROLE_WITNESS = "witness"
_ROLES = (ROLE_CONDITION, ROLE_WITNESS)


def _req(data: Mapping[str, Any], key: str) -> Any:
    if not isinstance(data, Mapping) or key not in data:
        raise ValueError(f"SMT record payload missing required key {key!r}")
    return data[key]


def query_path(query_id: str) -> str:
    """The package-relative ``.smt2`` path for a query id."""

    return "smt/" + query_id.replace(":", "--") + ".smt2"


@dataclass(frozen=True)
class QuerySpec:
    id: str
    claim_id: str
    logic: str
    sha256: str
    path: str
    meaning: str
    unsat_means: str
    obligation_id: str | None = None
    # The SMT-LIB text itself lives in the package file, not in the IR JSON.
    text: str | None = field(default=None, compare=False, repr=False)
    # "condition" (unsat means it holds) or "witness" (sat with a validated
    # model shows the claim's hypotheses are non-empty).
    role: str = ROLE_CONDITION

    def __post_init__(self) -> None:
        validate_query_id(self.id)
        if self.role not in _ROLES:
            raise ValueError(f"query {self.id} role must be one of {_ROLES}")
        if self.logic not in _LOGICS:
            raise ValueError(f"query {self.id} logic must be one of {_LOGICS}")
        if len(self.sha256) != 64:
            raise ValueError(f"query {self.id} sha256 is invalid")
        if self.path != query_path(self.id):
            raise ValueError(f"query {self.id} path must be {query_path(self.id)!r}")
        if not self.meaning or not self.unsat_means or not self.claim_id:
            raise ValueError(f"query {self.id} needs a claim, a meaning and an unsat note")
        if self.text is not None and sha256_text(self.text) != self.sha256:
            raise ValueError(f"query {self.id} text does not match its sha256")

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": self.id,
            "claimId": self.claim_id,
            "logic": self.logic,
            "sha256": self.sha256,
            "path": self.path,
            "meaning": self.meaning,
            "unsatMeans": self.unsat_means,
            "role": self.role,
        }
        if self.obligation_id is not None:
            payload["obligationId"] = self.obligation_id
        return payload

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "QuerySpec":
        return cls(
            id=_req(data, "id"),
            claim_id=_req(data, "claimId"),
            logic=_req(data, "logic"),
            sha256=_req(data, "sha256"),
            path=_req(data, "path"),
            meaning=_req(data, "meaning"),
            unsat_means=_req(data, "unsatMeans"),
            obligation_id=data.get("obligationId"),
            role=data.get("role", ROLE_CONDITION),
        )


@dataclass(frozen=True)
class VerdictSpec:
    query_id: str
    solver: str
    version: str
    result: str
    model: tuple[tuple[str, str], ...] | None = None
    model_validated: bool = False
    resource_usage: int | None = None
    reason: str = ""

    def __post_init__(self) -> None:
        if self.solver not in _SOLVERS:
            raise ValueError(f"verdict solver must be one of {_SOLVERS}")
        if self.result not in _RESULTS:
            raise ValueError(f"verdict result must be one of {_RESULTS}")
        if not self.version:
            raise ValueError("verdict solver version is required")
        if self.result != "sat" and (self.model is not None or self.model_validated):
            raise ValueError("only a sat verdict may carry a model")
        if self.model_validated and (
            self.model is None or not all(is_rational_text(v) for _, v in self.model)
        ):
            raise ValueError("a validated model must be present and exactly rational")
        if self.result == "unknown" and not self.reason:
            raise ValueError("an unknown verdict must state a reason")

    @classmethod
    def from_verdict(cls, verdict: Any) -> "VerdictSpec":
        return cls(
            query_id=verdict.query_id,
            solver=verdict.solver,
            version=verdict.version,
            result=verdict.result,
            model=verdict.model,
            model_validated=verdict.model_validated,
            resource_usage=verdict.resource_usage,
            reason=verdict.reason,
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "queryId": self.query_id,
            "solver": self.solver,
            "version": self.version,
            "result": self.result,
            "model": None if self.model is None else dict(self.model),
            "modelValidated": self.model_validated,
            "resourceUsage": self.resource_usage,
            "reason": self.reason,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "VerdictSpec":
        model = data.get("model")
        if model is not None and not isinstance(model, Mapping):
            raise ValueError("verdict model must be a mapping")
        return cls(
            query_id=_req(data, "queryId"),
            solver=_req(data, "solver"),
            version=_req(data, "version"),
            result=_req(data, "result"),
            model=None if model is None else tuple(sorted((str(k), str(v)) for k, v in model.items())),
            model_validated=bool(data.get("modelValidated", False)),
            resource_usage=data.get("resourceUsage"),
            reason=data.get("reason", ""),
        )


@dataclass(frozen=True)
class ClaimSpec:
    """A claim, the textbook reduction to its conditions, and its standing."""

    id: str
    statement: str
    reduction: str
    query_ids: tuple[str, ...]
    standing: str
    condition_standings: tuple[tuple[str, str], ...]
    disagreement: bool = False
    evidence: Mapping[str, Any] | None = None
    witness_query_ids: tuple[str, ...] = ()
    vacuity: str = "unchecked"

    def __post_init__(self) -> None:
        validate_query_id(self.id)
        if self.vacuity not in VACUITIES or self.vacuity == VACUITY_NOT_ASSESSED:
            raise ValueError(f"claim {self.id} vacuity must be non-vacuous, vacuous or unchecked")
        if set(self.witness_query_ids) & set(self.query_ids):
            raise ValueError(f"claim {self.id} witnesses cannot also be conditions")
        if not self.statement or not self.reduction:
            raise ValueError(f"claim {self.id} needs a statement and a reduction")
        if not self.query_ids or len(set(self.query_ids)) != len(self.query_ids):
            raise ValueError(f"claim {self.id} needs unique conditions")
        if self.standing not in STANDINGS:
            raise ValueError(f"claim {self.id} standing must be one of {STANDINGS}")
        if tuple(q for q, _ in self.condition_standings) != self.query_ids:
            raise ValueError(f"claim {self.id} condition standings must follow its queries")

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": self.id,
            "statement": self.statement,
            "reduction": self.reduction,
            "queryIds": list(self.query_ids),
            "standing": self.standing,
            "conditionStandings": dict(self.condition_standings),
            "disagreement": self.disagreement,
            "witnessQueryIds": list(self.witness_query_ids),
            "vacuity": self.vacuity,
        }
        if self.evidence is not None:
            payload["evidence"] = dict(self.evidence)
        return payload

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "ClaimSpec":
        query_ids = tuple(_req(data, "queryIds"))
        standings = data.get("conditionStandings", {})
        if not isinstance(standings, Mapping) or set(standings) != set(query_ids):
            raise ValueError(f"claim {data.get('id')} condition standings must cover its queries")
        evidence = data.get("evidence")
        return cls(
            id=_req(data, "id"),
            statement=_req(data, "statement"),
            reduction=_req(data, "reduction"),
            query_ids=query_ids,
            standing=_req(data, "standing"),
            condition_standings=tuple((q, standings[q]) for q in query_ids),
            disagreement=bool(data.get("disagreement", False)),
            evidence=None if evidence is None else dict(evidence),
            witness_query_ids=tuple(data.get("witnessQueryIds", ())),
            vacuity=data.get("vacuity", "unchecked"),
        )


def validate_smt_records(
    queries: Sequence[QuerySpec],
    verdicts: Sequence[VerdictSpec],
    claims: Sequence[ClaimSpec],
    obligation_ids: set[str],
) -> None:
    """Cross-link checks and standing recomputation for v4 SMT records."""

    query_ids = [q.id for q in queries]
    if len(set(query_ids)) != len(query_ids):
        raise ValueError("query ids must be unique")
    claim_ids = [c.id for c in claims]
    if len(set(claim_ids)) != len(claim_ids):
        raise ValueError("claim ids must be unique")
    by_claim: dict[str, list[str]] = {}
    roles = {q.id: q.role for q in queries}
    for query in queries:
        if query.obligation_id is not None and query.obligation_id not in obligation_ids:
            raise ValueError(f"query {query.id} references unknown obligation {query.obligation_id}")
        if query.claim_id not in claim_ids:
            raise ValueError(f"query {query.id} references unknown claim {query.claim_id}")
        by_claim.setdefault(query.claim_id, []).append(query.id)
    seen: set[tuple[str, str]] = set()
    for verdict in verdicts:
        if verdict.query_id not in query_ids:
            raise ValueError(f"verdict references unknown query {verdict.query_id}")
        key = (verdict.query_id, verdict.solver)
        if key in seen:
            raise ValueError(f"more than one {verdict.solver} verdict for {verdict.query_id}")
        seen.add(key)
    for claim in claims:
        expected = [*claim.query_ids, *claim.witness_query_ids]
        if sorted(expected) != sorted(by_claim.get(claim.id, [])):
            raise ValueError(f"claim {claim.id} conditions and witnesses must be exactly its queries")
        if any(roles[q] != ROLE_CONDITION for q in claim.query_ids) or any(
            roles[q] != ROLE_WITNESS for q in claim.witness_query_ids
        ):
            raise ValueError(f"claim {claim.id} query roles do not match conditions and witnesses")
        computed = claim_standing(claim.query_ids, verdicts, claim.witness_query_ids)
        if claim.vacuity != computed.vacuity:
            raise ValueError(
                f"claim {claim.id} records vacuity {claim.vacuity!r} but its witness "
                f"verdicts give {computed.vacuity!r}"
            )
        recorded = dict(claim.condition_standings)
        for condition in computed.conditions:
            if recorded[condition.query_id] != condition.standing:
                raise ValueError(
                    f"claim {claim.id} records {recorded[condition.query_id]!r} for "
                    f"{condition.query_id} but its verdicts give {condition.standing!r}"
                )
        if claim.standing != computed.standing or claim.disagreement != computed.disagreement:
            raise ValueError(
                f"claim {claim.id} records standing {claim.standing!r} but its verdicts "
                f"give {computed.standing!r}"
            )


__all__ = [
    "ROLE_CONDITION",
    "ROLE_WITNESS",
    "ClaimSpec",
    "QuerySpec",
    "VerdictSpec",
    "query_path",
    "validate_smt_records",
]
