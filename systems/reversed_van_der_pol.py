from __future__ import annotations

import sympy as sp

from engine.dynamics import FirstOrderSystem
from engine.mechanics.coordinates import CoordinateChart


def build_system(mu: sp.Expr | int | None = None) -> FirstOrderSystem:
    """Van der Pol in reversed time: ``x' = -y``, ``y' = x + mu (x^2 - 1) y``.

    The origin is asymptotically stable; its region of attraction is bounded
    by the (unstable) limit cycle. ``mu = 1`` is the classical benchmark.
    """

    chart = CoordinateChart.from_names("x y")
    x, y = chart.coordinates
    mu_value = sp.Symbol("mu", positive=True) if mu is None else sp.sympify(mu)
    return FirstOrderSystem(
        state=chart.coordinates,
        rhs=(-y, x + mu_value * (x**2 - 1) * y),
        parameters=(mu_value,) if isinstance(mu_value, sp.Symbol) else (),
        time=chart.time,
    )


system = build_system()
