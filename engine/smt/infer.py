"""Invariant inference with between-samples safety: an example-guided template loop.

**Template.** ``K(c) = AND_i n_i . x <= c_i`` with fixed normals ``n_i`` (the
axis directions, any caller-supplied directions and the half-plane normals
of Spacer's untrusted proposal, each with both signs) and offsets on a dyadic
grid, ``c_i = k_i / grid`` with integer ``k_i``.

**Learner** (linear, over the template parameters only). Three kinds of
examples: states that must be inside (``x``), states that must be outside
(``x``) and implications "if ``x`` is inside then ``x'`` is inside". Each
example is a concrete point, so ``n_i . x <= k_i / grid`` is the integer
bound ``k_i >= ceil(grid * n_i . x)`` and the learner is one ``QF_LIA``
optimisation: minimise ``sum k_i``. The least solution is the grid template
hull of the points forced inside; since the intersection of two inductive
sets is inductive, every grid-template invariant contains it, so an
infeasible learner means no invariant exists *in this template and grid*
(it says nothing about other shapes).

**Verifier** (quantifier-free; Z3 during the loop). The three conditions of
:mod:`engine.properties.sampled` on the fixed candidate, in the order
initiation, between-samples, consecution. The first failure's *validated*
model is replayed exactly and becomes an example: an initial state outside
``K`` must be inside; a state of ``K`` whose flow exits between samples must
be outside; a state of ``K`` whose exact successor leaves ``K`` gives an
implication. ``unknown`` or an unvalidated model stops the loop (``open``).

**Acceptance.** A candidate that passes the loop is accepted only through
:func:`engine.properties.sampled.check_sampled_safety` on both solvers; its
standing is the claim's. Hitting the iteration cap or an infeasible learner
leaves the claim ``open``; no condition is ever weakened. Every iteration
(candidate, failed condition, example) is recorded for replay.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from math import ceil
from typing import Any, Mapping, Sequence

import sympy as sp

from engine.properties.sampled import (
    BETWEEN_SAMPLES,
    CONDITION_ORDER,
    CONSECUTION,
    INITIATION,
    check_sampled_safety,
    condition_queries,
    replay_between_samples,
)
from engine.sampled.loop import SampledLoop
from engine.smt.chc import propose_invariant
from engine.smt.lowering import lower_formula, smt_symbol
from engine.smt.solvers import SOLVERS, run_z3
from engine.smt.transition import DecidedConditions, holds_exactly, to_rational

Point = tuple[sp.Rational, ...]


def _normalise(vector: Sequence[sp.Rational]) -> tuple[sp.Rational, ...]:
    vector = tuple(vector)
    scale = max(abs(sp.Rational(c)) for c in vector)
    if scale == 0:
        raise ValueError("a template normal must be non-zero")
    return tuple(sp.Rational(c) / scale for c in vector)


@dataclass(frozen=True)
class Template:
    state: tuple[sp.Symbol, ...]
    normals: tuple[tuple[sp.Rational, ...], ...]
    grid: int = 64

    def __post_init__(self) -> None:
        if self.grid < 1 or not self.normals:
            raise ValueError("a template needs normals and a positive grid")
        if any(len(n) != len(self.state) for n in self.normals):
            raise ValueError("normals must match the state dimension")

    def value(self, normal: Sequence[sp.Rational], point: Point) -> sp.Rational:
        return sum((c * x for c, x in zip(normal, point, strict=True)), sp.Integer(0))

    def required(self, point: Point) -> tuple[int, ...]:
        """Least ``k_i`` with ``n_i . point <= k_i / grid`` for every face."""

        return tuple(int(ceil(self.value(n, point) * self.grid)) for n in self.normals)

    def formula(self, offsets: Sequence[int]) -> sp.Basic:
        x = sp.Matrix(self.state)
        return sp.And(
            *(
                (sp.Matrix([list(n)]) * x)[0] <= sp.Rational(k, self.grid)
                for n, k in zip(self.normals, offsets, strict=True)
            )
        )


def template_normals(
    state: Sequence[sp.Symbol], seed: sp.Basic | None, extra: Sequence[Sequence[sp.Rational]] = ()
) -> tuple[tuple[sp.Rational, ...], ...]:
    """Axis normals, ``extra`` and the seed's linear half-planes, both signs."""

    vectors: list[tuple[sp.Rational, ...]] = []
    for i in range(len(state)):
        vectors.append(tuple(sp.Integer(1 if j == i else 0) for j in range(len(state))))
    vectors += [tuple(sp.Rational(c) for c in v) for v in extra]
    if seed is not None:
        for atom in sp.sympify(seed).atoms(sp.Rel):
            expression = sp.expand(atom.lhs - atom.rhs)
            try:
                poly = sp.Poly(expression, *state)
            except sp.PolynomialError:
                continue
            if poly.total_degree() == 1:
                vectors.append(tuple(sp.Rational(poly.coeff_monomial(s)) for s in state))
    normals = {_normalise([sign * c for c in v]) for v in vectors for sign in (1, -1)}
    return tuple(sorted(normals, key=lambda n: tuple(float(c) for c in n) + tuple(map(str, n))))


