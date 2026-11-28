"""BMC, induction, k-induction, Spacer proposals and assumption closure."""

from __future__ import annotations

import pytest
import sympy as sp

from engine.dynamics.discrete import DiscreteSystem
from engine.smt import (
    STANDING_CLOSED_BY_BOTH,
    STANDING_REFUTED,
    Disturbance,
    Trace,
    TraceReplayError,
    bmc,
    check_invariant,
    decide,
    exact_step,
    k_induction_queries,
    propose_and_check,
    replay_trace,
)

x, w = sp.symbols("x w", real=True)
R = sp.Rational


def test_bmc_with_disturbance_finds_the_shortest_trace_and_replays_it() -> None:
    # x' = x + w, |w| <= 1/4, from x = 0: four steps reach at most 1 (safe),
    # the fifth can reach 5/4. The shortest violation is exactly depth 5.
    system = DiscreteSystem(state=(x,), update=(x + w,))
    disturbance = Disturbance(w, R(-1, 4), R(1, 4))
    safe = sp.And(-1 <= x, x <= 1)
    result = bmc(
        system,
        initial=sp.Eq(x, 0),
        safe=safe,
        max_steps=7,
        disturbances=(disturbance,),
        prefix="drift",
    )
    assert result.standing == STANDING_REFUTED
    assert result.trace is not None and result.trace.length == 5
    for depth in range(5):
        assert result.decided.condition(f"drift:depth-{depth}") == STANDING_CLOSED_BY_BOTH
    replay_trace(system, result.trace, initial=sp.Eq(x, 0), safe=safe, disturbances=(disturbance,))


def test_bmc_closes_a_bounded_claim_when_no_violation_exists() -> None:
    system = DiscreteSystem(state=(x,), update=(x / 2,))
    result = bmc(system, initial=sp.And(-1 <= x, x <= 1), safe=sp.Abs(x) <= 1, max_steps=3)
    assert result.trace is None
    assert result.standing == STANDING_CLOSED_BY_BOTH


def test_a_trace_that_does_not_replay_is_rejected() -> None:
    system = DiscreteSystem(state=(x,), update=(x / 2,))
    bogus = Trace(state_names=("x",), states=((R(1),), (R(3),)))
    with pytest.raises(TraceReplayError):
        replay_trace(system, bogus, initial=sp.Eq(x, 1), safe=sp.Abs(x) <= 2)


def test_unbound_parameters_are_rejected() -> None:
    a = sp.Symbol("a", real=True)
    system = DiscreteSystem(state=(x,), update=(a * x,))
    with pytest.raises(ValueError, match="unbound symbols"):
        bmc(system, initial=sp.Eq(x, 0), safe=x <= 1, max_steps=1)


def test_invariant_conditions_close_and_refute() -> None:
    system = DiscreteSystem(state=(x,), update=(x / 2,))
    good = check_invariant(
        system, initial=sp.Abs(x) <= R(1, 2), invariant=sp.Abs(x) <= 1, safe=sp.Abs(x) <= 2
    )
    assert good.standing.standing == STANDING_CLOSED_BY_BOTH
    assert len(good.queries) == 3
    expanding = DiscreteSystem(state=(x,), update=(2 * x,))
    bad = check_invariant(
        expanding, initial=sp.Abs(x) <= R(1, 2), invariant=sp.Abs(x) <= 1, safe=sp.Abs(x) <= 2
    )
    assert bad.condition("invariant:initiation") == STANDING_CLOSED_BY_BOTH
    assert bad.condition("invariant:consecution") == STANDING_REFUTED
    assert bad.condition("invariant:safety") == STANDING_CLOSED_BY_BOTH


def test_k_induction_closes_where_one_induction_fails() -> None:
    # x' = -x with P: x <= 1. P alone is not inductive (x = -2), but two
    # consecutive P-states pin x0 in [-1, 1], so x2 = x0 <= 1.
    system = DiscreteSystem(state=(x,), update=(-x,))
    initial, prop = sp.Eq(x, 0), x <= 1
    one = decide(k_induction_queries(system, initial=initial, prop=prop, k=1, prefix="flip"))
    assert one.condition("flip:base-1") == STANDING_CLOSED_BY_BOTH
    assert one.condition("flip:step-1") == STANDING_REFUTED
    two = decide(k_induction_queries(system, initial=initial, prop=prop, k=2, prefix="flip"))
    assert two.standing.standing == STANDING_CLOSED_BY_BOTH


def test_spacer_proposal_is_rechecked_by_ordinary_queries() -> None:
    q, v = sp.symbols("q v", real=True)
    # A piecewise map; Spacer's invariant (whatever it is) must pass the three
    # induction queries on both solvers before it counts.
    system = DiscreteSystem(state=(q, v), update=(sp.Piecewise((q + v, q < 5), (q - 1, True)), v))
    initial = sp.And(0 <= q, q <= 1, 0 <= v, v <= 1)
    checked = propose_and_check(system, initial=initial, safe=q <= 10)
    assert checked.proposal.result == "proposed"
    assert checked.standing == STANDING_CLOSED_BY_BOTH
    ids = [query.id for query in checked.checked.queries]
    assert ids == [
        "spacer-invariant:initiation",
        "spacer-invariant:consecution",
        "spacer-invariant:safety",
    ]


def test_spacer_resource_out_yields_no_checked_claim() -> None:
    q, v = sp.symbols("q v", real=True)
    half = R(1, 2)
    system = DiscreteSystem(state=(q, v), update=(q + v / 4, half * v))
    initial = sp.And(sp.Abs(q) <= half, sp.Abs(v) <= half)
    checked = propose_and_check(system, initial=initial, safe=sp.Abs(q) <= 1, spacer_rlimit=200_000)
    assert checked.proposal.result == "unknown"
    assert "resource" in checked.proposal.reason
    assert checked.checked is None and checked.standing is None


def test_exact_step_uses_piecewise_first_match() -> None:
    system = DiscreteSystem(
        state=(x,), update=(sp.Piecewise((x - 1, x > 0), (x + 1, x > -5), (x, True)),)
    )
    assert exact_step(system, {x: R(1, 2)})[x] == R(-1, 2)
    assert exact_step(system, {x: R(-1)})[x] == R(0)
    assert exact_step(system, {x: R(-6)})[x] == R(-6)
