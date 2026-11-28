"""Continuous-time claims: each closes on a true instance and fails on a false one."""

from __future__ import annotations

import pytest
import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem
from engine.properties.barrier import exponential_barrier_conditions, strict_barrier_conditions
from engine.properties.conserved import conserved_conditions
from engine.properties.continuous import StateDomain, check_polynomial, lie
from engine.properties.lyapunov import (
    global_stability_conditions,
    lasalle_conditions,
    lie_chain,
    region_of_attraction_conditions,
)
from engine.smt.standing import STANDING_CLOSED_BY_BOTH, STANDING_OPEN, STANDING_REFUTED

_R = sp.Rational
x, y = sp.symbols("x y", real=True)
CLOSED = (STANDING_CLOSED_BY_BOTH, "closed")


def _validated(decided, query_id: str) -> list[dict[str, str]]:
    return [dict(v.model) for v in decided.verdicts_for(query_id) if v.model_validated]


def test_unit_drift_refutes_both_barrier_forms() -> None:
    drift = FirstOrderSystem((x,), (sp.Integer(1),))
    strict = strict_barrier_conditions(drift, x**2, prefix="b").decide()
    assert strict.standing.standing == STANDING_REFUTED
    assert _validated(strict, "b:boundary-decrease") == [{"x": "0"}, {"x": "0"}]
    exponential = exponential_barrier_conditions(
        drift, x**2, rate=1, margin=_R(1, 4), prefix="e"
    ).decide()
    assert exponential.standing.standing == STANDING_REFUTED
    for model in _validated(exponential, "e:exponential-decrease"):
        value = sp.Rational(model["x"])
        assert value**2 <= _R(1, 4) and 2 * value > -(value**2)


def test_barriers_close_on_a_true_instance() -> None:
    decay = FirstOrderSystem((x, y), (-x + y, -x - y))
    B = x**2 + y**2 - 1
    assert strict_barrier_conditions(decay, B, prefix="s").decide().standing.standing in CLOSED
    assert (
        exponential_barrier_conditions(decay, B, rate=2, margin=1, prefix="e").decide().standing.standing
        in CLOSED
    )
    domain = StateDomain.box({x: (-2, 2), y: (-2, 2)})
    boxed = strict_barrier_conditions(decay, B, domain=domain, prefix="d").decide()
    assert boxed.standing.standing in CLOSED
    assert "d:domain-separation" in [q.id for q in boxed.queries]


def test_barrier_refuses_nonsmooth_and_float() -> None:
    drift = FirstOrderSystem((x,), (sp.Integer(1),))
    with pytest.raises(ValueError, match="polynomial"):
        strict_barrier_conditions(drift, sp.Abs(x) - 1, prefix="a")
    with pytest.raises(ValueError, match="polynomial"):
        strict_barrier_conditions(FirstOrderSystem((x,), (sp.Max(x, 0),)), x - 1, prefix="m")
    with pytest.raises(ValueError, match="rational"):
        strict_barrier_conditions(drift, x - sp.Float(0.5), prefix="f")
    with pytest.raises(ValueError, match="margin"):
        exponential_barrier_conditions(drift, x, rate=1, margin=0, prefix="z")


def test_global_stability_true_and_false() -> None:
    from engine.stability.linear import quadratic_lyapunov

    stable = FirstOrderSystem((x, y), (y, -2 * x - 3 * y))
    V = quadratic_lyapunov(stable, {x: 0, y: 0}).function
    closed = global_stability_conditions(stable, V, {x: 0, y: 0}, prefix="g2").decide()
    assert closed.standing.standing == STANDING_CLOSED_BY_BOTH
    centre = FirstOrderSystem((x, y), (y, -x))
    refuted = global_stability_conditions(centre, x**2 + y**2, {x: 0, y: 0}, prefix="c").decide()
    assert refuted.standing.standing == STANDING_REFUTED
    assert refuted.condition("c:decrease") == STANDING_REFUTED


def test_global_stability_requires_homogeneous_quadratic() -> None:
    stable = FirstOrderSystem((x,), (-x,))
    with pytest.raises(ValueError, match="homogeneous quadratic"):
        global_stability_conditions(stable, x**2 + x**4, {x: 0}, prefix="q")
    shifted = FirstOrderSystem((x,), (1 - x,))
    assert (
        global_stability_conditions(shifted, (x - 1) ** 2, {x: 1}, prefix="s").decide().standing.standing
        == STANDING_CLOSED_BY_BOTH
    )
    with pytest.raises(ValueError, match="not exactly zero"):
        global_stability_conditions(shifted, x**2, {x: 0}, prefix="n")


