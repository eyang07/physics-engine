"""SMT queries and solver verdicts.

One claim condition is exactly one :class:`Query`: the conjunction of its
hypotheses and the negation of its claim, lowered to canonical SMT-LIB 2 text.
``unsat`` means the hypotheses imply the claim over the reals. A ``sat``
answer comes with a model that must be re-validated against the original
SymPy formulas (see :mod:`engine.smt.solvers`) before it counts as a
counterexample.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from fractions import Fraction
from typing import Sequence

import sympy as sp

from engine.smt.lowering import SMT_LOGICS, lower_assertions

RESULT_UNSAT = "unsat"
RESULT_SAT = "sat"
RESULT_UNKNOWN = "unknown"
SMT_RESULTS = (RESULT_UNSAT, RESULT_SAT, RESULT_UNKNOWN)

_QUERY_ID = re.compile(r"^[a-z0-9][a-z0-9.\-:]*$")
_RATIONAL_TEXT = re.compile(r"^-?[0-9]+(/[0-9]+)?$")


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def is_rational_text(text: str) -> bool:
    return bool(_RATIONAL_TEXT.match(text)) and (
        "/" not in text or int(text.split("/")[1]) != 0
    )


def validate_query_id(query_id: str) -> None:
    if not isinstance(query_id, str) or not _QUERY_ID.match(query_id):
        raise ValueError(
            f"query id {query_id!r} must be lowercase letters, digits, '.', '-' or ':'"
        )


@dataclass(frozen=True)
class Query:
    """One verification condition as an SMT-LIB 2 script.

    ``hypotheses`` and ``negated_claim`` are the SymPy formulas the text was
    lowered from; models are validated against them, never against the text.
    """

    id: str
    logic: str
    text: str
    sha256: str
    meaning: str
    symbols: tuple[str, ...]
    unsat_means: str
    hypotheses: tuple[sp.Basic, ...] = field(default=(), repr=False)
    negated_claim: sp.Basic | None = field(default=None, repr=False)
    definedness: tuple[sp.Basic, ...] = field(default=(), repr=False)

    def __post_init__(self) -> None:
        validate_query_id(self.id)
        if self.logic not in SMT_LOGICS:
            raise ValueError(f"query logic must be one of {SMT_LOGICS}")
        if sha256_text(self.text) != self.sha256:
            raise ValueError(f"query {self.id} sha256 does not match its text")
        if not self.meaning or not self.unsat_means:
            raise ValueError(f"query {self.id} needs a meaning and an unsat note")

    @property
    def assertions(self) -> tuple[sp.Basic, ...]:
        extra = () if self.negated_claim is None else (self.negated_claim,)
        return (*self.hypotheses, *extra)


def build_query(
    query_id: str,
    *,
    hypotheses: Sequence[sp.Basic],
    claim: sp.Basic | None,
    meaning: str,
    unsat_means: str | None = None,
) -> Query:
    """Lower ``hypotheses AND NOT claim`` (or just the hypotheses) to a query."""

    validate_query_id(query_id)
    hypotheses = tuple(sp.sympify(h) for h in hypotheses)
    negated = None if claim is None else sp.Not(sp.sympify(claim))
    assertions = (*hypotheses, *(() if negated is None else (negated,)))
    note = unsat_means or (
        "the hypotheses imply the claim for every real assignment"
        if claim is not None
        else "the hypotheses have no common real solution"
    )
    lowered = lower_assertions(
        assertions,
        comments=(f"query: {query_id}", f"meaning: {meaning}", f"unsat establishes: {note}"),
    )
    return Query(
        id=query_id,
        logic=lowered.logic,
        text=lowered.text,
        sha256=sha256_text(lowered.text),
        meaning=meaning,
        symbols=lowered.symbols,
        unsat_means=note,
        hypotheses=hypotheses,
        negated_claim=negated,
        definedness=lowered.definedness,
    )


def build_condition(
    query_id: str,
    *,
    hypotheses: Sequence[sp.Basic],
    claim: sp.Basic | None,
    meaning: str,
    unsat_means: str | None = None,
) -> tuple[Query, ...]:
    """The main query plus one definedness query per lowered ``sqrt``.

    A ``sqrt`` argument must be non-negative on the region described by the
    sqrt-free hypotheses; each such side-condition is closed separately so the
    fresh-variable encoding can never silently shrink the domain.
    """

    main = build_query(
        query_id, hypotheses=hypotheses, claim=claim, meaning=meaning, unsat_means=unsat_means
    )
    plain = tuple(h for h in main.hypotheses if not _has_sqrt(h))
    side = tuple(
        build_query(
            f"{query_id}:defined-{index}",
            hypotheses=plain,
            claim=condition,
            meaning=f"sqrt argument is non-negative where {query_id} is posed: {condition}",
        )
        for index, condition in enumerate(main.definedness)
    )
    return (main, *side)


WITNESS_SUFFIX = ":witness"


def build_witness(
    query_id: str,
    *,
    hypotheses: Sequence[sp.Basic],
    meaning: str,
) -> Query:
    """A non-vacuity witness: the hypotheses alone, expected ``sat``.

    Only a validated model counts (the hypotheses are non-empty); ``unsat``
    means any claim posed under these hypotheses would hold vacuously.
    """

    return build_query(
        query_id,
        hypotheses=hypotheses,
        claim=None,
        meaning=meaning,
        unsat_means="the hypotheses are empty: claims posed under them hold only vacuously",
    )


def default_witnesses(queries: Sequence[Query]) -> tuple[Query, ...]:
    """One witness per main condition (``:defined-`` side queries share the
    main query's hypotheses and need none of their own)."""

    return tuple(
        build_witness(
            f"{q.id}{WITNESS_SUFFIX}",
            hypotheses=q.hypotheses,
            meaning=f"the hypotheses of {q.id} are satisfiable (non-vacuity)",
        )
        for q in queries
        if ":defined-" not in q.id and q.hypotheses
    )


def _has_sqrt(expression: sp.Basic) -> bool:
    return any(node.exp == sp.Rational(1, 2) for node in expression.atoms(sp.Pow))


@dataclass(frozen=True)
class Verdict:
    """One solver's answer to one query.

    ``model`` holds ``(symbol, value)`` pairs; values are exact rational text
    (``p/q``) where the solver produced one, otherwise a descriptive string.
    ``model_validated`` is true only when every value is rational and the
    model satisfies the query's SymPy formulas under exact substitution.
    ``seconds`` is wall time and is excluded from equality (it is the only
    non-deterministic field).
    """

    query_id: str
    solver: str
    version: str
    result: str
    model: tuple[tuple[str, str], ...] | None = None
    model_validated: bool = False
    resource_usage: int | None = None
    reason: str = ""
    seconds: float = field(default=0.0, compare=False)

    def __post_init__(self) -> None:
        validate_query_id(self.query_id)
        if not self.solver or not self.version:
            raise ValueError("verdict solver and version must be non-empty")
        if self.result not in SMT_RESULTS:
            raise ValueError(f"verdict result must be one of {SMT_RESULTS}")
        if self.result != RESULT_SAT and (self.model is not None or self.model_validated):
            raise ValueError("only a sat verdict may carry a model")
        if self.model_validated:
            if self.model is None:
                raise ValueError("a validated verdict must carry its model")
            if not all(is_rational_text(value) for _, value in self.model):
                raise ValueError("a validated model must be exactly rational")
        if self.model is not None:
            names = [name for name, _ in self.model]
            if names != sorted(set(names)):
                raise ValueError("model symbols must be unique and sorted")
        if self.result == RESULT_UNKNOWN and not self.reason:
            raise ValueError("an unknown verdict must state a reason")
        if self.resource_usage is not None and self.resource_usage < 0:
            raise ValueError("resource usage must be non-negative")

    def rational_model(self) -> dict[str, Fraction]:
        """The model as exact fractions; raises unless it is fully rational."""

        if self.model is None or not all(is_rational_text(v) for _, v in self.model):
            raise ValueError(f"verdict for {self.query_id} has no exact rational model")
        return {name: Fraction(value) for name, value in self.model}


__all__ = [
    "Query",
    "RESULT_SAT",
    "RESULT_UNKNOWN",
    "RESULT_UNSAT",
    "SMT_RESULTS",
    "Verdict",
    "WITNESS_SUFFIX",
    "build_condition",
    "build_query",
    "build_witness",
    "default_witnesses",
    "is_rational_text",
    "sha256_text",
    "validate_query_id",
]
