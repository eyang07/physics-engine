"""Damped pendulum built from its Lagrangian: region of attraction below the separatrix.

``L = theta_dot^2 / 2 - (1 - cos theta)`` with Rayleigh dissipation
``b theta_dot^2 / 2`` (``m = ell = g = 1``, ``b = 1/2``) becomes a first-order
system through the mechanics bridge; ``V = E - E(0)`` is the energy, and
``sin``/``cos`` are recast exactly onto the circle ``s^2 + c^2 = 1``. ``V'`` is
only semidefinite, so the LaSalle form is used (domain ``|theta_dot| <= 3``);
bisection finds the largest certified level, and the separatrix level
``V = 2`` (through the upright saddle) is refuted. Without damping the energy
is conserved.
"""

from __future__ import annotations

import sympy as sp

from engine.figures import Slice, curve, figure, level_curves, trajectory
from engine.package import Study, describe_system
from engine.properties.continuous import StateDomain, lie
from engine.smt.recast import recast_system
from engine.stability.energy import lagrangian_energy_candidate
from engine.verify import Conserved, LevelSearch, RegionOfAttraction, verify
from systems.pendulum import build_system

ID = "damped_pendulum"
TITLE = "Damped pendulum: LaSalle region of attraction from the Lagrangian"
R = sp.Rational
DAMPING, SPEED_BOUND, SEPARATRIX = R(1, 2), R(3), R(2)


def pendulum():
    return build_system(mass=sp.Integer(1), length=sp.Integer(1), gravity=sp.Integer(1))


def damped():
    """``(first-order flow, recast, recast V, recast x*, domain)``."""

    lagrangian = pendulum()
    (theta,), (theta_dot,) = lagrangian.q, lagrangian.qdot
    candidate = lagrangian_energy_candidate(lagrangian, {theta: 0, theta_dot: 0},
                                            dissipation=DAMPING * theta_dot**2 / 2)
    recast = recast_system(candidate.system, [theta])
    domain = StateDomain.box({theta_dot: (-SPEED_BOUND, SPEED_BOUND)}, circles=recast.circles)
    return candidate.system, recast, recast.expression(candidate.function), recast.point({theta: 0, theta_dot: 0}), domain


def claims():
    _, recast, V, point, domain = damped()
    undamped = recast_system(pendulum().to_first_order(), list(pendulum().q))
    return (
        RegionOfAttraction("region-of-attraction", recast.system, V, point, domain, LevelSearch(R(1), R(4), 8), 2),
        RegionOfAttraction("separatrix-level", recast.system, V, point, domain, SEPARATRIX, 2),
        Conserved("undamped-energy", undamped.system, undamped.expression(pendulum().energy()), undamped.circles),
    )


def study(**_options) -> Study:
    results = tuple(verify(c) for c in claims())
    flow, recast, V, _, _ = damped()
    theta, theta_dot = flow.state
    sine, cosine = recast.circles[0]
    view = Slice(((theta, -3.5, 3.5), (theta_dot, -3, 3)), embed={sine: sp.sin(theta), cosine: sp.cos(theta)})
    level = float(R(results[0].evidence["level"]))
    starts = [{theta: 3.0, theta_dot: 0.0}, {theta: -1.0, theta_dot: 2.5}, {theta: 0.0, theta_dot: -2.9}]
    fig = figure(
        view, fields={"V": V, "Vdot": lie(V, recast.system)}, vector=tuple(flow.rhs),
        curves=[curve(f"certified V = {results[0].evidence['level']}", level_curves(view, V, level)),
                curve("separatrix V = 2", level_curves(view, V, 2.0))],
        trajectories=[trajectory(flow, s, view, horizon=20.0) for s in starts],
    )
    info = describe_system(flow, kind="polynomial-vector-field (after exact trig recast)",
                           parameters={"m": 1, "ell": 1, "g": 1, "b": DAMPING},
                           description="from L = theta_dot^2/2 - (1 - cos theta) with Rayleigh dissipation b theta_dot^2/2")
    figures = {results[0].id: fig, results[1].id: fig}
    return Study(ID, TITLE, info, results, figures, summary=" ".join(__doc__.split("\n\n")[0].split()))
