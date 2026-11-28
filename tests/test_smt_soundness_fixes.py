"""Phase 1 review fixes: name collisions and vacuous truth."""

from __future__ import annotations

import dataclasses

import pytest
import sympy as sp

from engine.dynamics.discrete import DiscreteSystem
from engine.smt import (
    STANDING_CLOSED_BY_BOTH,
    STANDING_OPEN,
    UnsupportedSmtNodeError,
    build_query,
    check_invariant,
    decide,
    validate_model,
)
from engine.smt.query import build_witness

x = sp.Symbol("x", real=True)
R = sp.Rational


# --- 1. two distinct symbols with one name -------------------------------


def test_same_name_distinct_symbols_are_rejected() -> None:
    a_real, a_plain = sp.Symbol("a", real=True), sp.Symbol("a")
    with pytest.raises(UnsupportedSmtNodeError, match="share the name"):
        build_query("collide", hypotheses=[], claim=sp.Eq(a_real, a_plain), meaning="a1 = a2")
    with pytest.raises(UnsupportedSmtNodeError, match="share the name"):
        build_query("dummy", hypotheses=[x >= 0], claim=sp.Dummy("x") >= 0, meaning="dummy")


def test_validate_model_refuses_an_ambiguous_name() -> None:
    a_real, a_plain = sp.Symbol("a", real=True), sp.Symbol("a")
    honest = build_query("honest", hypotheses=[a_real >= 0], claim=None, meaning="m")
    ambiguous = dataclasses.replace(honest, hypotheses=(a_real >= 0, a_plain <= 1))
    assert validate_model(honest, {"a": "0"})
    assert not validate_model(ambiguous, {"a": "0"})


# --- 2. vacuous truth ----------------------------------------------------


def test_non_vacuous_claim_carries_a_validated_witness_model() -> None:
    decided = decide([build_query("fine", hypotheses=[x >= 1], claim=x >= 0, meaning="m")])
    assert decided.standing.standing == STANDING_CLOSED_BY_BOTH
    assert decided.standing.vacuity == "non-vacuous"
    (witness,) = decided.witnesses
    models = [v for v in decided.verdicts_for(witness.id) if v.model_validated]
    assert models and all(R(v.rational_model()["x"]) >= 1 for v in models)


def test_invariant_claim_on_an_empty_initial_set_is_open() -> None:
    system = DiscreteSystem(state=(x,), update=(x / 2,))
    empty = sp.And(x >= 1, x <= 0)
    decided = check_invariant(system, initial=empty, invariant=sp.Abs(x) <= 1, safe=sp.Abs(x) <= 2)
    assert all(c.standing == STANDING_CLOSED_BY_BOTH for c in decided.standing.conditions)
    assert decided.standing.standing == STANDING_OPEN
    assert decided.standing.vacuity == "vacuous"


def test_claim_without_witness_is_open_and_unchecked() -> None:
    decided = decide([build_query("w", hypotheses=[x >= 1], claim=x >= 0, meaning="m")], witnesses=())
    assert decided.standing.standing == STANDING_OPEN
    assert decided.standing.vacuity == "unchecked"


def test_witness_query_cannot_pose_as_a_condition() -> None:
    witness = build_witness("only", hypotheses=[x >= 0], meaning="m")
    decided = decide([witness], witnesses=())
    # As a condition, the satisfiable witness is a "refutation" of a claim of false.
    assert decided.standing.standing == "refuted"
