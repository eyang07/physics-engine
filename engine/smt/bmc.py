"""Bounded search for a trajectory that leaves the safe set, with exact replay.

**At sample times** (:func:`bmc`, any discrete map). For each depth
``k = 0..N`` one query asks whether a state outside the safe set is reached
for the first time at step ``k``::

    Init(x_0) AND x_{j+1} = F(x_j, w_j) AND W(w_j) AND Safe(x_j) (j < k)
    AND NOT Safe(x_k)

**Between samples** (:func:`bmc_between_samples`, a sampled loop). For each
depth ``k`` one query asks whether some trajectory with safe samples
``x_0..x_{k-1}`` leaves the safe set at some time in ``[t_k, t_k + dt]``::

    Init(x_0) AND x_{j+1} = phi(x_j, u_j, w_j, dt) AND u_j = law(x_j)
    AND W(w_j) (j <= k) AND Safe(x_j) (j < k) AND 0 <= tau <= dt
    AND NOT Safe(phi(x_k, u_k, w_k, tau))

``tau = 0`` is the sample itself and ``tau = dt`` the next one, so this also
finds every sample-time exit. Earlier intervals are not required to be
continuously safe (that would need a universal ``tau``, i.e. quantifier
alternation over a nonlinear term); a trace is still a genuine violation of
continuous-time safety, though not necessarily the first exit time. The path
is linear; only the last interval is nonlinear; every query is
quantifier-free.

``unsat`` at every depth closes the bounded claim only. The first depth with
a validated model yields a trace of exact rational states, replayed through
the engine's own exact update (and, between samples, the law and the flow at
``tau``). A trace that does not replay is a bug in the encoding and raises
:class:`TraceReplayError`; it is never reported. One witness (the initial set
is non-empty) covers non-vacuity: each depth's hypotheses are then
satisfiable whenever the shallower depths are closed (the map is total and
disturbance boxes are non-empty).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Mapping, Sequence

import sympy as sp

from engine.dynamics.discrete import DiscreteSystem
from engine.smt.query import Query, Verdict, build_condition, build_witness
from engine.smt.solvers import SOLVERS, run_solvers
from engine.smt.standing import STANDING_REFUTED, claim_standing
from engine.smt.transition import (
    DecidedConditions,
    Disturbance,
    check_map,
    exact_step,
    holds_exactly,
    substitute,
    to_rational,
)


class TraceReplayError(AssertionError):
    """A solver trace that the engine's exact update does not reproduce."""


def step_symbols(symbols: Sequence[sp.Symbol], step: int) -> dict[sp.Symbol, sp.Symbol]:
    """``{x: x@k}`` copies, keeping each symbol's assumptions."""

    return {s: sp.Symbol(f"{s.name}@{step}", **s.assumptions0) for s in symbols}


def path_constraints(
    system: DiscreteSystem,
    steps: int,
    disturbances: Sequence[Disturbance] = (),
) -> list[sp.Basic]:
    """Transition equalities and disturbance bounds for ``steps`` steps."""

    constraints: list[sp.Basic] = []
    for j in range(steps):
        now = step_symbols(system.state, j)
        nxt = step_symbols(system.state, j + 1)
        w = step_symbols([d.symbol for d in disturbances], j)
        renaming = {**now, **w}
        for symbol, expression in zip(system.state, system.update, strict=True):
            constraints.append(sp.Eq(nxt[symbol], substitute(expression, renaming), evaluate=False))
        constraints.extend(d.constraint(w[d.symbol]) for d in disturbances)
    return constraints


@dataclass(frozen=True)
class Trace:
    """Exact rational states ``x_0..x_k`` and disturbances ``w_0..w_{k-1}``."""

    state_names: tuple[str, ...]
    states: tuple[tuple[sp.Rational, ...], ...]
    disturbance_names: tuple[str, ...] = ()
    disturbances: tuple[tuple[sp.Rational, ...], ...] = ()
    solver: str = ""

    def __post_init__(self) -> None:
        if not self.states:
            raise ValueError("a trace must have at least one state")
        if any(len(s) != len(self.state_names) for s in self.states):
            raise ValueError("trace states must match the state names")
        if self.disturbance_names and len(self.disturbances) != len(self.states) - 1:
            raise ValueError("one disturbance vector per transition is required")

    @property
    def length(self) -> int:
        return len(self.states) - 1

    def to_dict(self) -> dict:
        return {
            "solver": self.solver,
            "stateNames": list(self.state_names),
            "states": [[str(v) for v in state] for state in self.states],
            "disturbanceNames": list(self.disturbance_names),
            "disturbances": [[str(v) for v in w] for w in self.disturbances],
        }


