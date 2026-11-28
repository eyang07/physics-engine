"""One front door: state a claim about a system, call :func:`verify`, read the standing.

A claim is a small frozen value naming a system, its sets and (optionally) a
candidate; it knows nothing about any particular system. :func:`verify`
reduces it by its textbook lemma (stated once in the module that builds the
conditions) to quantifier-free queries, runs them on Z3 and cvc5, and
returns a :class:`Result`: the statement, the reduction and its side
conditions, the standing and vacuity computed from the verdicts, every query
and verdict, any replayed counterexample, and the evidence (invariant found,
inference iterations, bisection or envelope probes).

Claims and the modules that pose their conditions:

- discrete maps: :class:`BoundedSafety` (:mod:`engine.smt.bmc`),
  :class:`Invariance` (:mod:`engine.smt.induction`; a missing invariant is
  proposed by Spacer, untrusted, and re-checked);
- sampled loops: :class:`SampledSafety` (between samples included,
  :mod:`engine.properties.sampled`; a missing invariant is inferred, else a
  counterexample trace is searched for), :class:`Envelope` (one rational
  parameter probed and bisected), :class:`Composition` (product of decoupled
  groups, :mod:`engine.sampled.compose`);
- polynomial vector fields: :class:`RegionOfAttraction` (strict or LaSalle
  form; level given or bisected), :class:`GlobalStability`, :class:`Barrier`
  (strict or exponential form; level given or bisected), :class:`Conserved`.

Only an ``unsat`` closes a condition and only a validated, replayed model
refutes one; ``unknown`` leaves it open (:mod:`engine.smt.standing`).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable, Mapping, Sequence

import sympy as sp

from engine.dynamics.discrete import DiscreteSystem
from engine.dynamics.first_order import FirstOrderSystem
from engine.properties import barrier, conserved, lyapunov
from engine.properties.continuous import StateDomain
from engine.properties.sampled import (
    BETWEEN_SAMPLES,
    LEMMA as SAMPLED_LEMMA,
    SIDE_CONDITIONS as SAMPLED_SIDE,
    between_samples_counterexamples,
    check_sampled_safety,
)
from engine.sampled.compose import check_decoupling
from engine.sampled.exact_zoh import ExactZoh
from engine.sampled.loop import SampledLoop
from engine.smt.bmc import bmc
from engine.smt.chc import propose_and_check
from engine.smt.envelope import BISECTION_CAVEAT, SAFE, UNSAFE, Probe, bisect_values, decide_loop, slug
from engine.smt.infer import infer_invariant
from engine.smt.induction import LEMMA as INDUCTION_LEMMA, check_invariant
from engine.smt.query import build_witness
from engine.smt.solvers import SOLVERS, run_solvers
from engine.smt.standing import STANDING_OPEN, STANDING_REFUTED, claim_standing, compound_standing
from engine.smt.transition import DecidedConditions, Disturbance
from engine.stability.roa import LARGEST, bisect_level

Formula = sp.Basic


@dataclass(frozen=True)
class LevelSearch:
    """Bisect a level in ``[lower, upper]``; ``seek`` the largest or smallest certified."""

    lower: sp.Rational
    upper: sp.Rational
    iterations: int
    seek: str = LARGEST


@dataclass(frozen=True)
class BoundedSafety:
    id: str
    system: DiscreteSystem
    initial: Formula
    safe: Formula
    steps: int
    disturbances: tuple[Disturbance, ...] = ()


@dataclass(frozen=True)
class Invariance:
    id: str
    system: DiscreteSystem
    initial: Formula
    safe: Formula
    invariant: Formula | None = None
    disturbances: tuple[Disturbance, ...] = ()


@dataclass(frozen=True)
class SampledSafety:
    id: str
    loop: SampledLoop
    initial: Formula
    safe: Formula
    invariant: Formula | None = None
    max_steps: int = 8
    inference: Mapping[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class Envelope:
    """A survey: continuous-time safety of ``loop_at(p)`` decided separately at each probed value.

    The result is ``surveyed`` (every probe decided) or ``open``, never a claim standing.
    """

    id: str
    parameter: str
    loop_at: Callable[[sp.Rational], SampledLoop]
    initial: Formula
    safe: Formula
    values: tuple[sp.Rational, ...] = ()
    bracket: tuple[sp.Rational, sp.Rational, int] | None = None  # (safe, unsafe, steps)
    max_steps: int = 8


@dataclass(frozen=True)
class Composition:
    """``K_1 x ... x K_m`` for a loop that decouples into the groups of ``parts``."""

    id: str
    zoh: ExactZoh
    law: Mapping[sp.Symbol, sp.Expr]
    groups: tuple[tuple[sp.Symbol, ...], ...]
    control_groups: tuple[tuple[sp.Symbol, ...], ...]
    parts: tuple[SampledSafety, ...]


@dataclass(frozen=True)
class RegionOfAttraction:
    id: str
    system: FirstOrderSystem
    function: sp.Expr
    equilibrium: Mapping[sp.Symbol, object]
    domain: StateDomain
    level: sp.Rational | LevelSearch
    lasalle_order: int | None = None  # None: strict form


@dataclass(frozen=True)
class GlobalStability:
    id: str
    system: FirstOrderSystem
    function: sp.Expr
    equilibrium: Mapping[sp.Symbol, object]


@dataclass(frozen=True)
class Barrier:
    """``{B - level <= 0}`` is forward invariant; ``rate`` and ``margin`` select the exponential form."""

    id: str
    system: FirstOrderSystem
    function: sp.Expr
    level: sp.Rational | LevelSearch = sp.Integer(0)
    domain: StateDomain | None = None
    rate: sp.Rational | None = None
    margin: sp.Rational | None = None


@dataclass(frozen=True)
class Conserved:
    id: str
    system: FirstOrderSystem
    quantity: sp.Expr
    circles: tuple[tuple[sp.Symbol, sp.Symbol], ...] = ()


@dataclass(frozen=True)
class Result:
    """What :func:`verify` established; see the module docstring."""

    id: str
    kind: str
    statement: str
    reduction: str
    side_conditions: tuple[str, ...]
    decided: DecidedConditions | None
    counterexample: Mapping[str, Any] | None = None
    evidence: Mapping[str, Any] = field(default_factory=dict)
    parts: tuple["Result", ...] = ()
    invariant: Formula | None = None

    @property
    def standing(self) -> str:
        if self.decided is not None:
            return self.decided.standing.standing
        return compound_standing([(p.standing, p.vacuity) for p in self.parts])[0]

    @property
    def vacuity(self) -> str:
        if self.decided is not None:
            return self.decided.standing.vacuity
        return compound_standing([(p.standing, p.vacuity) for p in self.parts])[1]


def _model_counterexample(decided: DecidedConditions | None) -> dict[str, Any] | None:
    """The first validated model of a refuted condition (exactly re-checked by the solvers' runner)."""

    if decided is None or decided.standing.standing != STANDING_REFUTED:
        return None
    for condition in decided.standing.conditions:
        if condition.standing == STANDING_REFUTED:
            verdict = next(v for v in decided.verdicts_for(condition.query_id) if v.model_validated)
            return {"kind": "model", "query": condition.query_id, "solver": verdict.solver, "model": dict(verdict.model)}
    return None


def _result(claim, kind, statement, reduction, side, decided, **extra) -> Result:
    extra.setdefault("counterexample", _model_counterexample(decided))
    return Result(claim.id, kind, statement, reduction, tuple(side), decided, **extra)


def _invariant_evidence(formula: Formula) -> dict[str, str]:
    return {"source": sp.srepr(formula), "display": str(formula)}


def _from_probe(claim_id: str, statement: str, probe: Probe) -> Result:
    """A sampled-safety result from an invariant-or-trace probe."""

    evidence: dict[str, Any] = {"outcome": probe.outcome, "detail": probe.detail}
    if probe.inference is not None:
        evidence.update(probe.inference.evidence())
    # An open probe's bounded search closes only a bounded claim, never this one.
    decided = {SAFE: probe.inference.decided, UNSAFE: probe.decided}.get(probe.outcome)
    counterexample = None
    if probe.trace is not None:
        counterexample = {"kind": probe.trace_kind + "-trace", **probe.trace}
    invariant = probe.inference.invariant if probe.outcome == SAFE else None
    return Result(
        claim_id, "sampled-safety", statement, SAMPLED_LEMMA if probe.outcome == SAFE else
        "bounded search for a trace that leaves the safe set at a sample or between samples "
        "(a refutation; an exit is an exit whatever happens later)",
        SAMPLED_SIDE, decided, counterexample, evidence, invariant=invariant,
    )


def _sampled_statement(loop: SampledLoop, initial, safe) -> str:
    return (
        f"every trajectory of the sampled loop (dt = {loop.dt}) from {{{initial}}} stays in "
        f"{{{safe}}} at every time t >= 0, samples and between samples"
    )


def _sampled(claim: SampledSafety, solvers, rlimits) -> Result:
    statement = _sampled_statement(claim.loop, claim.initial, claim.safe)
    if claim.invariant is None:
        probe = decide_loop(
            claim.loop, claim.loop.dt, initial=claim.initial, safe=claim.safe, prefix=claim.id,
            invariant_prefix=claim.id, max_steps=claim.max_steps, infer_options=claim.inference,
            solvers=solvers, rlimits=rlimits,
        )
        return _from_probe(claim.id, statement, probe)
    decided = check_sampled_safety(
        claim.loop, initial=claim.initial, invariant=claim.invariant, safe=claim.safe,
        prefix=claim.id, solvers=solvers, rlimits=rlimits,
    )
    counterexample = _model_counterexample(decided)
    points = between_samples_counterexamples(
        claim.loop, decided, invariant=claim.invariant, safe=claim.safe, prefix=claim.id
    )
    if points:
        counterexample = {"kind": "between-samples-point", "points": [p.to_dict(claim.loop) for p in points]}
    return _result(
        claim, "sampled-safety", statement, SAMPLED_LEMMA, SAMPLED_SIDE, decided,
        counterexample=counterexample, evidence={"invariant": _invariant_evidence(claim.invariant), "given": True},
        invariant=claim.invariant,
    )


def _envelope(claim: Envelope, solvers, rlimits) -> Result:
    def run(value):
        return decide_loop(claim.loop_at(value), value, initial=claim.initial, safe=claim.safe,
                           prefix=f"{claim.id}:{slug(value)}", max_steps=claim.max_steps,
                           solvers=solvers, rlimits=rlimits)

    probes: dict[sp.Rational, Probe] = {}
    bisection = None
    if claim.bracket is not None:
        good, bad, steps = claim.bracket
        found, bisection = bisect_values(run, safe_value=good, unsafe_value=bad, steps=steps)
        probes.update({p.value: p for p in found})
    for value in claim.values:
        value = sp.Rational(value)
        if value not in probes:
            probes[value] = run(value)
    parts = tuple(
        _from_probe(f"{claim.id}:{slug(v)}", _sampled_statement(claim.loop_at(v), claim.initial, claim.safe), probes[v])
        for v in sorted(probes)
    )
    outcomes = {str(v): probes[v].outcome for v in sorted(probes)}
    probed = [{"value": str(v), "claim": part.id, "outcome": probes[v].outcome}
              for v, part in zip(sorted(probes), parts)]
    return Result(
        claim.id, "envelope",
        f"a survey over {claim.parameter}: each probed value is decided separately, either safe "
        f"(continuous-time safety closed by an invariant) or unsafe (refuted by a replayed trace); "
        f"nothing is claimed between probed values",
        "each probe is its own sampled-safety claim (invariant or replayed trace); " + BISECTION_CAVEAT,
        SAMPLED_SIDE, None, evidence={"parameter": claim.parameter, "outcomes": outcomes, "probes": probed, "bisection": bisection},
        parts=parts,
    )


def _composition(claim: Composition, solvers, rlimits) -> Result:
    decoupling = check_decoupling(claim.zoh, claim.law, claim.groups, claim.control_groups)
    statement = "every trajectory from the product of the initial sets stays in the product of the safe sets at all times"
    reduction = ("product lemma (engine/sampled/compose.py): the loop decouples by group (checked "
                 "structurally), so K_1 x ... x K_m closes the sampled-safety lemma when each K_i does")
    evidence: dict[str, Any] = {"decoupling": decoupling, "invariants": {}}
    if not decoupling["decoupled"]:
        return Result(claim.id, "composition", statement, reduction, SAMPLED_SIDE, None, evidence=evidence)
    queries, verdicts = [], []
    for part in claim.parts:
        prefix = f"{claim.id}:{part.id}"
        if part.invariant is None:
            inference = infer_invariant(part.loop, initial=part.initial, safe=part.safe, prefix=prefix,
                                        solvers=solvers, **dict(part.inference))
            invariant, decided = inference.invariant, inference.decided
        else:
            invariant = part.invariant
            decided = check_sampled_safety(part.loop, initial=part.initial, invariant=invariant, safe=part.safe,
                                           prefix=prefix, solvers=solvers, rlimits=rlimits)
        if decided is None:
            evidence["failed"] = part.id
            return Result(claim.id, "composition", statement, reduction, SAMPLED_SIDE, None, evidence=evidence)
        queries += decided.queries
        verdicts += [v for v in decided.verdicts if v.query_id not in {w.id for w in decided.witnesses}]
        evidence["invariants"][part.id] = _invariant_evidence(invariant)
    witness = build_witness(f"{claim.id}:witness", hypotheses=[sp.And(*(p.initial for p in claim.parts))],
                            meaning="the product initial set is non-empty (non-vacuity)")
    verdicts += run_solvers(witness, solvers=solvers, rlimits=rlimits)
    standing = claim_standing([q.id for q in queries], verdicts, [witness.id])
    decided = DecidedConditions(tuple(queries), tuple(verdicts), standing, (witness,))
    return _result(claim, "composition", statement, reduction, SAMPLED_SIDE, decided, evidence=evidence)


def _levels(claim, conditions_at, solvers, rlimits) -> Result:
    """A continuous claim at a given level, or the best certified level of a search."""

    if not isinstance(claim.level, LevelSearch):
        conditions = conditions_at(sp.Rational(claim.level))
        return _result(claim, conditions.kind, conditions.statement, conditions.reduction,
                       conditions.side_conditions, conditions.decide(solvers=solvers, rlimits=rlimits),
                       evidence={"level": str(claim.level)})
    s = claim.level
    search = bisect_level(conditions_at, s.lower, s.upper, iterations=s.iterations, seek=s.seek,
                          solvers=solvers, rlimits=rlimits)
    probe = next((p for p in search.probes if p.level == search.certified), search.probes[-1])
    conditions = conditions_at(probe.level)
    return _result(claim, conditions.kind, conditions.statement, conditions.reduction,
                   conditions.side_conditions, probe.decided,
                   evidence={"level": str(probe.level), "search": search.to_dict()})


def verify(claim: Any, *, solvers: Sequence[str] = SOLVERS, rlimits: Mapping[str, int] | None = None) -> Result:
    """Decide ``claim`` on ``solvers``; see the module docstring for the claim types."""

    if isinstance(claim, BoundedSafety):
        found = bmc(claim.system, initial=claim.initial, safe=claim.safe, max_steps=claim.steps,
                    disturbances=claim.disturbances, prefix=claim.id, solvers=solvers, rlimits=rlimits)
        return _result(
            claim, "bounded-safety",
            f"no trajectory of the map from {{{claim.initial}}} leaves {{{claim.safe}}} within {claim.steps} steps",
            "bounded model checking: one query per depth k (initial, k exact steps, safe before k, unsafe at k)",
            ("a bounded claim: nothing is said about later steps",), found.decided,
            counterexample=None if found.trace is None else {"kind": "sample-time-trace", **found.trace.to_dict()},
        )
    if isinstance(claim, Invariance):
        statement = f"every sampled state reachable from {{{claim.initial}}} lies in {{{claim.safe}}}"
        side = ("sample times only: nothing is said between samples",)
        options = dict(initial=claim.initial, safe=claim.safe, disturbances=claim.disturbances,
                       prefix=claim.id, solvers=solvers, rlimits=rlimits)
        if claim.invariant is not None:
            invariant, evidence = claim.invariant, {"given": True}
            decided = check_invariant(claim.system, invariant=invariant, **options)
        else:
            checked = propose_and_check(claim.system, **options)
            invariant, decided = checked.proposal.invariant, checked.checked
            evidence = {"given": False, "proposer": f"z3 spacer {checked.proposal.z3_version}: "
                        f"{checked.proposal.result} (untrusted; re-checked by the queries)"}
        if invariant is not None:
            evidence["invariant"] = _invariant_evidence(invariant)
        return _result(claim, "invariance", statement, INDUCTION_LEMMA, side, decided,
                       evidence=evidence, invariant=invariant)
    if isinstance(claim, SampledSafety):
        return _sampled(claim, solvers, rlimits)
    if isinstance(claim, Envelope):
        return _envelope(claim, solvers, rlimits)
    if isinstance(claim, Composition):
        return _composition(claim, solvers, rlimits)
    if isinstance(claim, RegionOfAttraction):
        def at(level):
            if claim.lasalle_order is None:
                return lyapunov.region_of_attraction_conditions(
                    claim.system, claim.function, claim.equilibrium, claim.domain, level, prefix=claim.id)
            return lyapunov.lasalle_conditions(claim.system, claim.function, claim.equilibrium, claim.domain,
                                               level, order=claim.lasalle_order, prefix=claim.id)
        return _levels(claim, at, solvers, rlimits)
    if isinstance(claim, Barrier):
        def at(level):
            B = claim.function - level
            if claim.rate is None:
                return barrier.strict_barrier_conditions(claim.system, B, domain=claim.domain, prefix=claim.id)
            return barrier.exponential_barrier_conditions(claim.system, B, rate=claim.rate, margin=claim.margin,
                                                          domain=claim.domain, prefix=claim.id)
        return _levels(claim, at, solvers, rlimits)
    if isinstance(claim, GlobalStability):
        conditions = lyapunov.global_stability_conditions(claim.system, claim.function, claim.equilibrium, prefix=claim.id)
    elif isinstance(claim, Conserved):
        conditions = conserved.conserved_conditions(claim.system, claim.quantity, circles=claim.circles, prefix=claim.id)
    else:
        raise TypeError(f"not a claim: {type(claim).__name__}")
    return _result(claim, conditions.kind, conditions.statement, conditions.reduction, conditions.side_conditions,
                   conditions.decide(solvers=solvers, rlimits=rlimits))


__all__ = [
    "Barrier",
    "BoundedSafety",
    "Composition",
    "Conserved",
    "Envelope",
    "GlobalStability",
    "Invariance",
    "LevelSearch",
    "RegionOfAttraction",
    "Result",
    "SampledSafety",
    "verify",
]
