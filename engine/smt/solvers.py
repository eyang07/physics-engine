"""Z3 and cvc5 runners over the same SMT-LIB 2 text.

Determinism: each query runs in a fresh solver context with a fixed random
seed, bounded primarily by a **resource limit** (``rlimit``), which is
deterministic. A generous wall-clock safety cap also applies; hitting it is
reported as ``unknown`` with a reason saying so, never as a result.

Every ``sat`` model is re-validated by exact rational substitution into the
query's original SymPy formulas. A model with a non-rational value (an
algebraic number from nonlinear arithmetic) or one that fails validation is
kept as ``sat`` with ``model_validated=False`` and can never count as a
refutation (see :mod:`engine.smt.standing`).
"""

from __future__ import annotations

from fractions import Fraction
from time import perf_counter
from typing import Mapping, Sequence

import sympy as sp

from engine.smt.query import (
    RESULT_SAT,
    RESULT_UNKNOWN,
    RESULT_UNSAT,
    Query,
    Verdict,
    is_rational_text,
)

SOLVER_Z3 = "z3"
SOLVER_CVC5 = "cvc5"
SOLVERS = (SOLVER_Z3, SOLVER_CVC5)
DEFAULT_SEED = 0
# Resource budgets in each solver's own units; generous for the small
# conditions this engine poses, and deterministic, unlike wall time.
DEFAULT_RLIMITS = {SOLVER_Z3: 50_000_000, SOLVER_CVC5: 5_000_000}
DEFAULT_WALL_CAP_SECONDS = 120.0
_SQRT_PREFIX = "sqrt!"


def solver_version(solver: str) -> str:
    if solver == SOLVER_Z3:
        import z3

        return z3.get_version_string()
    if solver == SOLVER_CVC5:
        import cvc5

        return str(cvc5.__version__)
    raise ValueError(f"unknown solver {solver!r}")


def _fraction_text(value: Fraction) -> str:
    return str(value.numerator) if value.denominator == 1 else f"{value.numerator}/{value.denominator}"


def validate_model(query: Query, model: Mapping[str, str]) -> bool:
    """Whether ``model`` exactly satisfies every SymPy formula of ``query``.

    Requires a value for every free symbol, every value exactly rational, no
    two distinct symbols sharing a name, and every formula to evaluate to SymPy
    ``true`` under substitution.
    """

    if not all(is_rational_text(value) for value in model.values()):
        return False
    symbols = set().union(*(formula.free_symbols for formula in query.assertions))
    names = {symbol.name: symbol for symbol in symbols}
    if len(names) != len(symbols):
        return False  # two distinct symbols share a name: the model is ambiguous
    if not set(names) <= set(model):
        return False
    substitution = {
        names[name]: sp.Rational(Fraction(model[name])) for name in names
    }
    for formula in query.assertions:
        try:
            value = formula.xreplace(substitution)
        except TypeError:  # e.g. a comparison involving sqrt of a negative
            return False
        if value is not sp.true:
            return False
    return True


def _verdict(
    query: Query,
    solver: str,
    result: str,
    model: dict[str, str] | None,
    usage: int | None,
    reason: str,
    seconds: float,
) -> Verdict:
    validated = False
    model_items = None
    if result == RESULT_SAT and model is not None:
        model_items = tuple(sorted(model.items()))
        validated = validate_model(query, model)
        if not validated and not reason:
            exact = all(is_rational_text(v) for v in model.values())
            reason = (
                "model failed exact re-validation against the SymPy formulas"
                if exact
                else "model is not exactly rational; it cannot be validated"
            )
    return Verdict(
        query_id=query.id,
        solver=solver,
        version=solver_version(solver),
        result=result,
        model=model_items,
        model_validated=validated,
        resource_usage=usage,
        reason=reason,
        seconds=seconds,
    )