def replay_trace(
    system: DiscreteSystem,
    trace: Trace,
    *,
    initial: sp.Basic,
    safe: sp.Basic,
    disturbances: Sequence[Disturbance] = (),
) -> None:
    """Assert the trace starts in ``initial``, follows the exact update, stays
    safe before its last state and leaves ``safe`` at its last state."""

    state = dict(zip(system.state, trace.states[0], strict=True))
    if not holds_exactly(initial, state):
        raise TraceReplayError("trace does not start in the initial set")
    for j, expected in enumerate(trace.states[1:]):
        if not holds_exactly(safe, state):
            raise TraceReplayError(f"trace leaves the safe set early, at step {j}")
        w = dict(zip((d.symbol for d in disturbances), trace.disturbances[j] if disturbances else ()))
        for d in disturbances:
            if not holds_exactly(d.constraint(), w):
                raise TraceReplayError(f"disturbance at step {j} is out of bounds")
        state = exact_step(system, state, w)
        if tuple(state[s] for s in system.state) != tuple(expected):
            raise TraceReplayError(f"exact update disagrees with the trace at step {j + 1}")
    if holds_exactly(safe, state):
        raise TraceReplayError("trace does not end outside the safe set")


def _trace_from(verdict: Verdict, system: DiscreteSystem, depth: int, disturbances) -> Trace:
    model = verdict.rational_model()
    states = tuple(
        tuple(to_rational(model[f"{s.name}@{j}"]) for s in system.state) for j in range(depth + 1)
    )
    w = tuple(
        tuple(to_rational(model[f"{d.symbol.name}@{j}"]) for d in disturbances) for j in range(depth)
    )
    return Trace(
        state_names=tuple(s.name for s in system.state),
        states=states,
        disturbance_names=tuple(d.symbol.name for d in disturbances),
        disturbances=w if disturbances else (),
        solver=verdict.solver,
    )


@dataclass(frozen=True)
class BmcResult:
    """``trace`` is a :class:`Trace` (sample times) or a
    :class:`BetweenSamplesTrace`; ``None`` when no depth was refuted."""

    decided: DecidedConditions
    trace: Any
    max_steps: int

    @property
    def standing(self) -> str:
        return self.decided.standing.standing


def _search(
    depth_conditions: Callable[[int], tuple[Query, ...]],
    found_trace: Callable[[Verdict, int], Any],
    *,
    initial: sp.Basic,
    state: Sequence[sp.Symbol],
    max_steps: int,
    prefix: str,
    solvers: Sequence[str],
    rlimits: Mapping[str, int] | None,
) -> BmcResult:
    """Depths ``0..max_steps`` until the first refuted one; every validated model must replay."""

    if max_steps < 0:
        raise ValueError("max_steps must be non-negative")
    queries: list[Query] = []
    verdicts: list[Verdict] = []
    trace = None
    for depth in range(max_steps + 1):
        built = depth_conditions(depth)
        for query in built:
            queries.append(query)
            verdicts.extend(run_solvers(query, solvers=solvers, rlimits=rlimits))
        main = [v for v in verdicts if v.query_id == built[0].id]
        found = [v for v in main if v.model_validated]
        if found and claim_standing([built[0].id], main).standing == STANDING_REFUTED:
            for verdict in found:  # found_trace replays, raising on failure
                candidate = found_trace(verdict, depth)
                trace = trace or candidate
            break
    witness = build_witness(
        f"{prefix}:witness",
        hypotheses=[substitute(initial, step_symbols(state, 0))],
        meaning="the initial set is non-empty (non-vacuity of the claim)",
    )
    verdicts.extend(run_solvers(witness, solvers=solvers, rlimits=rlimits))
    standing = claim_standing([q.id for q in queries], verdicts, [witness.id])
    decided = DecidedConditions(tuple(queries), tuple(verdicts), standing, (witness,))
    return BmcResult(decided, trace, max_steps)


