"""Shared pieces for discrete-map checks: bounded disturbances, exact steps,
and running a set of conditions on both solvers.

A checked map is a closed-loop :class:`~engine.dynamics.discrete.DiscreteSystem`
whose update may use ``Piecewise`` and, optionally, extra free variables for a
disturbance, each bounded by a :class:`Disturbance` and chosen afresh at every
step. Any other free symbol is rejected: an unbound parameter would make every
query silently universally (or existentially) quantified over it.
"""

from __future__ import annotations

from dataclasses import dataclass
from fractions import Fraction
from typing import Mapping, Sequence

import sympy as sp

from engine.dynamics.discrete import DiscreteSystem
from engine.smt.query import Query, Verdict, default_witnesses
from engine.smt.solvers import SOLVERS, run_solvers
from engine.smt.standing import ClaimStanding, claim_standing


@dataclass(frozen=True)
class Disturbance:
    """A free variable ``lower <= symbol <= upper`` chosen at every step."""

    symbol: sp.Symbol
    lower: sp.Rational
    upper: sp.Rational

    def __post_init__(self) -> None:
        for bound in (self.lower, self.upper):
            if not isinstance(bound, sp.Rational):
                raise ValueError("disturbance bounds must be exact SymPy rationals")
        if self.lower > self.upper:
            raise ValueError("disturbance lower bound exceeds upper bound")

    def constraint(self, symbol: sp.Symbol | None = None) -> sp.Basic:
        target = self.symbol if symbol is None else symbol
        return sp.And(self.lower <= target, target <= self.upper)


def check_map(system: DiscreteSystem, disturbances: Sequence[Disturbance] = ()) -> None:
    """Reject maps whose update has free symbols beyond state and disturbances."""

    allowed = {*system.state, *(d.symbol for d in disturbances)}
    if len(allowed) != len(system.state) + len(disturbances):
        raise ValueError("disturbance symbols must be distinct and not state symbols")
    free = set().union(*(sp.sympify(e).free_symbols for e in system.update))
    stray = free - allowed
    if stray:
        names = ", ".join(sorted(s.name for s in stray))
        raise ValueError(f"update has unbound symbols (fix or bound them): {names}")


def successor(
    system: DiscreteSystem,
    disturbance_symbols: Mapping[sp.Symbol, sp.Symbol] | None = None,
) -> dict[sp.Symbol, sp.Expr]:
    """``{x_i: F_i(x, w)}``, optionally renaming disturbance symbols."""

    rename = dict(disturbance_symbols or {})
    return {
        symbol: sp.sympify(expression).xreplace(rename)
        for symbol, expression in zip(system.state, system.update, strict=True)
    }


def substitute(formula: sp.Basic, mapping: Mapping[sp.Symbol, sp.Basic]) -> sp.Basic:
    """Simultaneous exact substitution (no simplification)."""

    return sp.sympify(formula).xreplace(dict(mapping))


def exact_step(
    system: DiscreteSystem,
    state: Mapping[sp.Symbol, sp.Rational],
    disturbance: Mapping[sp.Symbol, sp.Rational] | None = None,
) -> dict[sp.Symbol, sp.Rational]:
    """One step of the engine's own update by exact SymPy substitution."""

    values = {**dict(state), **dict(disturbance or {})}
    result: dict[sp.Symbol, sp.Rational] = {}
    for symbol, expression in zip(system.state, system.update, strict=True):
        value = sp.sympify(expression).xreplace(values)
        if not isinstance(value, sp.Rational):
            raise ValueError(f"exact step for {symbol} did not reduce to a rational: {value}")
        result[symbol] = value
    return result


def holds_exactly(formula: sp.Basic, values: Mapping[sp.Symbol, sp.Rational]) -> bool:
    value = sp.sympify(formula).xreplace(dict(values))
    if value not in (sp.true, sp.false):
        raise ValueError(f"formula did not evaluate to a truth value: {value}")
    return value is sp.true


def to_rational(value: Fraction | int | str | sp.Rational) -> sp.Rational:
    return sp.Rational(Fraction(value) if isinstance(value, str) else value)


@dataclass(frozen=True)
class DecidedConditions:
    """Queries, their verdicts on every requested solver, and the standing.

    ``witnesses`` are the claim's non-vacuity queries (expected ``sat``); their
    verdicts are in ``verdicts`` too. See :mod:`engine.smt.standing`.
    """

    queries: tuple[Query, ...]
    verdicts: tuple[Verdict, ...]
    standing: ClaimStanding
    witnesses: tuple[Query, ...] = ()

    def verdicts_for(self, query_id: str) -> tuple[Verdict, ...]:
        return tuple(v for v in self.verdicts if v.query_id == query_id)

    def condition(self, query_id: str) -> str:
        for condition in self.standing.conditions:
            if condition.query_id == query_id:
                return condition.standing
        raise KeyError(query_id)


def decide(
    queries: Sequence[Query],
    *,
    witnesses: Sequence[Query] | None = None,
    solvers: Sequence[str] = SOLVERS,
    rlimits: Mapping[str, int] | None = None,
) -> DecidedConditions:
    """Run every query and witness on every solver and compute the standing.

    ``witnesses`` default to one per condition (its hypotheses alone); pass
    an explicit tuple, e.g. the initial set for an invariant claim, when one
    witness implies the rest.
    """

    queries = tuple(queries)
    witnesses = default_witnesses(queries) if witnesses is None else tuple(witnesses)
    ids = [q.id for q in (*queries, *witnesses)]
    if len(ids) != len(set(ids)):
        raise ValueError("query ids must be unique within a claim")
    verdicts = tuple(
        v
        for q in (*queries, *witnesses)
        for v in run_solvers(q, solvers=solvers, rlimits=rlimits)
    )
    standing = claim_standing([q.id for q in queries], verdicts, [w.id for w in witnesses])
    return DecidedConditions(queries, verdicts, standing, witnesses)


__all__ = [
    "DecidedConditions",
    "Disturbance",
    "check_map",
    "decide",
    "exact_step",
    "holds_exactly",
    "substitute",
    "successor",
    "to_rational",
]
