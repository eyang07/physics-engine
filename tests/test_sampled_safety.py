"""Continuous-time safety of the sampled drone axis: the reviewer's measured
facts, exact replay of every counterexample, inference and the dt envelope."""

from __future__ import annotations

import dataclasses

import pytest
import sympy as sp

from engine.properties.sampled import (
    CounterexampleReplayError,
    between_samples_counterexamples,
    check_sampled_safety,
    replay_between_samples,
)
from engine.smt import STANDING_CLOSED_BY_BOTH, STANDING_REFUTED, TraceReplayError, bmc, check_invariant
from engine.smt.bmc import bmc_between_samples, replay_between_samples_trace
from engine.smt.envelope import BISECTION_CAVEAT, SAFE, UNSAFE, decide_loop
from engine.smt.infer import infer_invariant
from casestudies import double_integrator, drone
from systems.drone_point_mass import DisturbanceSpec

R = sp.Rational


def _sets(loop, speed=R(1, 4)):
    q, v = loop.state
    initial = sp.And(-R(3, 4) <= q, q <= R(3, 4), sp.Abs(v) <= speed)
    return initial, sp.And(-1 <= q, q <= 1)


def axis_loop(axis: int, dt, wind=None):
    """The guard-band point-mass axis (``casestudies.double_integrator``; with wind, the drone axis at dt = 1/4)."""

    assert axis == 1
    if wind is not None:
        assert dt == R(1, 4)
        return drone.axis_loop(1, wind)
    return double_integrator.loop(dt)


def explicit_k(q, v):
    return double_integrator.explicit_k()

def test_explicit_k_is_sample_inductive_but_unsafe_between_samples() -> None:
    loop = axis_loop(1, R(1, 8))
    initial, safe = _sets(loop)
    K = explicit_k(*loop.state)
    samples = check_invariant(loop.closed_map(), initial=initial, invariant=K, safe=safe, prefix="k")
    assert [c.standing for c in samples.standing.conditions] == [STANDING_CLOSED_BY_BOTH] * 3
    assert samples.standing.standing == STANDING_CLOSED_BY_BOTH
    decided = check_sampled_safety(loop, initial=initial, invariant=K, safe=safe, prefix="c")
    assert decided.condition("c:initiation") == STANDING_CLOSED_BY_BOTH
    assert decided.condition("c:consecution") == STANDING_CLOSED_BY_BOTH
    assert decided.condition("c:between-samples") == STANDING_REFUTED
    points = between_samples_counterexamples(loop, decided, invariant=K, safe=safe, prefix="c")
    assert points
    q, v = loop.state
    for point in points:  # braking mode, held input -1, exit above q = 1
        assert point.control == (-1,) and point.modes == {"u1": 1}
        assert point.exit_state[0] > 1 and 0 <= point.tau <= R(1, 8)
    # The planning model, re-evaluated through the exact flow.
    assert loop.exact_flow({q: R(1023, 1024), v: R(1, 16)}, {}, R(1, 16))[q] == R(1025, 1024)


def test_hand_checked_invariant_closes_continuous_safety_at_quarter_dt() -> None:
    loop = axis_loop(1, R(1, 4))
    q, v = loop.state
    initial, safe = _sets(loop)
    hint = sp.And(-1 <= q, q <= 1, sp.Abs(v) <= R(1, 4), sp.Abs(q + v / 4) <= 1)
    decided = check_sampled_safety(loop, initial=initial, invariant=hint, safe=safe, prefix="hint")
    assert decided.standing.standing == STANDING_CLOSED_BY_BOTH
    assert decided.standing.vacuity == "non-vacuous"


def test_a_model_that_does_not_exit_does_not_replay() -> None:
    loop = axis_loop(1, R(1, 8))
    initial, safe = _sets(loop)
    K = explicit_k(*loop.state)
    decided = check_sampled_safety(loop, initial=initial, invariant=K, safe=safe, prefix="c")
    verdict = next(v for v in decided.verdicts_for("c:between-samples") if v.model_validated)
    tampered = dataclasses.replace(verdict, model=tuple((n, "0" if n == "tau" else x) for n, x in verdict.model))
    with pytest.raises(CounterexampleReplayError):
        replay_between_samples(loop, tampered, invariant=K, safe=safe)
    wrong_mode = dataclasses.replace(verdict, model=tuple((n, "0" if n == "u1" else x) for n, x in verdict.model))
    with pytest.raises(CounterexampleReplayError, match="held input"):
        replay_between_samples(loop, wrong_mode, invariant=K, safe=safe)


def test_three_quarter_dt_sample_trace_replays_on_the_exact_loop() -> None:
    loop = axis_loop(1, R(3, 4))
    initial, safe = _sets(loop)
    result = bmc(loop.closed_map(), initial=initial, safe=safe, max_steps=8, prefix="t")
    assert result.standing == STANDING_REFUTED and result.trace.length == 4