def bmc(
    system: DiscreteSystem,
    *,
    initial: sp.Basic,
    safe: sp.Basic,
    max_steps: int,
    disturbances: Sequence[Disturbance] = (),
    prefix: str = "bmc",
    solvers: Sequence[str] = SOLVERS,
    rlimits: Mapping[str, int] | None = None,
) -> BmcResult:
    """Search depths ``0..max_steps`` for the shortest unsafe sample-time trace."""

    check_map(system, disturbances)

    def depth_conditions(depth: int) -> tuple[Query, ...]:
        hypotheses = [substitute(initial, step_symbols(system.state, 0))]
        hypotheses += path_constraints(system, depth, disturbances)
        hypotheses += [substitute(safe, step_symbols(system.state, j)) for j in range(depth)]
        return build_condition(
            f"{prefix}:depth-{depth}",
            hypotheses=hypotheses,
            claim=substitute(safe, step_symbols(system.state, depth)),
            meaning=f"no trajectory from the initial set first leaves the safe set at step {depth}",
        )

    def found_trace(verdict: Verdict, depth: int) -> Trace:
        candidate = _trace_from(verdict, system, depth, disturbances)
        replay_trace(system, candidate, initial=initial, safe=safe, disturbances=disturbances)
        return candidate

    return _search(depth_conditions, found_trace, initial=initial, state=system.state,
                   max_steps=max_steps, prefix=prefix, solvers=solvers, rlimits=rlimits)


# --- between samples -----------------------------------------------------


def _interval(loop, j: int, flow_time: sp.Basic) -> tuple[dict, list[sp.Basic]]:
    """Renaming for interval ``j`` and its held-input / disturbance constraints."""

    names = step_symbols((*loop.state, *loop.controls, *(d.symbol for d in loop.disturbances)), j)
    constraints = [substitute(c, names) for c in (*loop.held_input(), *loop.disturbance_bounds())]
    flow = {s: substitute(e.xreplace({loop.tau: flow_time}), names) for s, e in loop.flow().items()}
    return flow, constraints


def depth_query(loop, *, initial: sp.Basic, safe: sp.Basic, depth: int, prefix: str) -> tuple[Query, ...]:
    at = [step_symbols(loop.state, j) for j in range(depth + 1)]
    hypotheses = [substitute(initial, at[0])]
    for j in range(depth):
        successor, constraints = _interval(loop, j, loop.dt)
        hypotheses += constraints
        hypotheses += [sp.Eq(at[j + 1][s], successor[s], evaluate=False) for s in loop.state]
        hypotheses.append(substitute(safe, at[j]))
    tau = step_symbols((loop.tau,), depth)[loop.tau]
    flow, constraints = _interval(loop, depth, tau)
    hypotheses += [*constraints, 0 <= tau, tau <= loop.dt]
    return build_condition(
        f"{prefix}:interval-{depth}",
        hypotheses=hypotheses,
        claim=substitute(safe, flow),
        meaning=(
            f"no trajectory from the initial set with safe samples before step {depth} "
            f"leaves the safe set during sample interval {depth} (tau in [0, dt])"
        ),
    )


@dataclass(frozen=True)
class BetweenSamplesTrace:
    """Sampled prefix ``x_0..x_k`` plus the exit at ``tau`` on interval ``k``."""

    samples: Trace
    held_inputs: tuple[tuple[sp.Rational, ...], ...]
    exit_disturbance: tuple[sp.Rational, ...]
    tau: sp.Rational
    exit_state: tuple[sp.Rational, ...]
    exit_modes: Mapping[str, int]

    def to_dict(self) -> dict:
        payload = self.samples.to_dict()
        payload.update(
            heldInputs=[[str(v) for v in u] for u in self.held_inputs],
            exitDisturbance=[str(v) for v in self.exit_disturbance],
            exitInterval=self.samples.length,
            tau=str(self.tau),
            exitState=[str(v) for v in self.exit_state],
            exitModes=dict(self.exit_modes),
        )
        return payload


