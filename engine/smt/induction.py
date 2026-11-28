"""Inductive-invariant conditions for discrete maps, each its own query.

Textbook lemma (stated once): if ``Init => K``, ``K(x) AND W(w) =>
K(F(x, w))`` and ``K => Safe`` all hold over the reals, then every sampled
state reachable from ``Init`` is in ``Safe``. The three conditions are
:func:`invariant_queries`. :func:`k_induction_queries` is the k-step
generalisation (base: no violation in the first ``k`` states; step: ``k``
consecutive safe states force the next one safe).

:func:`assumption_closure_query` checks a domain assumption that some other
condition relies on: if ``A`` is assumed in an invariance step, ``A`` must
itself be preserved by the dynamics, or the lemmas do not compose.
"""

from __future__ import annotations

from typing import Mapping, Sequence

import sympy as sp

from engine.dynamics.discrete import DiscreteSystem
from engine.smt.bmc import path_constraints, step_symbols
from engine.smt.query import Query, build_condition, build_witness
from engine.smt.solvers import SOLVERS
from engine.smt.transition import (
    DecidedConditions,
    Disturbance,
    check_map,
    decide,
    substitute,
    successor,
)


def invariant_queries(
    system: DiscreteSystem,
    *,
    initial: sp.Basic,
    invariant: sp.Basic,
    safe: sp.Basic,
    disturbances: Sequence[Disturbance] = (),
    prefix: str = "invariant",
) -> tuple[Query, ...]:
    """Initiation, consecution and safety of ``invariant``, one query each."""

    check_map(system, disturbances)
    bounds = [d.constraint() for d in disturbances]
    return (
        *build_condition(
            f"{prefix}:initiation",
            hypotheses=[initial],
            claim=invariant,
            meaning="every initial state lies in the invariant K",
        ),
        *build_condition(
            f"{prefix}:consecution",
            hypotheses=[invariant, *bounds],
            claim=substitute(invariant, successor(system)),
            meaning="one step of the map from K (any admissible disturbance) stays in K",
        ),
        *build_condition(
            f"{prefix}:safety",
            hypotheses=[invariant],
            claim=safe,
            meaning="the invariant K lies inside the safe set",
        ),
    )


def k_induction_queries(
    system: DiscreteSystem,
    *,
    initial: sp.Basic,
    prop: sp.Basic,
    k: int,
    disturbances: Sequence[Disturbance] = (),
    prefix: str = "k-induction",
) -> tuple[Query, ...]:
    """Base and step conditions of k-induction for the state property ``prop``."""

    if k < 1:
        raise ValueError("k must be at least 1")
    check_map(system, disturbances)
    at = [step_symbols(system.state, j) for j in range(k + 1)]
    base = build_condition(
        f"{prefix}:base-{k}",
        hypotheses=[substitute(initial, at[0]), *path_constraints(system, k - 1, disturbances)],
        claim=sp.And(*(substitute(prop, at[j]) for j in range(k))),
        meaning=f"the first {k} states of every trajectory from the initial set satisfy P",
    )
    step = build_condition(
        f"{prefix}:step-{k}",
        hypotheses=[
            *(substitute(prop, at[j]) for j in range(k)),
            *path_constraints(system, k, disturbances),
        ],
        claim=substitute(prop, at[k]),
        meaning=f"{k} consecutive states satisfying P force the next state to satisfy P",
    )
    return (*base, *step)


def assumption_closure_query(
    system: DiscreteSystem,
    *,
    assumption: sp.Basic,
    domain: Sequence[sp.Basic] = (),
    disturbances: Sequence[Disturbance] = (),
    query_id: str,
    meaning: str | None = None,
) -> tuple[Query, ...]:
    """Whether ``assumption`` is preserved by one step on ``domain``."""

    check_map(system, disturbances)
    return build_condition(
        query_id,
        hypotheses=[assumption, *domain, *(d.constraint() for d in disturbances)],
        claim=substitute(assumption, successor(system)),
        meaning=meaning or "the domain assumption is preserved by one step of the map",
    )


def check_invariant(
    system: DiscreteSystem,
    *,
    initial: sp.Basic,
    invariant: sp.Basic,
    safe: sp.Basic,
    disturbances: Sequence[Disturbance] = (),
    prefix: str = "invariant",
    solvers: Sequence[str] = SOLVERS,
    rlimits: Mapping[str, int] | None = None,
) -> DecidedConditions:
    """Run the three invariant conditions on every solver."""

    queries = invariant_queries(
        system,
        initial=initial,
        invariant=invariant,
        safe=safe,
        disturbances=disturbances,
        prefix=prefix,
    )
    return decide(
        queries,
        witnesses=(initial_witness(initial, prefix),),
        solvers=solvers,
        rlimits=rlimits,
    )


def initial_witness(initial: sp.Basic, prefix: str):
    """Non-vacuity of an invariant claim: the initial set is non-empty.

    With initiation closed, a non-empty initial set makes K non-empty, and
    disturbance boxes are non-empty by construction, so every condition's
    hypotheses are satisfiable.
    """

    return build_witness(
        f"{prefix}:witness",
        hypotheses=[initial],
        meaning="the initial set is non-empty (non-vacuity of the claim)",
    )


__all__ = [
    "assumption_closure_query",
    "check_invariant",
    "initial_witness",
    "invariant_queries",
    "k_induction_queries",
]
