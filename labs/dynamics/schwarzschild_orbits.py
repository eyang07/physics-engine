"""Schwarzschild effective-potential orbit classification helpers.

Split from ``engine.dynamics.orbits`` (which keeps the Kepler helpers and the
shared :class:`OrbitClassification` record). Deterministic analytic/numeric
orbit metadata, not sampled diagnostics, and no proof claim.
"""

from __future__ import annotations

from typing import Literal, Sequence

import numpy as np

from engine.dynamics.orbits import OrbitClassification, _positive_real_roots

SchwarzschildOrbitKind = Literal["timelike", "null"]


def schwarzschild_effective_potential_values(
    radius_values: Sequence[float],
    *,
    schwarzschild_radius: float,
    angular_momentum: float,
    kind: SchwarzschildOrbitKind = "timelike",
) -> np.ndarray:
    radii = np.asarray(radius_values, dtype=float)
    if schwarzschild_radius <= 0.0:
        raise ValueError("schwarzschild_radius must be positive")
    if np.any(radii <= schwarzschild_radius):
        raise ValueError("Schwarzschild radii must lie outside the horizon")
    epsilon = 1.0 if kind == "timelike" else 0.0
    return (1.0 - schwarzschild_radius / radii) * (
        epsilon + angular_momentum**2 / radii**2
    )


def schwarzschild_turning_points(
    *,
    schwarzschild_radius: float,
    energy: float,
    angular_momentum: float,
    kind: SchwarzschildOrbitKind = "timelike",
) -> tuple[float, ...]:
    if schwarzschild_radius <= 0.0:
        raise ValueError("schwarzschild_radius must be positive")
    epsilon = 1.0 if kind == "timelike" else 0.0
    energy_squared = energy**2
    coefficients = [
        epsilon - energy_squared,
        -epsilon * schwarzschild_radius,
        angular_momentum**2,
        -schwarzschild_radius * angular_momentum**2,
    ]
    return _positive_real_roots(coefficients, minimum=schwarzschild_radius)


def classify_schwarzschild_orbit(
    *,
    schwarzschild_radius: float,
    energy: float,
    angular_momentum: float,
    kind: SchwarzschildOrbitKind = "timelike",
) -> OrbitClassification:
    turning_points = schwarzschild_turning_points(
        schwarzschild_radius=schwarzschild_radius,
        energy=energy,
        angular_momentum=angular_momentum,
        kind=kind,
    )
    if kind == "timelike" and energy < 1.0 and len(turning_points) >= 2:
        classification = "bound"
    elif turning_points:
        classification = "unbound"
    else:
        classification = "plunging"
    return OrbitClassification(
        family=f"schwarzschild-{kind}",
        classification=classification,
        energy=float(energy),
        angular_momentum=float(angular_momentum),
        turning_points=turning_points,
        evaluation="analytic-gr-effective-potential",
    )


__all__ = [
    "SchwarzschildOrbitKind",
    "classify_schwarzschild_orbit",
    "schwarzschild_effective_potential_values",
    "schwarzschild_turning_points",
]
