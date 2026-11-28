"""Exact recast of ``sin``/``cos`` of angle coordinates to polynomials.

For a state coordinate ``theta`` that occurs in the right-hand side and in
the candidate functions **only** through ``sin(theta)`` and ``cos(theta)``,
replace them by fresh real symbols ``s`` and ``c``. On the variety
``s^2 + c^2 = 1`` the map ``theta -> (sin theta, cos theta)`` identifies the
circle, and the chain rule gives the recast vector field

    s' = c * theta',    c' = -s * theta',

with ``theta'`` itself recast. ``theta`` is dropped from the state. Nothing is
approximated: for every ``F`` built from ``sin(theta)``/``cos(theta)``,
``L_f F`` recast equals ``L_{f~} F~`` *identically* (no use of
``s^2 + c^2 = 1``), and ``L_{f~}(s^2 + c^2) = 0`` identically, so the variety
is invariant. A recast claim is posed with ``s^2 + c^2 = 1`` as a hypothesis
of every query, and its conclusion is about the original system through the
covering map (a statement about ``(s, c)`` is a statement about ``theta``
modulo ``2 pi``).

Refused: any expression with ``theta`` outside ``sin(theta)``/``cos(theta)``
(a bare ``theta``, ``sin(2 theta)``, ``sin(theta + 1)``, ...). Expand such
terms exactly yourself (e.g. ``sp.expand_trig``) before recasting.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping, Sequence

import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem


class RecastError(ValueError):
    """An expression or system that the exact trig recast cannot represent."""


@dataclass(frozen=True)
class AngleRecast:
    angle: sp.Symbol
    sine: sp.Symbol
    cosine: sp.Symbol

    def __post_init__(self) -> None:
        names = {self.angle.name, self.sine.name, self.cosine.name}
        if len(names) != 3:
            raise RecastError("angle, sine and cosine symbols need distinct names")

    @property
    def circle(self) -> sp.Basic:
        return sp.Eq(self.sine**2 + self.cosine**2, 1)


def recast_expression(expression: sp.Basic, angles: Sequence[AngleRecast]) -> sp.Basic:
    """Replace ``sin(theta)``/``cos(theta)`` by ``s``/``c``; refuse any other ``theta``."""

    expression = sp.sympify(expression)
    replacements: dict[sp.Basic, sp.Basic] = {}
    for angle in angles:
        replacements[sp.sin(angle.angle)] = angle.sine
        replacements[sp.cos(angle.angle)] = angle.cosine
    result = expression.xreplace(replacements)
    left = {a.angle for a in angles} & result.free_symbols
    if left:
        names = ", ".join(sorted(s.name for s in left))
        raise RecastError(
            f"{names} occurs outside sin(.)/cos(.) of itself in {expression}; "
            "the exact recast refuses it"
        )
    return result


@dataclass(frozen=True)
class RecastSystem:
    """A first-order system with angle coordinates recast to ``(s, c)``.

    ``system`` is the recast polynomial (or rational) vector field on the new
    state; ``constraints`` are the circle equations ``s^2 + c^2 = 1``.
    """

    original: FirstOrderSystem
    system: FirstOrderSystem
    angles: tuple[AngleRecast, ...]

    @property
    def constraints(self) -> tuple[sp.Basic, ...]:
        return tuple(a.circle for a in self.angles)

    @property
    def circles(self) -> tuple[tuple[sp.Symbol, sp.Symbol], ...]:
        return tuple((a.sine, a.cosine) for a in self.angles)

    def expression(self, expression: sp.Basic) -> sp.Basic:
        return recast_expression(expression, self.angles)

    def point(self, point: Mapping[sp.Symbol, sp.Basic]) -> dict[sp.Symbol, sp.Rational]:
        """Map an original state point to the recast state, exactly.

        Angles must have exactly rational sine and cosine (e.g. 0 or pi).
        """

        result: dict[sp.Symbol, sp.Rational] = {}
        recast = {a.angle: a for a in self.angles}
        for symbol in self.original.state:
            value = sp.sympify(point[symbol])
            if symbol in recast:
                angle = recast[symbol]
                pair = (sp.sin(value), sp.cos(value))
                if not all(isinstance(v, sp.Rational) for v in pair):
                    raise RecastError(f"sin/cos of {symbol} = {value} are not exactly rational")
                result[angle.sine], result[angle.cosine] = pair
            else:
                if not isinstance(value, sp.Rational):
                    raise RecastError(f"{symbol} = {value} is not an exact rational")
                result[symbol] = value
        return result

    def variety_residuals(self) -> tuple[sp.Expr, ...]:
        """``L_f(s^2 + c^2)`` for each angle, expanded; each is exactly zero."""

        return tuple(
            sp.expand(
                sum(
                    sp.diff(a.sine**2 + a.cosine**2, x) * f
                    for x, f in zip(self.system.state, self.system.rhs, strict=True)
                )
            )
            for a in self.angles
        )


def default_angle(angle: sp.Symbol) -> AngleRecast:
    return AngleRecast(
        angle,
        sp.Symbol(f"sin_{angle.name}", real=True),
        sp.Symbol(f"cos_{angle.name}", real=True),
    )


def recast_system(
    system: FirstOrderSystem,
    angles: Sequence[sp.Symbol | AngleRecast],
) -> RecastSystem:
    """Recast the angle coordinates of ``system``; see the module docstring.

    The new state lists, in order, each original coordinate, an angle
    becoming its ``(s, c)`` pair in place.
    """

    recasts = tuple(a if isinstance(a, AngleRecast) else default_angle(a) for a in angles)
    by_angle = {a.angle: a for a in recasts}
    if len(by_angle) != len(recasts):
        raise RecastError("each angle may be recast once")
    if not set(by_angle) <= set(system.state):
        raise RecastError("every recast angle must be a state coordinate")
    names = [s.name for s in system.state if s not in by_angle]
    names += [n for a in recasts for n in (a.sine.name, a.cosine.name)]
    names += [p.name for p in system.parameters] + [system.time.name]
    if len(names) != len(set(names)):
        raise RecastError("recast symbol names collide with the system's symbols")
    rhs_of = {
        x: recast_expression(f, recasts) for x, f in zip(system.state, system.rhs, strict=True)
    }
    state: list[sp.Symbol] = []
    rhs: list[sp.Expr] = []
    for x in system.state:
        if x in by_angle:
            a = by_angle[x]
            state += [a.sine, a.cosine]
            rhs += [sp.expand(a.cosine * rhs_of[x]), sp.expand(-a.sine * rhs_of[x])]
        else:
            state.append(x)
            rhs.append(sp.expand(rhs_of[x]))
    recast = FirstOrderSystem(
        state=tuple(state),
        rhs=tuple(rhs),
        parameters=system.parameters,
        time=system.time,
        side_conditions=system.side_conditions,
    )
    return RecastSystem(original=system, system=recast, angles=recasts)


__all__ = [
    "AngleRecast",
    "RecastError",
    "RecastSystem",
    "default_angle",
    "recast_expression",
    "recast_system",
]