def run_z3(
    query: Query,
    *,
    rlimit: int | None = None,
    seed: int = DEFAULT_SEED,
    wall_cap_seconds: float = DEFAULT_WALL_CAP_SECONDS,
) -> Verdict:
    import z3

    ctx = z3.Context()
    solver = z3.Solver(ctx=ctx)
    solver.set("random_seed", seed)
    solver.set("rlimit", DEFAULT_RLIMITS[SOLVER_Z3] if rlimit is None else rlimit)
    solver.set("timeout", int(wall_cap_seconds * 1000))
    solver.from_string(query.text)
    start = perf_counter()
    answer = solver.check()
    seconds = perf_counter() - start
    stats = solver.statistics()
    usage = next(
        (int(stats.get_key_value(k)) for k in stats.keys() if k == "rlimit count"), None
    )
    reason = ""
    model: dict[str, str] | None = None
    if answer == z3.unsat:
        result = RESULT_UNSAT
    elif answer == z3.sat:
        result = RESULT_SAT
        z3_model = solver.model()
        model = {}
        for name in query.symbols:
            value = z3_model.eval(z3.Real(name, ctx), model_completion=True)
            if z3.is_rational_value(value):
                model[name] = _fraction_text(value.as_fraction())
            else:
                model[name] = f"non-rational: {value.sexpr()}"
    else:
        result = RESULT_UNKNOWN
        reason = solver.reason_unknown() or "solver returned unknown"
        if seconds >= wall_cap_seconds * 0.95:
            reason = f"wall-clock safety cap ({wall_cap_seconds:g} s) reached: {reason}"
    return _verdict(query, SOLVER_Z3, result, model, usage, reason, seconds)


def run_cvc5(
    query: Query,
    *,
    rlimit: int | None = None,
    seed: int = DEFAULT_SEED,
    wall_cap_seconds: float = DEFAULT_WALL_CAP_SECONDS,
) -> Verdict:
    import cvc5

    tm = cvc5.TermManager()
    solver = cvc5.Solver(tm)
    solver.setOption("produce-models", "true")
    solver.setOption("seed", str(seed))
    solver.setOption("rlimit-per", str(DEFAULT_RLIMITS[SOLVER_CVC5] if rlimit is None else rlimit))
    solver.setOption("tlimit-per", str(int(wall_cap_seconds * 1000)))
    parser = cvc5.InputParser(solver)
    parser.setStringInput(cvc5.InputLanguage.SMT_LIB_2_6, query.text, query.id)
    symbol_manager = parser.getSymbolManager()
    while True:
        command = parser.nextCommand()
        if command.isNull():
            break
        if command.getCommandName() in ("check-sat", "exit"):
            continue
        command.invoke(solver, symbol_manager)
    start = perf_counter()
    answer = solver.checkSat()
    seconds = perf_counter() - start
    usage = int(solver.getStatistics()["resource::resourceUnitsUsed"]["value"])
    reason = ""
    model: dict[str, str] | None = None
    if answer.isUnsat():
        result = RESULT_UNSAT
    elif answer.isSat():
        result = RESULT_SAT
        model = {}
        for term in symbol_manager.getDeclaredTerms():
            name = term.getSymbol()
            if name.startswith(_SQRT_PREFIX):
                continue
            value = solver.getValue(term)
            if value.isRealValue():
                model[name] = _fraction_text(Fraction(value.getRealValue()))
            else:
                model[name] = f"non-rational: {value}"
    else:
        result = RESULT_UNKNOWN
        reason = str(answer.getUnknownExplanation()).rsplit(".", 1)[-1] or "unknown"
        if reason == "TIMEOUT":
            reason = f"wall-clock safety cap ({wall_cap_seconds:g} s) reached: TIMEOUT"
    return _verdict(query, SOLVER_CVC5, result, model, usage, reason, seconds)


_RUNNERS = {SOLVER_Z3: run_z3, SOLVER_CVC5: run_cvc5}


def run_solvers(
    query: Query,
    *,
    solvers: Sequence[str] = SOLVERS,
    rlimits: Mapping[str, int] | None = None,
    seed: int = DEFAULT_SEED,
) -> tuple[Verdict, ...]:
    """Run each named solver on ``query``; one verdict per solver, in order."""

    verdicts = []
    for name in solvers:
        if name not in _RUNNERS:
            raise ValueError(f"unknown solver {name!r}")
        limit = None if rlimits is None else rlimits.get(name)
        verdicts.append(_RUNNERS[name](query, rlimit=limit, seed=seed))
    return tuple(verdicts)


__all__ = [
    "DEFAULT_RLIMITS",
    "SOLVERS",
    "SOLVER_CVC5",
    "SOLVER_Z3",
    "run_cvc5",
    "run_solvers",
    "run_z3",
    "solver_version",
    "validate_model",
]
