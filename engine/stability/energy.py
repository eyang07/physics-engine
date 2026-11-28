"""Lyapunov candidates from the total energy of a mechanical system.

For an autonomous Lagrangian system with generalized force
``Q = forces - dR/dqdot`` (Rayleigh dissipation ``R``), the candidate is
``V = E - E(x*)`` on the state ``(q, qdot)`` of
:meth:`~engine.mechanics.lagrangian.LagrangianSystem.to_first_order`, where
``E`` is the Lagrangian energy. Along the forced flow ``dE/dt = qdot . Q``;
this identity is checked exactly (status ``"holds"``) and a simplification
that does not reach zero is reported ``"inconclusive"``, never "violated".
With ``R`` positive semidefinite in ``qdot`` and no applied force,
``V' = -qdot . dR/dqdot <= 0``: the setting of the LaSalle form.

For a Hamiltonian system the candidate is ``H - H(x*)`` on ``(q, p)`` and its
Lie derivative along Hamilton's equations is identically zero.

The candidate is only that: the claims of :mod:`engine.properties.lyapunov`
decide what it certifies (positivity, which needs ``x*`` a strict minimum of
``E``, is one of their conditions, not an assumption here).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping, Sequence

import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem
from engine.mechanics.hamiltonian import HamiltonianSystem
from engine.mechanics.lagrangian import EnergyBalance, LagrangianSystem


@dataclass(frozen=True)
class EnergyCandidate:
    """``V = E - E(x*)`` with the flow it is taken along and its rate identity."""

    system: FirstOrderSystem
    function: sp.Expr
    equilibrium: Mapping[sp.Symbol, sp.Basic]
    balance: EnergyBalance

    @property
    def identity_status(self) -> str:
        return self.balance.status


def _equilibrium_value(expression: sp.Expr, system: FirstOrderSystem, point) -> sp.Basic:
    if set(point) != set(system.state):
        raise ValueError("the equilibrium must give every state coordinate")
    rhs = [sp.simplify(sp.sympify(f).xreplace(dict(point))) for f in system.rhs]
    if any(v != 0 for v in rhs):
        raise ValueError(f"the point is not an equilibrium: f(x*) = {rhs}")
    return sp.simplify(expression.xreplace(dict(point)))


def lagrangian_energy_candidate(
    system: LagrangianSystem,
    equilibrium: Mapping[sp.Symbol, sp.Basic],
    *,
    forces: Sequence[sp.Expr] | None = None,
    dissipation: sp.Expr | None = None,
) -> EnergyCandidate:
    """``E - E(x*)`` along the forced first-order flow, with the energy balance."""

    first_order = system.to_first_order(forces, dissipation)
    energy = system.energy()
    value = _equilibrium_value(energy, first_order, equilibrium)
    return EnergyCandidate(
        system=first_order,
        function=sp.expand(energy - value),
        equilibrium=dict(equilibrium),
        balance=system.energy_balance(forces, dissipation),
    )


def hamiltonian_energy_candidate(
    system: HamiltonianSystem, equilibrium: Mapping[sp.Symbol, sp.Basic]
) -> EnergyCandidate:
    """``H - H(x*)`` along Hamilton's equations (conserved, so ``V' = 0``)."""

    first_order = system.to_first_order()
    value = _equilibrium_value(system.hamiltonian, first_order, equilibrium)
    rate = sum(
        (sp.diff(system.hamiltonian, x) * f for x, f in zip(first_order.state, first_order.rhs, strict=True)),
        sp.Integer(0),
    )
    residual = sp.simplify(sp.expand(rate))
    return EnergyCandidate(
        system=first_order,
        function=sp.expand(system.hamiltonian - value),
        equilibrium=dict(equilibrium),
        balance=EnergyBalance(
            rate=residual,
            power=sp.Integer(0),
            residual=residual,
            status="holds" if residual == 0 else "inconclusive",
        ),
    )


__all__ = ["EnergyCandidate", "hamiltonian_energy_candidate", "lagrangian_energy_candidate"]