@dataclass(frozen=True)
class Iteration:
    index: int
    source: str
    candidate: str
    offsets: tuple[str, ...] | None
    failed: str | None
    example: Mapping[str, Any] | None

    def to_dict(self) -> dict[str, Any]:
        return {
            "index": self.index,
            "source": self.source,
            "candidate": self.candidate,
            "offsets": None if self.offsets is None else list(self.offsets),
            "failedCondition": self.failed,
            "example": None if self.example is None else dict(self.example),
        }


@dataclass(frozen=True)
class InferenceResult:
    template: Template
    iterations: tuple[Iteration, ...]
    invariant: sp.Basic | None
    decided: DecidedConditions | None
    reason: str
    spacer: str = ""
    cap: int = 0

    @property
    def standing(self) -> str:
        return "open" if self.decided is None else self.decided.standing.standing

    def evidence(self) -> dict[str, Any]:
        return {
            "inference": {
                "method": "example-guided template loop (learner QF_LIA, verifier QF_LRA/QF_NRA on z3)",
                "spacerSeed": self.spacer,
                "grid": self.template.grid,
                "normals": [[str(c) for c in n] for n in self.template.normals],
                "iterationCap": self.cap,
                "iterations": [it.to_dict() for it in self.iterations],
                "outcome": self.reason,
            },
            "invariant": None
            if self.invariant is None
            else {"source": sp.srepr(self.invariant), "display": str(self.invariant)},
        }


@dataclass
class _Examples:
    inside: list[Point] = field(default_factory=list)
    outside: list[Point] = field(default_factory=list)
    implications: list[tuple[Point, Point]] = field(default_factory=list)


def _learn(template: Template, examples: _Examples) -> tuple[int, ...] | None:
    import z3

    ctx = z3.Context()
    k = [z3.Int(f"k{i}", ctx) for i in range(len(template.normals))]

    def inside(point: Point):
        return z3.And(*(ki >= z3.IntVal(r, ctx) for ki, r in zip(k, template.required(point))))

    opt = z3.Optimize(ctx=ctx)
    for point in examples.inside:
        opt.add(inside(point))
    for point in examples.outside:
        opt.add(z3.Not(inside(point)))
    for before, after in examples.implications:
        opt.add(z3.Implies(inside(before), inside(after)))
    opt.minimize(z3.Sum(*k))
    if opt.check() != z3.sat:
        return None
    model = opt.model()
    return tuple(model.eval(ki, model_completion=True).as_long() for ki in k)


def _support_points(template: Template, initial: sp.Basic) -> list[Point]:
    """Points of ``initial`` maximising each normal (states that must be inside)."""

    import z3

    lowered = lower_formula(initial)
    names = [smt_symbol(s.name) for s in template.state]
    declarations = "".join(f"(declare-fun {n} () Real)" for n in names)
    points: list[Point] = []
    for normal in template.normals:
        ctx = z3.Context()
        opt = z3.Optimize(ctx=ctx)
        opt.add(z3.parse_smt2_string(f"{declarations}(assert {lowered.text})", ctx=ctx))
        xs = [z3.Real(s.name, ctx) for s in template.state]
        opt.maximize(z3.Sum(*(z3.RealVal(str(c), ctx) * x for c, x in zip(normal, xs))))
        if opt.check() != z3.sat:
            raise ValueError("the initial set is empty or not linear")
        model = opt.model()
        values = [model.eval(x, model_completion=True) for x in xs]
        if all(z3.is_rational_value(v) for v in values):
            point = tuple(sp.Rational(str(v.as_fraction())) for v in values)
            if holds_exactly(initial, dict(zip(template.state, point))):
                points.append(point)
    return points


