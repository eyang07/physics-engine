"""Continuous-time case studies against measured ground truth (successor of the
``scripts/continuous_smt.py`` tests; the claims now come from ``casestudies/``)."""

from __future__ import annotations

import numpy as np
import sympy as sp

from casestudies import damped_pendulum, lorenz, van_der_pol
from engine.mechanics.lagrangian import LagrangianSystem
from engine.mechanics.symmetries import InfinitesimalSymmetry, noether_charge
from engine.smt.standing import STANDING_CLOSED_BY_BOTH, STANDING_OPEN, STANDING_REFUTED
from engine.stability.roa import measured_attraction_level
from engine.verify import Barrier, Conserved, LevelSearch, RegionOfAttraction, verify

_R = sp.Rational


def _vdp(level, iterations=None):
    system, V, origin, domain = van_der_pol.setup()
    target = level if iterations is None else LevelSearch(_R(1), _R(4), iterations)
    return verify(RegionOfAttraction("vdp", system, V, origin, domain, target))


def test_van_der_pol_reviewer_measurements_reproduce() -> None:
    assert _vdp(_R(23, 10)).standing == STANDING_CLOSED_BY_BOTH
    fails = _vdp(3)
    assert fails.decided.condition("vdp:decrease") == STANDING_REFUTED
    z3_model = next(v for v in fails.decided.verdicts_for("vdp:decrease") if v.solver == "z3")
    # The reviewer's witness was (-1, 3/4); the field is odd, so (1, -3/4) is
    # the same counterexample under x -> -x, y -> -y.
    assert z3_model.model_validated
    assert dict(z3_model.model) in ({"x": "-1", "y": "3/4"}, {"x": "1", "y": "-3/4"})


def test_van_der_pol_certified_level_inside_measured() -> None:
    result = _vdp(None, iterations=8)
    certified = _R(result.evidence["level"])
    search = result.evidence["search"]
    assert certified >= _R(23, 10) and search["bracket"][0] == str(certified)
    system, V, origin, _ = van_der_pol.setup()
    axis = np.linspace(-3.0, 3.0, 61)
    measured = measured_attraction_level(system, V, origin, np.array([(a, b) for a in axis for b in axis]), horizon=30.0)
    assert measured.label == "measured" and measured.failures > 0
    assert float(certified) < measured.level
    assert not any(p["standing"] == STANDING_CLOSED_BY_BOTH for p in search["probes"] if float(_R(p["level"])) >= measured.level)
    assert _vdp(None, iterations=8).evidence == result.evidence


def test_lorenz_reviewer_measurements_reproduce() -> None:
    system, shape = lorenz.system_and_shape()
    assert verify(Barrier("lorenz", system, shape, level=_R(35000))).standing == STANDING_CLOSED_BY_BOTH
    fails = verify(Barrier("lorenz", system, shape, level=_R(30000)))
    # Both solvers find a point (algebraic, not rational): not closed, not refuted.
    assert fails.standing == STANDING_OPEN
    assert {v.result for v in fails.decided.verdicts_for("lorenz:boundary-decrease")} == {"sat"}


def test_pendulum_region_below_the_separatrix() -> None:
    _, recast, V, point, domain = damped_pendulum.damped()
    at_separatrix = verify(RegionOfAttraction("pendulum", recast.system, V, point, domain, _R(2), 2))
    assert at_separatrix.standing == STANDING_REFUTED
    saddle = {dict(v.model)["cos_theta"] for v in at_separatrix.decided.verdicts_for("pendulum:zero-set")}
    assert saddle == {"-1"}
    assert verify(RegionOfAttraction("above", recast.system, V, point, domain, _R(3), 2)).standing == STANDING_REFUTED
    theta = np.linspace(-np.pi, np.pi, 21)
    samples = np.array([(np.sin(t), np.cos(t), w) for t in theta for w in np.linspace(-3.0, 3.0, 21)])
    samples[np.isclose(np.abs(samples[:, 0]), 0, atol=1e-12) & (samples[:, 1] < 0), 0] = 0.0
    measured = measured_attraction_level(recast.system, V, point, samples, horizon=60.0, step=1e-2)
    assert measured.level == 2.0


def test_pendulum_domain_comes_from_the_lagrangian() -> None:
    _, recast, V, point, domain = damped_pendulum.damped()
    s, c, w = recast.system.state
    assert point == {s: 0, c: 1, w: 0}
    assert sp.expand(V - (w**2 / 2 + 1 - c)) == 0
    assert domain.circles == ((s, c),)


def test_noether_charge_is_conserved_and_momentum_is_not() -> None:
    x, y = sp.symbols("x y", real=True)
    xd, yd = sp.symbols("x_dot y_dot", real=True)
    oscillator = LagrangianSystem(coordinates=(x, y), velocities=(xd, yd), lagrangian=(xd**2 + yd**2) / 2 - (x**2 + y**2) / 2)
    charge = noether_charge(oscillator, InfinitesimalSymmetry.vertical((x, y), (-y, x)))
    assert sp.expand(charge - (x * yd - y * xd)) == 0
    flow = oscillator.to_first_order()
    assert verify(Conserved("rotation-charge", flow, charge)).standing == STANDING_CLOSED_BY_BOTH
    assert verify(Conserved("linear-momentum", flow, xd)).standing == STANDING_REFUTED


def test_van_der_pol_synthesis_capped_run_is_open() -> None:
    result = van_der_pol.synthesise(max_iterations=1)
    assert result.standing == STANDING_OPEN and result.decided is None
    synthesis = result.evidence["synthesis"]
    assert synthesis["reason"] == "iteration cap reached"
    (record,) = synthesis["iterations"]
    assert record["standing"] == STANDING_REFUTED and record["counterexamples"]