def test_region_of_attraction_point_exclusion_is_exact() -> None:
    linear = FirstOrderSystem((x, y), (-x, -y))
    domain = StateDomain.box({x: (-1, 1), y: (-1, 1)})
    conditions = region_of_attraction_conditions(linear, x**2 + y**2, {x: 0, y: 0}, domain, _R(1, 2), prefix="r")
    decrease = next(q for q in conditions.queries if q.id == "r:decrease")
    assert "(or (not (= x 0)) (not (= y 0)))" in decrease.text
    assert conditions.decide().standing.standing == STANDING_CLOSED_BY_BOTH
    with pytest.raises(ValueError, match="interior"):
        region_of_attraction_conditions(
            linear, x**2 + y**2, {x: 0, y: 0}, StateDomain.box({x: (0, 1), y: (-1, 1)}), 1, prefix="i"
        )
    with pytest.raises(ValueError, match="every state coordinate"):
        region_of_attraction_conditions(
            linear, x**2 + y**2, {x: 0, y: 0}, StateDomain.box({x: (-1, 1)}), 1, prefix="k"
        )
    with pytest.raises(ValueError, match="positive"):
        region_of_attraction_conditions(linear, x**2 + y**2, {x: 0, y: 0}, domain, 0, prefix="z")


def test_region_of_attraction_boundary_separation_fails_when_level_too_high() -> None:
    linear = FirstOrderSystem((x, y), (-x, -y))
    domain = StateDomain.box({x: (-1, 1), y: (-1, 1)})
    decided = region_of_attraction_conditions(
        linear, x**2 + y**2, {x: 0, y: 0}, domain, 2, prefix="h"
    ).decide()
    assert decided.condition("h:boundary-separation") == STANDING_REFUTED


def test_lasalle_on_a_damped_oscillator() -> None:
    damped = FirstOrderSystem((x, y), (y, -x - y))
    V = (x**2 + y**2) / 2
    assert lie(V, damped) == -(y**2)
    assert lie_chain(V, damped, 2)[1] == sp.expand(-2 * y * (-x - y))
    domain = StateDomain.box({x: (-2, 2), y: (-2, 2)})
    decided = lasalle_conditions(damped, V, {x: 0, y: 0}, domain, 1, order=2, prefix="l").decide()
    assert decided.standing.standing == STANDING_CLOSED_BY_BOTH
    # Order 0 keeps the whole axis y = 0, which is not just x*: not certified.
    short = lasalle_conditions(damped, V, {x: 0, y: 0}, domain, 1, order=0, prefix="l0").decide()
    assert short.condition("l0:zero-set") == STANDING_REFUTED


def test_lasalle_refuses_nonincrease_failure() -> None:
    undamped_wrong = FirstOrderSystem((x, y), (y, -x + y))
    domain = StateDomain.box({x: (-2, 2), y: (-2, 2)})
    decided = lasalle_conditions(
        undamped_wrong, (x**2 + y**2) / 2, {x: 0, y: 0}, domain, 1, order=2, prefix="u"
    ).decide()
    assert decided.condition("u:nonincrease") == STANDING_REFUTED


def test_conserved_true_false_and_witness() -> None:
    oscillator = FirstOrderSystem((x, y), (y, -x))
    closed = conserved_conditions(oscillator, x**2 + y**2, prefix="c").decide()
    assert closed.standing.standing == STANDING_CLOSED_BY_BOTH
    assert closed.standing.vacuity == "non-vacuous"
    refuted = conserved_conditions(oscillator, x * y, prefix="f").decide()
    assert refuted.standing.standing == STANDING_REFUTED


def test_circle_must_be_invariant() -> None:
    s, c = sp.symbols("s c", real=True)
    leaky = FirstOrderSystem((s, c), (c, s))
    with pytest.raises(ValueError, match="not invariant"):
        conserved_conditions(leaky, s, circles=[(s, c)], prefix="v")


def test_check_polynomial_rejects_unbound_parameters() -> None:
    k = sp.Symbol("k", real=True)
    with pytest.raises(ValueError, match="outside the state"):
        check_polynomial(k * x, (x,), "f")


def test_vacuous_hypotheses_never_close() -> None:
    # A domain whose sublevel set minus x* is empty is impossible for c > 0,
    # but an empty barrier set is: {x^2 + 1 <= 0} is invariant only vacuously.
    drift = FirstOrderSystem((x,), (sp.Integer(1),))
    decided = strict_barrier_conditions(drift, x**2 + 1, prefix="v").decide()
    assert decided.standing.vacuity == "vacuous"
    assert decided.standing.standing == STANDING_OPEN
