"""Counterexample-guided synthesis of a polynomial Lyapunov function.

The template is ``V_a(x) = sum_k a_k m_k(x - x*)`` over fixed monomials
``m_k`` of degree at least 2 (so ``V_a(x*) = 0``). Each iteration:

1. **Learner** (untrusted): one ``QF_LRA`` query over the coefficients ``a``
   (``V_a(p)`` and ``V_a'(p)`` are linear in ``a`` at a fixed point ``p``),
   asking for coefficients in ``[-bound, bound]`` that fit every example:
   positivity examples ``V_a(p) >= delta |p - x*|^2``; decrease examples
   ``V_a(p) > c OR V_a'(p) <= -delta |p - x*|^2``; boundary examples
   ``V_a(p) >= c + delta``; and target points ``V_a(p) <= c`` (the region one
   hopes to certify). The learner runs on cvc5 (on these linear programs Z3
   5.4.1 took ~20 s where cvc5 took ~0.3 s); its rational model is snapped
   to the coarsest grid ``Z / (grid * 2^j)`` on which it still fits every
   example exactly (so a snapped candidate never repeats a refuted one for
   rounding reasons).
2. **Verifier**: the ordinary strict-form region-of-attraction conditions of
   :func:`engine.properties.lyapunov.region_of_attraction_conditions` at the
   level ``c``. Candidates are screened on Z3 with a small budget
   (``screen_rlimit``, ``screen_seconds``); one that the screen closes is
   re-decided on every requested solver under the ordinary limits, and only
   that decision counts. The candidate is accepted only if
   that claim is ``closed`` or ``closed-by-both``; nothing about the learner
   enters the verdict.
3. Otherwise the model of every failed condition becomes a new example of
   that condition's kind. A validated model is used as is; an algebraic model is
   approximated to a rational point; when the screen gives no model (e.g.
   ``unknown`` under the screening resource limit) an exact rational grid
   point of a box domain that violates the condition is used. All of these
   are learner hints only, never evidence.

Every iteration is recorded. The loop stops with standing ``open`` at the
iteration cap, when the learner finds no coefficients, or when no solver
returns a counterexample to learn from.
"""

from __future__ import annotations

from dataclasses import dataclass
from fractions import Fraction
from itertools import combinations_with_replacement
from typing import Mapping, Sequence

import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem
from engine.properties.continuous import StateDomain, exact_point, lie
from engine.properties.lyapunov import BOUNDARY, DECREASE, POSITIVITY, region_of_attraction_conditions
from engine.smt.query import Query, build_query
from engine.smt.solvers import SOLVERS, run_cvc5, run_z3
from engine.smt.standing import STANDING_CLOSED, STANDING_CLOSED_BY_BOTH, STANDING_OPEN, claim_standing
from engine.smt.transition import DecidedConditions

Point = tuple[sp.Rational, ...]


def monomial_template(state: Sequence[sp.Symbol], degrees: Sequence[int]) -> tuple[sp.Expr, ...]:
    """All monomials of the given total degrees (each ``>= 2``) in ``state``."""

    if any(d < 2 for d in degrees):
        raise ValueError("template degrees must be at least 2 so that V(x*) = 0")
    return tuple(
        sp.Mul(*combo) for d in sorted(set(degrees)) for combo in combinations_with_replacement(state, d)
    )


@dataclass(frozen=True)
class SynthesisIteration:
    index: int
    coefficients: tuple[sp.Rational, ...]
    standing: str
    conditions: tuple[tuple[str, str], ...]
    counterexamples: tuple[tuple[str, Point], ...]

    def to_dict(self) -> dict:
        return {
            "index": self.index,
            "coefficients": [str(a) for a in self.coefficients],
            "standing": self.standing,
            "conditions": dict(self.conditions),
            "counterexamples": [
                {"kind": kind, "point": [str(v) for v in point]} for kind, point in self.counterexamples
            ],
        }


@dataclass(frozen=True)
class SynthesisResult:
    standing: str
    function: sp.Expr | None
    level: sp.Rational
    iterations: tuple[SynthesisIteration, ...]
    reason: str

    def to_dict(self) -> dict:
        return {
            "standing": self.standing,
            "function": None if self.function is None else str(self.function),
            "level": str(self.level),
            "reason": self.reason,
            "iterations": [i.to_dict() for i in self.iterations],
        }


def _snap(value: Fraction, grid: int) -> sp.Rational:
    return sp.Rational(round(value * grid), grid)


