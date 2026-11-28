"""Continuous-time SMT claims for the drone flagship (successor of
``scripts/drone_axis_smt.py``, whose sample-time claims are kept).

Every claim is posed on the exported problem's own initial and safe regions
(read exactly from the IR) and on the exact sampled loop recovered from the
continuous point-mass plant (:mod:`engine.sampled`). Claims:

- ``continuous-safety-dt-1-4`` / ``continuous-safety-vertical-dt-1-4``: an
  inferred invariant closes initiation, consecution and between-samples
  safety (:mod:`engine.properties.sampled`); the horizontal claim also
  carries the ``dt`` envelope.
- ``between-samples-dt-1-8-explicit-k``: the explicit set ``K`` (an inductive
  invariant at sample times) is refuted between samples.
- ``continuous-safety-disturbed`` (one per disturbed axis): the matched wind
  ``w`` quantified as a free bounded variable, held over each interval.
- ``geofence-3d-composition``: the product of the per-axis invariants, with
  the axis decoupling checked structurally (:mod:`engine.sampled.compose`).
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Any, Callable, Mapping

import sympy as sp

from engine.properties.sampled import between_samples_counterexamples, check_sampled_safety
from engine.sampled import SampledLoop, exact_rational, exact_zoh, sampled_loop
from engine.sampled.compose import check_decoupling
from engine.smt.bmc import bmc, bmc_between_samples
from engine.smt.envelope import Probe, bisect_values, decide_loop, slug
from engine.smt.infer import infer_invariant
from engine.smt.induction import check_invariant
from engine.smt.query import build_witness
from engine.smt.standing import claim_standing
from engine.smt.transition import DecidedConditions, Disturbance
from labs.legacy.verification import VerificationProblem
from labs.legacy.verification.smt_obligations import (
    ClaimRecords,
    claim_records,
    region_formula,
    with_smt_claims,
)
from systems import drone_point_mass as drone

R = sp.Rational
DT = R(1, 4)
MAX_STEPS = 8
LEMMA = (
    "Continuous-time safety lemma (engine/properties/sampled.py): Init => K; K and "
    "u = law(x) and w in W => K(phi(x, u, w, dt)); K and u = law(x) and w in W and "
    "0 <= tau <= dt => Safe(phi(x, u, w, tau)). Held input from the sample; disturbance "
    "constant within each interval; phi is the exact flow."
)


# Legacy evidence shape of the Phase 2 envelope (moved from engine/smt/envelope.py).


def probe(
    factory: Callable[[sp.Rational], SampledLoop], value: sp.Rational, *, prefix: str, **options: Any
) -> Probe:
    """:func:`decide_loop` on ``factory(value)``."""

    return decide_loop(factory(sp.Rational(value)), value, prefix=prefix, **options)


@dataclass(frozen=True)
class Envelope:
    parameter: str
    probes: tuple[Probe, ...]
    bisection: Mapping[str, Any] | None = None

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "parameter": self.parameter,
            "probes": [p.to_dict() for p in self.probes],
        }
        if self.bisection is not None:
            payload["bisection"] = dict(self.bisection)
        return payload


def bisect(
    factory: Callable[[sp.Rational], SampledLoop],
    *,
    parameter: str,
    safe_value: sp.Rational,
    unsafe_value: sp.Rational,
    steps: int,
    prefix: str,
    **options: Any,
) -> Envelope:
    """:func:`bisect_values` over ``factory`` (probe prefixes ``prefix:<value>``)."""

    probes, bisection = bisect_values(
        lambda v: probe(factory, v, prefix=f"{prefix}:{slug(v)}", **options),
        safe_value=safe_value, unsafe_value=unsafe_value, steps=steps,
    )
    return Envelope(parameter, probes, bisection)

def _params(dt: sp.Rational) -> drone.DroneParams:
    return drone.DroneParams(timestep=float(dt))


def axis_loop(
    axis: int, dt: sp.Rational = DT, disturbance: drone.DisturbanceSpec | None = None
) -> SampledLoop:
    """Exact sampled loop of drone axis 1, 2 (horizontal) or 3 (vertical)."""

    params = _params(dt)
    if axis == 3:
        plant = drone.vertical_axis_plant(params, disturbance)
    else:
        plant = drone.horizontal_axis_plant(params, disturbance, axis=axis)
    u = plant.controls[0]
    law = {u: drone.guard_band_control_law(params)[u]}
    bounds = ()
    if disturbance is not None:
        bound = exact_rational(disturbance.bound)
        bounds = (Disturbance(plant.disturbances[0], -bound, bound),)
    return sampled_loop(exact_zoh(plant, dt), law, bounds, name=f"drone-axis-{axis}")


def _problem(name: str) -> VerificationProblem:
    import labs.legacy.scripts.export_verification_problems as export

    return getattr(export, name)()


def _sets(problem_name: str) -> tuple[sp.Basic, sp.Basic]:
    problem = _problem(problem_name)
    return region_formula(problem, "initial"), region_formula(problem, "safe")


def _rename(formula: sp.Basic, axis: int) -> sp.Basic:
    """Axis-1 formula on axis 2 (``q1, v1 -> q2, v2``)."""

    s = drone.DRONE_STATE
    return formula.xreplace({s[0]: s[axis - 1], s[3]: s[3 + axis - 1]})


@lru_cache(maxsize=None)
def _inferred(axis: int, problem_name: str, prefix: str):
    initial, safe = _sets(problem_name)
    return infer_invariant(axis_loop(axis), initial=initial, safe=safe, prefix=prefix)


def _envelope_evidence() -> dict[str, Any]:
    initial, safe = _sets("drone_geofence_problem")
    factory = lambda dt: axis_loop(1, dt)  # noqa: E731
    found = bisect(
        factory, parameter="dt", safe_value=DT, unsafe_value=R(3, 4), steps=2,
        initial=initial, safe=safe, prefix="envelope", max_steps=MAX_STEPS,
    )
    eighth = probe(factory, R(1, 8), initial=initial, safe=safe, prefix="envelope:1-8", max_steps=MAX_STEPS)
    payload = found.to_dict()
    payload["probes"] = sorted([eighth.to_dict(), *payload["probes"]], key=lambda p: R(p["value"]))
    return payload


def _axis_claim(axis: int, problem_name: str, claim_id: str, statement: str, *, envelope: bool) -> ClaimRecords:
    result = _inferred(axis, problem_name, claim_id)
    if result.decided is None:
        raise RuntimeError(f"no invariant for {claim_id}: {result.reason}")
    evidence = {"timestep": str(DT), **result.evidence()}
    if envelope:
        evidence["envelope"] = _envelope_evidence()
    return claim_records(claim_id, statement=statement, reduction=LEMMA, decided=result.decided, evidence=evidence)


def explicit_k(q: sp.Symbol, v: sp.Symbol) -> sp.Basic:
    """The hand-written set that is sample-inductive at dt = 1/8 but unsafe between samples."""

    return sp.And(
        q + v / 4 <= R(33, 32), -R(1, 4) <= v, v <= R(1, 4), q <= 1,
        q + v / 8 <= R(129, 128), 4 * q + v > -R(113, 32), 16 * q + 2 * v >= -R(29, 2),
    )


def _explicit_k_claims() -> tuple[ClaimRecords, ...]:
    initial, safe = _sets("drone_geofence_problem")
    loop = axis_loop(1, R(1, 8))
    K = explicit_k(*loop.state)
    sample = check_invariant(
        loop.closed_map(), initial=initial, invariant=K, safe=safe, prefix="dt-1-8-explicit-k:samples"
    )
    prefix = "dt-1-8-explicit-k:continuous"
    continuous = check_sampled_safety(loop, initial=initial, invariant=K, safe=safe, prefix=prefix)
    points = between_samples_counterexamples(loop, continuous, invariant=K, safe=safe, prefix=prefix)
    k_evidence = {"timestep": "1/8", "invariant": {"source": sp.srepr(K), "display": str(K)}}
    return (
        claim_records(
            "sample-safety-dt-1-8-explicit-k",
            statement="At dt = 1/8 the explicit set K is an inductive invariant inside [-1, 1] at sample times.",
            reduction="Init => K, K => K o F, K => Safe on the exact sample map.",
            decided=sample,
            evidence=k_evidence,
        ),
        claim_records(
            "between-samples-dt-1-8-explicit-k",
            statement="At dt = 1/8 the same K also keeps the motion in [-1, 1] between samples.",
            reduction=LEMMA,
            decided=continuous,
            evidence={**k_evidence, "betweenSamplesCounterexamples": [p.to_dict(loop) for p in points]},
        ),
    )


def _disturbed_claim(axis: int, problem_name: str, claim_id: str) -> ClaimRecords:
    initial, safe = _sets(problem_name)
    loop = axis_loop(axis, DT, drone.DEFAULT_DISTURBANCE)
    inference = infer_invariant(loop, initial=initial, safe=safe, prefix=f"{claim_id}:invariant", max_iterations=40)
    evidence: dict[str, Any] = {"timestep": str(DT), "disturbanceBound": str(loop.disturbances[0].upper)}
    evidence["inferenceAttempt"] = inference.evidence()["inference"]
    statement = (
        f"Under the exported wind model (|w| <= {loop.disturbances[0].upper}, held over each "
        "interval, any value per interval) every trajectory from the robust start set stays "
        "in the geofence at all times."
    )
    if inference.decided is not None:
        evidence.update(inference.evidence())
        return claim_records(claim_id, statement=statement, reduction=LEMMA, decided=inference.decided, evidence=evidence)
    sampled = bmc(loop.closed_map(), initial=initial, safe=safe, max_steps=MAX_STEPS,
                  disturbances=loop.disturbances, prefix=f"{claim_id}:bmc")
    if sampled.trace is not None:
        evidence["trace"] = sampled.trace.to_dict()
        return claim_records(claim_id, statement=statement, reduction="BMC at sample times.", decided=sampled.decided, evidence=evidence)
    between = bmc_between_samples(loop, initial=initial, safe=safe, max_steps=MAX_STEPS, prefix=f"{claim_id}:between")
    if between.trace is not None:
        evidence["trace"] = between.trace.to_dict()
    reduction = "Bounded search over sample intervals, exit at any tau in [0, dt] (engine/smt/bmc_between.py)."
    return claim_records(claim_id, statement=statement, reduction=reduction, decided=between.decided, evidence=evidence)


def _composition_claim() -> ClaimRecords:
    params = _params(DT)
    zoh = exact_zoh(drone.point_mass_plant(params), DT)
    s, u = drone.DRONE_STATE, drone.DRONE_CONTROLS
    decoupling = check_decoupling(
        zoh, drone.guard_band_control_law(params),
        groups=[(s[0], s[3]), (s[1], s[4]), (s[2], s[5])], control_groups=[(u[0],), (u[1],), (u[2],)],
    )
    if not decoupling["decoupled"]:
        raise RuntimeError("the 3-D drone loop does not decouple by axis")
    horizontal = _inferred(1, "drone_geofence_problem", "continuous-safety-dt-1-4").invariant
    vertical = _inferred(3, "drone_vertical_geofence_problem", "continuous-safety-vertical-dt-1-4").invariant
    h_init, h_safe = _sets("drone_geofence_problem")
    v_init, v_safe = _sets("drone_vertical_geofence_problem")
    parts = [
        (1, h_init, horizontal, h_safe),
        (2, _rename(h_init, 2), _rename(horizontal, 2), _rename(h_safe, 2)),
        (3, v_init, vertical, v_safe),
    ]
    queries, verdicts, invariants = [], [], {}
    for axis, init, K, safe in parts:
        part = check_sampled_safety(axis_loop(axis), initial=init, invariant=K, safe=safe, prefix=f"compose-3d:axis-{axis}")
        queries += part.queries
        verdicts += [v for v in part.verdicts if not v.query_id.endswith(":witness")]
        invariants[f"axis{axis}"] = {"source": sp.srepr(K), "display": str(K)}
    witness = build_witness(
        "compose-3d:witness", hypotheses=[sp.And(*(p[1] for p in parts))],
        meaning="the 3-D initial box is non-empty (non-vacuity)",
    )
    from engine.smt.solvers import run_solvers

    verdicts += run_solvers(witness)
    standing = claim_standing([q.id for q in queries], verdicts, [witness.id])
    decided = DecidedConditions(tuple(queries), tuple(verdicts), standing, (witness,))
    return claim_records(
        "geofence-3d-composition",
        statement=(
            "At dt = 1/4 every trajectory of the 3-D guard-band drone from the product of the "
            "per-axis start sets stays in [-1, 1]^2 x [0, 2] at all times."
        ),
        reduction=(
            "Product lemma (engine/sampled/compose.py): the exact 3-D flow and the guard-band law "
            "decouple by axis (checked structurally), so K1 x K2 x K3 is an invariant and is safe "
            "between samples when each K_i is; the per-axis conditions are the queries. " + LEMMA
        ),
        decided=decided,
        evidence={"timestep": str(DT), "decoupling": decoupling, "invariants": invariants},
    )


@lru_cache(maxsize=None)
def drone_sampled_claims(problem_name: str) -> tuple[ClaimRecords, ...]:
    """Phase 2 claims attached to the exported problem ``problem_name``."""

    if problem_name == "drone_geofence_problem":
        statement = (
            "At dt = 1/4 every trajectory from the inner start set stays in [-1, 1] at all "
            "times, samples and between samples."
        )
        main = _axis_claim(1, problem_name, "continuous-safety-dt-1-4", statement, envelope=True)
        return (main, *_explicit_k_claims(), _composition_claim())
    if problem_name == "drone_vertical_geofence_problem":
        statement = "At dt = 1/4 every altitude trajectory from the inner start set stays in [0, 2] at all times."
        return (_axis_claim(3, problem_name, "continuous-safety-vertical-dt-1-4", statement, envelope=False),)
    if problem_name == "drone_disturbed_geofence_problem":
        return (_disturbed_claim(1, problem_name, "continuous-safety-disturbed"),)
    if problem_name == "drone_vertical_disturbed_geofence_problem":
        return (_disturbed_claim(3, problem_name, "continuous-safety-disturbed"),)
    raise ValueError(f"no sampled claims for {problem_name}")


def problem_with_sampled_claims(problem_name: str) -> VerificationProblem:
    """The exported problem plus its Phase 2 claims (and, for the horizontal
    flagship, the Phase 1 sample-time claims of ``scripts/drone_axis_smt.py``)."""

    if problem_name == "drone_geofence_problem":
        from labs.legacy.scripts.drone_axis_smt import drone_geofence_problem_with_smt

        problem = drone_geofence_problem_with_smt()
    else:
        problem = _problem(problem_name)
    return with_smt_claims(problem, drone_sampled_claims(problem_name))


__all__ = ["axis_loop", "drone_sampled_claims", "explicit_k", "problem_with_sampled_claims"]
