"""Standing of conditions and claims, computed from solver verdicts.

Per condition (one query):

- ``refuted``: at least one solver returned a *validated* model and no solver
  returned ``unsat``;
- ``closed-by-both``: Z3 and cvc5 both returned ``unsat``;
- ``closed``: exactly one solver returned ``unsat`` and every other solver
  returned ``unknown`` or was not run;
- ``open``: everything else -- ``unknown``, an unvalidated ``sat``, or a
  disagreement.

A disagreement is any ``unsat`` together with any ``sat`` (validated or not).
It is never resolved: the condition is ``open`` and ``disagreement`` is set
so callers can surface it loudly.

Per claim: any refuted condition refutes the claim (the claim is the
conjunction of its conditions); otherwise its standing is the weakest of its
conditions (``open`` < ``closed`` < ``closed-by-both``). ``closed`` and
``closed-by-both`` mean every condition's query was answered ``unsat`` by the
named solver(s); they are solver results about the stated queries, not proofs
checked by an independent kernel.

This module takes duck-typed verdict records (``solver``, ``result``,
``model_validated``) so the package layer can recompute standing from stored
verdicts without importing any solver.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Iterable, Mapping, Sequence

STANDING_REFUTED = "refuted"
STANDING_OPEN = "open"
STANDING_CLOSED = "closed"
STANDING_CLOSED_BY_BOTH = "closed-by-both"
STANDINGS = (STANDING_REFUTED, STANDING_OPEN, STANDING_CLOSED, STANDING_CLOSED_BY_BOTH)
_STRENGTH = {STANDING_OPEN: 0, STANDING_CLOSED: 1, STANDING_CLOSED_BY_BOTH: 2}
_BOTH = frozenset({"z3", "cvc5"})


@dataclass(frozen=True)
class ConditionStanding:
    query_id: str
    standing: str
    disagreement: bool = False
    detail: str = ""

    def __post_init__(self) -> None:
        if self.standing not in STANDINGS:
            raise ValueError(f"standing must be one of {STANDINGS}")
        if self.disagreement and self.standing != STANDING_OPEN:
            raise ValueError("a disagreement can only leave a condition open")


@dataclass(frozen=True)
class ClaimStanding:
    standing: str
    disagreement: bool
    conditions: tuple[ConditionStanding, ...]

    def __post_init__(self) -> None:
        if self.standing not in STANDINGS:
            raise ValueError(f"standing must be one of {STANDINGS}")
        if not self.conditions:
            raise ValueError("a claim must have at least one condition")


def condition_standing(query_id: str, verdicts: Iterable[Any]) -> ConditionStanding:
    """Standing of one condition from the verdicts recorded for its query."""

    verdicts = [v for v in verdicts if v.query_id == query_id]
    solvers = [v.solver for v in verdicts]
    if len(solvers) != len(set(solvers)):
        raise ValueError(f"query {query_id} has more than one verdict per solver")
    unsat = {v.solver for v in verdicts if v.result == "unsat"}
    sat = [v for v in verdicts if v.result == "sat"]
    validated = {v.solver for v in sat if v.model_validated}
    if unsat and sat:
        return ConditionStanding(
            query_id,
            STANDING_OPEN,
            disagreement=True,
            detail=(
                "SOLVER DISAGREEMENT: unsat from "
                + ", ".join(sorted(unsat))
                + "; sat from "
                + ", ".join(sorted(v.solver for v in sat))
                + (" (validated model)" if validated else " (unvalidated model)")
            ),
        )
    if validated:
        return ConditionStanding(
            query_id, STANDING_REFUTED, detail="validated model from " + ", ".join(sorted(validated))
        )
    if unsat >= _BOTH:
        return ConditionStanding(query_id, STANDING_CLOSED_BY_BOTH, detail="unsat from z3 and cvc5")
    if unsat:
        return ConditionStanding(query_id, STANDING_CLOSED, detail="unsat from " + ", ".join(sorted(unsat)))
    if sat:
        return ConditionStanding(query_id, STANDING_OPEN, detail="sat without a validated model")
    if verdicts:
        return ConditionStanding(query_id, STANDING_OPEN, detail="no solver decided the query")
    return ConditionStanding(query_id, STANDING_OPEN, detail="no solver was run")


def claim_standing(query_ids: Sequence[str], verdicts: Iterable[Any]) -> ClaimStanding:
    """The weakest standing over a claim's conditions; any refutation refutes."""

    if not query_ids:
        raise ValueError("a claim must have at least one condition")
    verdicts = list(verdicts)
    conditions = tuple(condition_standing(qid, verdicts) for qid in query_ids)
    disagreement = any(c.disagreement for c in conditions)
    if any(c.standing == STANDING_REFUTED for c in conditions):
        return ClaimStanding(STANDING_REFUTED, disagreement, conditions)
    weakest = min((c.standing for c in conditions), key=_STRENGTH.__getitem__)
    return ClaimStanding(weakest, disagreement, conditions)


def standing_by_query(standing: ClaimStanding) -> Mapping[str, str]:
    return {c.query_id: c.standing for c in standing.conditions}


__all__ = [
    "ClaimStanding",
    "ConditionStanding",
    "STANDINGS",
    "STANDING_CLOSED",
    "STANDING_CLOSED_BY_BOTH",
    "STANDING_OPEN",
    "STANDING_REFUTED",
    "claim_standing",
    "condition_standing",
    "standing_by_query",
]