def replay_between_samples_trace(loop, trace: BetweenSamplesTrace, *, initial: sp.Basic, safe: sp.Basic) -> None:
    """Exactly re-run the trace through the engine; raise unless it exits."""

    samples = trace.samples
    state = dict(zip(loop.state, samples.states[0], strict=True))
    if not holds_exactly(initial, state):
        raise TraceReplayError("trace does not start in the initial set")
    w_symbols = [d.symbol for d in loop.disturbances]
    try:
        for j, expected in enumerate(samples.states[1:]):
            if not holds_exactly(safe, state):
                raise TraceReplayError(f"sample {j} is already unsafe")
            if tuple(loop.control_at(state).values()) != trace.held_inputs[j]:
                raise TraceReplayError(f"held input at step {j} disagrees with law(x)")
            w = dict(zip(w_symbols, samples.disturbances[j] if w_symbols else ()))
            state = loop.exact_step(state, w)
            if tuple(state[s] for s in loop.state) != tuple(expected):
                raise TraceReplayError(f"exact sample map disagrees with the trace at step {j + 1}")
        if tuple(loop.control_at(state).values()) != trace.held_inputs[-1]:
            raise TraceReplayError("held input on the exit interval disagrees with law(x)")
        exit_state = loop.exact_flow(state, dict(zip(w_symbols, trace.exit_disturbance)), trace.tau)
    except ValueError as error:  # out-of-bounds disturbance or tau
        raise TraceReplayError(str(error)) from error
    if tuple(exit_state[s] for s in loop.state) != trace.exit_state:
        raise TraceReplayError("exact flow disagrees with the recorded exit state")
    if holds_exactly(safe, exit_state):
        raise TraceReplayError("the exact flow at tau is still safe")


def _between_trace_from(verdict: Verdict, loop, depth: int) -> BetweenSamplesTrace:
    from engine.sampled.loop import mode_of

    model = {k: to_rational(v) for k, v in verdict.rational_model().items()}
    ws = [d.symbol for d in loop.disturbances]
    states = tuple(tuple(model[f"{s.name}@{j}"] for s in loop.state) for j in range(depth + 1))
    w = tuple(tuple(model[f"{d.name}@{j}"] for d in ws) for j in range(depth + 1))
    inputs = tuple(tuple(model[f"{u.name}@{j}"] for u in loop.controls) for j in range(depth + 1))
    tau = model[f"{loop.tau.name}@{depth}"]
    last = dict(zip(loop.state, states[-1]))
    exit_state = loop.exact_flow(last, dict(zip(ws, w[-1])), tau)
    samples = Trace(
        state_names=tuple(s.name for s in loop.state),
        states=states,
        disturbance_names=tuple(d.name for d in ws),
        disturbances=w[:-1] if ws else (),
        solver=verdict.solver,
    )
    return BetweenSamplesTrace(
        samples=samples,
        held_inputs=inputs,
        exit_disturbance=w[-1],
        tau=tau,
        exit_state=tuple(exit_state[s] for s in loop.state),
        exit_modes=mode_of(loop, last),
    )


def bmc_between_samples(
    loop,
    *,
    initial: sp.Basic,
    safe: sp.Basic,
    max_steps: int,
    prefix: str = "bmc-continuous",
    solvers: Sequence[str] = SOLVERS,
    rlimits: Mapping[str, int] | None = None,
) -> BmcResult:
    """Search intervals ``0..max_steps`` of a :class:`~engine.sampled.loop.SampledLoop`
    for the earliest exit interval."""

    def found_trace(verdict: Verdict, depth: int) -> BetweenSamplesTrace:
        candidate = _between_trace_from(verdict, loop, depth)
        replay_between_samples_trace(loop, candidate, initial=initial, safe=safe)
        return candidate

    return _search(
        lambda depth: depth_query(loop, initial=initial, safe=safe, depth=depth, prefix=prefix),
        found_trace, initial=initial, state=loop.state,
        max_steps=max_steps, prefix=prefix, solvers=solvers, rlimits=rlimits,
    )


__all__ = [
    "BetweenSamplesTrace",
    "BmcResult",
    "Trace",
    "TraceReplayError",
    "bmc",
    "bmc_between_samples",
    "depth_query",
    "path_constraints",
    "replay_between_samples_trace",
    "replay_trace",
    "step_symbols",
]
