"""Reversed Van der Pol (``mu = 1``): region of attraction of the origin.

``V`` is the exact quadratic from the Lyapunov equation ``A^T P + P A = -I``
(``V = 3/2 x^2 - x y + y^2``); the strict form on ``D = [-3, 3]^2`` certifies
``{V <= c}`` and bisection finds the largest certified ``c``; ``c = 3``
reaches past the limit cycle and is refuted. Lyapunov synthesis (CEGIS) is
opt-in (``--synthesis``): its screening uses a wall-clock cap, so it is not
part of the deterministic default run, and it is reported ``open`` unless it
converges.
"""

from __future__ import annotations

from dataclasses import replace

import sympy as sp

from engine.figures import Slice, curve, figure, level_curves, trajectory
from engine.package import Study, describe_system
from engine.properties.continuous import StateDomain, lie
from engine.stability.linear import quadratic_lyapunov
from engine.stability.synthesis import monomial_template, synthesize_region_lyapunov
from engine.verify import LevelSearch, RegionOfAttraction, Result, verify
from systems.reversed_van_der_pol import build_system

ID = "van_der_pol"
TITLE = "Reversed Van der Pol: region of attraction by bisection"
R = sp.Rational
BOX = R(3)


def setup():
    system = build_system(1)
    x, y = system.state
    origin = {x: 0, y: 0}
    domain = StateDomain.box({x: (-BOX, BOX), y: (-BOX, BOX)})
    return system, quadratic_lyapunov(system, origin).function, origin, domain


def claims():
    system, V, origin, domain = setup()
    return (
        RegionOfAttraction("region-of-attraction", system, V, origin, domain, LevelSearch(R(1), R(4), 8)),
        RegionOfAttraction("level-3", system, V, origin, domain, R(3)),
    )


def synthesise(max_iterations: int = 25, goal: object = 3) -> Result:
    """CEGIS for ``{V <= 1}`` containing ``{V_quad <= goal}``; ``open`` unless it converges."""

    system, V_quad, origin, domain = setup()
    x, y = system.state
    half = [R(k, 2) for k in range(-6, 7)]
    grid = [(a, b) for a in half for b in half if (a, b) != (0, 0)]
    found = synthesize_region_lyapunov(
        system, monomial_template((x, y), (2, 4)), origin, domain,
        targets=[p for p in grid if V_quad.xreplace({x: p[0], y: p[1]}) <= R(goal)],
        positivity_samples=grid, boundary_samples=[p for p in grid if BOX in (abs(p[0]), abs(p[1]))],
        grid=16, max_iterations=max_iterations, prefix="synthesis",
    )
    if found.function is None:
        return Result("synthesis", "region-of-attraction", "a synthesised V certifies {V <= 1}",
                      "CEGIS (untrusted learner); acceptance only through the strict-form conditions",
                      ("not deterministic: screening uses a wall-clock cap",), None,
                      evidence={"synthesis": found.to_dict()})
    result = verify(RegionOfAttraction("synthesis", system, found.function, origin, domain, R(1)))
    return replace(result, evidence={**result.evidence, "synthesis": found.to_dict()})


def study(*, synthesis: bool = False, **_options) -> Study:
    results = tuple(verify(c) for c in claims()) + ((synthesise(),) if synthesis else ())
    system, V, _, _ = setup()
    x, y = system.state
    view = Slice(((x, -3, 3), (y, -3, 3)))
    level = float(R(results[0].evidence["level"]))
    fig = figure(
        view, fields={"V": V, "Vdot": lie(V, system)}, vector=tuple(system.rhs),
        curves=[curve(f"certified V = {results[0].evidence['level']}", level_curves(view, V, level)),
                curve("V = 3 (refuted)", level_curves(view, V, 3.0))],
        trajectories=[trajectory(system, s, view, horizon=15.0) for s in ({x: 1.0, y: 1.0}, {x: -1.5, y: 0.5})],
    )
    info = describe_system(system, kind="polynomial-vector-field", parameters={"mu": 1},
                           description="x' = -y, y' = x + mu (x^2 - 1) y")
    return Study(ID, TITLE, info, results, {results[0].id: fig, results[1].id: fig},
                 summary=" ".join(__doc__.split("\n\n")[0].split()))
