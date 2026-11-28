"""Lyapunov claims for polynomial vector fields, as quantifier-free queries.

Throughout, ``x' = f(x)`` is autonomous and polynomial with exact rational
coefficients (so locally Lipschitz), ``V`` is a polynomial, ``x*`` is an
exact rational point with ``f(x*) = 0`` and ``V(x*) = 0`` (checked as exact
identities in Python, not as queries), and ``D`` is a compact
:class:`~engine.properties.continuous.StateDomain` with ``x*`` in its
interior. ``x != x*`` is the exact disjunction ``OR_i x_i != x*_i``.

**Region of attraction (strict form).** If, with ``c > 0`` rational,

1. *positivity*: ``V > 0`` on ``D \\ {x*}``;
2. *decrease*: ``V' < 0`` on ``Omega_c \\ {x*}``, ``Omega_c = {x in D : V <= c}``;
3. *boundary separation*: ``V > c`` on the boundary of ``D``;

then ``Omega_c`` is forward invariant and every trajectory starting in it
converges to ``x*``; ``x*`` is asymptotically stable with ``Omega_c`` inside
its region of attraction. Proof: at a first exit time the state lies in
``Omega_c``; it is not on the boundary of ``D`` (3), so ``V = c`` there, and
``V' < 0`` (2, ``V(x*) = 0 < c``) makes ``V < c`` just after: contradiction.
``Omega_c`` is compact and invariant and ``V' = 0`` only at ``x*`` in it, so
LaSalle gives convergence; 1 and 2 near ``x*`` give stability. (Condition 2
is posed on ``Omega_c`` rather than all of ``D``; that is weaker and enough.)

**Global asymptotic stability (homogeneous quadratic V only).** If ``V`` is
a homogeneous quadratic form in ``x - x*``, ``V > 0`` and ``V' < 0`` for every
``x != x*``, then ``x*`` is globally asymptotically stable. A positive form is
positive definite, so ``V >= lambda_min |x - x*|^2`` with ``lambda_min > 0``
(the minimum over the unit sphere, by homogeneity): ``V`` is radially
unbounded, sublevel sets are compact, and Barbashin-Krasovskii applies. For a
general polynomial ``V`` positivity does not imply radial unboundedness, so
the claim is refused rather than posed.

**LaSalle form (semidefinite derivative).** With ``c > 0`` and ``k >= 0``:

1. *positivity*: ``V > 0`` on ``D \\ {x*}``;
2. *non-increase*: ``V' <= 0`` on **all of** ``D``;
3. *boundary separation*: ``V > c`` on the boundary of ``D``;
4. *zero set*: ``x in Omega_c``, ``x != x*``, ``V' = L_f V' = ... = L_f^k V' = 0``
   has no real solution (one query).

Then ``Omega_c`` is forward invariant, every trajectory from it converges to
``x*``, and ``x*`` is asymptotically stable with ``Omega_c`` in its region of
attraction. Proof: by 2, ``V`` does not increase while in ``D``, so by 3 a
trajectory from ``Omega_c`` never reaches the boundary of ``D`` and stays in
``Omega_c``. By LaSalle it converges to the largest invariant set ``M`` in
``{V' = 0} AND Omega_c``; along a trajectory in ``M`` every time derivative
of ``V'`` vanishes, so ``M`` lies in the set of 4, which is ``{x*}``.
Requires ``f`` and ``V`` smooth (polynomial here; no Piecewise/Abs/Max).

*Side condition added:* non-increase is posed on ``D``, not only on
``Omega_c``. ``V' <= 0`` on ``Omega_c`` alone does not make ``Omega_c``
invariant: an isolated local minimum of ``V`` at level ``c`` has ``V' = 0``
there and can be left immediately.

Non-vacuity witnesses: ``D \\ {x*}``, ``Omega_c \\ {x*}`` and the boundary of
``D`` are each non-empty (validated models).
"""

from __future__ import annotations

from typing import Mapping

import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem
from engine.properties.continuous import (
    ConditionSet,
    StateDomain,
    check_equilibrium,
    check_polynomial,
    exact_point,
    excluded,
    lie,
)
from engine.smt.query import Query, build_condition, build_witness

