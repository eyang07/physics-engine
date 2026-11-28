"""Worked continuous-time systems: measured ground truth and exported claims."""

from __future__ import annotations

import sympy as sp

from engine.smt.standing import STANDING_CLOSED_BY_BOTH, STANDING_OPEN, STANDING_REFUTED
from engine.verification.smt_records import validate_smt_records
from scripts import continuous_smt as worked

_R = sp.Rational


def test_van_der_pol_reviewer_measurements_reproduce() -> None:
    holds = worked.van_der_pol_roa(_R(23, 10)).decide()
    assert holds.standing.standing == STANDING_CLOSED_BY_BOTH
    fails = worked.van_der_pol_roa(3).decide()
    assert fails.condition("vdp-roa:decrease") == STANDING_REFUTED
    z3_model = next(v for v in fails.verdicts_for("vdp-roa:decrease") if v.solver == "z3")
    # The reviewer's witness was (-1, 3/4); the field is odd, so (1, -3/4) is
    # the same counterexample under x -> -x, y -> -y.
    assert z3_model.model_validated
    assert dict(z3_model.model) in ({"x": "-1", "y": "3/4"}, {"x": "1", "y": "-3/4"})


def test_van_der_pol_certified_level_inside_measured() -> None:
    search = worked.van_der_pol_search()
    assert search.certified is not None and search.certified >= _R(23, 10)
    lo, hi = search.bracket
    assert lo == search.certified and hi > lo
    assert not next(p for p in search.probes if p.level == hi).certified
    measured = worked.van_der_pol_measured(points_per_axis=61)
    assert measured.label == "measured" and measured.failures > 0
    assert float(search.certified) < measured.level
    # Any level above the true region of attraction is never certified.
    assert not any(p.certified for p in search.probes if p.level >= measured.level)
    assert worked.van_der_pol_search().to_dict() == search.to_dict()


def test_lorenz_reviewer_measurements_reproduce() -> None:
    holds = worked.lorenz_barrier(35000).decide()
    assert holds.standing.standing == STANDING_CLOSED_BY_BOTH
    fails = worked.lorenz_barrier(30000).decide()
    # Both solvers find a point (algebraic, not rational): not closed, not refuted.
    assert fails.standing.standing == STANDING_OPEN
    assert {v.result for v in fails.verdicts_for("lorenz-ellipsoid:boundary-decrease")} == {"sat"}
    search = worked.lorenz_search()
    assert search.certified is not None and 30000 < search.certified < 35000
    assert search.bracket[1] == search.certified


def test_pendulum_region_below_the_separatrix() -> None:
    search = worked.pendulum_search()
    assert search.certified is not None
    assert _R(31, 16) <= search.certified < worked.PENDULUM_SEPARATRIX
    at_separatrix = worked.pendulum_lasalle(worked.PENDULUM_SEPARATRIX).decide()
    assert at_separatrix.standing.standing == STANDING_REFUTED
    saddle = {
        dict(v.model)["cos_theta"] for v in at_separatrix.verdicts_for("pendulum-lasalle:zero-set")
    }
    assert saddle == {"-1"}
    above = worked.pendulum_lasalle(3).decide()
    assert above.standing.standing == STANDING_REFUTED
    measured = worked.pendulum_measured(points_per_axis=21)
    assert measured.level == 2.0
    assert float(search.certified) < measured.level
    assert not any(p.certified for p in search.probes if p.level >= measured.level)


def test_pendulum_domain_comes_from_the_lagrangian() -> None:
    recast, V, point, domain = worked.damped_pendulum()
    s, c, w = recast.system.state
    assert point == {s: 0, c: 1, w: 0}
    assert sp.expand(V - (w**2 / 2 + 1 - c)) == 0
    assert domain.circles == ((s, c),)


def test_conserved_and_stability_examples() -> None:
    assert worked.spring_global_stability().decide().standing.standing == STANDING_CLOSED_BY_BOTH
    assert worked.pendulum_energy_conserved().decide().standing.standing == STANDING_CLOSED_BY_BOTH
    charge_conditions, charge = worked.rotation_charge()
    x, y = sp.symbols("x y", real=True)
    xd, yd = sp.symbols("x_dot y_dot", real=True)
    assert sp.expand(charge - (x * yd - y * xd)) == 0
    assert charge_conditions.decide().standing.standing == STANDING_CLOSED_BY_BOTH
    assert worked.linear_momentum_claim().decide().standing.standing == STANDING_REFUTED


def test_continuous_claims_export_as_v4_records() -> None:
    records = worked.continuous_claims()
    queries = [q for r in records for q in r.queries]
    verdicts = [v for r in records for v in r.verdicts]
    claims = [r.claim for r in records]
    validate_smt_records(queries, verdicts, claims, set())
    standing = {c.id: c.standing for c in claims}
    assert standing["spring-global-stability"] == STANDING_CLOSED_BY_BOTH
    assert standing["pendulum-roa"] == STANDING_CLOSED_BY_BOTH
    assert standing["pendulum-roa-separatrix"] == STANDING_REFUTED
    assert standing["vdp-roa"] == STANDING_CLOSED_BY_BOTH
    assert standing["vdp-roa-level-3"] == STANDING_REFUTED
    assert standing["lorenz-ellipsoid"] == STANDING_CLOSED_BY_BOTH
    assert standing["drift-barrier-strict"] == STANDING_REFUTED
    assert standing["drift-barrier-exponential"] == STANDING_REFUTED
    assert not any(c.disagreement for c in claims)


def test_van_der_pol_synthesis_capped_run_is_open() -> None:
    result = worked.van_der_pol_synthesis(max_iterations=1)
    assert result.standing == STANDING_OPEN and result.function is None
    assert result.reason == "iteration cap reached"
    (record,) = result.iterations
    assert record.standing == STANDING_REFUTED and record.counterexamples
