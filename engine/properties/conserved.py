"""Conserved quantities ``L_f I = 0``, as one quantifier-free query.

Lemma. If ``x' = f(x)`` is autonomous and polynomial and ``L_f I = 0`` at
every point of a set ``S`` that is invariant under the flow, then ``I`` is
constant along every solution in ``S``: ``d/dt I(x(t)) = (L_f I)(x(t)) = 0``.
``S`` is either the whole state space or the circles ``s^2 + c^2 = 1`` of an
exact trig recast (:mod:`engine.smt.recast`), whose invariance is checked as
an exact identity. The query is ``S AND L_f I != 0``; ``unsat`` means ``I`` is
conserved on ``S``. ``L_f I`` is computed by differentiation and expansion, so
an identically-zero derivative gives the trivially ``unsat`` query
``false`` rather than relying on ``simplify``.

The non-vacuity witness is ``S`` itself (non-empty).
"""

from __future__ import annotations

from typing import Sequence

import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem
from engine.properties.continuous import ConditionSet, StateDomain, check_polynomial, lie
from engine.smt.query import build_condition, build_witness

CONSERVED = "conserved-quantity"
DERIVATIVE = "lie-derivative-zero"


def conserved_conditions(
    system: FirstOrderSystem,
    quantity: sp.Basic,
    *,
    circles: Sequence[tuple[sp.Symbol, sp.Symbol]] = (),
    prefix: str,
) -> ConditionSet:
    """``L_f I = 0`` on the state space, or on the given recast circles."""

    I = check_polynomial(quantity, system.state, "I")
    rate = lie(I, system)
    constraints: list[sp.Basic] = []
    if circles:
        circle_domain = StateDomain(circles=tuple(circles))
        for s, c in circle_domain.circles:
            residual = lie(s**2 + c**2, system)
            if residual != 0:
                raise ValueError(f"the circle {s}^2 + {c}^2 = 1 is not invariant: {residual}")
        constraints = list(circle_domain.membership())
    # An explicit tautology keeps the witness well-formed without constraints.
    witness_set = constraints or [sp.Eq(system.state[0], system.state[0], evaluate=False)]
    where = "on the recast circles" if circles else "everywhere"
    return ConditionSet(
        kind=CONSERVED,
        statement=f"I = {I} is constant along every solution ({where})",
        reduction="L_f I = 0 " + where,
        queries=build_condition(
            f"{prefix}:{DERIVATIVE}",
            hypotheses=constraints,
            claim=sp.Eq(rate, 0),
            meaning=f"the Lie derivative of I along f vanishes {where}",
        ),
        witnesses=(
            build_witness(
                f"{prefix}:witness-state",
                hypotheses=witness_set,
                meaning="the set on which conservation is claimed is non-empty",
            ),
        ),
        side_conditions=(
            "f is an autonomous polynomial vector field; I is a polynomial (checked)",
            *(("the recast circles are invariant (checked)",) if circles else ()),
        ),
    )


__all__ = ["CONSERVED", "DERIVATIVE", "conserved_conditions"]
