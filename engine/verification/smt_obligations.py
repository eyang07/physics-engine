"""Bridge between the verification IR and the SMT core.

:func:`obligation_condition` poses an exported obligation exactly as stated
-- its region, its listed assumptions, its claim -- as one SMT query, so the
query checks the package's own lemma rather than a re-derivation.
:func:`claim_records` turns decided conditions into v4 IR records and
:func:`with_smt_claims` attaches them to a problem.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from fractions import Fraction
from typing import Any, Mapping, Sequence

import sympy as sp

from engine.smt.query import Query, build_condition
from engine.verification.ir import ExpressionSpec, VerificationProblem
from engine.verification.smt_records import ClaimSpec, QuerySpec, VerdictSpec, query_path

_RELATIONS = {"<=": sp.Le, "<": sp.Lt, ">=": sp.Ge, ">": sp.Gt, "=": sp.Eq, "!=": sp.Ne}


def _expression(spec: ExpressionSpec) -> sp.Basic:
    if spec.format != "sympy-srepr":
        raise ValueError(f"cannot decode expression format {spec.format!r}")
    return sp.sympify(spec.source)


def _exact(value: float) -> sp.Rational:
    # Fraction(float) is the exact binary value of the stored float.
    return sp.Rational(Fraction(value))


def _relation(lhs: sp.Basic, comparison: str, rhs: float) -> sp.Basic:
    return _RELATIONS[comparison](lhs, _exact(rhs))


def obligation_condition(
    problem: VerificationProblem,
    obligation_id: str,
    *,
    query_id: str | None = None,
    meaning: str | None = None,
) -> tuple[Query, ...]:
    """The obligation's region and assumptions imply its claim, as queries."""

    obligation = next((o for o in problem.obligations if o.id == obligation_id), None)
    if obligation is None:
        raise ValueError(f"unknown obligation {obligation_id!r}")
    if obligation.excluded_points:
        raise ValueError("obligations with excluded points are not lowered yet")
    if problem.parameters:
        raise ValueError("problems with free parameters are not lowered yet")
    hypotheses: list[sp.Basic] = []
    if obligation.region_id is not None:
        region = next(r for r in problem.regions if r.id == obligation.region_id)
        hypotheses.append(sp.Le(_expression(region.expression), _exact(region.level)))
    assumptions = {a.id: a for a in problem.assumptions}
    for assumption_id in obligation.assumption_ids:
        a = assumptions[assumption_id]
        hypotheses.append(_relation(_expression(a.expression), a.comparison, a.rhs))
    if any(h is sp.false for h in hypotheses):
        raise ValueError(f"obligation {obligation_id} has a false hypothesis; it would hold vacuously")
    claim = _relation(_expression(obligation.expression), obligation.comparison, obligation.rhs)
    return build_condition(
        query_id or f"lemma:{obligation_id}",
        hypotheses=hypotheses,
        claim=claim,
        meaning=meaning or obligation.description or obligation.name,
    )


@dataclass(frozen=True)
class ClaimRecords:
    queries: tuple[QuerySpec, ...]
    verdicts: tuple[VerdictSpec, ...]
    claim: ClaimSpec


def claim_records(
    claim_id: str,
    *,
    statement: str,
    reduction: str,
    decided: Any,
    obligation_ids: Mapping[str, str] | None = None,
    evidence: Mapping[str, Any] | None = None,
) -> ClaimRecords:
    """IR records for one claim from a ``DecidedConditions`` result."""

    obligation_ids = dict(obligation_ids or {})
    queries = tuple(
        QuerySpec(
            id=q.id,
            claim_id=claim_id,
            logic=q.logic,
            sha256=q.sha256,
            path=query_path(q.id),
            meaning=q.meaning,
            unsat_means=q.unsat_means,
            obligation_id=obligation_ids.get(q.id),
            text=q.text,
        )
        for q in decided.queries
    )
    standing = decided.standing
    claim = ClaimSpec(
        id=claim_id,
        statement=statement,
        reduction=reduction,
        query_ids=tuple(q.id for q in queries),
        standing=standing.standing,
        condition_standings=tuple((c.query_id, c.standing) for c in standing.conditions),
        disagreement=standing.disagreement,
        evidence=None if evidence is None else dict(evidence),
    )
    verdicts = tuple(VerdictSpec.from_verdict(v) for v in decided.verdicts)
    return ClaimRecords(queries, verdicts, claim)


def with_smt_claims(
    problem: VerificationProblem, records: Sequence[ClaimRecords]
) -> VerificationProblem:
    """A copy of ``problem`` carrying the given claims (validated on build)."""

    return replace(
        problem,
        queries=problem.queries + tuple(q for r in records for q in r.queries),
        verdicts=problem.verdicts + tuple(v for r in records for v in r.verdicts),
        claims=problem.claims + tuple(r.claim for r in records),
    )


__all__ = ["ClaimRecords", "claim_records", "obligation_condition", "with_smt_claims"]