def _point(model: Mapping[str, str], state: Sequence[sp.Symbol]) -> Point:
    return tuple(to_rational(model[s.name]) for s in state)


def infer_invariant(
    loop: SampledLoop,
    *,
    initial: sp.Basic,
    safe: sp.Basic,
    prefix: str,
    extra_normals: Sequence[Sequence[sp.Rational]] = (),
    grid: int = 64,
    max_iterations: int = 60,
    use_spacer: bool = True,
    seed: sp.Basic | None = None,
    solvers: Sequence[str] = SOLVERS,
) -> InferenceResult:
    """Run the loop; see the module docstring for the guarantees.

    ``seed`` is an untrusted first candidate (used instead of Spacer's); its
    linear half-planes join the template either way.
    """

    spacer = "not used" if seed is None else "caller-supplied seed"
    if use_spacer and seed is None:
        proposal = propose_invariant(
            loop.closed_map(), initial=initial, safe=safe, disturbances=loop.disturbances
        )
        spacer = f"z3 spacer {proposal.z3_version}: {proposal.result}"
        seed = proposal.invariant
    template = Template(loop.state, template_normals(loop.state, seed, extra_normals), grid)
    examples = _Examples(inside=_support_points(template, initial))
    iterations: list[Iteration] = []
    candidate, offsets = seed, None
    source = "spacer-seed" if use_spacer and spacer.startswith("z3") else "seed"
    if candidate is None:
        offsets, source = _learn(template, examples), "learner"
        candidate = None if offsets is None else template.formula(offsets)
    reason = f"iteration cap {max_iterations} reached without an invariant"
    accepted = None
    for index in range(max_iterations):
        if candidate is None:
            reason = "learner infeasible: no invariant exists in this template and grid"
            break
        built = condition_queries(
            loop, initial=initial, invariant=candidate, safe=safe, prefix=f"{prefix}:iter-{index}"
        )
        failed, example = None, None
        for name in CONDITION_ORDER:
            verdict = run_z3(built[name][0])
            if verdict.result == "unsat" and all(run_z3(q).result == "unsat" for q in built[name][1:]):
                continue
            failed = name
            if verdict.result != "sat" or not verdict.model_validated:
                reason = f"verifier could not decide {name} at iteration {index}: {verdict.reason}"
                example = None
                break
            model = dict(verdict.model)
            x = _point(model, loop.state)
            if name == INITIATION:
                examples.inside.append(x)
                example = {"kind": "inside", "state": [str(v) for v in x]}
            elif name == BETWEEN_SAMPLES:
                point = replay_between_samples(loop, verdict, invariant=candidate, safe=safe)
                examples.outside.append(x)
                example = {"kind": "outside", **point.to_dict(loop)}
            else:
                w = {d.symbol: to_rational(model[d.symbol.name]) for d in loop.disturbances}
                after = loop.exact_step(dict(zip(loop.state, x)), w)
                x_next = tuple(after[s] for s in loop.state)
                if holds_exactly(candidate, after):
                    raise AssertionError("consecution model does not leave K under the exact map")
                examples.implications.append((x, x_next))
                example = {
                    "kind": "implication",
                    "state": [str(v) for v in x],
                    "successor": [str(v) for v in x_next],
                    "disturbance": {s.name: str(v) for s, v in w.items()},
                }
            break
        iterations.append(
            Iteration(
                index,
                source,
                str(candidate),
                None if offsets is None else tuple(str(sp.Rational(k, grid)) for k in offsets),
                failed,
                example,
            )
        )
        if failed is None:
            accepted = candidate
            reason = f"candidate passed the z3 loop at iteration {index}; re-checked on {', '.join(solvers)}"
            break
        if example is None:
            break
        offsets, source = _learn(template, examples), "learner"
        candidate = None if offsets is None else template.formula(offsets)
    decided = None
    if accepted is not None:
        decided = check_sampled_safety(
            loop, initial=initial, invariant=accepted, safe=safe, prefix=prefix, solvers=solvers
        )
    return InferenceResult(template, tuple(iterations), accepted, decided, reason, spacer, max_iterations)


__all__ = ["InferenceResult", "Iteration", "Template", "infer_invariant", "template_normals"]
