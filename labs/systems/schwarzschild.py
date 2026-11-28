from __future__ import annotations

from typing import Literal, Sequence

import numpy as np
from scipy.integrate import quad
import sympy as sp

from engine.dynamics import (
    FirstOrderSystem,
)
from labs.dynamics import (
    schwarzschild_equatorial_metric,
    schwarzschild_turning_points,
)

SchwarzschildGeodesicKind = Literal["timelike", "null"]


def build_system(
    schwarzschild_radius: sp.Expr | float | None = None,
) -> FirstOrderSystem:
    """Equatorial Schwarzschild geodesic flow in geometrized units."""

    return schwarzschild_equatorial_metric(schwarzschild_radius).geodesic_system()


def timelike_bound_constants(
    *,
    semi_latus_rectum: float = 40.0,
    eccentricity: float = 0.1,
    mass_parameter: float = 1.0,
) -> tuple[float, float]:
    """Specific energy and angular momentum for a bound Schwarzschild orbit.

    Uses Darwin's ``p,e`` parameterization with ``r = p M / (1 + e cos chi)``.
    """

    p = semi_latus_rectum
    e = eccentricity
    if p <= 3.0 + e**2:
        raise ValueError("semi_latus_rectum must exceed 3 + eccentricity^2")
    if not 0.0 <= e < 1.0:
        raise ValueError("eccentricity must satisfy 0 <= e < 1")
    energy_squared = ((p - 2.0) ** 2 - 4.0 * e**2) / (p * (p - 3.0 - e**2))
    angular_momentum_squared = mass_parameter**2 * p**2 / (p - 3.0 - e**2)
    return float(np.sqrt(energy_squared)), float(np.sqrt(angular_momentum_squared))


def timelike_bound_initial_state(
    *,
    schwarzschild_radius: float = 2.0,
    semi_latus_rectum: float = 40.0,
    eccentricity: float = 0.1,
) -> list[float]:
    mass_parameter = schwarzschild_radius / 2.0
    energy, angular_momentum = timelike_bound_constants(
        semi_latus_rectum=semi_latus_rectum,
        eccentricity=eccentricity,
        mass_parameter=mass_parameter,
    )
    periapsis = semi_latus_rectum * mass_parameter / (1.0 + eccentricity)
    factor = 1.0 - schwarzschild_radius / periapsis
    return [
        0.0,
        periapsis,
        0.0,
        energy / factor,
        0.0,
        angular_momentum / periapsis**2,
    ]


def null_scattering_initial_state(
    *,
    schwarzschild_radius: float = 2.0,
    impact_parameter: float = 30.0,
    start_radius: float = 300.0,
) -> list[float]:
    if start_radius <= schwarzschild_radius:
        raise ValueError("start_radius must lie outside the horizon")
    factor = 1.0 - schwarzschild_radius / start_radius
    radial_speed_squared = 1.0 - factor * impact_parameter**2 / start_radius**2
    if radial_speed_squared <= 0.0:
        raise ValueError("start_radius is inside the null turning point")
    return [
        0.0,
        start_radius,
        -0.1,
        1.0 / factor,
        -float(np.sqrt(radial_speed_squared)),
        impact_parameter / start_radius**2,
    ]


def embedding_xy(states: Sequence[Sequence[float]]) -> np.ndarray:
    state_array = np.asarray(states, dtype=float)
    r = state_array[:, 1]
    phi = state_array[:, 2]
    return np.column_stack([r * np.cos(phi), r * np.sin(phi)])


