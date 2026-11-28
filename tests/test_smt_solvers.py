"""Z3/cvc5 runners, model re-validation and standing computation."""

from __future__ import annotations

import pytest
import sympy as sp

from engine.smt.standing import COMPOUND_STANDINGS, compound_standing
from engine.smt import (
    STANDING_CLOSED,
    STANDING_CLOSED_BY_BOTH,
    STANDING_OPEN,
    STANDING_REFUTED,
    Verdict,
    build_query,
    claim_standing,
    condition_standing,
    run_cvc5,
    run_solvers,
    run_z3,
    validate_model,
)

x, y, z = sp.symbols("x y z", real=True)
R = sp.Rational


def _true_condition():
    return build_query(
        "true-nonlinear",
        hypotheses=[x >= 1, y >= x],
        claim=x * y >= 1,
        meaning="x >= 1 and y >= x imply x*y >= 1",
    )


def _false_condition():
    return build_query(
        "false-linear",
        hypotheses=[x >= 0, y <= x + 1],
        claim=y <= x,
        meaning="a false claim with a counterexample",
    )


def _hard_condition():
    return build_query(
        "hard",
        hypotheses=[x * x * y > 1, x * y * z * z + z**3 < -5, sp.Eq(x * y * z, y**2 + 7)],
        claim=None,
        meaning="a nonlinear system that needs real search",
    )


def test_true_condition_is_unsat_on_both_solvers() -> None:
    verdicts = run_solvers(_true_condition())
    assert [v.result for v in verdicts] == ["unsat", "unsat"]
    assert [v.solver for v in verdicts] == ["z3", "cvc5"]
    assert all(v.version for v in verdicts)
    assert condition_standing("true-nonlinear", verdicts).standing == STANDING_CLOSED_BY_BOTH


def test_false_condition_returns_a_model_that_validates() -> None:
    query = _false_condition()
    for verdict in run_solvers(query):
        assert verdict.result == "sat"
        assert verdict.model_validated
        model = verdict.rational_model()
        values = {x: sp.Rational(model["x"]), y: sp.Rational(model["y"])}
        # Independent ground truth: the model violates the claim on the region.
        assert values[x] >= 0 and values[y] <= values[x] + 1 and values[y] > values[x]
    assert condition_standing(query.id, run_solvers(query)).standing == STANDING_REFUTED


def test_wrong_model_does_not_validate() -> None:
    query = _false_condition()
    assert validate_model(query, {"x": "0", "y": "1"})
    assert not validate_model(query, {"x": "0", "y": "0"})
    assert not validate_model(query, {"x": "0"})
    assert not validate_model(query, {"x": "0", "y": "non-rational: root"})


def test_rlimit_unknown_is_open_never_closed_or_refuted() -> None:
    query = _hard_condition()
    z3_verdict = run_z3(query, rlimit=50)
    cvc5_verdict = run_cvc5(query, rlimit=20)
    assert z3_verdict.result == "unknown" and "resource" in z3_verdict.reason
    assert cvc5_verdict.result == "unknown" and "RESOURCEOUT" in cvc5_verdict.reason
    standing = condition_standing("hard", (z3_verdict, cvc5_verdict))
    assert standing.standing == STANDING_OPEN
    assert not standing.disagreement


def test_two_runs_give_identical_verdicts() -> None:
    for query in (_true_condition(), _false_condition()):
        first, second = run_solvers(query), run_solvers(query)
        assert first == second
        assert [v.resource_usage for v in first] == [v.resource_usage for v in second]


def test_non_rational_model_is_sat_but_unvalidated() -> None:
    query = build_query(
        "irrational", hypotheses=[sp.Eq(x * x, 2)], claim=None, meaning="x^2 = 2 has no rational root"
    )
    for verdict in run_solvers(query):
        assert verdict.result == "sat"
        assert not verdict.model_validated
        assert "rational" in verdict.reason
    assert condition_standing("irrational", run_solvers(query)).standing == STANDING_OPEN


def _v(solver: str, result: str, validated: bool = False, qid: str = "c") -> Verdict:
    model = (("x", "1"),) if result == "sat" else None
    reason = "RESOURCEOUT" if result == "unknown" else ("" if validated or result != "sat" else "unvalidated")
    return Verdict(qid, solver, "test", result, model, validated, 0, reason)


