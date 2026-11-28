"""Structural decoupling of a sampled closed loop into independent groups.

Lemma (stated once). Split the state into disjoint groups ``x = (x_1, ...,
x_m)``. Suppose, structurally (by the free symbols of the expressions),

- each control is assigned to one group and its law reads only that group;
- each flow component of group ``i`` depends only on ``x_i``, the controls
  of group ``i``, the disturbances of group ``i`` and ``tau``.

Then the closed loop, its sample map and its in-between flow are the product
of the per-group loops. If ``K_i`` closes initiation, consecution and
between-samples safety for group ``i`` with initial set ``Init_i`` and safe
set ``Safe_i`` (disturbance boxes being products as well), the product
``K = K_1 x ... x K_m`` closes them for ``Init = Init_1 x ... x Init_m`` and
``Safe = Safe_1 x ... x Safe_m``: each condition on the product is the
conjunction of the per-group conditions because no group's motion reads
another group's variables. This is why the product of per-axis invariants
is an invariant of the 3-D drone. :func:`check_decoupling` returns the
evidence; it raises nothing, the caller decides what an uncoupled report
means.
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence

import sympy as sp

from engine.sampled.exact_zoh import ExactZoh


def check_decoupling(
    zoh: ExactZoh,
    law: Mapping[sp.Symbol, sp.Expr],
    groups: Sequence[Sequence[sp.Symbol]],
    control_groups: Sequence[Sequence[sp.Symbol]],
    disturbance_groups: Sequence[Sequence[sp.Symbol]] | None = None,
) -> dict[str, Any]:
    """Per-group dependency report for the flow and the law; ``decoupled``
    is true exactly when no expression reads another group's symbols."""

    state = list(zoh.plant.state)
    disturbance_groups = disturbance_groups or [() for _ in groups]
    if sorted(map(str, (s for g in groups for s in g))) != sorted(map(str, state)):
        raise ValueError("groups must partition the state")
    if sorted(map(str, (u for g in control_groups for u in g))) != sorted(map(str, zoh.plant.controls)):
        raise ValueError("control groups must partition the controls")
    flow = dict(zip(state, zoh.flow, strict=True))
    report: list[dict[str, Any]] = []
    decoupled = True
    for index, (xs, us, ws) in enumerate(zip(groups, control_groups, disturbance_groups, strict=True)):
        own = {*xs, *us, *ws, zoh.tau}
        entries = []
        for s in xs:
            reads = sp.sympify(flow[s]).free_symbols
            entries.append({"component": s.name, "reads": sorted(r.name for r in reads)})
            decoupled &= reads <= own
        for u in us:
            reads = sp.sympify(law[u]).free_symbols
            entries.append({"control": u.name, "reads": sorted(r.name for r in reads)})
            decoupled &= reads <= set(xs)
        report.append({"group": index, "state": [s.name for s in xs], "dependencies": entries})
    return {"decoupled": bool(decoupled), "groups": report}


__all__ = ["check_decoupling"]
