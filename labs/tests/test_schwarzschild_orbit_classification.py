from __future__ import annotations

import numpy as np

from labs.dynamics import (
    classify_schwarzschild_orbit,
    schwarzschild_effective_potential_values,
)


def test_schwarzschild_turning_points_match_gr_effective_potential_roots() -> None:
    classification = classify_schwarzschild_orbit(
        schwarzschild_radius=2.0,
        energy=0.98,
        angular_momentum=4.0,
    )
    roots = np.asarray(classification.turning_points, dtype=float)
    values = schwarzschild_effective_potential_values(
        roots,
        schwarzschild_radius=2.0,
        angular_momentum=4.0,
    )

    assert classification.family == "schwarzschild-timelike"
    assert classification.classification == "bound"
    assert len(roots) == 3
    assert np.all(roots > 2.0)
    assert np.allclose(values, classification.energy**2)
