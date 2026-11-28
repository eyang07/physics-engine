"""Bridge between the verification IR and the SMT core.

:func:`obligation_condition` poses an exported obligation exactly as stated
-- its region, its listed assumptions, its claim -- as one SMT query, so the
query checks the package's own lemma rather than a re-derivation.
:func:`claim_records` turns decided conditions into v4 IR records and
:func:`with_smt_claims` attaches them to a problem.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Any, Mapping, Sequence

import sympy as sp

from engine.smt.query import Query, build_condition
from labs.legacy.verification.smt_records import ClaimSpec
from labs.legacy.verification.ir import ExpressionSpec, VerificationProblem, exact_threshold
from engine.smt.records import (
    ROLE_CONDITION,
    ROLE_WITNESS,
    QuerySpec,
    VerdictSpec,
    query_path,
)

_RELATIONS = {"<=": sp.Le, "<": sp.Lt, ">=": sp.Ge, ">": sp.Gt, "=": sp.Eq, "!=": sp.Ne}


def _expression(spec: ExpressionSpec) -> sp.Basic:
    if spec.format != "sympy-srepr":
        raise ValueError(f"cannot decode expression format {spec.format!r}")
    return sp.sympify(spec.source)


def _exact(value: float, exact: str | None, owner: str) -> sp.Rational:
    # The exact-rational field wins; a bare float is used only if it is a
    # small-denominator dyadic, otherwise exact_threshold refuses it.
    return sp.Rational(exact_threshold(value, exact, owner))


def _relation(lhs: sp.Basic, comparison: str, rhs: sp.Basic) -> sp.Basic:
    return _RELATIONS[comparison](lhs, rhs)


def region_formula(problem: VerificationProblem, role: str) -> sp.Basic:
    """The exported region with ``role`` (e.g. ``safe``, ``initial``) as an
    exact SymPy formula ``expression <= level``, so claims are posed on the
    package's own sets."""

    matches = [r for r in problem.regions if r.role == role]
    if len(matches) != 1:
        raise ValueError(f"expected one {role!r} region, found {len(matches)}")
    region = matches[0]
    level = _exact(region.level, region.level_exact, f"region {region.id}")
    return sp.Le(_expression(region.expression), level)


def obligation_condition(
    problem: VerificationProblem,
    obligation_id: str,
    *,
    query_id: str | None = None,
    meaning: str | None = None,
    exact_rhs: Mapping[str, sp.Basic] | None = None,
    universal_parameters: bool = False,
) -> tuple[Query, ...]:
    """The obligation's region and assumptions imply its claim, as queries.

    Thresholds are read exactly (``levelExact``/``rhsExact``, else a
    small-denominator dyadic float; anything else is refused). An assumption
    whose threshold is irrational (e.g. ``sqrt(2)/4``) has no exact-rational
    field; the caller may supply its exact SymPy value in ``exact_rhs`` keyed by
    assumption id, and it is used only if it rounds to the stored float.

    Problems with free parameters are refused unless ``universal_parameters``
    is set, in which case each parameter is a free variable of the query --
    quantified universally with the state, constrained only by the listed
    assumptions -- and the caller states that reading in the claim.
    """

    exact_rhs = dict(exact_rhs or {})
    obligation = next((o for o in problem.obligations if o.id == obligation_id), None)
    if obligation is None:
        raise ValueError(f"unknown obligation {obligation_id!r}")
    if obligation.excluded_points:
        raise ValueError("obligations with excluded points are not lowered yet")
    if problem.parameters and not universal_parameters:
        raise ValueError(
            "problems with free parameters are not lowered unless universal_parameters=True"
        )
    hypotheses: list[sp.Basic] = []
    if obligation.region_id is not None:
        region = next(r for r in problem.regions if r.id == obligation.region_id)
        level = _exact(region.level, region.level_exact, f"region {region.id}")
        hypotheses.append(sp.Le(_expression(region.expression), level))
    assumptions = {a.id: a for a in problem.assumptions}
    unknown = set(exact_rhs) - set(obligation.assumption_ids)
    if unknown:
        raise ValueError(f"exact_rhs names assumptions the obligation does not use: {sorted(unknown)}")
    for assumption_id in obligation.assumption_ids:
        a = assumptions[assumption_id]
        if assumption_id in exact_rhs:
            rhs = sp.sympify(exact_rhs[assumption_id])
            if rhs.free_symbols or float(rhs) != float(a.rhs):
                raise ValueError(f"exact_rhs for {assumption_id} does not match its stored float")
        else:
            rhs = _exact(a.rhs, a.rhs_exact, f"assumption {assumption_id}")
        hypotheses.append(_relation(_expression(a.expression), a.comparison, rhs))
    if any(h is sp.false for h in hypotheses):
        raise ValueError(f"obligation {obligation_id} has a false hypothesis; it would hold vacuously")
    claim = _relation(
        _expression(obligation.expression),
        obligation.comparison,
        _exact(obligation.rhs, obligation.rhs_exact, f"obligation {obligation_id}"),
    )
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
    roles = [(q, ROLE_CONDITION) for q in decided.queries]
    roles += [(q, ROLE_WITNESS) for q in decided.witnesses]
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
            role=role,
        )
        for q, role in roles
    )
    standing = decided.standing
    claim = ClaimSpec(
        id=claim_id,
        statement=statement,
        reduction=reduction,
        query_ids=tuple(q.id for q in decided.queries),
        standing=standing.standing,
        condition_standings=tuple((c.query_id, c.standing) for c in standing.conditions),
        disagreement=standing.disagreement,
        evidence=None if evidence is None else dict(evidence),
        witness_query_ids=tuple(w.id for w in decided.witnesses),
        vacuity=standing.vacuity,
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


__all__ = [
    "ClaimRecords",
    "claim_records",
    "obligation_condition",
    "region_formula",
    "with_smt_claims",
]
