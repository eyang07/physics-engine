"""Exact rational Lyapunov equation and energy candidates."""

from __future__ import annotations

import pytest
import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem
from engine.mechanics.hamiltonian import HamiltonianSystem
from engine.stability.energy import hamiltonian_energy_candidate, lagrangian_energy_candidate
from engine.stability.linear import (
    DISCRETE,
    is_positive_definite,
    lyapunov_residual,
    quadratic_lyapunov,
    solve_lyapunov,
)
from casestudies.controlled_spring import closed_loop as spring_closed_loop
from systems.pendulum import build_system as build_pendulum
from systems.reversed_van_der_pol import build_system as build_van_der_pol

_R = sp.Rational


def test_van_der_pol_lyapunov_equation_is_exact() -> None:
    system = build_van_der_pol(1)
    x, y = system.state
    candidate = quadratic_lyapunov(system, {x: 0, y: 0})
    assert candidate.p == sp.Matrix([[_R(3, 2), _R(-1, 2)], [_R(-1, 2), 1]])
    assert lyapunov_residual(candidate.a, candidate.p, candidate.q) == sp.zeros(2, 2)
    assert all(isinstance(e, sp.Rational) for e in candidate.p)
    assert is_positive_definite(candidate.p)
    assert candidate.function == _R(3, 2) * x**2 - x * y + y**2


def test_spring_lyapunov_equation_is_exact() -> None:
    system = spring_closed_loop()
    candidate = quadratic_lyapunov(system, {s: 0 for s in system.state})
    assert candidate.a == sp.Matrix([[0, 1], [-2, -3]])
    assert lyapunov_residual(candidate.a, candidate.p, candidate.q) == sp.zeros(2, 2)
    # Sylvester: leading minors 5/4 and det(P) are positive, exactly.
    assert candidate.p[0, 0] > 0 and candidate.p.det() > 0


def test_non_hurwitz_and_singular_are_refused() -> None:
    x, y = sp.symbols("x y", real=True)
    unstable = FirstOrderSystem((x, y), (y, x - y))  # saddle: P is indefinite
    with pytest.raises(ValueError, match="positive definite"):
        quadratic_lyapunov(unstable, {x: 0, y: 0})
    centre = FirstOrderSystem((x, y), (y, -x))  # eigenvalues +-i sum to zero
    with pytest.raises(ValueError, match="singular"):
        quadratic_lyapunov(centre, {x: 0, y: 0})
    with pytest.raises(ValueError, match="rational"):
        solve_lyapunov(sp.Matrix([[sp.Float(-1.0)]]))


def test_discrete_lyapunov_equation() -> None:
    a = sp.Matrix([[_R(1, 2), 1], [0, _R(-1, 3)]])
    p = solve_lyapunov(a, kind=DISCRETE)
    assert lyapunov_residual(a, p, sp.eye(2), kind=DISCRETE) == sp.zeros(2, 2)
    assert is_positive_definite(p)
    assert not is_positive_definite(solve_lyapunov(sp.Matrix([[2]]), kind=DISCRETE))


def test_sylvester_criterion() -> None:
    assert is_positive_definite(sp.Matrix([[2, 1], [1, 1]]))
    assert not is_positive_definite(sp.Matrix([[1, 2], [2, 1]]))
    assert not is_positive_definite(sp.Matrix([[1, 0], [1, 1]]))  # not symmetric


def test_energy_candidate_and_dissipation_identity() -> None:
    lagrangian = build_pendulum(mass=sp.Integer(1), length=sp.Integer(1), gravity=sp.Integer(1))
    (theta,), (theta_dot,) = lagrangian.q, lagrangian.qdot
    candidate = lagrangian_energy_candidate(
        lagrangian, {theta: 0, theta_dot: 0}, dissipation=theta_dot**2 / 4
    )
    assert sp.simplify(candidate.function - (theta_dot**2 / 2 + 1 - sp.cos(theta))) == 0
    assert candidate.identity_status == "holds"
    assert sp.expand(candidate.balance.power + theta_dot**2 / 2) == 0
    with pytest.raises(ValueError, match="equilibrium"):
        lagrangian_energy_candidate(lagrangian, {theta: 1, theta_dot: 0})


def test_hamiltonian_energy_candidate_is_conserved() -> None:
    q, p = sp.symbols("q p", real=True)
    system = HamiltonianSystem((q,), (p,), p**2 / 2 + q**2 / 2 + 3)
    candidate = hamiltonian_energy_candidate(system, {q: 0, p: 0})
    assert candidate.function == p**2 / 2 + q**2 / 2
    assert candidate.identity_status == "holds"
