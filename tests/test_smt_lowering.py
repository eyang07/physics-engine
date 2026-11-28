"""SymPy -> SMT-LIB lowering: fail-closed whitelist, exactness, determinism."""

from __future__ import annotations

import random
from fractions import Fraction
from pathlib import Path

import pytest
import sympy as sp

from engine.smt import (
    LOGIC_LINEAR,
    LOGIC_NONLINEAR,
    UnsupportedSmtNodeError,
    build_condition,
    build_query,
    lower_assertions,
    run_cvc5,
    run_z3,
)
from engine.smt.bmc import path_constraints, step_symbols
from engine.smt.transition import substitute, successor
from systems.drone_point_mass import horizontal_axis_closed_loop

GOLDEN_DIR = Path(__file__).parent / "golden" / "smt"
x, y, z = sp.symbols("x y z", real=True)
R = sp.Rational


def golden_queries():
    """Representative conditions whose SMT-LIB text is pinned byte for byte."""

    system = horizontal_axis_closed_loop()
    q, v = system.state
    barrier = sp.Max(-1 - q, q - 1)
    geofence_step = build_query(
        "golden:geofence-step",
        hypotheses=[barrier <= 0, sp.Abs(v) <= R(1, 8)],
        claim=substitute(barrier, successor(system)) <= 0,
        meaning="geofence step under |v1| <= 1/8",
    )
    polynomial = build_query(
        "golden:polynomial",
        hypotheses=[x >= 1, y >= -R(3, 2)],
        claim=x**3 - 2 * x * y + y**2 >= R(-7, 3),
        meaning="a nonlinear polynomial inequality on a box",
    )
    sqrt_main, sqrt_defined = build_condition(
        "golden:sqrt",
        hypotheses=[x >= 1],
        claim=sp.sqrt(x - 1) <= x,
        meaning="sqrt(x - 1) <= x for x >= 1",
    )
    hypotheses = [substitute(sp.And(-R(3, 4) <= q, q <= R(3, 4)), step_symbols(system.state, 0))]
    hypotheses += path_constraints(system, 1)
    bmc_step = build_query(
        "golden:bmc-depth-1",
        hypotheses=hypotheses,
        claim=substitute(sp.And(-1 <= q, q <= 1), step_symbols(system.state, 1)),
        meaning="one unrolled step",
    )
    return {
        "geofence-step": geofence_step,
        "polynomial": polynomial,
        "sqrt": sqrt_main,
        "sqrt-defined": sqrt_defined,
        "bmc-depth-1": bmc_step,
    }


@pytest.mark.parametrize("name", sorted(golden_queries()))
def test_golden_smt_text_is_byte_identical(name: str) -> None:
    first = golden_queries()[name]
    second = golden_queries()[name]
    assert first.text == second.text
    expected = (GOLDEN_DIR / f"{name}.smt2").read_text(encoding="utf-8")
    assert first.text == expected


def test_logic_is_chosen_from_the_formula() -> None:
    assert build_query("t", hypotheses=[2 * x + y <= 1], claim=None, meaning="m").logic == LOGIC_LINEAR
    assert build_query("t", hypotheses=[x * y <= 1], claim=None, meaning="m").logic == LOGIC_NONLINEAR
    assert build_query("t", hypotheses=[x**2 <= 1], claim=None, meaning="m").logic == LOGIC_NONLINEAR
    assert build_query("t", hypotheses=[sp.sqrt(x) <= 1], claim=None, meaning="m").logic == LOGIC_NONLINEAR


def test_symbols_are_declared_in_sorted_order() -> None:
    b, a, c = sp.symbols("b a c", real=True)
    text = lower_assertions([c + a + b <= 0]).text
    declarations = [line for line in text.splitlines() if line.startswith("(declare-fun")]
    assert declarations == [f"(declare-fun {n} () Real)" for n in ("a", "b", "c")]


def test_rationals_are_exact_literals() -> None:
    text = lower_assertions([x <= R(-3, 7), y >= -5]).text
    assert "(<= x (- (/ 3 7)))" in text
    assert "(>= y (- 5))" in text


