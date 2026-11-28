"""Exact zero-order-hold sampling: closed form, sample map, refusal of non-polynomial flows."""

from __future__ import annotations

import pytest
import sympy as sp

from engine.dynamics.controlled import ControlledFirstOrderSystem
from engine.dynamics.discrete import euler_discretization
from engine.sampled import NonPolynomialFlowError, exact_zoh, sampled_loop
from engine.sampled.compose import check_decoupling
from systems import drone_point_mass as drone

R = sp.Rational
x, y, z, u, w = sp.symbols("x y z u w", real=True)
TAU = sp.Symbol("tau", real=True)


def _same(a, b) -> bool:
    return all(sp.expand(p - q) == 0 for p, q in zip(a, b, strict=True))


def test_flow_is_identity_at_zero_and_the_sample_map_at_dt() -> None:
    plant = drone.vertical_axis_plant(drone.DroneParams(), drone.DEFAULT_DISTURBANCE)
    zoh = exact_zoh(plant, R(1, 4))
    assert _same(zoh.flow_at(0), plant.state)
    assert _same(zoh.flow_at(zoh.dt), zoh.sample_map.update)


def test_flow_equals_the_hand_derived_closed_form() -> None:
    q, v = drone.DRONE_STATE[2], drone.DRONE_STATE[5]
    u3, w3 = drone.DRONE_CONTROLS[2], sp.Symbol("w3", real=True)
    zoh = exact_zoh(drone.vertical_axis_plant(drone.DroneParams(), drone.DEFAULT_DISTURBANCE), R(1, 4))
    a = u3 - 1 + w3  # gravity g = 1
    assert _same(zoh.flow, (q + v * zoh.tau + a * zoh.tau**2 / 2, v + a * zoh.tau))


def test_flow_solves_the_ode_for_an_integrator_chain() -> None:
    plant = ControlledFirstOrderSystem(state=(x, y, z), controls=(u,), rhs=(y, z, u - 2 * y + 0 * x + 3))
    # A = [[0,1,0],[0,0,1],[0,-2,0]] is not nilpotent: refused.
    with pytest.raises(NonPolynomialFlowError, match="nilpotent"):
        exact_zoh(plant, R(1, 2))
    chain = ControlledFirstOrderSystem(state=(x, y, z), controls=(u,), rhs=(y, z, u + 3))
    zoh = exact_zoh(chain, R(1, 2), tau=TAU)
    flow = dict(zip(chain.state, zoh.flow))
    for symbol, rhs in zip(chain.state, chain.rhs):
        assert sp.expand(sp.diff(flow[symbol], TAU) - rhs.xreplace(flow)) == 0
    assert sp.expand(flow[x] - (x + y * TAU + z * TAU**2 / 2 + (u + 3) * TAU**3 / 6)) == 0


@pytest.mark.parametrize("dt", [R(1, 8), R(1, 4), R(3, 4)])
def test_exact_zoh_reproduces_the_drone_maps(dt) -> None:
    params = drone.DroneParams(timestep=float(dt))
    wind = drone.DEFAULT_DISTURBANCE
    pairs = [
        (drone.horizontal_axis_plant(params), drone.horizontal_axis_system(params)),
        (drone.vertical_axis_plant(params), drone.vertical_axis_system(params)),
        (drone.horizontal_axis_plant(params, wind), drone.horizontal_disturbed_axis_system(params, wind)),
        (drone.vertical_axis_plant(params, wind), drone.vertical_disturbed_axis_system(params, wind)),
        (drone.horizontal_plane_plant(params), drone.horizontal_plane_system(params)),
        (drone.point_mass_plant(params), drone.build_system(params)),
    ]
    for plant, existing in pairs:
        zoh = exact_zoh(plant, dt)
        assert zoh.sample_map.state == existing.state
        assert _same(zoh.sample_map.update, existing.update)
    closed = exact_zoh(drone.horizontal_axis_plant(params), dt).sample_map.closed_loop(
        drone.horizontal_axis_control_law(params)
    )
    assert closed.update == drone.horizontal_axis_closed_loop(params).update


def test_exact_zoh_differs_from_euler() -> None:
    plant = drone.horizontal_axis_plant()
    exact = exact_zoh(plant, R(1, 4)).sample_map.update
    euler = euler_discretization(plant, R(1, 4)).update
    q, v = plant.state
    (u1,) = plant.controls
    assert sp.expand(exact[0] - euler[0]) == u1 / 32  # the dt^2/2 term Euler drops
    assert sp.expand(exact[1] - euler[1]) == 0


@pytest.mark.parametrize(
    "rhs",
    [
        (y, -x),  # harmonic oscillator: exp(A tau) is trigonometric
        (y, -y + u),  # damping: exponential
        (y, x**2 + u),  # nonlinear
        (sp.sin(y), u),  # transcendental
    ],
)
def test_non_polynomial_flows_are_refused(rhs) -> None:
    plant = ControlledFirstOrderSystem(state=(x, y), controls=(u,), rhs=rhs)
    with pytest.raises(NonPolynomialFlowError):
        exact_zoh(plant, R(1, 4))


def test_time_varying_plant_is_refused() -> None:
    t = sp.Symbol("t", real=True)
    plant = ControlledFirstOrderSystem(state=(x, y), controls=(u,), rhs=(y, u + t), time=t)
    with pytest.raises(NonPolynomialFlowError, match="time-varying"):
        exact_zoh(plant, R(1, 4))


def test_inexact_timestep_is_refused() -> None:
    with pytest.raises(ValueError, match="dyadic"):
        exact_zoh(drone.horizontal_axis_plant(), 0.1)


def test_sampled_loop_evaluates_the_held_input_exactly() -> None:
    params = drone.DroneParams()
    loop = sampled_loop(exact_zoh(drone.horizontal_axis_plant(params), R(1, 4)), drone.horizontal_axis_control_law(params))
    q, v = loop.state
    state = {q: R(7, 8), v: R(1, 8)}  # ceiling band moving out: brake with u = -1
    assert loop.control_at(state) == {loop.controls[0]: -1}
    assert loop.exact_flow(state, {}, R(1, 8)) == {q: R(7, 8) + R(1, 64) - R(1, 128), v: 0}
    assert loop.exact_step(state, {}) == {q: R(7, 8) + R(1, 32) - R(1, 32), v: -R(1, 8)}


def test_three_axis_drone_decouples_structurally() -> None:
    params = drone.DroneParams()
    zoh = exact_zoh(drone.point_mass_plant(params), R(1, 4))
    s, c = drone.DRONE_STATE, drone.DRONE_CONTROLS
    groups = [(s[0], s[3]), (s[1], s[4]), (s[2], s[5])]
    controls = [(c[0],), (c[1],), (c[2],)]
    report = check_decoupling(zoh, drone.guard_band_control_law(params), groups, controls)
    assert report["decoupled"]
    coupled = {**drone.guard_band_control_law(params), c[0]: s[1]}  # u1 reading q2
    assert not check_decoupling(zoh, coupled, groups, controls)["decoupled"]
