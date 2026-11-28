"""SMT core: SymPy conditions to SMT-LIB 2, Z3 and cvc5 verdicts, standing.

The pipeline is: a claim reduces (by a stated textbook lemma) to conditions;
each condition is one :class:`Query` whose ``unsat`` means it holds; Z3 and
cvc5 each return a :class:`Verdict`; Python computes the standing
(``refuted`` / ``closed`` / ``closed-by-both`` / ``open``). ``sat`` models
count only after exact re-validation in SymPy.
"""

from __future__ import annotations

from engine.smt.bmc import BmcResult, Trace, TraceReplayError, bmc, replay_trace
from engine.smt.chc import CheckedProposal, SpacerProposal, propose_and_check, propose_invariant
from engine.smt.induction import (
    assumption_closure_query,
    check_invariant,
    invariant_queries,
    k_induction_queries,
)
from engine.smt.lowering import (
    LOGIC_LINEAR,
    LOGIC_NONLINEAR,
    UnsupportedSmtNodeError,
    lower_assertions,
    lower_formula,
)
from engine.smt.query import Query, Verdict, build_condition, build_query
from engine.smt.solvers import SOLVERS, run_cvc5, run_solvers, run_z3, validate_model
from engine.smt.standing import (
    STANDING_CLOSED,
    STANDING_CLOSED_BY_BOTH,
    STANDING_OPEN,
    STANDING_REFUTED,
    ClaimStanding,
    ConditionStanding,
    claim_standing,
    condition_standing,
)
from engine.smt.transition import DecidedConditions, Disturbance, decide, exact_step

__all__ = [
    "BmcResult",
    "CheckedProposal",
    "ClaimStanding",
    "ConditionStanding",
    "DecidedConditions",
    "Disturbance",
    "LOGIC_LINEAR",
    "LOGIC_NONLINEAR",
    "Query",
    "SOLVERS",
    "STANDING_CLOSED",
    "STANDING_CLOSED_BY_BOTH",
    "STANDING_OPEN",
    "STANDING_REFUTED",
    "SpacerProposal",
    "Trace",
    "TraceReplayError",
    "UnsupportedSmtNodeError",
    "Verdict",
    "assumption_closure_query",
    "bmc",
    "build_condition",
    "build_query",
    "check_invariant",
    "claim_standing",
    "condition_standing",
    "decide",
    "exact_step",
    "invariant_queries",
    "k_induction_queries",
    "lower_assertions",
    "lower_formula",
    "propose_and_check",
    "propose_invariant",
    "replay_trace",
    "run_cvc5",
    "run_solvers",
    "run_z3",
    "validate_model",
]
