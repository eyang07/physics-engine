"""Barrier claims ``{B <= 0}`` is forward invariant, as quantifier-free queries.

``x' = f(x)`` is an autonomous polynomial vector field with exact rational
coefficients and ``B`` a polynomial, so both are smooth; never pose these
forms with discontinuous feedback (``Piecewise``, ``Abs``, ``Max`` are
refused). Optionally the claim is restricted to a compact
:class:`~engine.properties.continuous.StateDomain` ``D``, with the extra
condition ``B > 0`` on the boundary of ``D``; the conclusion is then that
``{x in D : B(x) <= 0}`` is forward invariant. Invariance is for the maximal
interval of existence of each solution (global when the set is compact).

**Strict boundary form.** If ``B' < 0`` on ``{B = 0}`` (within ``D``), then
``{B <= 0}`` (within ``D``) is forward invariant. Proof: at a first exit time
``t1`` the state ``x1`` is in the closed set; it is not on the boundary of
``D`` (there ``B > 0``), so ``B(x1) = 0`` and ``B' < 0`` makes ``B < 0`` just
after ``t1``, with the state still inside ``D``: contradiction. A point of
``{B = 0}`` with ``grad B = 0`` has ``B' = 0`` and fails the condition, so
the form is conservative there.

**Exponential form.** If ``B' <= -lambda B`` on ``{B <= eps}`` (within ``D``)
for a rational ``lambda`` and a rational ``eps > 0``, then ``{B <= 0}``
(within ``D``) is forward invariant. Proof (comparison lemma): while the state
stays in ``{B <= eps}``, ``d/dt (e^{lambda t} B) <= 0``, so
``B(t) <= e^{-lambda t} B(0) <= 0``. Let ``t*`` be the supremum of times up to
which the state stays in ``{B <= eps}`` (and ``D``); at ``t*``,
``B <= 0 < eps`` and the state is not on the boundary of ``D``, so by
continuity it stays a little longer: contradiction. The margin ``eps``
replaces the open neighbourhood of ``{B <= 0}`` that the lemma needs; any
sign of ``lambda`` is sound.

Both forms refute ``B = x^2``, ``x' = 1`` (``{0}`` is not invariant). The
non-vacuity witness is the invariant set ``{B <= 0}`` (within ``D``).
"""

from __future__ import annotations

import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem
from engine.properties.continuous import ConditionSet, StateDomain, check_polynomial, lie
from engine.smt.query import Query, build_condition, build_witness

STRICT = "barrier-strict"
EXPONENTIAL = "barrier-exponential"
BOUNDARY_DECREASE = "boundary-decrease"
EXPONENTIAL_DECREASE = "exponential-decrease"
SEPARATION = "domain-separation"


def _prepare(system: FirstOrderSystem, function: sp.Basic, domain: StateDomain | None):
    B = check_polynomial(function, system.state, "B")
    if domain is not None:
        domain.check_for(system)
    return B, lie(B, system), (() if domain is None else domain.membership())


def _separation(prefix: str, domain: StateDomain | None, B: sp.Expr) -> tuple[Query, ...]:
    if domain is None:
        return ()
    if not domain.bounds:
        raise ValueError("a barrier domain needs a boxed coordinate (a boundary to separate)")
    return build_condition(
        f"{prefix}:{SEPARATION}",
        hypotheses=[*domain.membership(), domain.boundary()],
        claim=B > 0,
        meaning="B is positive on the boundary of the domain",
    )


def _witness(prefix: str, D, B: sp.Expr) -> Query:
    return build_witness(
        f"{prefix}:witness-safe-set",
        hypotheses=[*D, B <= 0],
        meaning="the set {B <= 0} (within D) is non-empty",
    )


def _side(domain: StateDomain | None) -> tuple[str, ...]:
    side = (
        "f is an autonomous polynomial vector field; B is a polynomial (both smooth, checked)",
        "invariance holds on each solution's maximal interval of existence",
    )
    if domain is not None:
        side += ("D is compact; its circles are invariant (checked)",)
    return side


def _where(domain: StateDomain | None) -> str:
    return "{x in D : B(x) <= 0}" if domain is not None else "{B(x) <= 0}"


def strict_barrier_conditions(
    system: FirstOrderSystem,
    function: sp.Basic,
    *,
    domain: StateDomain | None = None,
    prefix: str,
) -> ConditionSet:
    """``B' < 0`` on ``{B = 0}`` (within ``D``, with ``B > 0`` on its boundary)."""

    B, Bdot, D = _prepare(system, function, domain)
    queries = (
        *build_condition(
            f"{prefix}:{BOUNDARY_DECREASE}",
            hypotheses=[*D, sp.Eq(B, 0)],
            claim=Bdot < 0,
            meaning="B strictly decreases on the level set {B = 0}",
        ),
        *_separation(prefix, domain, B),
    )
    return ConditionSet(
        kind=STRICT,
        statement=f"{_where(domain)} is forward invariant",
        reduction="strict boundary form: B' < 0 on {B = 0}" + (", B > 0 on the boundary of D" if domain else ""),
        queries=queries,
        witnesses=(_witness(prefix, D, B),),
        side_conditions=_side(domain),
    )


def exponential_barrier_conditions(
    system: FirstOrderSystem,
    function: sp.Basic,
    *,
    rate: object,
    margin: object,
    domain: StateDomain | None = None,
    prefix: str,
) -> ConditionSet:
    """``B' <= -rate * B`` on ``{B <= margin}`` (within ``D``, with ``B > 0`` on its boundary)."""

    lam, eps = sp.sympify(rate), sp.sympify(margin)
    if not isinstance(lam, sp.Rational):
        raise ValueError("the rate lambda must be an exact rational")
    if not isinstance(eps, sp.Rational) or eps <= 0:
        raise ValueError("the margin eps must be a positive exact rational")
    B, Bdot, D = _prepare(system, function, domain)
    queries = (
        *build_condition(
            f"{prefix}:{EXPONENTIAL_DECREASE}",
            hypotheses=[*D, B <= eps],
            claim=Bdot <= -lam * B,
            meaning=f"B' <= -{lam} B on the margin set {{B <= {eps}}}",
        ),
        *_separation(prefix, domain, B),
    )
    return ConditionSet(
        kind=EXPONENTIAL,
        statement=f"{_where(domain)} is forward invariant",
        reduction=(
            f"exponential form: B' <= -{lam} B on {{B <= {eps}}} (comparison lemma)"
            + (", B > 0 on the boundary of D" if domain else "")
        ),
        queries=queries,
        witnesses=(_witness(prefix, D, B),),
        side_conditions=_side(domain),
    )


__all__ = [
    "BOUNDARY_DECREASE",
    "EXPONENTIAL",
    "EXPONENTIAL_DECREASE",
    "SEPARATION",
    "STRICT",
    "exponential_barrier_conditions",
    "strict_barrier_conditions",
]