@pytest.mark.parametrize(
    ("verdicts", "expected", "disagreement"),
    [
        ((_v("z3", "unsat"), _v("cvc5", "unsat")), STANDING_CLOSED_BY_BOTH, False),
        ((_v("z3", "unsat"), _v("cvc5", "unknown")), STANDING_CLOSED, False),
        ((_v("cvc5", "unsat"),), STANDING_CLOSED, False),
        ((_v("z3", "sat", True), _v("cvc5", "unknown")), STANDING_REFUTED, False),
        ((_v("z3", "sat", True), _v("cvc5", "sat", True)), STANDING_REFUTED, False),
        ((_v("z3", "sat", False), _v("cvc5", "unknown")), STANDING_OPEN, False),
        ((_v("z3", "unknown"), _v("cvc5", "unknown")), STANDING_OPEN, False),
        ((), STANDING_OPEN, False),
        ((_v("z3", "unsat"), _v("cvc5", "sat", True)), STANDING_OPEN, True),
        ((_v("z3", "sat", True), _v("cvc5", "unsat")), STANDING_OPEN, True),
        ((_v("z3", "unsat"), _v("cvc5", "sat", False)), STANDING_OPEN, True),
    ],
)
def test_condition_standing_rules(verdicts, expected, disagreement) -> None:
    standing = condition_standing("c", verdicts)
    assert standing.standing == expected
    assert standing.disagreement == disagreement
    if disagreement:
        assert "DISAGREEMENT" in standing.detail


def test_unvalidated_model_never_refutes() -> None:
    verdicts = (_v("z3", "sat", False), _v("cvc5", "sat", False))
    assert condition_standing("c", verdicts).standing == STANDING_OPEN
    assert claim_standing(["c"], verdicts).standing == STANDING_OPEN


def test_claim_standing_is_the_weakest_and_refutation_wins() -> None:
    both = (_v("z3", "unsat", qid="a"), _v("cvc5", "unsat", qid="a"))
    one = (_v("z3", "unsat", qid="b"),)
    open_ = (_v("z3", "unknown", qid="c"),)
    refuted = (_v("z3", "sat", True, qid="d"),)
    assert claim_standing(["a"], both).standing == STANDING_CLOSED_BY_BOTH
    assert claim_standing(["a", "b"], both + one).standing == STANDING_CLOSED
    assert claim_standing(["a", "b", "c"], both + one + open_).standing == STANDING_OPEN
    assert claim_standing(["a", "c", "d"], both + open_ + refuted).standing == STANDING_REFUTED


@pytest.mark.parametrize(
    ("parts", "expected"),
    [
        ((("closed-by-both", "non-vacuous"), ("refuted", "non-vacuous")), ("surveyed", "non-vacuous")),
        ((("closed", "non-vacuous"), ("closed-by-both", "non-vacuous")), ("surveyed", "non-vacuous")),
        ((("refuted", "non-vacuous"),), ("surveyed", "non-vacuous")),
        ((("closed-by-both", "non-vacuous"), ("open", "non-vacuous")), ("open", "non-vacuous")),
        ((("closed-by-both", "non-vacuous"), ("open", "vacuous")), ("open", "vacuous")),
        ((("closed-by-both", "non-vacuous"), ("closed", "unchecked")), ("open", "unchecked")),
        ((), ("open", "unchecked")),
    ],
)
def test_compound_standing_is_a_survey_not_a_claim(parts, expected) -> None:
    assert compound_standing(parts) == expected
    assert compound_standing(parts)[0] in COMPOUND_STANDINGS
    assert compound_standing(parts)[0] not in (STANDING_CLOSED, STANDING_CLOSED_BY_BOTH, STANDING_REFUTED)


def test_injected_disagreement_is_flagged_on_the_claim() -> None:
    verdicts = (
        _v("z3", "unsat", qid="a"),
        _v("cvc5", "unsat", qid="a"),
        _v("z3", "unsat", qid="b"),
        _v("cvc5", "sat", True, qid="b"),
    )
    standing = claim_standing(["a", "b"], verdicts)
    assert standing.standing == STANDING_OPEN
    assert standing.disagreement


def test_verdict_invariants() -> None:
    with pytest.raises(ValueError):
        Verdict("c", "z3", "v", "unsat", (("x", "1"),))
    with pytest.raises(ValueError):
        Verdict("c", "z3", "v", "sat", (("x", "non-rational: r"),), True)
    with pytest.raises(ValueError):
        Verdict("c", "z3", "v", "unknown")
    with pytest.raises(ValueError):
        condition_standing("c", (_v("z3", "unsat"), _v("z3", "unsat")))