ROA = "region-of-attraction"
GLOBAL = "global-asymptotic-stability"
LASALLE = "lasalle-region-of-attraction"
POSITIVITY = "positivity"
DECREASE = "decrease"
NONINCREASE = "nonincrease"
BOUNDARY = "boundary-separation"
ZERO_SET = "zero-set"

_COMMON_SIDE = (
    "f is an autonomous polynomial vector field with exact rational coefficients",
    "f(x*) = 0 and V(x*) = 0 hold as exact identities (checked)",
)


def _prepare(system, function, equilibrium, domain):
    point = exact_point(system, equilibrium)
    check_equilibrium(system, point)
    V = check_polynomial(function, system.state, "V")
    if V.xreplace(point) != 0:
        raise ValueError(f"V(x*) = {V.xreplace(point)} is not zero")
    if domain is not None:
        domain.check_for(system)
        domain.check_interior(point)
    return point, V, lie(V, system)


def _level(level: object) -> sp.Rational:
    level = sp.sympify(level)
    if not isinstance(level, sp.Rational) or level <= 0:
        raise ValueError(f"the level c must be a positive exact rational, got {level!r}")
    return level


def _witness(prefix: str, name: str, hypotheses, meaning: str) -> Query:
    return build_witness(f"{prefix}:witness-{name}", hypotheses=hypotheses, meaning=meaning)


def _positivity(prefix, D, point, V) -> tuple[Query, ...]:
    return build_condition(
        f"{prefix}:{POSITIVITY}",
        hypotheses=[*D, excluded(point)],
        claim=V > 0,
        meaning="V is positive on the domain except at the equilibrium",
    )


def _boundary(prefix, domain, V, c) -> tuple[Query, ...]:
    return build_condition(
        f"{prefix}:{BOUNDARY}",
        hypotheses=[*domain.membership(), domain.boundary()],
        claim=V > c,
        meaning=f"V exceeds the level {c} on the boundary of the domain",
    )


def region_of_attraction_conditions(
    system: FirstOrderSystem,
    function: sp.Basic,
    equilibrium: Mapping[sp.Symbol, object],
    domain: StateDomain,
    level: object,
    *,
    prefix: str,
) -> ConditionSet:
    """The strict-form region-of-attraction claim for ``{x in D : V <= c}``."""

    c = _level(level)
    point, V, Vdot = _prepare(system, function, equilibrium, domain)
    if not domain.bounds:
        raise ValueError("the strict form needs a boxed coordinate (a boundary to separate)")
    D = domain.membership()
    omega = [*D, V <= c, excluded(point)]
    queries = (
        *_positivity(prefix, D, point, V),
        *build_condition(
            f"{prefix}:{DECREASE}",
            hypotheses=omega,
            claim=Vdot < 0,
            meaning=f"V strictly decreases on {{V <= {c}}} within the domain, except at x*",
        ),
        *_boundary(prefix, domain, V, c),
    )
    witnesses = (
        _witness(prefix, "sublevel", omega, f"{{V <= {c}}} within D contains a point other than x*"),
        _witness(prefix, "boundary", [*D, domain.boundary()], "the boundary of D is non-empty"),
    )
    return ConditionSet(
        kind=ROA,
        statement=(
            f"{{x in D : V(x) <= {c}}} is forward invariant and every trajectory from it "
            "converges to x*; x* is asymptotically stable"
        ),
        reduction="positivity on D minus x*, strict decrease on the sublevel set minus x*, V > c on the boundary of D",
        queries=queries,
        witnesses=witnesses,
        side_conditions=(*_COMMON_SIDE, "D is compact and contains x* in its interior (checked)"),
    )


def _is_homogeneous_quadratic(V: sp.Expr, system: FirstOrderSystem, point) -> bool:
    shift = {x: x + value for x, value in point.items()}
    shifted = sp.Poly(sp.expand(V.xreplace(shift)), *system.state)
    return all(sum(monomial) == 2 for monomial in shifted.monoms())


