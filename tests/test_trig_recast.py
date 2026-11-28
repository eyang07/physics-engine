"""Exact sin/cos recast: Lie derivatives commute, bare angles are refused."""

from __future__ import annotations

import pytest
import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem
from engine.smt.recast import RecastError, recast_expression, recast_system
from systems.pendulum import build_system as build_pendulum

_R = sp.Rational


def _lie(expression: sp.Basic, system: FirstOrderSystem) -> sp.Expr:
    return sp.expand(sum(sp.diff(expression, x) * f for x, f in zip(system.state, system.rhs)))


def _damped_pendulum() -> FirstOrderSystem:
    lagrangian = build_pendulum(mass=sp.Integer(1), length=sp.Integer(1), gravity=sp.Integer(1))
    (theta_dot,) = lagrangian.qdot
    return lagrangian.to_first_order(dissipation=_R(1, 2) * theta_dot**2 / 2)


def test_lie_derivative_commutes_with_the_recast() -> None:
    system = _damped_pendulum()
    theta, theta_dot = system.state
    recast = recast_system(system, [theta])
    candidates = [
        theta_dot**2 / 2 + 1 - sp.cos(theta),
        sp.sin(theta) * theta_dot**3 + sp.cos(theta) ** 2,
        sp.sin(theta) ** 3 - 2 * sp.cos(theta) * sp.sin(theta) * theta_dot,
    ]
    for candidate in candidates:
        before = recast.expression(sp.expand(_lie(candidate, system)))
        after = _lie(recast.expression(candidate), recast.system)
        assert sp.expand(before - after) == 0


def test_recast_field_and_invariant_circle() -> None:
    system = _damped_pendulum()
    theta, theta_dot = system.state
    recast = recast_system(system, [theta])
    s, c, w = recast.system.state
    assert (s.name, c.name, w) == ("sin_theta", "cos_theta", theta_dot)
    assert recast.system.rhs == (c * w, -s * w, -s - w / 2)
    assert recast.variety_residuals() == (0,)
    assert recast.constraints == (sp.Eq(s**2 + c**2, 1),)
    assert recast.point({theta: sp.pi, theta_dot: 0}) == {s: 0, c: -1, w: 0}
    with pytest.raises(RecastError, match="rational"):
        recast.point({theta: sp.pi / 3, theta_dot: 0})


@pytest.mark.parametrize(
    "bad",
    [
        lambda t: t,
        lambda t: t * sp.sin(t),
        lambda t: sp.sin(2 * t),
        lambda t: sp.cos(t + 1),
    ],
)
def test_bare_angle_is_refused(bad) -> None:
    theta = sp.Symbol("theta", real=True)
    w = sp.Symbol("w", real=True)
    with pytest.raises(RecastError):
        recast_system(FirstOrderSystem((theta, w), (w, bad(theta))), [theta])
    recast = recast_system(FirstOrderSystem((theta, w), (w, -sp.sin(theta))), [theta])
    with pytest.raises(RecastError):
        recast_expression(bad(theta), recast.angles)


def test_recast_name_collision_is_refused() -> None:
    theta = sp.Symbol("theta", real=True)
    clash = sp.Symbol("sin_theta", real=True)
    with pytest.raises(RecastError, match="collide"):
        recast_system(FirstOrderSystem((theta, clash), (clash, -sp.sin(theta))), [theta])
