"""Quadratic Lyapunov candidates from the exact rational Lyapunov equation.

For the linearisation ``A = Df(x*)`` (exact rationals) and a rational
symmetric positive definite ``Q`` (default ``I``), solve

- continuous time: ``A^T P + P A = -Q``;
- discrete time: ``A^T P A - P = -Q``

as a linear system over the rationals in the ``n(n+1)/2`` entries of a
symmetric ``P``. The solution is unique when no two eigenvalues of ``A`` sum
to zero (continuous) or multiply to one (discrete); otherwise the system is
singular and the construction is refused. Positive definiteness of ``P`` and
``Q`` is decided exactly by Sylvester's criterion. By Lyapunov's theorem a
positive definite solution for a positive definite ``Q`` exists exactly when
``A`` is Hurwitz (Schur), so the check *is* the stability test of the
linearisation, done without floating point.

The candidate ``V = (x - x*)^T P (x - x*)`` has rational coefficients and can
enter SMT queries directly (unlike the Float output of
:func:`engine.dynamics.candidates.quadratic_lyapunov_from_linearization`).
It is a candidate only: the claims of :mod:`engine.properties.lyapunov` decide
what it certifies for the nonlinear system.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping

import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem
from engine.properties.continuous import check_system, exact_point, check_equilibrium

CONTINUOUS = "continuous"
DISCRETE = "discrete"


def is_positive_definite(matrix: sp.Matrix) -> bool:
    """Sylvester's criterion in exact arithmetic (symmetric rational matrices)."""

    matrix = sp.Matrix(matrix)
    if not matrix.is_square or matrix != matrix.T:
        return False
    if not all(isinstance(entry, sp.Rational) for entry in matrix):
        raise ValueError("Sylvester's criterion here needs exact rational entries")
    return all(matrix[:k, :k].det() > 0 for k in range(1, matrix.rows + 1))


def _check_rational(matrix: sp.Matrix, name: str) -> sp.Matrix:
    matrix = sp.Matrix(matrix).applyfunc(sp.sympify)
    if not all(isinstance(entry, sp.Rational) for entry in matrix):
        raise ValueError(f"{name} must have exact rational entries")
    return matrix


def solve_lyapunov(a: sp.Matrix, q: sp.Matrix | None = None, *, kind: str = CONTINUOUS) -> sp.Matrix:
    """The unique symmetric ``P`` with ``A^T P + P A = -Q`` (or ``A^T P A - P = -Q``)."""

    a = _check_rational(a, "A")
    n = a.rows
    if not a.is_square:
        raise ValueError("A must be square")
    q = sp.eye(n) if q is None else _check_rational(q, "Q")
    if q.shape != (n, n) or not is_positive_definite(q):
        raise ValueError("Q must be symmetric positive definite and match A")
    unknowns = {(i, j): sp.Dummy(f"p{i}{j}") for i in range(n) for j in range(i, n)}
    p = sp.Matrix(n, n, lambda i, j: unknowns[(min(i, j), max(i, j))])
    if kind == CONTINUOUS:
        residual = a.T * p + p * a + q
    elif kind == DISCRETE:
        residual = a.T * p * a - p + q
    else:
        raise ValueError(f"kind must be {CONTINUOUS!r} or {DISCRETE!r}")
    equations = [sp.expand(residual[i, j]) for i in range(n) for j in range(i, n)]
    symbols = list(unknowns.values())
    matrix, rhs = sp.linear_eq_to_matrix(equations, symbols)
    if matrix.det() == 0:
        raise ValueError("the Lyapunov equation is singular for this A (no unique solution)")
    solution = matrix.LUsolve(rhs)
    values = dict(zip(symbols, solution, strict=True))
    return p.xreplace(values)


def lyapunov_residual(a: sp.Matrix, p: sp.Matrix, q: sp.Matrix, *, kind: str = CONTINUOUS) -> sp.Matrix:
    if kind == CONTINUOUS:
        return sp.expand(a.T * p + p * a + q)
    return sp.expand(a.T * p * a - p + q)


def linearization(system: FirstOrderSystem, point: Mapping[sp.Symbol, sp.Rational]) -> sp.Matrix:
    """``Df(x*)`` for a polynomial vector field, exactly."""

    rhs = check_system(system)
    return sp.Matrix(rhs).jacobian(system.state).xreplace(dict(point)).applyfunc(sp.expand)


@dataclass(frozen=True)
class QuadraticLyapunov:
    """``V = (x - x*)^T P (x - x*)`` with ``P`` from the exact Lyapunov equation."""

    state: tuple[sp.Symbol, ...]
    equilibrium: Mapping[sp.Symbol, sp.Rational]
    a: sp.Matrix
    p: sp.Matrix
    q: sp.Matrix
    function: sp.Expr
    kind: str = CONTINUOUS

    def __post_init__(self) -> None:
        if lyapunov_residual(self.a, self.p, self.q, kind=self.kind) != sp.zeros(*self.p.shape):
            raise ValueError("P does not solve the Lyapunov equation exactly")
        if not is_positive_definite(self.p):
            raise ValueError("P is not positive definite: the linearisation is not stable")


def quadratic_lyapunov(
    system: FirstOrderSystem,
    equilibrium: Mapping[sp.Symbol, object],
    q: sp.Matrix | None = None,
) -> QuadraticLyapunov:
    """The continuous-time candidate at an exact equilibrium of ``system``.

    Raises unless ``A`` is Hurwitz, decided exactly through ``P > 0``.
    """

    point = exact_point(system, equilibrium)
    check_equilibrium(system, point)
    a = linearization(system, point)
    q = sp.eye(a.rows) if q is None else sp.Matrix(q)
    p = solve_lyapunov(a, q)
    if not is_positive_definite(p):
        raise ValueError("P is not positive definite: the linearisation is not Hurwitz")
    delta = sp.Matrix([x - point[x] for x in system.state])
    function = sp.expand((delta.T * p * delta)[0, 0])
    return QuadraticLyapunov(system.state, point, a, p, q, function)


__all__ = [
    "CONTINUOUS",
    "DISCRETE",
    "QuadraticLyapunov",
    "is_positive_definite",
    "linearization",
    "lyapunov_residual",
    "quadratic_lyapunov",
    "solve_lyapunov",
]
