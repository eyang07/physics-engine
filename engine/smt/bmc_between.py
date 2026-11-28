"""Bounded search for exits between samples, with exact replay.

For each depth ``k = 0..N`` one query asks whether some trajectory from the
initial set, with sampled states ``x_0..x_{k-1}`` in the safe set, leaves the
safe set at some time in ``[t_k, t_k + dt]``::

    Init(x_0) AND x_{j+1} = phi(x_j, u_j, w_j, dt) AND u_j = law(x_j)
    AND W(w_j) (j <= k) AND Safe(x_j) (j < k) AND 0 <= tau <= dt
    AND NOT Safe(phi(x_k, u_k, w_k, tau))

``tau = 0`` is the sample ``x_k`` itself and ``tau = dt`` the next sample, so
the search also finds every sample-time exit. Earlier intervals are not
required to be continuously safe (that would need a universal ``tau``, i.e.
quantifier alternation over a nonlinear term); a trace is still a genuine
violation of continuous-time safety, though not necessarily the first exit
time. ``unsat`` at every depth closes "no exit before ``t_{N+1}``", which is a
bounded claim only. The path is linear; only the last interval is nonlinear,
and every query is quantifier-free.

The first validated model becomes a :class:`BetweenSamplesTrace` that
:func:`replay_between_samples_trace` re-evaluates exactly through the engine
(the sample map, the law and the flow at ``tau``); a model that does not
replay raises :class:`~engine.smt.bmc.TraceReplayError`.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping, Sequence

import sympy as sp

from engine.sampled.loop import SampledLoop, mode_of
from engine.smt.bmc import Trace, TraceReplayError, step_symbols
from engine.smt.query import Query, Verdict, build_condition, build_witness
from engine.smt.solvers import SOLVERS, run_solvers
from engine.smt.standing import STANDING_REFUTED, claim_standing
from engine.smt.transition import DecidedConditions, holds_exactly, substitute, to_rational


def _interval(loop: SampledLoop, j: int, flow_time: sp.Basic) -> tuple[dict, list[sp.Basic]]:
    """Renaming for interval ``j`` and its held-input / disturbance constraints."""

    names = step_symbols((*loop.state, *loop.controls, *(d.symbol for d in loop.disturbances)), j)
    constraints = [substitute(c, names) for c in (*loop.held_input(), *loop.disturbance_bounds())]
    flow = {s: substitute(e.xreplace({loop.tau: flow_time}), names) for s, e in loop.flow().items()}
    return flow, constraints


def depth_query(loop: SampledLoop, *, initial: sp.Basic, safe: sp.Basic, depth: int, prefix: str):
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


def replay_between_samples_trace(
    loop: SampledLoop, trace: BetweenSamplesTrace, *, initial: sp.Basic, safe: sp.Basic
) -> None:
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


def _trace_from(verdict: Verdict, loop: SampledLoop, depth: int) -> BetweenSamplesTrace:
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


@dataclass(frozen=True)
class BetweenSamplesBmcResult:
    decided: DecidedConditions
    trace: BetweenSamplesTrace | None
    max_steps: int

    @property
    def standing(self) -> str:
        return self.decided.standing.standing


def bmc_between_samples(
    loop: SampledLoop,
    *,
    initial: sp.Basic,
    safe: sp.Basic,
    max_steps: int,
    prefix: str = "bmc-continuous",
    solvers: Sequence[str] = SOLVERS,
    rlimits: Mapping[str, int] | None = None,
) -> BetweenSamplesBmcResult:
    """Search intervals ``0..max_steps`` for the earliest exit interval."""

    if max_steps < 0:
        raise ValueError("max_steps must be non-negative")
    queries: list[Query] = []
    verdicts: list[Verdict] = []
    trace: BetweenSamplesTrace | None = None
    for depth in range(max_steps + 1):
        built = depth_query(loop, initial=initial, safe=safe, depth=depth, prefix=prefix)
        for query in built:
            queries.append(query)
            verdicts.extend(run_solvers(query, solvers=solvers, rlimits=rlimits))
        main = [v for v in verdicts if v.query_id == built[0].id]
        found = [v for v in main if v.model_validated]
        if found and claim_standing([built[0].id], main).standing == STANDING_REFUTED:
            for verdict in found:  # every validated model must replay
                candidate = _trace_from(verdict, loop, depth)
                replay_between_samples_trace(loop, candidate, initial=initial, safe=safe)
                trace = trace or candidate
            break
    witness = build_witness(
        f"{prefix}:witness",
        hypotheses=[substitute(initial, step_symbols(loop.state, 0))],
        meaning="the initial set is non-empty (non-vacuity of the claim)",
    )
    verdicts.extend(run_solvers(witness, solvers=solvers, rlimits=rlimits))
    standing = claim_standing([q.id for q in queries], verdicts, [witness.id])
    decided = DecidedConditions(tuple(queries), tuple(verdicts), standing, (witness,))
    return BetweenSamplesBmcResult(decided, trace, max_steps)


__all__ = [
    "BetweenSamplesBmcResult",
    "BetweenSamplesTrace",
    "bmc_between_samples",
    "depth_query",
    "replay_between_samples_trace",
]
