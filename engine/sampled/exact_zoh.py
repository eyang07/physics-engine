"""Exact zero-order-hold sampling of plants whose flow is polynomial in time.

A continuous plant ``x' = f(x, u, w)`` sampled with the input ``u`` held over
each interval (zero-order hold) and the disturbance ``w`` held constant over
the same interval has the in-between flow ``x(tau) = phi(x_k, u_k, w_k, tau)``
for ``tau in [0, dt]`` and the sample map ``x_{k+1} = phi(x_k, u_k, w_k, dt)``.

:func:`exact_zoh` computes both **exactly**, but only when the flow is a
polynomial in ``tau``: ``f`` must be affine in the state, ``f = A x + c(u, w)``,
with a constant matrix ``A`` that is nilpotent (``A^n = 0``), as for point
masses and integrator chains. Then ``exp(A tau)`` is the finite sum
``sum_{j<n} A^j tau^j / j!`` and::

    phi(x, u, w, tau) = sum_{j<n} A^j tau^j / j! x + sum_{j<n} A^j tau^(j+1) / (j+1)! c(u, w)

which is the exact solution (differentiate term by term; ``A^n = 0``). Any
other plant raises :class:`NonPolynomialFlowError`; nothing is approximated.
This sits beside :func:`engine.dynamics.discrete.euler_discretization`, which
is a first-order approximation, not the flow.
"""

from __future__ import annotations

from dataclasses import dataclass
from fractions import Fraction
from typing import Mapping

import sympy as sp

from engine.dynamics.controlled import ControlledFirstOrderSystem
from engine.dynamics.discrete import ControlledDiscreteSystem

DEFAULT_TAU = sp.Symbol("tau", real=True)
_MAX_DENOMINATOR = 2**20


class NonPolynomialFlowError(ValueError):
    """The plant's flow is not polynomial in time; no exact sample map here."""


def exact_rational(value: sp.Rational | Fraction | int | float | str) -> sp.Rational:
    """An exact rational; floats only if they are small-denominator dyadics."""

    if isinstance(value, float):
        exact = Fraction(value)
        if exact.denominator > _MAX_DENOMINATOR:
            raise ValueError(f"{value!r} is not a small-denominator dyadic; pass an exact rational")
        return sp.Rational(exact.numerator, exact.denominator)
    if isinstance(value, str):
        return sp.Rational(Fraction(value))
    number = sp.sympify(value)
    if not isinstance(number, sp.Rational):
        raise ValueError(f"{value!r} is not an exact rational")
    return number


def _affine_decomposition(plant: ControlledFirstOrderSystem) -> tuple[sp.Matrix, sp.Matrix]:
    state = list(plant.state)
    rhs = sp.Matrix([sp.sympify(e) for e in plant.rhs])
    if any(e.has(plant.time) for e in rhs):
        raise NonPolynomialFlowError("the plant is time-varying; exact ZOH needs an autonomous plant")
    for expression in rhs:
        try:
            poly = sp.Poly(expression, *state)
        except sp.PolynomialError as error:
            raise NonPolynomialFlowError(f"rhs {expression} is not polynomial in the state") from error
        if poly.total_degree() > 1:
            raise NonPolynomialFlowError(f"rhs {expression} is not affine in the state")
    A = rhs.jacobian(state)
    if A.free_symbols:
        raise NonPolynomialFlowError(
            "the state matrix depends on symbols "
            f"{sorted(s.name for s in A.free_symbols)}; exact ZOH needs a constant A"
        )
    c = rhs.xreplace({s: 0 for s in state})
    residual = (rhs - A * sp.Matrix(state) - c).applyfunc(sp.expand)
    if any(entry != 0 for entry in residual):
        raise NonPolynomialFlowError("the rhs is not affine in the state")
    if any(not entry.is_Rational for entry in A):
        raise NonPolynomialFlowError("the state matrix must have exact rational entries")
    return A, c