def _snapped(learner: Query, model, coefficients, grid: int) -> tuple[sp.Rational, ...]:
    """The model on the coarsest grid ``Z / (grid * 2^j)`` that still fits every
    learner constraint exactly; the exact model if none does by ``2^10``."""

    exact = tuple(sp.Rational(model.get(a.name, Fraction(0))) for a in coefficients)
    step = grid
    while step <= grid << 10:
        values = tuple(_snap(Fraction(int(v.p), int(v.q)), step) for v in exact)
        mapping = dict(zip(coefficients, values, strict=True))
        if all(h.xreplace(mapping) is sp.true for h in learner.hypotheses):
            return values
        step *= 2
    return exact


def _learner_query(index, coefficients, V_of, Vdot_of, examples, level, delta, bound, norm2) -> Query:
    constraints: list[sp.Basic] = [sp.And(-bound <= a, a <= bound) for a in coefficients]
    for p in examples[POSITIVITY]:
        constraints.append(V_of(p) >= delta * norm2(p))
    for p in examples[DECREASE]:
        constraints.append(sp.Or(V_of(p) > level, Vdot_of(p) <= -delta * norm2(p)))
    for p in examples[BOUNDARY]:
        constraints.append(V_of(p) >= level + delta)
    for p in examples["target"]:
        constraints.append(V_of(p) <= level)
        constraints.append(Vdot_of(p) <= -delta * norm2(p))
    return build_query(
        f"synthesis:learner-{index}",
        hypotheses=constraints,
        claim=None,
        meaning="template coefficients that fit every example (learner, untrusted)",
        unsat_means="no coefficients in the bounds fit the examples",
    )


def _counterexample_point(query: Query, verdicts, state) -> Point | None:
    for verdict in verdicts:
        if verdict.model_validated:
            model = verdict.rational_model()
            return tuple(sp.Rational(model.get(x.name, Fraction(0))) for x in state)
    if not any(v.result == "sat" for v in verdicts):
        return None
    import z3  # an algebraic model: approximate it to a rational hint

    solver = z3.Solver()
    solver.from_string(query.text)
    if solver.check() != z3.sat:
        return None
    model = solver.model()
    values = []
    for x in state:
        value = model.eval(z3.Real(x.name), model_completion=True)
        if isinstance(value, z3.AlgebraicNumRef):
            value = value.approx(12)
        values.append(sp.Rational(Fraction(value.as_fraction()).limit_denominator(1 << 20)))
    return tuple(values)


def _screen(conditions, rlimit: int, seconds: float) -> DecidedConditions:
    """Z3 alone, with a small budget: only used to reject candidates quickly."""

    queries = (*conditions.queries, *conditions.witnesses)
    verdicts = tuple(run_z3(q, rlimit=rlimit, wall_cap_seconds=seconds) for q in queries)
    standing = claim_standing(
        [q.id for q in conditions.queries], verdicts, [w.id for w in conditions.witnesses]
    )
    return DecidedConditions(conditions.queries, verdicts, standing, conditions.witnesses)


def _grid_points(domain: StateDomain, state, per_axis: int) -> list[Point]:
    """A deterministic rational grid over a pure box domain (``[]`` with circles)."""

    if domain.circles or per_axis < 2:
        return []
    axes = {s: [lo + (hi - lo) * sp.Rational(k, per_axis - 1) for k in range(per_axis)] for s, lo, hi in domain.bounds}
    points: list[Point] = [()]
    for x in state:
        points = [p + (v,) for p in points for v in axes[x]]
    return points


def _grid_hint(kind, V, Vdot, point, domain, level, grid_points) -> Point | None:
    """An exact rational grid point violating condition ``kind`` (learner hint only)."""

    bounds = {s: (lo, hi) for s, lo, hi in domain.bounds}
    state = tuple(point)
    for p in grid_points:
        values = dict(zip(state, p, strict=True))
        if all(values[x] == point[x] for x in state):
            continue
        v = V.xreplace(values)
        if kind == POSITIVITY and v <= 0:
            return p
        if kind == DECREASE and v <= level and Vdot.xreplace(values) >= 0:
            return p
        if kind == BOUNDARY and v <= level and any(values[x] in bounds[x] for x in state):
            return p
    return None


