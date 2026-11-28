"""Continuous-time safety of a sampled closed loop, as quantifier-free queries.

Lemma (stated once). Let a :class:`~engine.sampled.loop.SampledLoop` have
sample period ``dt``, held input ``u_k = law(x_k)`` and disturbance ``w_k``
in the box ``W``, and let ``phi(x, u, w, tau)`` be its flow. If, over the
reals,

1. *initiation*: ``Init(x) => K(x)``;
2. *consecution*: ``K(x) AND W(w) AND u = law(x) => K(phi(x, u, w, dt))``;
3. *between-samples safety*: ``K(x) AND W(w) AND u = law(x) AND
   0 <= tau <= dt => Safe(phi(x, u, w, tau))``;

then every trajectory from ``Init`` is in ``Safe`` at **every** time
``t >= 0``, not only at the samples. Proof: by 1 and 2 every sample
``x_k`` is in ``K``; every time ``t`` lies in some ``[t_k, t_k + dt]``, where
the state is ``phi(x_k, u_k, w_k, t - t_k)``; 3 puts it in ``Safe``
(``tau = 0`` covers the samples themselves).

Side conditions, each part of the model rather than checked here:

- the input is held from the sample: ``u`` is computed from ``x_k`` exactly
  at ``t_k`` (no delay, no quantisation) and is constant until ``t_{k+1}``;
- the disturbance is constant within each interval and lies in ``W``; a
  disturbance that varies inside an interval is **not** covered (its
  reachable set at ``t_k + tau`` is larger than the segment this model
  allows);
- ``phi`` is the exact flow (guaranteed by
  :func:`engine.sampled.exact_zoh.exact_zoh`, which refuses non-polynomial
  flows).

Disturbances and ``tau`` are free bounded variables, so ``unsat`` covers all
of them. Conditions 1 and 2 are linear when the flow is (``dt`` is a number);
condition 3 is a quantifier-free polynomial query. The ``Piecewise`` law is
kept whole (first-match ``ite``) rather than split per mode.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping, Sequence

import sympy as sp

from engine.sampled.loop import SampledLoop, mode_of
from engine.smt.induction import initial_witness, invariant_conditions
from engine.smt.query import Query, Verdict
from engine.smt.solvers import SOLVERS
from engine.smt.transition import DecidedConditions, decide, holds_exactly, substitute, to_rational

INITIATION = "initiation"
CONSECUTION = "consecution"
BETWEEN_SAMPLES = "between-samples"
CONDITION_ORDER = (INITIATION, BETWEEN_SAMPLES, CONSECUTION)
LEMMA = (
    "Continuous-time safety of a sampled loop: Init => K; K and u = law(x) and w in W => "
    "K(phi(x, u, w, dt)); K and u = law(x) and w in W and 0 <= tau <= dt => "
    "Safe(phi(x, u, w, tau)). Then every trajectory from Init is in Safe at every time."
)
SIDE_CONDITIONS = (
    "the input is held from the sample: u_k = law(x_k) exactly at t_k, constant until t_{k+1}",
    "the disturbance is constant within each interval and lies in its box",
    "phi is the exact flow (exact zero-order hold; non-polynomial flows are refused)",
)


def condition_queries(
    loop: SampledLoop,
    *,
    initial: sp.Basic,
    invariant: sp.Basic,
    safe: sp.Basic,
    prefix: str,
) -> dict[str, tuple[Query, ...]]:
    """The three conditions of the lemma, keyed by name (one query each)."""

    held = [*loop.held_input(), *loop.disturbance_bounds()]
    tau = loop.tau
    if tau in sp.sympify(invariant).free_symbols | sp.sympify(safe).free_symbols:
        raise ValueError("tau must not occur in the invariant or the safe set")
    return invariant_conditions(
        initial=initial,
        invariant=invariant,
        successor=loop.successor(),
        step_hypotheses=held,
        safety=(
            BETWEEN_SAMPLES,
            [invariant, *held, 0 <= tau, tau <= loop.dt],
            substitute(safe, loop.flow()),
            "from every state of K, for every admissible disturbance and every tau in "
            "[0, dt], the exact flow under the held input stays in the safe set",
        ),
        consecution_meaning="one sample period from K (held input, any admissible disturbance) ends in K",
        prefix=prefix,
    )


def sampled_safety_queries(
    loop: SampledLoop, *, initial: sp.Basic, invariant: sp.Basic, safe: sp.Basic, prefix: str
) -> tuple[Query, ...]:
    """All condition queries in the order initiation, consecution, between-samples."""

    built = condition_queries(loop, initial=initial, invariant=invariant, safe=safe, prefix=prefix)
    return (*built[INITIATION], *built[CONSECUTION], *built[BETWEEN_SAMPLES])


def check_sampled_safety(
    loop: SampledLoop,
    *,
    initial: sp.Basic,
    invariant: sp.Basic,
    safe: sp.Basic,
    prefix: str,
    solvers: Sequence[str] = SOLVERS,
    rlimits: Mapping[str, int] | None = None,
) -> DecidedConditions:
    """Decide the three conditions; the witness is a non-empty initial set."""

    queries = sampled_safety_queries(
        loop, initial=initial, invariant=invariant, safe=safe, prefix=prefix
    )
    return decide(
        queries, witnesses=(initial_witness(initial, prefix),), solvers=solvers, rlimits=rlimits
    )


class CounterexampleReplayError(AssertionError):
    """A solver model that the exact engine evaluation does not confirm."""


@dataclass(frozen=True)
class BetweenSamplesPoint:
    """A state of K whose exact flow leaves the safe set at ``tau``."""

    state: tuple[sp.Rational, ...]
    control: tuple[sp.Rational, ...]
    disturbance: tuple[sp.Rational, ...]
    tau: sp.Rational
    exit_state: tuple[sp.Rational, ...]
    modes: Mapping[str, int]
    solver: str = ""

    def to_dict(self, loop: SampledLoop) -> dict:
        return {
            "solver": self.solver,
            "state": {s.name: str(v) for s, v in zip(loop.state, self.state)},
            "heldInput": {u.name: str(v) for u, v in zip(loop.controls, self.control)},
            "disturbance": {d.symbol.name: str(v) for d, v in zip(loop.disturbances, self.disturbance)},
            "tau": str(self.tau),
            "exitState": {s.name: str(v) for s, v in zip(loop.state, self.exit_state)},
            "modes": dict(self.modes),
        }


def replay_between_samples(
    loop: SampledLoop, verdict: Verdict, *, invariant: sp.Basic, safe: sp.Basic
) -> BetweenSamplesPoint:
    """Re-evaluate a between-samples model exactly and confirm the exit.

    Checks: the state is in ``K``; the model's held input equals ``law(x)``;
    the disturbance is admissible; ``tau`` is in ``[0, dt]``; the exact flow
    at ``tau`` is outside ``safe``. Anything else raises.
    """

    model = verdict.rational_model()
    state = {s: to_rational(model[s.name]) for s in loop.state}
    w = {d.symbol: to_rational(model[d.symbol.name]) for d in loop.disturbances}
    tau = to_rational(model[loop.tau.name])
    if not holds_exactly(invariant, state):
        raise CounterexampleReplayError("the state is not in the invariant")
    control = loop.control_at(state)
    for u, value in control.items():
        if to_rational(model[u.name]) != value:
            raise CounterexampleReplayError(f"held input {u} disagrees with law(x) = {value}")
    exit_state = loop.exact_flow(state, w, tau)
    if holds_exactly(safe, exit_state):
        raise CounterexampleReplayError("the exact flow at tau is still safe")
    return BetweenSamplesPoint(
        state=tuple(state[s] for s in loop.state),
        control=tuple(control[u] for u in loop.controls),
        disturbance=tuple(w[d.symbol] for d in loop.disturbances),
        tau=tau,
        exit_state=tuple(exit_state[s] for s in loop.state),
        modes=mode_of(loop, state),
        solver=verdict.solver,
    )


def between_samples_counterexamples(
    loop: SampledLoop, decided: DecidedConditions, *, invariant: sp.Basic, safe: sp.Basic, prefix: str
) -> tuple[BetweenSamplesPoint, ...]:
    """Replay every validated between-samples model of a decided claim."""

    return tuple(
        replay_between_samples(loop, v, invariant=invariant, safe=safe)
        for v in decided.verdicts_for(f"{prefix}:{BETWEEN_SAMPLES}")
        if v.model_validated
    )


__all__ = [
    "BETWEEN_SAMPLES",
    "BetweenSamplesPoint",
    "CONDITION_ORDER",
    "CONSECUTION",
    "CounterexampleReplayError",
    "INITIATION",
    "LEMMA",
    "SIDE_CONDITIONS",
    "between_samples_counterexamples",
    "check_sampled_safety",
    "condition_queries",
    "replay_between_samples",
    "sampled_safety_queries",
]