@pytest.mark.parametrize(
    "expression",
    [
        x <= sp.Float(0.5),
        x**-1 <= 1,
        x / y <= 1,
        x**y <= 1,
        x ** R(1, 3) <= 1,
        sp.sin(x) <= 1,
        sp.exp(x) <= 1,
        sp.log(x) <= 1,
        sp.Function("f")(x) <= 1,
        x <= sp.pi,
        sp.Le(x, sp.oo, evaluate=False),
        sp.Eq(x, sp.I, evaluate=False),
        sp.Eq(x, sp.Integer(1) / 0, evaluate=False),
        sp.Piecewise((1, x > 0)) <= 1,
        sp.Symbol("p", positive=True) <= 1,
        sp.Symbol("n", integer=True) <= 1,
    ],
)
def test_unsupported_nodes_raise(expression) -> None:
    with pytest.raises(UnsupportedSmtNodeError):
        lower_assertions([expression])


def test_boolean_symbol_is_rejected() -> None:
    with pytest.raises(UnsupportedSmtNodeError):
        lower_assertions([sp.Symbol("flag")])


def _pinned_value_query(polynomial: sp.Expr, point: dict) -> object:
    return build_query(
        "pinned",
        hypotheses=[*(sp.Eq(s, val) for s, val in point.items()), sp.Eq(z, polynomial)],
        claim=None,
        meaning="pin a point and read the polynomial value",
    )


@pytest.mark.parametrize("seed", range(6))
def test_random_rational_polynomials_evaluate_identically(seed: int) -> None:
    rng = random.Random(seed)
    polynomial = sp.Integer(0)
    for i in range(4):
        for j in range(4 - i):
            if rng.random() < 0.6:
                coefficient = R(rng.randint(-9, 9), rng.randint(1, 7))
                polynomial += coefficient * x**i * y**j
    point = {x: R(rng.randint(-20, 20), rng.randint(1, 9)), y: R(rng.randint(-20, 20), rng.randint(1, 9))}
    expected = polynomial.xreplace(point)
    query = _pinned_value_query(polynomial, point)
    for runner in (run_z3, run_cvc5):
        verdict = runner(query)
        assert verdict.result == "sat"
        assert verdict.model_validated
        assert Fraction(dict(verdict.model)["z"]) == Fraction(int(expected.p), int(expected.q))
    # And the negated value claim is unsat on both solvers.
    exact = build_query(
        "pinned-claim",
        hypotheses=[sp.Eq(s, val) for s, val in point.items()],
        claim=sp.Eq(polynomial, expected),
        meaning="the polynomial takes its SymPy value at the point",
    )
    assert run_z3(exact).result == "unsat"
    assert run_cvc5(exact).result == "unsat"


def test_piecewise_respects_first_match_order() -> None:
    first = sp.Piecewise((1, x > 0), (2, x > -1), (3, True))
    swapped = sp.Piecewise((2, x > -1), (1, x > 0), (3, True))
    for expression, expected in ((first, "sat"), (swapped, "unsat")):
        query = build_query(
            "piecewise",
            hypotheses=[sp.Eq(x, R(1, 2)), sp.Eq(expression, 1)],
            claim=None,
            meaning="first matching branch decides the value",
        )
        assert run_z3(query).result == expected
        assert run_cvc5(query).result == expected


def test_sqrt_produces_a_definedness_side_condition() -> None:
    main, defined = build_condition(
        "sqrt-test", hypotheses=[x >= 0], claim=sp.sqrt(x - 1) <= x, meaning="sqrt claim"
    )
    assert main.definedness == (sp.GreaterThan(x - 1, 0, evaluate=False),)
    assert defined.id == "sqrt-test:defined-0"
    assert defined.negated_claim == sp.Not(x - 1 >= 0)
    assert "sqrt!0" in main.text and "sqrt!" not in defined.text
    # On x >= 0 the argument x - 1 can be negative: the side-condition is refuted.
    verdict = run_z3(defined)
    assert verdict.result == "sat" and verdict.model_validated
    # On x >= 1 both the side-condition and the claim close.
    main, defined = build_condition(
        "sqrt-test", hypotheses=[x >= 1], claim=sp.sqrt(x - 1) <= x, meaning="sqrt claim"
    )
    for query in (main, defined):
        assert run_z3(query).result == "unsat"
        assert run_cvc5(query).result == "unsat"
