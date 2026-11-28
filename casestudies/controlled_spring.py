"""Damped spring with state feedback ``u = -x - 13/5 v``: global asymptotic stability.

``V = (x, v) P (x, v)^T`` solves the closed loop's Lyapunov equation
``A^T P + P A = -I`` exactly over the rationals; ``V > 0`` and ``V' < 0`` away
from the origin, with ``V`` a positive definite quadratic form, give global
asymptotic stability.
"""

from __future__ import annotations

import sympy as sp

from engine.figures import Slice, curve, figure, level_curves, trajectory
from engine.package import Study, describe_system
from engine.properties.continuous import lie
from engine.stability.linear import quadratic_lyapunov
from engine.verify import GlobalStability, verify
from systems.controlled_spring import build_system

ID = "controlled_spring"
TITLE = "Controlled spring: global asymptotic stability"
R = sp.Rational


def closed_loop():
    spring = build_system(mass=sp.Integer(1), stiffness=sp.Integer(1), damping=R(2, 5))
    x, v = spring.state
    (u,) = spring.controls
    return spring.closed_loop({u: -x - R(13, 5) * v})


def claims():
    system = closed_loop()
    origin = {s: 0 for s in system.state}
    return (GlobalStability("global-stability", system, quadratic_lyapunov(system, origin).function, origin),)


def study(**_options) -> Study:
    (claim,) = claims()
    result = verify(claim)
    system, V = claim.system, claim.function
    x, v = system.state
    view = Slice(((x, -2, 2), (v, -2, 2)))
    starts = [{x: 1.8, v: 0.0}, {x: -1.5, v: 1.5}, {x: 0.0, v: -1.9}]
    fig = figure(
        view, fields={"V": V, "Vdot": lie(V, system)}, vector=tuple(system.rhs),
        curves=[curve(f"V = {c}", level_curves(view, V, c)) for c in (0.5, 1, 2, 4)],
        trajectories=[trajectory(system, s, view, horizon=12.0) for s in starts],
    )
    info = describe_system(system, kind="polynomial-vector-field",
                           parameters={"m": 1, "k": 1, "c": R(2, 5), "K": "(1, 13/5)"},
                           description="x' = v, v' = -k x / m - c v / m + u / m with u = -x - 13/5 v")
    return Study(ID, TITLE, info, (result,), {result.id: fig}, summary=" ".join(__doc__.split("\n\n")[0].split()))
