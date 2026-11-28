"""SMT records shared by the packages: queries and stored verdicts.

A :class:`QuerySpec` names one SMT-LIB 2 file shipped inside a package
(``path``, relative to the package directory, with its sha256) and its role:
``condition`` (``unsat`` means it holds) or ``witness`` (a validated ``sat``
model shows the claim's hypotheses are non-empty). A :class:`VerdictSpec` is
one solver's stored answer. Standings are never trusted from a file: readers
recompute them from these verdicts with :mod:`engine.smt.standing`
(``engine/package.py``; the legacy v4 IR in ``labs/legacy``).

Wall-clock time is deliberately not stored (generated packages must be
deterministic); ``resourceUsage`` is the solver's own deterministic count.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Mapping, Sequence

from engine.smt.query import is_rational_text, sha256_text, validate_query_id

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


__all__ = [
    "ROLE_CONDITION",
    "ROLE_WITNESS",
    "QuerySpec",
    "VerdictSpec",
    "query_path",
]
