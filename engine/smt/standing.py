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

**Vacuity.** Contradictory hypotheses make every condition ``unsat``, so a
claim could be "closed" about an empty set. A claim therefore names
*witness* queries (its hypotheses alone, e.g. the initial set for an
invariant claim); it is ``non-vacuous`` only when every witness has a
validated model (and no solver says ``unsat``), ``vacuous`` when some witness
is ``unsat``, otherwise ``unchecked``. A claim that would be ``closed`` or
``closed-by-both`` but is not ``non-vacuous`` is reported ``open`` with that
vacuity flag. Refutations are unaffected: a validated counterexample already
satisfies its condition's hypotheses. A result made of separately decided parts (an envelope's probes) is a
survey, not a claim: :func:`compound_standing` gives it ``surveyed`` (every
part decided) or ``open``, never a claim standing. ``claim_standing`` without
``witness_ids`` is the bare condition algebra (vacuity ``not-assessed``);
every reporting path (``decide``, the v4 records) passes witness ids.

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
# A compound result (a survey of separately decided parts) is not a claim and
# never carries a claim standing: it is ``surveyed`` or ``open``.
STANDING_SURVEYED = "surveyed"
COMPOUND_STANDINGS = (STANDING_SURVEYED, STANDING_OPEN)
_STRENGTH = {STANDING_OPEN: 0, STANDING_CLOSED: 1, STANDING_CLOSED_BY_BOTH: 2}
VACUITY_NON_VACUOUS = "non-vacuous"
VACUITY_VACUOUS = "vacuous"
VACUITY_UNCHECKED = "unchecked"
VACUITY_NOT_ASSESSED = "not-assessed"
VACUITIES = (VACUITY_NON_VACUOUS, VACUITY_VACUOUS, VACUITY_UNCHECKED, VACUITY_NOT_ASSESSED)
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
class WitnessStanding:
    """Whether one witness query (a claim's hypotheses alone) is satisfiable."""

    query_id: str
    vacuity: str
    disagreement: bool = False
    detail: str = ""

    def __post_init__(self) -> None:
        if self.vacuity not in (VACUITY_NON_VACUOUS, VACUITY_VACUOUS, VACUITY_UNCHECKED):
            raise ValueError("witness vacuity must be non-vacuous, vacuous or unchecked")


@dataclass(frozen=True)
class ClaimStanding:
    standing: str
    disagreement: bool
    conditions: tuple[ConditionStanding, ...]
    vacuity: str = VACUITY_NOT_ASSESSED
    witnesses: tuple[WitnessStanding, ...] = ()

    def __post_init__(self) -> None:
        if self.standing not in STANDINGS:
            raise ValueError(f"standing must be one of {STANDINGS}")
        if not self.conditions:
            raise ValueError("a claim must have at least one condition")
        if self.vacuity not in VACUITIES:
            raise ValueError(f"vacuity must be one of {VACUITIES}")
        closed = self.standing in (STANDING_CLOSED, STANDING_CLOSED_BY_BOTH)
        if closed and self.vacuity not in (VACUITY_NON_VACUOUS, VACUITY_NOT_ASSESSED):
            raise ValueError("a claim without a non-vacuity witness cannot be closed")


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


def witness_standing(query_id: str, verdicts: Iterable[Any]) -> WitnessStanding:
    """Non-vacuity evidence from the verdicts on one witness query."""

    verdicts = [v for v in verdicts if v.query_id == query_id]
    solvers = [v.solver for v in verdicts]
    if len(solvers) != len(set(solvers)):
        raise ValueError(f"witness {query_id} has more than one verdict per solver")
    unsat = sorted(v.solver for v in verdicts if v.result == "unsat")
    sat = [v for v in verdicts if v.result == "sat"]
    validated = sorted(v.solver for v in sat if v.model_validated)
    if unsat and sat:
        return WitnessStanding(
            query_id,
            VACUITY_UNCHECKED,
            disagreement=True,
            detail="SOLVER DISAGREEMENT on the witness: unsat from " + ", ".join(unsat),
        )
    if validated:
        return WitnessStanding(query_id, VACUITY_NON_VACUOUS, detail="validated model from " + ", ".join(validated))
    if unsat:
        return WitnessStanding(query_id, VACUITY_VACUOUS, detail="hypotheses unsat per " + ", ".join(unsat))
    return WitnessStanding(query_id, VACUITY_UNCHECKED, detail="no validated witness model")


