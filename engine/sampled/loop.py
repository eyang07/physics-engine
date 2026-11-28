"""A sampled closed loop: exact ZOH plant, piecewise law at the sample, held input.

At each sample ``t_k = k dt`` the controller reads the state ``x_k`` and
commands ``u_k = law(x_k)`` (a ``Piecewise`` with first-match guards); the
input is held over ``[t_k, t_k + dt]`` and the disturbance ``w_k`` is any
value in its box, held constant over the same interval (the model behind the
repository's exact disturbed drone maps). The motion between samples is the
exact flow ``phi(x_k, u_k, w_k, tau)`` of :mod:`engine.sampled.exact_zoh`.

**Held-input encoding.** In SMT conditions the held input is a free
variable per control constrained by ``u = law(x)`` (first-match ``ite``),
so the nonlinear flow stays a polynomial in ``(x, u, w, tau)`` and every
validated model names the mode it is in; replay re-evaluates ``law(x)``
exactly and rejects a model whose ``u`` disagrees.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Mapping, Sequence

import sympy as sp

from engine.dynamics.discrete import DiscreteSystem
from engine.sampled.exact_zoh import ExactZoh
from engine.smt.transition import Disturbance, holds_exactly


@dataclass(frozen=True)
class SampledLoop:
    zoh: ExactZoh
    law: Mapping[sp.Symbol, sp.Expr]
    disturbances: tuple[Disturbance, ...] = ()
    name: str = field(default="sampled-loop")

    def __post_init__(self) -> None:
        plant = self.zoh.plant
        object.__setattr__(self, "law", dict(self.law))
        object.__setattr__(self, "disturbances", tuple(self.disturbances))
        if set(self.law) != set(plant.controls):
            raise ValueError("the law must give exactly one expression per control")
        for control, expression in self.law.items():
            stray = sp.sympify(expression).free_symbols - set(plant.state)
            if stray:
                raise ValueError(f"law for {control} depends on non-state symbols {sorted(map(str, stray))}")
        if tuple(d.symbol for d in self.disturbances) != tuple(plant.disturbances):
            raise ValueError("disturbance bounds must follow the plant's disturbances in order")
        if plant.parameters:
            raise ValueError("bind every plant parameter before sampling; free parameters are not allowed")
        bounds = plant.disturbance_bounds
        if bounds is not None:
            for d, lo, hi in zip(self.disturbances, bounds.lower, bounds.upper, strict=True):
                if (float(d.lower), float(d.upper)) != (lo, hi):
                    raise ValueError(f"exact bounds for {d.symbol} disagree with the plant's box")

    @property
    def state(self) -> tuple[sp.Symbol, ...]:
        return self.zoh.plant.state

    @property
    def controls(self) -> tuple[sp.Symbol, ...]:
        return self.zoh.plant.controls

    @property
    def dt(self) -> sp.Rational:
        return self.zoh.dt

    @property
    def tau(self) -> sp.Symbol:
        return self.zoh.tau

    def held_input(self) -> list[sp.Basic]:
        """``u = law(x)`` for every control (first-match ``Piecewise``)."""

        return [sp.Eq(u, self.law[u], evaluate=False) for u in self.controls]

    def disturbance_bounds(self) -> list[sp.Basic]:
        return [d.constraint() for d in self.disturbances]

    def successor(self) -> dict[sp.Symbol, sp.Expr]:
        """``x' = phi(x, u, w, dt)`` with ``u`` and ``w`` as free symbols."""

        return dict(zip(self.state, self.zoh.sample_map.update, strict=True))

    def flow(self) -> dict[sp.Symbol, sp.Expr]:
        """``x(tau) = phi(x, u, w, tau)`` with ``u``, ``w`` and ``tau`` free."""

        return dict(zip(self.state, self.zoh.flow, strict=True))

    def closed_map(self) -> DiscreteSystem:
        """The sampled closed loop ``x' = phi(x, law(x), w, dt)``, ``w`` free.

        This is what :mod:`engine.smt.bmc`, :mod:`engine.smt.induction` and
        Spacer consume (disturbances bounded by :attr:`disturbances`).
        """

        return DiscreteSystem(
            state=self.state,
            update=tuple(
                sp.sympify(e).xreplace(self.law) for e in self.zoh.sample_map.update
            ),
        )

    def control_at(self, state: Mapping[sp.Symbol, sp.Rational]) -> dict[sp.Symbol, sp.Rational]:
        """The exact held input ``law(x)`` at a rational state."""

        values: dict[sp.Symbol, sp.Rational] = {}
        for u in self.controls:
            value = sp.sympify(self.law[u]).xreplace(dict(state))
            if not isinstance(value, sp.Rational):
                raise ValueError(f"law for {u} did not reduce to a rational: {value}")
            values[u] = value
        return values

    def exact_flow(
        self,
        state: Mapping[sp.Symbol, sp.Rational],
        disturbance: Mapping[sp.Symbol, sp.Rational],
        tau_value: sp.Rational,
    ) -> dict[sp.Symbol, sp.Rational]:
        """The exact state ``tau_value`` after the sample at ``state``."""

        self.check_disturbance(disturbance)
        if not 0 <= tau_value <= self.dt:
            raise ValueError("tau must lie in [0, dt]")
        inputs = {**self.control_at(state), **dict(disturbance)}
        return self.zoh.evaluate(state, inputs, tau_value)

    def exact_step(
        self, state: Mapping[sp.Symbol, sp.Rational], disturbance: Mapping[sp.Symbol, sp.Rational]
    ) -> dict[sp.Symbol, sp.Rational]:
        return self.exact_flow(state, disturbance, self.dt)

    def check_disturbance(self, disturbance: Mapping[sp.Symbol, sp.Rational]) -> None:
        if set(disturbance) != {d.symbol for d in self.disturbances}:
            raise ValueError("a value is required for every disturbance, and only those")
        for d in self.disturbances:
            if not holds_exactly(d.constraint(), disturbance):
                raise ValueError(f"disturbance {d.symbol} = {disturbance[d.symbol]} is out of bounds")


def extreme_disturbances(loop: SampledLoop) -> list[dict[sp.Symbol, sp.Rational]]:
    """Every corner of the disturbance box (one empty dict without disturbances)."""

    corners: list[dict[sp.Symbol, sp.Rational]] = [{}]
    for d in loop.disturbances:
        corners = [{**c, d.symbol: value} for c in corners for value in sorted({d.lower, d.upper})]
    return corners


def mode_of(loop: SampledLoop, state: Mapping[sp.Symbol, sp.Rational]) -> dict[str, int]:
    """Index of the first matching ``Piecewise`` branch per control (for records)."""

    modes: dict[str, int] = {}
    for u in loop.controls:
        expression = sp.sympify(loop.law[u])
        if isinstance(expression, sp.Piecewise):
            for index, piece in enumerate(expression.args):
                if piece.cond is sp.true or holds_exactly(piece.cond, state):
                    modes[u.name] = index
                    break
        else:
            modes[u.name] = 0
    return modes


def sampled_loop(
    zoh: ExactZoh,
    law: Mapping[sp.Symbol, sp.Expr],
    disturbances: Sequence[Disturbance] = (),
    *,
    name: str = "sampled-loop",
) -> SampledLoop:
    return SampledLoop(zoh=zoh, law=law, disturbances=tuple(disturbances), name=name)


__all__ = ["SampledLoop", "extreme_disturbances", "mode_of", "sampled_loop"]