def test_between_samples_trace_replays_and_tampering_is_caught() -> None:
    loop = axis_loop(1, R(3, 4))
    initial, safe = _sets(loop)
    result = bmc_between_samples(loop, initial=initial, safe=safe, max_steps=4, prefix="b")
    assert result.standing == STANDING_REFUTED
    trace = result.trace
    assert trace is not None and not -1 <= trace.exit_state[0] <= 1
    replay_between_samples_trace(loop, trace, initial=initial, safe=safe)
    with pytest.raises(TraceReplayError):
        replay_between_samples_trace(loop, dataclasses.replace(trace, tau=R(0)), initial=initial, safe=safe)


def test_disturbed_between_samples_trace_replays() -> None:
    loop = axis_loop(1, R(1, 4), DisturbanceSpec(0.5))
    q, v = loop.state
    near_wall = sp.And(R(7, 8) <= q, q <= R(15, 16), R(1, 8) <= v, v <= R(1, 4))
    result = bmc_between_samples(loop, initial=near_wall, safe=sp.And(-1 <= q, q <= 1), max_steps=2, prefix="w")
    assert result.standing == STANDING_REFUTED
    trace = result.trace
    assert len(trace.exit_disturbance) == 1 and abs(trace.exit_disturbance[0]) <= R(1, 2)
    replay_between_samples_trace(loop, trace, initial=near_wall, safe=sp.And(-1 <= q, q <= 1))
    too_windy = dataclasses.replace(trace, exit_disturbance=(R(1),))
    with pytest.raises(TraceReplayError):
        replay_between_samples_trace(loop, too_windy, initial=near_wall, safe=sp.And(-1 <= q, q <= 1))


def test_disturbed_sample_trace_replays_with_the_wind_quantified() -> None:
    loop = axis_loop(1, R(1, 4), DisturbanceSpec(0.5))
    initial, safe = _sets(loop, speed=R(1, 16))
    result = bmc(loop.closed_map(), initial=initial, safe=safe, max_steps=8,
                 disturbances=loop.disturbances, prefix="d")
    assert result.standing == STANDING_REFUTED  # replayed inside bmc; check the wind is used
    assert result.trace.disturbance_names == ("w1",)
    assert all(abs(w[0]) <= R(1, 2) for w in result.trace.disturbances)


def _seeded(cap: int):
    loop = axis_loop(1, R(1, 8))
    initial, safe = _sets(loop)
    return loop, initial, safe, infer_invariant(
        loop, initial=initial, safe=safe, prefix="inf", use_spacer=False,
        seed=explicit_k(*loop.state), max_iterations=cap,
    )


def test_inference_repairs_a_seed_that_fails_between_samples() -> None:
    loop, initial, safe, result = _seeded(60)
    first = result.iterations[0]
    assert first.source == "seed" and first.failed == "between-samples"
    assert first.example["kind"] == "outside"
    assert result.standing == STANDING_CLOSED_BY_BOTH
    again = check_sampled_safety(loop, initial=initial, invariant=result.invariant, safe=safe, prefix="re")
    assert again.standing.standing == STANDING_CLOSED_BY_BOTH
    assert result.iterations[-1].failed is None


def test_inference_is_deterministic() -> None:
    first, second = _seeded(60)[3], _seeded(60)[3]
    assert [i.to_dict() for i in first.iterations] == [i.to_dict() for i in second.iterations]
    assert first.invariant == second.invariant


def test_inference_that_hits_the_cap_is_open() -> None:
    result = _seeded(2)[3]
    assert result.standing == "open" and result.invariant is None and result.decided is None
    assert "cap" in result.reason and len(result.iterations) == 2


def test_inference_without_any_template_invariant_is_open() -> None:
    loop = axis_loop(1, R(3, 4))
    initial, safe = _sets(loop)
    result = infer_invariant(loop, initial=initial, safe=safe, prefix="none")
    assert result.standing == "open" and "learner infeasible" in result.reason


def test_envelope_probes_quarter_safe_three_quarters_unsafe() -> None:
    def factory(dt):
        return axis_loop(1, dt)

    initial, safe = _sets(factory(R(1, 4)))
    quarter = decide_loop(factory(R(1, 4)), R(1, 4), initial=initial, safe=safe, prefix="e:q")
    assert quarter.outcome == SAFE and quarter.standing == STANDING_CLOSED_BY_BOTH
    three = decide_loop(factory(R(3, 4)), R(3, 4), initial=initial, safe=safe, prefix="e:t")
    assert three.outcome == UNSAFE and three.trace_kind == "sample-time"
    assert len(three.trace["states"]) == 5
    assert "not proved" in BISECTION_CAVEAT