def claim_standing(
    query_ids: Sequence[str],
    verdicts: Iterable[Any],
    witness_ids: Sequence[str] | None = None,
) -> ClaimStanding:
    """The weakest standing over a claim's conditions; any refutation refutes.

    With ``witness_ids`` (possibly empty) a claim is closed only if it is
    non-vacuous; see the module docstring.
    """

    if not query_ids:
        raise ValueError("a claim must have at least one condition")
    verdicts = list(verdicts)
    conditions = tuple(condition_standing(qid, verdicts) for qid in query_ids)
    disagreement = any(c.disagreement for c in conditions)
    if any(c.standing == STANDING_REFUTED for c in conditions):
        weakest = STANDING_REFUTED
    else:
        weakest = min((c.standing for c in conditions), key=_STRENGTH.__getitem__)
    if witness_ids is None:
        return ClaimStanding(weakest, disagreement, conditions)
    if set(witness_ids) & set(query_ids):
        raise ValueError("a witness query cannot also be a condition")
    witnesses = tuple(witness_standing(wid, verdicts) for wid in witness_ids)
    disagreement = disagreement or any(w.disagreement for w in witnesses)
    if not witnesses:
        vacuity = VACUITY_UNCHECKED
    elif any(w.vacuity == VACUITY_VACUOUS for w in witnesses):
        vacuity = VACUITY_VACUOUS
    elif all(w.vacuity == VACUITY_NON_VACUOUS for w in witnesses):
        vacuity = VACUITY_NON_VACUOUS
    else:
        vacuity = VACUITY_UNCHECKED
    if weakest in (STANDING_CLOSED, STANDING_CLOSED_BY_BOTH) and vacuity != VACUITY_NON_VACUOUS:
        weakest = STANDING_OPEN
    return ClaimStanding(weakest, disagreement, conditions, vacuity, witnesses)


def compound_standing(parts: Sequence[tuple[str, str]]) -> tuple[str, str]:
    """``(standing, vacuity)`` of a result made of separately decided parts
    (the probes of an envelope).

    A survey is not a claim: it asserts nothing beyond its parts, each of
    which keeps its own standing (``closed``/``closed-by-both`` for a value
    decided safe, ``refuted`` for a value decided unsafe by a replayed trace).
    Its standing is ``surveyed`` when every part is decided and ``open`` when
    any part is open or there are none. It is never ``closed`` or ``refuted``.
    Vacuity: ``vacuous`` if any part is, ``non-vacuous`` if all are, else
    ``unchecked``; a survey with a part that is not non-vacuous is ``open``.
    """

    standings = [s for s, _ in parts]
    vacuities = [v for _, v in parts]
    decided = (STANDING_CLOSED, STANDING_CLOSED_BY_BOTH, STANDING_REFUTED)
    if parts and all(s in decided for s in standings):
        standing = STANDING_SURVEYED
    else:
        standing = STANDING_OPEN
    if VACUITY_VACUOUS in vacuities:
        vacuity = VACUITY_VACUOUS
    elif parts and all(v == VACUITY_NON_VACUOUS for v in vacuities):
        vacuity = VACUITY_NON_VACUOUS
    else:
        vacuity = VACUITY_UNCHECKED
    if vacuity != VACUITY_NON_VACUOUS:
        standing = STANDING_OPEN
    return standing, vacuity


__all__ = [
    "COMPOUND_STANDINGS",
    "ClaimStanding",
    "ConditionStanding",
    "STANDINGS",
    "STANDING_CLOSED",
    "STANDING_CLOSED_BY_BOTH",
    "STANDING_OPEN",
    "STANDING_REFUTED",
    "STANDING_SURVEYED",
    "VACUITIES",
    "VACUITY_NON_VACUOUS",
    "VACUITY_NOT_ASSESSED",
    "VACUITY_UNCHECKED",
    "VACUITY_VACUOUS",
    "WitnessStanding",
    "claim_standing",
    "compound_standing",
    "condition_standing",
    "witness_standing",
]
