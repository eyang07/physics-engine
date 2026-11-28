from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping, Sequence

import numpy as np
import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem, SideCondition
from engine.mechanics.coordinates import acceleration_symbol, velocity_symbol

ENERGY_BALANCE_HOLDS = "holds"
ENERGY_BALANCE_INCONCLUSIVE = "inconclusive"
MASS_MATRIX_CONDITION = "mass-matrix-positive-definite"


def total_time_derivative(
    expr: sp.Expr,
    coordinates: Sequence[sp.Symbol],
    velocities: Sequence[sp.Symbol],
    time: sp.Symbol,
    accelerations: Sequence[sp.Symbol] | None = None,
) -> sp.Expr:
    """Compute D_t(expr) using q, qdot, and qddot as independent symbols."""

    result = sp.diff(expr, time)
    for q, v in zip(coordinates, velocities, strict=True):
        result += sp.diff(expr, q) * v

    if accelerations is not None:
        for v, a in zip(velocities, accelerations, strict=True):
            result += sp.diff(expr, v) * a

    return sp.simplify(result)


@dataclass(frozen=True)
class EnergyBalance:
    """``dE/dt`` along the forced flow against the power ``qdot . Q``.

    ``status`` is ``"holds"`` when ``rate - power`` simplifies to exactly zero
    and ``"inconclusive"`` otherwise: a simplification that does not reach
    zero is never evidence that the identity is violated.
    """

    rate: sp.Expr
    power: sp.Expr
    residual: sp.Expr
    status: str


