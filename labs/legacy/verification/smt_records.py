"""verification-problem/v4 claim records (legacy IR).

A :class:`ClaimSpec` groups conditions and records the standing computed in
Python by :mod:`engine.smt.standing`; :func:`validate_smt_records`
recomputes every standing from the stored verdicts and rejects any mismatch.
The query and verdict records are the core ones (:mod:`engine.smt.records`).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Mapping, Sequence

from engine.smt.query import validate_query_id
from engine.smt.records import ROLE_CONDITION, ROLE_WITNESS, QuerySpec, VerdictSpec, _req
from engine.smt.standing import STANDINGS, VACUITIES, VACUITY_NOT_ASSESSED, claim_standing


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


__all__ = ["ClaimSpec", "validate_smt_records"]