def synthesize_region_lyapunov(
    system: FirstOrderSystem,
    monomials: Sequence[sp.Expr],
    equilibrium: Mapping[sp.Symbol, object],
    domain: StateDomain,
    *,
    level: object = 1,
    targets: Sequence[Point] = (),
    positivity_samples: Sequence[Point] = (),
    decrease_samples: Sequence[Point] = (),
    boundary_samples: Sequence[Point] = (),
    delta: object = sp.Rational(1, 100),
    bound: object = 10,
    grid: int = 64,
    max_iterations: int = 20,
    hint_grid: int = 25,
    screen_rlimit: int = 5_000_000,
    screen_seconds: float = 10.0,
    solvers: Sequence[str] = SOLVERS,
    rlimits: Mapping[str, int] | None = None,
    prefix: str = "synthesis",
) -> SynthesisResult:
    """Learn ``V`` on the template, accept only through the ordinary conditions."""

    point = exact_point(system, equilibrium)
    state = system.state
    level, delta, bound = sp.Rational(level), sp.Rational(delta), sp.Rational(bound)
    coefficients = tuple(sp.Symbol(f"a{k}!coef", real=True) for k in range(len(monomials)))
    shift = {x: x - point[x] for x in state}
    basis = [sp.expand(sp.sympify(m).xreplace(shift)) for m in monomials]
    basis_dot = [lie(b, system) for b in basis]

    def evaluate(terms, p: Point) -> sp.Expr:
        values = dict(zip(state, p, strict=True))
        return sp.Add(*(a * t.xreplace(values) for a, t in zip(coefficients, terms, strict=True)))

    def norm2(p: Point) -> sp.Rational:
        return sum((v - point[x]) ** 2 for x, v in zip(state, p, strict=True))

    examples = {
        POSITIVITY: list(positivity_samples),
        DECREASE: list(decrease_samples),
        BOUNDARY: list(boundary_samples),
        "target": list(targets),
    }
    grid_points = _grid_points(domain, state, hint_grid)
    records: list[SynthesisIteration] = []
    for index in range(max_iterations):
        learner = _learner_query(
            index, coefficients, lambda p: evaluate(basis, p), lambda p: evaluate(basis_dot, p),
            examples, level, delta, bound, norm2,
        )
        answer = run_cvc5(learner)
        if answer.result != "sat" or answer.model is None:
            return SynthesisResult(STANDING_OPEN, None, level, tuple(records), f"learner returned {answer.result}")
        values = _snapped(learner, answer.rational_model(), coefficients, grid)
        V = sp.expand(sum((v * b for v, b in zip(values, basis, strict=True)), sp.Integer(0)))
        conditions = region_of_attraction_conditions(system, V, point, domain, level, prefix=f"{prefix}:{index}")
        # Screen on Z3 with a small budget. A candidate the screen closes, or
        # one it neither closes nor refutes with a usable hint, is re-decided on
        # every requested solver under the ordinary limits; only that counts.
        Vdot = lie(V, system)

        def hints(decided: DecidedConditions) -> list[tuple[str, Point]]:
            found = []
            for kind in (POSITIVITY, BOUNDARY, DECREASE):
                query = next(q for q in conditions.queries if q.id == f"{prefix}:{index}:{kind}")
                hint = _counterexample_point(query, decided.verdicts_for(query.id), state)
                if hint is None and decided.condition(query.id) not in (STANDING_CLOSED, STANDING_CLOSED_BY_BOTH):
                    hint = _grid_hint(kind, V, Vdot, point, domain, level, grid_points)
                if hint is not None:
                    found.append((kind, hint))
            return found

        decided = _screen(conditions, screen_rlimit, screen_seconds)
        found = [] if decided.standing.standing in (STANDING_CLOSED, STANDING_CLOSED_BY_BOTH) else hints(decided)
        if not found:
            decided = conditions.decide(solvers=solvers, rlimits=rlimits)
        standing = decided.standing.standing
        by_query = tuple((c.query_id, c.standing) for c in decided.standing.conditions)
        if standing in (STANDING_CLOSED, STANDING_CLOSED_BY_BOTH):
            records.append(SynthesisIteration(index, values, standing, by_query, ()))
            return SynthesisResult(standing, V, level, tuple(records), "accepted by the ordinary conditions")
        if not found:
            found = hints(decided)
        records.append(SynthesisIteration(index, values, standing, by_query, tuple(found)))
        if not found:
            return SynthesisResult(STANDING_OPEN, None, level, tuple(records), "no counterexample to learn from")
        for kind, hint in found:
            examples[kind].append(hint)
    return SynthesisResult(STANDING_OPEN, None, level, tuple(records), "iteration cap reached")


__all__ = [
    "SynthesisIteration",
    "SynthesisResult",
    "monomial_template",
    "synthesize_region_lyapunov",
]
