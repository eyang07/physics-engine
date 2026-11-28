"""Invariant proposals from Z3's Spacer engine (constrained Horn clauses).

The safety problem of a (piecewise-affine) map is posed as three Horn clauses
over one unknown predicate ``inv``::

    Init(x)                                  => inv(x)
    inv(x) AND W(w) AND x' = F(x, w)         => inv(x')
    inv(x) AND NOT Safe(x)                   => false

``sat`` means Spacer found an interpretation of ``inv``; it is converted back
to a SymPy formula. **Spacer is an untrusted proposer**: its invariant is not
canonical across Z3 versions and its own answer is not reported as a result.
:func:`propose_and_check` always re-checks the proposal through the ordinary
:mod:`engine.smt.induction` queries on both solvers, and only that standing
counts. ``unsat`` means Spacer believes an unsafe state is reachable; use
:func:`engine.smt.bmc.bmc` for a replayable trace.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping, Sequence

import sympy as sp

from engine.dynamics.discrete import DiscreteSystem
from engine.smt.induction import check_invariant
from engine.smt.lowering import UnsupportedSmtNodeError, lower_formula, smt_symbol
from engine.smt.solvers import DEFAULT_RLIMITS, DEFAULT_SEED, SOLVER_Z3, SOLVERS
from engine.smt.transition import DecidedConditions, Disturbance, check_map

SPACER_PROPOSED = "proposed"
SPACER_UNSAFE = "unsafe"
SPACER_UNKNOWN = "unknown"


def horn_text(
    system: DiscreteSystem,
    *,
    initial: sp.Basic,
    safe: sp.Basic,
    disturbances: Sequence[Disturbance] = (),
) -> str:
    """The three Horn clauses as an SMT-LIB 2 ``HORN`` script."""

    check_map(system, disturbances)
    state = list(system.state)
    primed = {s: sp.Symbol(f"{s.name}!next", **s.assumptions0) for s in state}
    names = [smt_symbol(s.name) for s in state]
    next_names = [smt_symbol(primed[s].name) for s in state]
    w_names = [smt_symbol(d.symbol.name) for d in disturbances]

    def binder(items: Sequence[str]) -> str:
        return "(" + " ".join(f"({n} Real)" for n in items) + ")"

    def app(items: Sequence[str]) -> str:
        return "(inv " + " ".join(items) + ")"

    transition = sp.And(
        *(d.constraint() for d in disturbances),
        *(sp.Eq(primed[s], e, evaluate=False) for s, e in zip(state, system.update, strict=True)),
    )
    init_text = lower_formula(initial).text
    trans_text = lower_formula(transition).text
    unsafe_text = lower_formula(sp.Not(safe)).text
    signature = " ".join("Real" for _ in state)
    return "\n".join(
        [
            "(set-logic HORN)",
            f"(declare-fun inv ({signature}) Bool)",
            f"(assert (forall {binder(names)} (=> {init_text} {app(names)})))",
            f"(assert (forall {binder(names + w_names + next_names)} "
            f"(=> (and {app(names)} {trans_text}) {app(next_names)})))",
            f"(assert (forall {binder(names)} (=> (and {app(names)} {unsafe_text}) false)))",
            "(check-sat)",
            "",
        ]
    )


def _from_z3(expr, symbols: Mapping[str, sp.Symbol]) -> sp.Basic:
    import z3

    def go(e):
        if z3.is_true(e):
            return sp.true
        if z3.is_false(e):
            return sp.false
        if z3.is_rational_value(e):
            return sp.Rational(e.as_fraction())
        if z3.is_const(e) and e.decl().kind() == z3.Z3_OP_UNINTERPRETED:
            if e.decl().name() not in symbols:
                raise UnsupportedSmtNodeError(f"unknown symbol {e.decl().name()!r} in invariant")
            return symbols[e.decl().name()]
        kids = [go(c) for c in e.children()]
        kind = e.decl().kind()
        table = {
            z3.Z3_OP_AND: lambda: sp.And(*kids),
            z3.Z3_OP_OR: lambda: sp.Or(*kids),
            z3.Z3_OP_NOT: lambda: sp.Not(kids[0]),
            z3.Z3_OP_IMPLIES: lambda: sp.Or(sp.Not(kids[0]), kids[1]),
            z3.Z3_OP_LE: lambda: sp.Le(kids[0], kids[1]),
            z3.Z3_OP_GE: lambda: sp.Ge(kids[0], kids[1]),
            z3.Z3_OP_LT: lambda: sp.Lt(kids[0], kids[1]),
            z3.Z3_OP_GT: lambda: sp.Gt(kids[0], kids[1]),
            z3.Z3_OP_EQ: lambda: sp.Eq(kids[0], kids[1]),
            z3.Z3_OP_ADD: lambda: sp.Add(*kids),
            z3.Z3_OP_MUL: lambda: sp.Mul(*kids),
            z3.Z3_OP_SUB: lambda: kids[0] - sp.Add(*kids[1:]),
            z3.Z3_OP_UMINUS: lambda: -kids[0],
            z3.Z3_OP_TO_REAL: lambda: kids[0],
        }
        if kind == z3.Z3_OP_ITE:
            if z3.is_bool(e):
                return sp.Or(sp.And(kids[0], kids[1]), sp.And(sp.Not(kids[0]), kids[2]))
            return sp.Piecewise((kids[1], kids[0]), (kids[2], True))
        if kind not in table:
            raise UnsupportedSmtNodeError(f"unsupported node in Spacer invariant: {e.sexpr()}")
        return table[kind]()

    return go(expr)


@dataclass(frozen=True)
class SpacerProposal:
    result: str
    invariant: sp.Basic | None
    reason: str = ""
    z3_version: str = ""

    def __post_init__(self) -> None:
        if self.result not in (SPACER_PROPOSED, SPACER_UNSAFE, SPACER_UNKNOWN):
            raise ValueError("unknown Spacer result")
        if (self.result == SPACER_PROPOSED) != (self.invariant is not None):
            raise ValueError("an invariant is present exactly when one was proposed")


def propose_invariant(
    system: DiscreteSystem,
    *,
    initial: sp.Basic,
    safe: sp.Basic,
    disturbances: Sequence[Disturbance] = (),
    rlimit: int | None = None,
    seed: int = DEFAULT_SEED,
) -> SpacerProposal:
    """Ask Spacer for an inductive invariant; the answer is unchecked."""

    import z3

    text = horn_text(system, initial=initial, safe=safe, disturbances=disturbances)
    ctx = z3.Context()
    solver = z3.SolverFor("HORN", ctx=ctx)
    solver.set("rlimit", DEFAULT_RLIMITS[SOLVER_Z3] if rlimit is None else rlimit)
    solver.set("random_seed", seed)
    solver.from_string(text)
    answer = solver.check()
    version = z3.get_version_string()
    if answer == z3.unsat:
        return SpacerProposal(SPACER_UNSAFE, None, "Spacer reports a reachable unsafe state", version)
    if answer != z3.sat:
        return SpacerProposal(SPACER_UNKNOWN, None, solver.reason_unknown(), version)
    model = solver.model()
    inv = next(d for d in model.decls() if d.name() == "inv")
    args = [z3.Real(s.name, ctx) for s in system.state]
    symbols = {s.name: s for s in system.state}
    formula = _from_z3(model.eval(inv(*args)), symbols)
    return SpacerProposal(SPACER_PROPOSED, formula, "", version)


@dataclass(frozen=True)
class CheckedProposal:
    proposal: SpacerProposal
    checked: DecidedConditions | None

    @property
    def standing(self) -> str | None:
        return None if self.checked is None else self.checked.standing.standing


def propose_and_check(
    system: DiscreteSystem,
    *,
    initial: sp.Basic,
    safe: sp.Basic,
    disturbances: Sequence[Disturbance] = (),
    prefix: str = "spacer-invariant",
    solvers: Sequence[str] = SOLVERS,
    rlimits: Mapping[str, int] | None = None,
    spacer_rlimit: int | None = None,
) -> CheckedProposal:
    """Spacer proposal re-checked by the ordinary induction queries."""

    proposal = propose_invariant(
        system, initial=initial, safe=safe, disturbances=disturbances, rlimit=spacer_rlimit
    )
    if proposal.invariant is None:
        return CheckedProposal(proposal, None)
    checked = check_invariant(
        system,
        initial=initial,
        invariant=proposal.invariant,
        safe=safe,
        disturbances=disturbances,
        prefix=prefix,
        solvers=solvers,
        rlimits=rlimits,
    )
    return CheckedProposal(proposal, checked)


__all__ = [
    "CheckedProposal",
    "SPACER_PROPOSED",
    "SPACER_UNKNOWN",
    "SPACER_UNSAFE",
    "SpacerProposal",
    "horn_text",
    "propose_and_check",
    "propose_invariant",
]
