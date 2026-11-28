"""The front door on systems that appear in no case study."""

from __future__ import annotations

import sympy as sp

from engine.dynamics import ControlledFirstOrderSystem, FirstOrderSystem
from engine.package import Study, describe_system, read_study, write_study
from engine.properties.continuous import StateDomain
from engine.sampled import exact_zoh, sampled_loop
from engine.smt import replay_trace
from engine.smt.bmc import Trace
from engine.smt.solvers import validate_model
from engine.smt.standing import STANDING_CLOSED_BY_BOTH, STANDING_OPEN, STANDING_REFUTED, STANDING_SURVEYED
from engine.smt.transition import Disturbance
from engine.stability.linear import quadratic_lyapunov
from engine.verify import (
    Barrier,
    BoundedSafety,
    Conserved,
    Envelope,
    LevelSearch,
    RegionOfAttraction,
    SampledSafety,
    verify,
)

R = sp.Rational

# --- 1. a bang-bang thermostat, sampled ------------------------------------
T, u, w = sp.symbols("T u w", real=True)
HEATER = sp.Piecewise((1, T < 20), (0, True))  # heat at +1/2, cool at -1/2 (plus drift w)
THERMOSTAT = ControlledFirstOrderSystem(state=(T,), controls=(u,), rhs=(u - R(1, 2) + w,), disturbances=(w,))
COMFORT = sp.And(18 <= T, T <= 22)
START = sp.And(19 <= T, T <= 21)


def thermostat(dt, drift=R(1, 8)):
    return sampled_loop(exact_zoh(THERMOSTAT, dt), {u: HEATER}, (Disturbance(w, -drift, drift),), name="thermostat")


def test_thermostat_is_safe_between_samples_with_an_inferred_invariant(tmp_path) -> None:
    result = verify(SampledSafety("thermostat", thermostat(R(1, 2)), START, COMFORT))
    assert result.standing == STANDING_CLOSED_BY_BOTH and result.vacuity == "non-vacuous"
    assert result.invariant is not None
    assert [q.id.rsplit(":", 1)[1] for q in result.decided.queries][-1] == "between-samples"
    info = describe_system(thermostat(R(1, 2)), kind="sampled-loop", parameters={"dt": R(1, 2)})
    write_study(Study("thermostat", "Thermostat", info, (result,)), tmp_path)
    assert read_study(tmp_path)["claims"][0]["standing"] == STANDING_CLOSED_BY_BOTH


def test_thermostat_with_a_long_period_is_refuted_by_a_replayed_trace() -> None:
    loop = thermostat(R(6))
    result = verify(SampledSafety("slow-thermostat", loop, START, COMFORT, max_steps=4))
    assert result.standing == STANDING_REFUTED
    trace = result.counterexample
    assert trace["kind"] in ("sample-time-trace", "between-samples-trace")
    if trace["kind"] == "sample-time-trace":
        rebuilt = Trace(tuple(trace["stateNames"]), tuple(tuple(R(v) for v in s) for s in trace["states"]),
                        tuple(trace["disturbanceNames"]), tuple(tuple(R(v) for v in d) for d in trace["disturbances"]))
        replay_trace(loop.closed_map(), rebuilt, initial=START, safe=COMFORT, disturbances=loop.disturbances)


def test_thermostat_without_inference_budget_is_open() -> None:
    result = verify(SampledSafety("capped", thermostat(R(1, 2)), START, COMFORT, max_steps=2,
                                  inference={"max_iterations": 0, "use_spacer": False}))
    assert result.standing == STANDING_OPEN and result.counterexample is None


def test_thermostat_envelope_and_bounded_safety() -> None:
    envelope = verify(Envelope("period", "dt", thermostat, START, COMFORT, values=(R(1, 2), R(6)), max_steps=4))
    assert envelope.evidence["outcomes"] == {"1/2": "safe", "6": "unsafe"}
    assert envelope.standing == STANDING_SURVEYED  # a survey: every probe decided, each with its own standing
    assert [p.standing for p in envelope.parts] == [STANDING_CLOSED_BY_BOTH, STANDING_REFUTED]
    bounded = verify(BoundedSafety("bounded", thermostat(R(1, 2)).closed_map(), START, COMFORT, steps=3,
                                   disturbances=thermostat(R(1, 2)).disturbances))
    assert bounded.standing == STANDING_CLOSED_BY_BOTH


# --- 2. a small 2-D polynomial vector field --------------------------------
x, y = sp.symbols("x y", real=True)
FIELD = FirstOrderSystem((x, y), (-x + x * y, -y))
ORIGIN = {x: 0, y: 0}
BOX = StateDomain.box({x: (-2, 2), y: (-2, 2)})


def test_region_of_attraction_by_bisection_closes() -> None:
    V = quadratic_lyapunov(FIELD, ORIGIN).function
    result = verify(RegionOfAttraction("roa", FIELD, V, ORIGIN, BOX, LevelSearch(R(1, 4), R(4), 6)))
    assert result.standing == STANDING_CLOSED_BY_BOTH
    assert R(result.evidence["level"]) >= R(1, 4)
    assert result.evidence["search"]["probes"]


def test_level_past_the_box_is_refuted_with_a_validated_model() -> None:
    V = quadratic_lyapunov(FIELD, ORIGIN).function  # (x^2 + y^2) / 2: equals 2 at (2, 0)
    result = verify(RegionOfAttraction("too-big", FIELD, V, ORIGIN, BOX, R(2)))
    assert result.standing == STANDING_REFUTED
    model = result.counterexample
    query = next(q for q in result.decided.queries if q.id == model["query"])
    assert validate_model(query, model["model"])


def test_barrier_with_irrational_witnesses_is_open() -> None:
    growth = FirstOrderSystem((x,), (x,))
    result = verify(Barrier("irrational", growth, x**2, level=R(2)))  # B' = 2 x^2 > 0 at x = +-sqrt(2)
    assert result.standing == STANDING_OPEN


def test_unit_drift_refutes_both_barrier_forms() -> None:
    drift = FirstOrderSystem((x,), (sp.Integer(1),))
    assert verify(Barrier("strict", drift, x**2)).standing == STANDING_REFUTED
    assert verify(Barrier("exponential", drift, x**2, rate=R(1), margin=R(1, 4))).standing == STANDING_REFUTED


def test_conserved_quantity_true_and_false() -> None:
    oscillator = FirstOrderSystem((x, y), (y, -x))
    assert verify(Conserved("energy", oscillator, x**2 + y**2)).standing == STANDING_CLOSED_BY_BOTH
    assert verify(Conserved("momentum", oscillator, y)).standing == STANDING_REFUTED