def polynomial_flow(
    plant: ControlledFirstOrderSystem, tau: sp.Symbol = DEFAULT_TAU
) -> tuple[sp.Expr, ...]:
    """The exact flow ``phi(x, u, w, tau)`` with the input and disturbance held."""

    if tau in {*plant.state, *plant.controls, *plant.disturbances, *plant.parameters, plant.time}:
        raise ValueError("tau must be a fresh symbol")
    A, c = _affine_decomposition(plant)
    n = A.shape[0]
    if not (A**n).is_zero_matrix:
        raise NonPolynomialFlowError(
            "the linear part is not nilpotent, so exp(A tau) is not a polynomial in tau"
        )
    phi = sp.zeros(n, n)
    psi = sp.zeros(n, n)
    power = sp.eye(n)
    for j in range(n):
        phi += power * tau**j / sp.factorial(j)
        psi += power * tau ** (j + 1) / sp.factorial(j + 1)
        power = power * A
    flow = phi * sp.Matrix(plant.state) + psi * c
    return tuple(sp.expand(e) for e in flow)


@dataclass(frozen=True)
class ExactZoh:
    """The exact sample map and the in-between flow of a held-input plant."""

    plant: ControlledFirstOrderSystem
    dt: sp.Rational
    tau: sp.Symbol
    flow: tuple[sp.Expr, ...]
    sample_map: ControlledDiscreteSystem

    def __post_init__(self) -> None:
        if not isinstance(self.dt, sp.Rational) or self.dt <= 0:
            raise ValueError("dt must be a positive exact rational")
        if len(self.flow) != len(self.plant.state):
            raise ValueError("flow must have one component per state")

    def flow_at(self, tau_value: sp.Basic) -> tuple[sp.Expr, ...]:
        return tuple(sp.expand(e.xreplace({self.tau: tau_value})) for e in self.flow)

    def evaluate(
        self,
        state: Mapping[sp.Symbol, sp.Rational],
        inputs: Mapping[sp.Symbol, sp.Rational],
        tau_value: sp.Rational,
    ) -> dict[sp.Symbol, sp.Rational]:
        """Exact flow from ``state`` under held ``inputs`` (controls and
        disturbances) after ``tau_value``; raises unless the result is rational."""

        values = {**dict(state), **dict(inputs), self.tau: sp.Rational(tau_value)}
        result: dict[sp.Symbol, sp.Rational] = {}
        for symbol, expression in zip(self.plant.state, self.flow, strict=True):
            value = expression.xreplace(values)
            if not isinstance(value, sp.Rational):
                raise ValueError(f"flow for {symbol} did not reduce to a rational: {value}")
            result[symbol] = value
        return result


def exact_zoh(
    plant: ControlledFirstOrderSystem,
    dt: sp.Rational | Fraction | int | float | str,
    *,
    tau: sp.Symbol = DEFAULT_TAU,
) -> ExactZoh:
    """Exact ZOH sample map (a ``ControlledDiscreteSystem``) and flow with ``tau`` free.

    Raises :class:`NonPolynomialFlowError` unless the flow is polynomial in time.
    """

    dt = exact_rational(dt)
    if dt <= 0:
        raise ValueError("dt must be positive")
    flow = polynomial_flow(plant, tau)
    update = tuple(sp.expand(e.xreplace({tau: dt})) for e in flow)
    sample_map = ControlledDiscreteSystem(
        state=plant.state,
        controls=plant.controls,
        update=update,
        disturbances=plant.disturbances,
        parameters=plant.parameters,
        control_bounds=plant.control_bounds,
        disturbance_bounds=plant.disturbance_bounds,
    )
    return ExactZoh(plant=plant, dt=dt, tau=tau, flow=flow, sample_map=sample_map)


__all__ = [
    "DEFAULT_TAU",
    "ExactZoh",
    "NonPolynomialFlowError",
    "exact_rational",
    "exact_zoh",
    "polynomial_flow",
]
