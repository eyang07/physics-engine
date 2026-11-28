from __future__ import annotations

import numpy as np

from engine.dynamics import (
    classify_kepler_orbit,
    kepler_effective_potential_values,
)


def test_kepler_turning_points_match_effective_potential_roots() -> None:
    classification = classify_kepler_orbit(
        mass=1.0,
        gravitational_parameter=1.0,
        energy=-0.25,
        angular_momentum=1.0,
    )
    roots = np.asarray(classification.turning_points, dtype=float)
    values = kepler_effective_potential_values(
        roots,
        mass=1.0,
        gravitational_parameter=1.0,
        angular_momentum=1.0,
    )

    assert classification.classification == "bound"
    assert roots.shape == (2,)
    assert np.allclose(values, classification.energy)
    assert classification.to_dict()["evaluation"] == "analytic-effective-potential"


def test_kepler_classification_distinguishes_unbound_and_critical() -> None:
    unbound = classify_kepler_orbit(
        mass=1.0,
        gravitational_parameter=1.0,
        energy=0.25,
        angular_momentum=1.0,
    )
    critical = classify_kepler_orbit(
        mass=1.0,
        gravitational_parameter=1.0,
        energy=0.0,
        angular_momentum=1.0,
    )

    assert unbound.classification == "unbound"
    assert len(unbound.turning_points) == 1
    assert critical.classification == "critical-parabolic"
    assert critical.turning_points == (0.5,)
