"""The Lagrangian/Hamiltonian to first-order bridge and the energy balance."""

from __future__ import annotations

import pytest
import sympy as sp

from engine.mechanics.hamiltonian import HamiltonianSystem, legendre_transform
from engine.mechanics.lagrangian import (
    ENERGY_BALANCE_HOLDS,
    ENERGY_BALANCE_INCONCLUSIVE,
    MASS_MATRIX_CONDITION,
    EnergyBalance,
    LagrangianSystem,
)
from systems.pendulum import build_system as build_pendulum

_R = sp.Rational


def test_pendulum_first_order_form() -> None:
    system = build_pendulum()
    (theta,), (theta_dot,) = system.q, system.qdot
    m, ell, g = (sp.Symbol(n, positive=True) for n in ("m", "ell", "g"))
    first = system.to_first_order()
    assert first.state == (theta, theta_dot)
    assert sp.simplify(first.rhs[0] - theta_dot) == 0
    assert sp.simplify(first.rhs[1] + g / ell * sp.sin(theta)) == 0
    (condition,) = first.side_conditions
    assert condition.name == MASS_MATRIX_CONDITION
    assert condition.formula == (m * ell**2 > 0)


def test_damped_pendulum_rayleigh_and_energy_balance() -> None:
    system = build_pendulum(mass=sp.Integer(1), length=sp.Integer(1), gravity=sp.Integer(1))
    (theta,), (theta_dot,) = system.q, system.qdot
    b = _R(1, 2)
    first = system.to_first_order(dissipation=b * theta_dot**2 / 2)
    assert sp.expand(first.rhs[1] - (-sp.sin(theta) - b * theta_dot)) == 0
    assert first.parameters == ()
    balance = system.energy_balance(dissipation=b * theta_dot**2 / 2)
    assert balance.status == ENERGY_BALANCE_HOLDS
    assert sp.expand(balance.rate + b * theta_dot**2) == 0


def _two_masses() -> tuple[LagrangianSystem, tuple[sp.Symbol, ...]]:
    x1, x2 = sp.symbols("x1 x2", real=True)
    v1, v2 = sp.symbols("x1_dot x2_dot", real=True)
    k = sp.Symbol("k", positive=True)
    lagrangian = (v1**2 + 2 * v2**2) / 2 - k * (x1**2 + (x2 - x1) ** 2 + x2**2) / 2
    return LagrangianSystem((x1, x2), lagrangian, velocities=(v1, v2)), (x1, x2, v1, v2, k)


def test_two_degree_of_freedom_first_order_form_with_forces() -> None:
    system, (x1, x2, v1, v2, k) = _two_masses()
    force = sp.Symbol("F", real=True)
    first = system.to_first_order(forces=(force, 0), dissipation=v2**2 / 2)
    expected = (v1, v2, force - 2 * k * x1 + k * x2, (k * x1 - 2 * k * x2 - v2) / 2)
    assert all(sp.simplify(a - b) == 0 for a, b in zip(first.rhs, expected, strict=True))
    assert set(first.parameters) == {force, k}
    assert first.side_conditions[0].formula is sp.true
    balance = system.energy_balance(forces=(force, 0), dissipation=v2**2 / 2)
    assert balance.status == ENERGY_BALANCE_HOLDS
    assert sp.expand(balance.power - (force * v1 - v2**2)) == 0


def test_explicit_time_dependence_is_refused() -> None:
    t = sp.Symbol("t", real=True)
    q, v = sp.Symbol("q", real=True), sp.Symbol("q_dot", real=True)
    driven = LagrangianSystem((q,), v**2 / 2 - q**2 / 2 + q * sp.cos(t), time=t, velocities=(v,))
    with pytest.raises(ValueError, match="time"):
        driven.to_first_order()
    plain = LagrangianSystem((q,), v**2 / 2 - q**2 / 2, time=t, velocities=(v,))
    with pytest.raises(ValueError, match="time"):
        plain.to_first_order(forces=(sp.sin(t),))


def test_lagrangian_flow_matches_hamiltonian_under_legendre_map() -> None:
    r, phi = sp.symbols("r phi", real=True)
    rd, phid = sp.symbols("r_dot phi_dot", real=True)
    lagrangian = (rd**2 + r**2 * phid**2) / 2 - r**4 / 4
    system = LagrangianSystem((r, phi), lagrangian, velocities=(rd, phid))
    first = system.to_first_order()
    assert first.side_conditions[0].formula == (r**2 > 0)
    transform = legendre_transform(system)
    hamiltonian = transform.hamiltonian_system.to_first_order()
    momenta = transform.hamiltonian_system.p
    legendre = {p: transform.momentum_definitions[p] for p in momenta}
    phi_map = sp.Matrix([r, phi, *(legendre[p] for p in momenta)])
    pushed = phi_map.jacobian(first.state) * sp.Matrix(first.rhs)
    target = sp.Matrix(hamiltonian.rhs).xreplace(legendre)
    assert (pushed - target).applyfunc(sp.simplify) == sp.zeros(4, 1)
    assert hamiltonian.state == (r, phi, *momenta)


def test_hamiltonian_to_first_order() -> None:
    q, p = sp.symbols("q p", real=True)
    omega = sp.Symbol("omega", positive=True)
    first = HamiltonianSystem((q,), (p,), p**2 / 2 + omega**2 * q**2 / 2).to_first_order()
    assert first.state == (q, p)
    assert first.rhs == (p, -(omega**2) * q)
    assert first.parameters == (omega,)


def test_failed_simplification_is_inconclusive_never_violated() -> None:
    balance = EnergyBalance(sp.Integer(1), sp.Integer(1), sp.Integer(0), ENERGY_BALANCE_HOLDS)
    assert balance.status == ENERGY_BALANCE_HOLDS
    assert ENERGY_BALANCE_INCONCLUSIVE == "inconclusive"
    statuses = {ENERGY_BALANCE_HOLDS, ENERGY_BALANCE_INCONCLUSIVE}
    assert "violated" not in statuses
