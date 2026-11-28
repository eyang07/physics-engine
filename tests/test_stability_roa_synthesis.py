"""Level bisection and counterexample-guided synthesis."""

from __future__ import annotations

import numpy as np
import pytest
import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem
from engine.properties.continuous import StateDomain
from engine.properties.lyapunov import region_of_attraction_conditions
from engine.smt.standing import STANDING_CLOSED_BY_BOTH, STANDING_OPEN
from engine.stability.roa import SMALLEST, bisect_level, measured_attraction_level
from engine.stability.synthesis import monomial_template, synthesize_region_lyapunov

_R = sp.Rational
x, y = sp.symbols("x y", real=True)
VDP = FirstOrderSystem((x, y), (-y, x + (x**2 - 1) * y))
BOX = StateDomain.box({x: (-3, 3), y: (-3, 3)})


def test_bisection_records_every_probe_and_exact_levels() -> None:
    linear = FirstOrderSystem((x, y), (-x, -y))
    domain = StateDomain.box({x: (-1, 1), y: (-1, 1)})

    def at(level):
        return region_of_attraction_conditions(
            linear, x**2 + y**2, {x: 0, y: 0}, domain, level, prefix="lin"
        )

    search = bisect_level(at, _R(1, 2), 2, iterations=4)
    # V > c on the boundary of [-1, 1]^2 holds exactly for c < 1.
    assert search.certified == _R(31, 32)
    assert search.bracket == (_R(31, 32), _R(17, 16))
    assert [p.level for p in search.probes] == [2, _R(1, 2), _R(5, 4), _R(7, 8), _R(17, 16), _R(31, 32)]
    assert all(isinstance(p.level, sp.Rational) for p in search.probes)
    smallest = bisect_level(at, _R(1, 2), 2, iterations=1, seek=SMALLEST)
    # Seeking the smallest level: the low end is already certified, so it is reported.
    assert smallest.certified == _R(1, 2) and len(smallest.probes) == 1
    with pytest.raises(ValueError):
        bisect_level(at, 0, 1, iterations=1)


def test_measured_level_is_labelled_measured() -> None:
    linear = FirstOrderSystem((x, y), (-x, -y))
    samples = np.array([[0.5, 0.5], [1.0, -1.0]])
    measured = measured_attraction_level(linear, x**2 + y**2, {x: 0, y: 0}, samples, horizon=20.0)
    assert measured.label == "measured"
    assert measured.failures == 0 and measured.level == float("inf")
    assert measured.to_dict()["level"] is None


def test_monomial_template() -> None:
    assert monomial_template((x, y), (2,)) == (x**2, x * y, y**2)
    assert len(monomial_template((x, y), (2, 3, 4))) == 12
    with pytest.raises(ValueError):
        monomial_template((x,), (1,))


def _small_run(max_iterations: int):
    ring = [(_R(1), _R(0)), (_R(0), _R(1)), (_R(-1), _R(0)), (_R(0), _R(-1))]
    edge = [(_R(3), _R(0)), (_R(-3), _R(0)), (_R(0), _R(3)), (_R(0), _R(-3))]
    return synthesize_region_lyapunov(
        VDP,
        monomial_template((x, y), (2,)),
        {x: 0, y: 0},
        BOX,
        targets=ring,
        positivity_samples=ring,
        boundary_samples=edge,
        max_iterations=max_iterations,
    )


def test_synthesis_is_deterministic_and_a_capped_run_is_open() -> None:
    first = _small_run(1)
    assert first.standing == STANDING_OPEN
    assert first.function is None
    assert first.reason == "iteration cap reached"
    assert len(first.iterations) == 1
    assert first.iterations[0].counterexamples  # a failed condition fed back
    assert _small_run(1).to_dict() == first.to_dict()


def test_synthesis_accepts_only_through_the_ordinary_conditions() -> None:
    result = _small_run(12)
    if result.standing == STANDING_OPEN:
        pytest.fail(f"quadratic synthesis on the small ring did not converge: {result.reason}")
    assert result.function is not None
    check = region_of_attraction_conditions(VDP, result.function, {x: 0, y: 0}, BOX, 1, prefix="re")
    assert check.decide().standing.standing in (STANDING_CLOSED_BY_BOTH, "closed")
    last = result.iterations[-1]
    assert last.standing == result.standing and last.counterexamples == ()
