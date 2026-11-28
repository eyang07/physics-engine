"""Shared pieces for continuous-time claims on polynomial vector fields.

A checked system is an autonomous :class:`FirstOrderSystem` whose right-hand
side is a polynomial with exact rational coefficients in the state alone (no
time, no unbound parameter, no ``Piecewise``/``Abs``/``Max``). Candidate
functions (Lyapunov, barrier, invariant) obey the same rule. Lie derivatives
are computed by differentiation and ``sp.expand`` only, never ``simplify``.

A :class:`StateDomain` is a compact set ``D``: a closed box over some
coordinates, intersected with circles ``s^2 + c^2 = 1`` from an exact trig
recast (:mod:`engine.smt.recast`) for the others. Every coordinate must be
boxed or on a circle, so ``D`` is compact by construction. Its boundary
relative to the circles is the set of points of ``D`` with some box bound
active. A trajectory that starts on the circles stays on them (the circles
must be invariant: checked as an exact identity), so it can leave ``D`` only
through that boundary.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping, Sequence

import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem
from engine.smt.query import Query
from engine.smt.solvers import SOLVERS
from engine.smt.transition import DecidedConditions, decide


def _rational(value: object, what: str) -> sp.Rational:
    value = sp.sympify(value)
    if not isinstance(value, sp.Rational):
        raise ValueError(f"{what} must be an exact rational, got {value!r}")
    return value


def check_polynomial(expression: sp.Basic, state: Sequence[sp.Symbol], what: str) -> sp.Expr:
    """``expression`` expanded, after checking it is a rational polynomial in ``state``."""

    expression = sp.expand(sp.sympify(expression))
    stray = expression.free_symbols - set(state)
    if stray:
        names = ", ".join(sorted(s.name for s in stray))
        raise ValueError(f"{what} has symbols outside the state (bind them exactly): {names}")
    if not expression.is_polynomial(*state):
        raise ValueError(f"{what} is not a polynomial in the state: {expression}")
    try:
        poly = sp.Poly(expression, *state) if state else None
    except sp.PolynomialError as error:
        raise ValueError(f"{what} is not a polynomial in the state: {expression}") from error
    if poly is not None and not (poly.domain.is_ZZ or poly.domain.is_QQ):
        raise ValueError(f"{what} must have exact rational coefficients: {expression}")
    if expression.atoms(sp.Float):
        raise ValueError(f"{what} contains a floating-point number: {expression}")
    return expression


def check_system(system: FirstOrderSystem) -> tuple[sp.Expr, ...]:
    """The right-hand side, expanded, after checking it is autonomous and polynomial."""

    rhs = tuple(
        check_polynomial(f, system.state, f"right-hand side of {x}")
        for x, f in zip(system.state, system.rhs, strict=True)
    )
    if any(system.time in sp.sympify(f).free_symbols for f in system.rhs):
        raise ValueError("the vector field must be autonomous")
    return rhs


def lie(expression: sp.Basic, system: FirstOrderSystem) -> sp.Expr:
    """``L_f expression = grad(expression) . f``, by differentiation and expansion."""

    rhs = check_system(system)
    expression = check_polynomial(expression, system.state, "candidate function")
    return sp.expand(
        sum((sp.diff(expression, x) * f for x, f in zip(system.state, rhs, strict=True)), sp.Integer(0))
    )


@dataclass(frozen=True)
class StateDomain:
    """``D = {lo_i <= x_i <= hi_i} AND {s_j^2 + c_j^2 = 1}``; see the module docstring."""

    bounds: tuple[tuple[sp.Symbol, sp.Rational, sp.Rational], ...] = ()
    circles: tuple[tuple[sp.Symbol, sp.Symbol], ...] = ()

    def __post_init__(self) -> None:
        symbols = [b[0] for b in self.bounds] + [s for pair in self.circles for s in pair]
        if len(symbols) != len(set(symbols)):
            raise ValueError("each coordinate is either boxed once or on one circle")
        for symbol, lower, upper in self.bounds:
            if not (isinstance(lower, sp.Rational) and isinstance(upper, sp.Rational)):
                raise ValueError(f"bounds of {symbol} must be exact rationals")
            if not lower < upper:
                raise ValueError(f"bounds of {symbol} must satisfy lower < upper")

    @classmethod
    def box(
        cls,
        bounds: Mapping[sp.Symbol, tuple[object, object]],
        circles: Sequence[tuple[sp.Symbol, sp.Symbol]] = (),
    ) -> "StateDomain":
        return cls(
            tuple(
                (s, _rational(lo, f"lower bound of {s}"), _rational(hi, f"upper bound of {s}"))
                for s, (lo, hi) in bounds.items()
            ),
            tuple(circles),
        )

    @property
    def symbols(self) -> frozenset[sp.Symbol]:
        return frozenset([b[0] for b in self.bounds] + [s for pair in self.circles for s in pair])

    def membership(self) -> tuple[sp.Basic, ...]:
        box = [sp.And(lo <= s, s <= hi) for s, lo, hi in self.bounds]
        return (*box, *(sp.Eq(s**2 + c**2, 1) for s, c in self.circles))

    def boundary(self) -> sp.Basic:
        """Some box bound is active (``false`` when nothing is boxed)."""

        return sp.Or(*(sp.Or(sp.Eq(s, lo), sp.Eq(s, hi)) for s, lo, hi in self.bounds))

    def check_for(self, system: FirstOrderSystem) -> None:
        """Compactness (every coordinate covered) and exact invariance of the circles."""

        if self.symbols != frozenset(system.state):
            raise ValueError("the domain must box or circle every state coordinate, and only those")
        for s, c in self.circles:
            residual = lie(s**2 + c**2, system)
            if residual != 0:
                raise ValueError(f"the circle {s}^2 + {c}^2 = 1 is not invariant: {residual}")

    def check_interior(self, point: Mapping[sp.Symbol, sp.Rational]) -> None:
        for s, lo, hi in self.bounds:
            if not lo < point[s] < hi:
                raise ValueError(f"{s} = {point[s]} is not in the interior ({lo}, {hi})")
        for s, c in self.circles:
            if point[s] ** 2 + point[c] ** 2 != 1:
                raise ValueError(f"({s}, {c}) = ({point[s]}, {point[c]}) is not on the circle")


def exact_point(
    system: FirstOrderSystem, point: Mapping[sp.Symbol, object]
) -> dict[sp.Symbol, sp.Rational]:
    if set(point) != set(system.state):
        raise ValueError("the point must give a value for every state coordinate")
    return {x: _rational(point[x], f"coordinate {x}") for x in system.state}


def excluded(point: Mapping[sp.Symbol, sp.Rational]) -> sp.Basic:
    """``x != x*`` as an exact disjunction."""

    return sp.Or(*(sp.Ne(x, value) for x, value in point.items()))


def check_equilibrium(system: FirstOrderSystem, point: Mapping[sp.Symbol, sp.Rational]) -> None:
    values = [sp.expand(f).xreplace(dict(point)) for f in check_system(system)]
    if any(v != 0 for v in values):
        raise ValueError(f"f(x*) = {values} is not exactly zero")


@dataclass(frozen=True)
class ConditionSet:
    """The queries of one claim, its non-vacuity witnesses and its lemma text."""

    kind: str
    statement: str
    reduction: str
    queries: tuple[Query, ...]
    witnesses: tuple[Query, ...]
    side_conditions: tuple[str, ...] = ()

    def __post_init__(self) -> None:
        if not self.queries:
            raise ValueError("a claim needs at least one condition")
        if not self.witnesses:
            raise ValueError("a claim needs at least one non-vacuity witness")

    def decide(
        self,
        *,
        solvers: Sequence[str] = SOLVERS,
        rlimits: Mapping[str, int] | None = None,
    ) -> DecidedConditions:
        return decide(self.queries, witnesses=self.witnesses, solvers=solvers, rlimits=rlimits)


__all__ = [
    "ConditionSet",
    "StateDomain",
    "check_equilibrium",
    "check_polynomial",
    "check_system",
    "exact_point",
    "excluded",
    "lie",
]
