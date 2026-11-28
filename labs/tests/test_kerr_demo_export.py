from __future__ import annotations

import numpy as np
import pytest
import sympy as sp

from labs.dynamics import kerr_equatorial_metric, schwarzschild_equatorial_metric
from engine.numerics import integrate_fixed_step
from labs.scripts.generate_blackhole_demo import KERR_SPIN, _kerr_payload
from labs.systems import kerr


def test_zero_spin_metric_degenerates_to_schwarzschild_symbolically() -> None:
    kerr_metric = kerr_equatorial_metric(mass=sp.Rational(1), spin=0).metric
    schw_metric = schwarzschild_equatorial_metric(sp.Rational(2)).metric
    assert sp.simplify(kerr_metric - schw_metric) == sp.zeros(3, 3)


def test_zero_spin_reference_radii_match_schwarzschild() -> None:
    assert kerr.outer_horizon_radius(spin=0.0) == pytest.approx(2.0)
    for sense in ("prograde", "retrograde"):
        assert kerr.photon_orbit_radius(spin=0.0, sense=sense) == pytest.approx(3.0)
        assert kerr.isco_radius(spin=0.0, sense=sense) == pytest.approx(6.0)
        assert kerr.critical_impact_parameter(spin=0.0, sense=sense) == pytest.approx(
            3.0 * np.sqrt(3.0)
        )
    assert kerr.horizon_angular_velocity(spin=0.0) == pytest.approx(0.0)


def test_extremal_spin_closed_forms() -> None:
    assert kerr.outer_horizon_radius(spin=1.0) == pytest.approx(1.0)
    assert kerr.photon_orbit_radius(spin=1.0, sense="prograde") == pytest.approx(1.0)
    assert kerr.photon_orbit_radius(spin=1.0, sense="retrograde") == pytest.approx(4.0)
    assert kerr.isco_radius(spin=1.0, sense="prograde") == pytest.approx(1.0)
    assert kerr.isco_radius(spin=1.0, sense="retrograde") == pytest.approx(9.0)
    assert kerr.critical_impact_parameter(spin=1.0, sense="prograde") == pytest.approx(2.0)
    assert kerr.critical_impact_parameter(spin=1.0, sense="retrograde") == pytest.approx(7.0)


def test_showcase_spin_radii_ordering() -> None:
    a = KERR_SPIN
    horizon = kerr.outer_horizon_radius(spin=a)
    photon_pro = kerr.photon_orbit_radius(spin=a, sense="prograde")
    ergo = kerr.ergosphere_equatorial_radius()
    isco_pro = kerr.isco_radius(spin=a, sense="prograde")
    isco_retro = kerr.isco_radius(spin=a, sense="retrograde")
    assert horizon < photon_pro < ergo < isco_pro < isco_retro
    # Bardeen-Press-Teukolsky value for a = 0.9.
    assert isco_pro == pytest.approx(2.3208830, abs=1e-6)


def test_spin_validation() -> None:
    with pytest.raises(ValueError):
        kerr.outer_horizon_radius(spin=1.1)
    with pytest.raises(ValueError):
        kerr.timelike_bound_constants(
            spin=0.9, semi_latus_rectum=8.0, eccentricity=1.2
        )


def test_bound_constants_have_physical_signs() -> None:
    energy, momentum = kerr.timelike_bound_constants(
        spin=0.9, semi_latus_rectum=5.4, eccentricity=0.32, sense="prograde"
    )
    assert 0.0 < energy < 1.0
    assert momentum > 0.0
    energy_r, momentum_r = kerr.timelike_bound_constants(
        spin=0.9, semi_latus_rectum=14.0, eccentricity=0.4, sense="retrograde"
    )
    assert 0.0 < energy_r < 1.0
    assert momentum_r < 0.0


def test_rollout_conserves_energy_momentum_and_norm() -> None:
    spin = 0.9
    system = kerr.build_system(spin=spin)
    initial_state = kerr.timelike_bound_initial_state(
        spin=spin, semi_latus_rectum=5.4, eccentricity=0.32, sense="prograde"
    )
    _time, states = integrate_fixed_step(
        system.numerical_rhs(),
        initial_state=initial_state,
        t_span=(0.0, 300.0),
        dt=0.5,
    )
    kerr.assert_outside_horizon(states[:, 1], spin=spin, context="test rollout")
    series = kerr.conserved_series(states, spin=spin)
    energy = np.asarray(series["E"])
    momentum = np.asarray(series["L"])
    norm = np.asarray(series["metricNorm"])
    assert np.max(np.abs(energy - energy[0])) < 1e-6
    assert np.max(np.abs(momentum - momentum[0])) < 1e-6
    assert np.max(np.abs(norm + 1.0)) < 1e-6


def test_horizon_guard_rejects_interior_samples() -> None:
    horizon = kerr.outer_horizon_radius(spin=0.9)
    with pytest.raises(ValueError):
        kerr.assert_outside_horizon([horizon * 0.99], spin=0.9)
    with pytest.raises(ValueError):
        kerr.assert_outside_horizon([np.nan], spin=0.9)


@pytest.fixture(scope="module")
def kerr_section() -> dict:
    return _kerr_payload()


def test_kerr_payload_schema_and_rigor(kerr_section: dict) -> None:
    assert kerr_section["kind"] == "kerr-regime"
    assert kerr_section["spin"] == KERR_SPIN
    assert kerr_section["probeModel"]["rigor"] == "approximation"
    drag = kerr_section["frameDragging"]
    assert len(drag["r"]) == len(drag["omega"])
    omega = np.asarray(drag["omega"], dtype=float)
    assert np.all(np.diff(omega) < 0.0)  # dragging weakens monotonically outward
    assert np.all(np.asarray(drag["r"]) > kerr_section["outerHorizonRadius"])


def test_kerr_companions_stay_exterior_and_advance_along_motion(
    kerr_section: dict,
) -> None:
    horizon = kerr_section["outerHorizonRadius"]
    senses = set()
    for companion in kerr_section["companions"]:
        xy = np.asarray(companion["xy"], dtype=float)
        radii = np.hypot(xy[:, 0], xy[:, 1])
        assert np.all(radii > horizon)
        # Sense-aware convention: periapsis advance is positive along the
        # direction of orbital motion for both senses.
        assert companion["periapsisPrecession"]["precessionPerOrbit"] > 0.0
        assert companion["periapsisPrecession"]["rigor"] == "measured"
        senses.add(companion["sense"])
    assert senses == {"prograde", "retrograde"}


def test_kerr_photon_flyby_wraps_dramatically(kerr_section: dict) -> None:
    photon = kerr_section["photonFlyby"]
    assert photon["closestApproach"] > kerr_section["outerHorizonRadius"]
    assert photon["impactParameter"] > photon["criticalImpactParameter"]
    # The showcase preset is chosen to wrap more than a full turn.
    assert photon["azimuthSweep"] > 2.0 * np.pi