def flamm_embedding_z(
    radius_values,
    *,
    schwarzschild_radius: float,
) -> np.ndarray:
    """Flamm-paraboloid embedding height ``z(r) = 2 sqrt(r_s (r - r_s))``.

    The exterior equatorial spatial slice
    ``ds^2 = dr^2 / (1 - r_s/r) + r^2 dphi^2`` embeds isometrically in Euclidean
    3-space as the surface of revolution ``(r cos phi, r sin phi, z(r))`` whose
    height profile is this Flamm paraboloid. It is real only outside the horizon
    ``r > r_s`` (where ``1 - r_s/r > 0``); at ``r = r_s`` the height is zero but
    the embedding slope diverges, marking the throat of the funnel.
    """

    if schwarzschild_radius <= 0.0:
        raise ValueError("schwarzschild_radius must be positive")
    radii = np.asarray(radius_values, dtype=float)
    if np.any(radii < schwarzschild_radius):
        raise ValueError(
            "Flamm embedding radii must lie outside the horizon r >= r_s"
        )
    return 2.0 * np.sqrt(schwarzschild_radius * (radii - schwarzschild_radius))


def conserved_series(
    states: Sequence[Sequence[float]],
    *,
    schwarzschild_radius: float,
) -> dict[str, list[float]]:
    state_array = np.asarray(states, dtype=float)
    r = state_array[:, 1]
    t_dot = state_array[:, 3]
    r_dot = state_array[:, 4]
    phi_dot = state_array[:, 5]
    factor = 1.0 - schwarzschild_radius / r
    energy = factor * t_dot
    angular_momentum = r**2 * phi_dot
    norm = -factor * t_dot**2 + r_dot**2 / factor + r**2 * phi_dot**2
    return {
        "E": energy.astype(float).tolist(),
        "L": angular_momentum.astype(float).tolist(),
        "metricNorm": norm.astype(float).tolist(),
    }


def periapsis_precession(
    states: Sequence[Sequence[float]],
) -> dict[str, float]:
    state_array = np.asarray(states, dtype=float)
    r = state_array[:, 1]
    phi = state_array[:, 2]
    minima = [
        index
        for index in range(1, len(r) - 1)
        if r[index] < r[index - 1] and r[index] <= r[index + 1]
    ]
    if len(minima) < 2:
        raise ValueError("at least two periapses are required to measure precession")
    delta_phi = float(phi[minima[1]] - phi[minima[0]])
    return {
        "deltaPhi": delta_phi,
        "precessionPerOrbit": delta_phi - 2.0 * np.pi,
        "firstPeriapsisIndex": int(minima[0]),
        "secondPeriapsisIndex": int(minima[1]),
        "evaluation": "measured-rollout-periapsis-spacing",
        "rigor": "measured",
    }


def weak_field_precession(*, semi_latus_rectum: float) -> float:
    """Weak-field periapsis advance for p measured in units of M."""

    return float(6.0 * np.pi / semi_latus_rectum)


def photon_sphere_radius(*, schwarzschild_radius: float) -> float:
    return 1.5 * float(schwarzschild_radius)


def weak_field_light_bending(
    *,
    schwarzschild_radius: float,
    impact_parameter: float,
) -> float:
    return float(2.0 * schwarzschild_radius / impact_parameter)


def null_light_bending(
    *,
    schwarzschild_radius: float,
    impact_parameter: float,
) -> dict[str, float]:
    roots = schwarzschild_turning_points(
        schwarzschild_radius=schwarzschild_radius,
        energy=1.0,
        angular_momentum=impact_parameter,
        kind="null",
    )
    closest_approach = max(roots)
    u_max = 1.0 / closest_approach

    def integrand(u: float) -> float:
        return impact_parameter / np.sqrt(
            1.0 - impact_parameter**2 * u**2 * (1.0 - schwarzschild_radius * u)
        )

    half_angle, _error = quad(integrand, 0.0, u_max, points=[u_max], limit=200)
    bending = 2.0 * half_angle - np.pi
    return {
        "impactParameter": float(impact_parameter),
        "closestApproach": float(closest_approach),
        "bendingAngle": float(bending),
        "weakFieldPrediction": weak_field_light_bending(
            schwarzschild_radius=schwarzschild_radius,
            impact_parameter=impact_parameter,
        ),
        "photonSphereRadius": photon_sphere_radius(
            schwarzschild_radius=schwarzschild_radius
        ),
        "evaluation": "null-effective-potential-quadrature",
    }


