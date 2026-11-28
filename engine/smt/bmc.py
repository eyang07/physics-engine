"""Bounded model checking of a discrete map, with exact trace replay.

For each depth ``k = 0..N`` one query asks whether a state outside the safe
set is reached for the first time at step ``k``::

    Init(x_0) AND x_{j+1} = F(x_j, w_j) AND W(w_j) AND Safe(x_j) (j < k)
    AND NOT Safe(x_k)

``unsat`` at every depth closes "no unsafe state within N steps" (bounded
claim only). The first depth with a validated model yields a counterexample
trace of exact rational states, which is replayed through the engine's own
exact update (SymPy substitution). A trace that does not replay is a bug in
the encoding and raises :class:`TraceReplayError`; it is never reported.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping, Sequence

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
    decided: DecidedConditions
    trace: Trace | None
    max_steps: int

    @property
    def standing(self) -> str:
        return self.decided.standing.standing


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
    """Search depths ``0..max_steps`` for the shortest unsafe trace."""

    if max_steps < 0:
        raise ValueError("max_steps must be non-negative")
    check_map(system, disturbances)
    queries: list[Query] = []
    verdicts: list[Verdict] = []
    trace: Trace | None = None
    for depth in range(max_steps + 1):
        hypotheses = [substitute(initial, step_symbols(system.state, 0))]
        hypotheses += path_constraints(system, depth, disturbances)
        hypotheses += [substitute(safe, step_symbols(system.state, j)) for j in range(depth)]
        built = build_condition(
            f"{prefix}:depth-{depth}",
            hypotheses=hypotheses,
            claim=substitute(safe, step_symbols(system.state, depth)),
            meaning=f"no trajectory from the initial set first leaves the safe set at step {depth}",
        )
        for query in built:
            queries.append(query)
            verdicts.extend(run_solvers(query, solvers=solvers, rlimits=rlimits))
        main = [v for v in verdicts if v.query_id == built[0].id]
        found = [v for v in main if v.model_validated]
        if found and claim_standing([built[0].id], main).standing == STANDING_REFUTED:
            for verdict in found:  # every validated model must replay
                candidate = _trace_from(verdict, system, depth, disturbances)
                replay_trace(system, candidate, initial=initial, safe=safe, disturbances=disturbances)
                trace = trace or candidate
            break
    # Non-vacuity: Init is non-empty. Each depth's hypotheses are then
    # satisfiable whenever the shallower depths are closed (the map is total
    # and disturbance boxes are non-empty), so one witness covers the claim.
    witness = build_witness(
        f"{prefix}:witness",
        hypotheses=[substitute(initial, step_symbols(system.state, 0))],
        meaning="the initial set is non-empty (non-vacuity of the claim)",
    )
    verdicts.extend(run_solvers(witness, solvers=solvers, rlimits=rlimits))
    standing = claim_standing([q.id for q in queries], verdicts, [witness.id])
    decided = DecidedConditions(tuple(queries), tuple(verdicts), standing, (witness,))
    return BmcResult(decided, trace, max_steps)


__all__ = [
    "BmcResult",
    "Trace",
    "TraceReplayError",
    "bmc",
    "path_constraints",
    "replay_trace",
    "step_symbols",
]