def global_stability_conditions(
    system: FirstOrderSystem,
    function: sp.Basic,
    equilibrium: Mapping[sp.Symbol, object],
    *,
    prefix: str,
) -> ConditionSet:
    """Global asymptotic stability with a homogeneous quadratic ``V`` in ``x - x*``."""

    point, V, Vdot = _prepare(system, function, equilibrium, None)
    if not _is_homogeneous_quadratic(V, system, point):
        raise ValueError("global stability is posed only for a homogeneous quadratic V in x - x*")
    away = [excluded(point)]
    queries = (
        *_positivity(prefix, (), point, V),
        *build_condition(
            f"{prefix}:{DECREASE}",
            hypotheses=away,
            claim=Vdot < 0,
            meaning="V strictly decreases everywhere except at the equilibrium",
        ),
    )
    return ConditionSet(
        kind=GLOBAL,
        statement="x* is globally asymptotically stable",
        reduction="V > 0 and V' < 0 for every x != x*, V a homogeneous quadratic form (radially unbounded)",
        queries=queries,
        witnesses=(_witness(prefix, "state", away, "the state space has a point other than x*"),),
        side_conditions=(*_COMMON_SIDE, "V is a homogeneous quadratic form in x - x* (checked)"),
    )


def lie_chain(function: sp.Basic, system: FirstOrderSystem, order: int) -> tuple[sp.Expr, ...]:
    """``(V', L_f V', ..., L_f^order V')``, each expanded."""

    if order < 0:
        raise ValueError("order must be non-negative")
    chain = [lie(function, system)]
    for _ in range(order):
        chain.append(lie(chain[-1], system))
    return tuple(chain)


def lasalle_conditions(
    system: FirstOrderSystem,
    function: sp.Basic,
    equilibrium: Mapping[sp.Symbol, object],
    domain: StateDomain,
    level: object,
    *,
    order: int,
    prefix: str,
) -> ConditionSet:
    """The LaSalle-form region-of-attraction claim with ``order = k``."""

    c = _level(level)
    point, V, Vdot = _prepare(system, function, equilibrium, domain)
    chain = lie_chain(V, system, order)
    D = domain.membership()
    omega = [*D, V <= c, excluded(point)]
    queries = [
        *_positivity(prefix, D, point, V),
        *build_condition(
            f"{prefix}:{NONINCREASE}",
            hypotheses=list(D),
            claim=Vdot <= 0,
            meaning="V does not increase anywhere on the domain",
        ),
    ]
    witnesses = [
        _witness(prefix, "sublevel", omega, f"{{V <= {c}}} within D contains a point other than x*"),
    ]
    if domain.bounds:
        queries += _boundary(prefix, domain, V, c)
        witnesses.append(
            _witness(prefix, "boundary", [*D, domain.boundary()], "the boundary of D is non-empty")
        )
    queries += build_condition(
        f"{prefix}:{ZERO_SET}",
        hypotheses=[*omega, *(sp.Eq(term, 0) for term in chain)],
        claim=None,
        meaning=(
            f"within {{V <= {c}}} the common zeros of V' and its first {order} Lie "
            "derivatives are only x*"
        ),
        unsat_means="no point of the sublevel set other than x* annuls V' and its Lie derivatives",
    )
    return ConditionSet(
        kind=LASALLE,
        statement=(
            f"{{x in D : V(x) <= {c}}} is forward invariant and every trajectory from it "
            "converges to x*; x* is asymptotically stable"
        ),
        reduction=(
            "positivity on D minus x*, V' <= 0 on D, V > c on the boundary of D, and the "
            f"zeros of V', ..., L_f^{order} V' in the sublevel set are only x* (LaSalle)"
        ),
        queries=tuple(queries),
        witnesses=tuple(witnesses),
        side_conditions=(
            *_COMMON_SIDE,
            "D is compact and contains x* in its interior (checked)",
            "f and V are smooth (polynomial, checked)",
            "non-increase is posed on all of D (added: on the sublevel set alone it is not enough)",
        ),
    )


__all__ = [
    "BOUNDARY",
    "DECREASE",
    "GLOBAL",
    "LASALLE",
    "NONINCREASE",
    "POSITIVITY",
    "ROA",
    "ZERO_SET",
    "global_stability_conditions",
    "lasalle_conditions",
    "lie_chain",
    "region_of_attraction_conditions",
]