@dataclass(frozen=True)
class LagrangianSystem:
    """A finite-dimensional system defined by a Lagrangian L(q, qdot, t)."""

    coordinates: tuple[sp.Symbol, ...]
    lagrangian: sp.Expr
    time: sp.Symbol = sp.Symbol("t", real=True)
    velocities: tuple[sp.Symbol, ...] | None = None

    def __post_init__(self) -> None:
        if self.velocities is not None and len(self.velocities) != len(self.coordinates):
            raise ValueError("coordinates and velocities must have the same length")

    @property
    def q(self) -> tuple[sp.Symbol, ...]:
        return self.coordinates

    @property
    def qdot(self) -> tuple[sp.Symbol, ...]:
        if self.velocities is None:
            return tuple(velocity_symbol(q) for q in self.coordinates)
        return self.velocities

    @property
    def qddot(self) -> tuple[sp.Symbol, ...]:
        return tuple(acceleration_symbol(q) for q in self.coordinates)

    def generalized_momenta(self) -> tuple[sp.Expr, ...]:
        return tuple(sp.diff(self.lagrangian, v) for v in self.qdot)

    def euler_lagrange_expressions(self) -> tuple[sp.Expr, ...]:
        """Return D_t(dL/dqdot_i) - dL/dq_i for each coordinate."""

        momenta = self.generalized_momenta()
        return tuple(
            sp.simplify(
                total_time_derivative(
                    p,
                    self.q,
                    self.qdot,
                    self.time,
                    self.qddot,
                )
                - sp.diff(self.lagrangian, q)
            )
            for q, p in zip(self.q, momenta, strict=True)
        )

    def euler_lagrange_equations(self) -> tuple[sp.Eq, ...]:
        return tuple(sp.Eq(expr, 0) for expr in self.euler_lagrange_expressions())

    def mass_matrix_and_forcing(self) -> tuple[sp.Matrix, sp.Matrix]:
        """Return M and f such that M(q, qdot, t) qddot = f(q, qdot, t)."""

        expressions = sp.Matrix(self.euler_lagrange_expressions())
        accelerations = self.qddot
        mass_matrix = expressions.jacobian(accelerations)
        without_acceleration = expressions.subs({a: 0 for a in accelerations})
        forcing = -without_acceleration
        return sp.simplify(mass_matrix), sp.simplify(forcing)

    def acceleration_expressions(self) -> tuple[sp.Expr, ...]:
        mass_matrix, forcing = self.mass_matrix_and_forcing()
        accelerations = mass_matrix.LUsolve(forcing)
        return tuple(sp.simplify(expr) for expr in accelerations)

    def first_order_expressions(self) -> tuple[sp.Expr, ...]:
        """Return [qdot, qddot(q, qdot, t)] for numerical integration."""

        return self.qdot + self.acceleration_expressions()

    def _check_autonomous(self, *expressions: sp.Expr) -> None:
        for expression in (self.lagrangian, *expressions):
            if self.time in sp.sympify(expression).free_symbols:
                raise ValueError(
                    "explicit time dependence is not supported by the first-order bridge"
                )

    def generalized_forces(
        self,
        forces: Sequence[sp.Expr] | None = None,
        dissipation: sp.Expr | None = None,
    ) -> tuple[sp.Expr, ...]:
        """``Q_i = forces_i - dR/dqdot_i`` for a Rayleigh dissipation function ``R``."""

        n = len(self.q)
        applied = tuple(sp.sympify(f) for f in forces) if forces is not None else (sp.Integer(0),) * n
        if len(applied) != n:
            raise ValueError("forces must have one entry per coordinate")
        rayleigh = sp.sympify(0 if dissipation is None else dissipation)
        self._check_autonomous(*applied, rayleigh)
        return tuple(
            force - sp.diff(rayleigh, v) for force, v in zip(applied, self.qdot, strict=True)
        )

    def mass_matrix_condition(self) -> SideCondition:
        """Sylvester's criterion for ``M(q)``: every leading principal minor is positive.

        Solving ``M qddot = f + Q`` checks nothing about ``M``; a caller poses this
        formula on its domain before relying on :meth:`to_first_order` there.
        """

        mass_matrix, _ = self.mass_matrix_and_forcing()
        minors = [
            sp.simplify(mass_matrix[:k, :k].det()) > 0 for k in range(1, mass_matrix.rows + 1)
        ]
        return SideCondition(
            name=MASS_MATRIX_CONDITION,
            formula=sp.And(*minors),
            meaning="the mass matrix M(q) is positive definite (leading principal minors > 0)",
        )

    def to_first_order(
        self,
        forces: Sequence[sp.Expr] | None = None,
        dissipation: sp.Expr | None = None,
    ) -> FirstOrderSystem:
        """The forced Euler-Lagrange equations as ``x' = F(x)`` on ``x = (q, qdot)``.

        ``qddot = M^{-1} (f + Q)`` with ``M, f`` from :meth:`mass_matrix_and_forcing`
        and ``Q`` from :meth:`generalized_forces`. The result records
        :meth:`mass_matrix_condition` as a side condition. Explicit time
        dependence (in ``L``, the forces or ``R``) is refused.
        """

        generalized = sp.Matrix(self.generalized_forces(forces, dissipation))
        mass_matrix, forcing = self.mass_matrix_and_forcing()
        accelerations = mass_matrix.LUsolve(forcing + generalized)
        rhs = self.qdot + tuple(sp.simplify(a) for a in accelerations)
        state = self.q + self.qdot
        free = set().union(*(e.free_symbols for e in rhs)) - set(state)
        return FirstOrderSystem(
            state=state,
            rhs=rhs,
            parameters=tuple(sorted(free, key=lambda symbol: symbol.name)),
            time=self.time,
            side_conditions=(self.mass_matrix_condition(),),
        )

    def energy_balance(
        self,
        forces: Sequence[sp.Expr] | None = None,
        dissipation: sp.Expr | None = None,
    ) -> EnergyBalance:
        """The identity ``dE/dt = qdot . Q`` along :meth:`to_first_order`."""

        system = self.to_first_order(forces, dissipation)
        energy = self.energy()
        rate = sum(
            (sp.diff(energy, x) * f for x, f in zip(system.state, system.rhs, strict=True)),
            sp.Integer(0),
        )
        power = sum(
            (v * q for v, q in zip(self.qdot, self.generalized_forces(forces, dissipation), strict=True)),
            sp.Integer(0),
        )
        residual = sp.simplify(sp.together(sp.expand(rate - power)))
        status = ENERGY_BALANCE_HOLDS if residual == 0 else ENERGY_BALANCE_INCONCLUSIVE
        return EnergyBalance(rate=sp.simplify(rate), power=power, residual=residual, status=status)

    def energy(self) -> sp.Expr:
        """Return the Lagrangian energy E = sum qdot_i dL/dqdot_i - L."""

        return sp.simplify(
            sum(v * p for v, p in zip(self.qdot, self.generalized_momenta(), strict=True))
            - self.lagrangian
        )

    def numerical_rhs(
        self,
        substitutions: Mapping[sp.Symbol, float] | None = None,
    ):
        """Build f(t, y) for y = [q_0, ..., q_n, qdot_0, ..., qdot_n]."""

        substitutions = substitutions or {}
        expressions = [expr.subs(substitutions) for expr in self.first_order_expressions()]
        free_symbols = set().union(*(expr.free_symbols for expr in expressions))
        allowed = {self.time, *self.q, *self.qdot}
        unresolved = free_symbols - allowed
        if unresolved:
            names = ", ".join(sorted(symbol.name for symbol in unresolved))
            raise ValueError(f"unresolved symbols in numerical RHS: {names}")

        args = (self.time, *self.q, *self.qdot)
        compiled = sp.lambdify(args, expressions, modules="numpy")

        def rhs(t: float, state: Sequence[float]) -> np.ndarray:
            values = compiled(t, *state)
            return np.asarray(values, dtype=float)

        return rhs