def ricci_scalar_values(
    radius_values: Sequence[float],
    *,
    schwarzschild_radius: float,
) -> np.ndarray:
    """Ricci scalar of the Schwarzschild vacuum spacetime."""

    radii = np.asarray(radius_values, dtype=float)
    if np.any(radii <= schwarzschild_radius):
        raise ValueError("Schwarzschild curvature radii must lie outside the horizon")
    return np.zeros_like(radii, dtype=float)


def kretschmann_scalar_values(
    radius_values: Sequence[float],
    *,
    schwarzschild_radius: float,
) -> np.ndarray:
    """Kretschmann scalar ``R_abcd R^abcd = 12 r_s^2 / r^6``."""

    radii = np.asarray(radius_values, dtype=float)
    if np.any(radii <= schwarzschild_radius):
        raise ValueError("Schwarzschild curvature radii must lie outside the horizon")
    return 12.0 * schwarzschild_radius**2 / radii**6


def domain_assumptions(*, schwarzschild_radius: float) -> dict[str, object]:
    """Fixed-background coordinate-domain assumptions for the exterior chart.

    The equatorial Schwarzschild coordinates ``(t, r, phi)`` are singular at the
    event horizon ``r = r_s``, so geodesics are only exported while ``r > r_s``.
    No dynamical gravity is solved.
    """

    if schwarzschild_radius <= 0.0:
        raise ValueError("schwarzschild_radius must be positive")
    return {
        "kind": "coordinate-domain",
        "background": "fixed-schwarzschild-exterior",
        "chart": "equatorial",
        "coordinates": ["t", "r", "phi"],
        "constraints": [
            {
                "quantity": "r",
                "relation": "greater-than",
                "value": float(schwarzschild_radius),
                "description": (
                    "radial coordinate stays strictly outside the event horizon r = r_s"
                ),
            }
        ],
        "eventHorizonRadius": float(schwarzschild_radius),
        "photonSphereRadius": photon_sphere_radius(
            schwarzschild_radius=schwarzschild_radius
        ),
        "note": (
            "Fixed exterior Schwarzschild background; the coordinates are singular "
            "at the horizon r = r_s, so geodesics are exported only while r > r_s."
        ),
    }


def assert_outside_horizon(
    radius_values: Sequence[float],
    *,
    schwarzschild_radius: float,
    context: str = "geodesic",
) -> None:
    """Reject a rollout whose radial coordinate reaches or crosses the horizon.

    Both non-finite radii (a plunge that diverged the chart coordinates) and any
    sample at or inside ``r = r_s`` are rejected with a clear error so an invalid
    preset fails in Python instead of producing an ambiguous viewer payload.
    """

    if schwarzschild_radius <= 0.0:
        raise ValueError("schwarzschild_radius must be positive")
    radii = np.asarray(radius_values, dtype=float)
    if not np.all(np.isfinite(radii)):
        raise ValueError(
            f"{context} left the exterior Schwarzschild chart (non-finite radius); "
            f"the preset crosses the horizon r_s = {schwarzschild_radius:.6g}"
        )
    if np.any(radii <= schwarzschild_radius):
        min_radius = float(np.min(radii))
        raise ValueError(
            f"{context} crosses the Schwarzschild horizon: min r = {min_radius:.6g} "
            f"<= r_s = {schwarzschild_radius:.6g}; the exterior chart is valid only for r > r_s"
        )


system = build_system()


__all__ = [
    "SchwarzschildGeodesicKind",
    "assert_outside_horizon",
    "build_system",
    "conserved_series",
    "domain_assumptions",
    "embedding_xy",
    "flamm_embedding_z",
    "null_light_bending",
    "null_scattering_initial_state",
    "periapsis_precession",
    "photon_sphere_radius",
    "kretschmann_scalar_values",
    "ricci_scalar_values",
    "timelike_bound_constants",
    "timelike_bound_initial_state",
    "weak_field_light_bending",
    "weak_field_precession",
]
