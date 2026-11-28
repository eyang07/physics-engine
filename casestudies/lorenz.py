"""Lorenz system (sigma = 10, rho = 28, beta = 8/3): an absorbing ellipsoid.

``B_C = rho x^2 + sigma y^2 + sigma (z - 2 rho)^2 - C``. The strict barrier
condition ``B' < 0`` on ``{B_C = 0}`` makes ``{B_C <= 0}`` forward invariant;
bisection on ``C`` finds the smallest certified level in ``[30000, 35000]``.
"""

from __future__ import annotations

import sympy as sp

from engine.figures import Slice, curve, figure, level_curves, trajectory
from engine.package import Study, describe_system
from engine.properties.continuous import lie
from engine.verify import Barrier, LevelSearch, verify
from systems.lorenz_attractor import build_system

ID = "lorenz"
TITLE = "Lorenz: absorbing ellipsoid by a strict barrier"
R = sp.Rational
PARAMETERS = {"sigma": R(10), "rho": R(28), "beta": R(8, 3)}


def system_and_shape():
    system = build_system(**PARAMETERS)
    x, y, z = system.state
    s, r = PARAMETERS["sigma"], PARAMETERS["rho"]
    return system, r * x**2 + s * y**2 + s * (z - 2 * r) ** 2


def claims():
    system, shape = system_and_shape()
    return (Barrier("absorbing-ellipsoid", system, shape, level=LevelSearch(R(30000), R(35000), 10, seek="smallest")),)


def study(**_options) -> Study:
    (claim,) = claims()
    result = verify(claim)
    system, shape = system_and_shape()
    x, y, z = system.state
    level = float(R(result.evidence["level"]))
    view = Slice(((x, -40, 40), (z, -5, 95)), embed={y: 0})
    fig = figure(
        view, fields={"B": shape - level, "Bdot": lie(shape, system)},
        curves=[curve("certified ellipsoid (slice y = 0)", level_curves(view, shape, level))],
        trajectories=[trajectory(system, {x: 1.0, y: 1.0, z: 1.0}, view, horizon=20.0, step=2e-3, every=10)],
    )
    info = describe_system(system, kind="polynomial-vector-field", parameters=PARAMETERS,
                           description="x' = sigma (y - x), y' = x (rho - z) - y, z' = x y - beta z")
    return Study(ID, TITLE, info, (result,), {result.id: fig}, summary=" ".join(__doc__.split("\n\n")[0].split()))
