from __future__ import annotations

from typing import Literal, Sequence

import numpy as np
from scipy.optimize import fsolve

from engine.dynamics import FirstOrderSystem
from labs.dynamics import kerr_equatorial_metric

OrbitSense = Literal["prograde", "retrograde"]

_SENSE_SIGNS: dict[OrbitSense, float] = {"prograde": 1.0, "retrograde": -1.0}


def _sense_sign(sense: OrbitSense) -> float:
    try:
        return _SENSE_SIGNS[sense]
    except KeyError:
        raise ValueError("sense must be 'prograde' or 'retrograde'") from None


def _validate_spin(spin: float, mass: float) -> None:
    if mass <= 0.0:
        raise ValueError("mass must be positive")
    if abs(spin) > mass:
        raise ValueError("spin must satisfy |a| <= M (no naked singularities)")


def build_system(*, mass: float = 1.0, spin: float = 0.9) -> FirstOrderSystem:
    """Equatorial Kerr geodesic flow in Boyer-Lindquist ``(t, r, phi)``.

    Built from the symbolic metric via the generic Levi-Civita machinery, so
    ``spin = 0`` degenerates to the Schwarzschild system with ``r_s = 2 M``.
    """

    _validate_spin(spin, mass)
    return kerr_equatorial_metric(mass=mass, spin=spin).geodesic_system()


# --- symbolic-exact reference radii ----------------------------------------


def outer_horizon_radius(*, spin: float, mass: float = 1.0) -> float:
    """Outer horizon ``r_+ = M + sqrt(M^2 - a^2)``; equals ``r_s`` at a = 0."""

    _validate_spin(spin, mass)
    return float(mass + np.sqrt(mass**2 - spin**2))


def ergosphere_equatorial_radius(*, mass: float = 1.0) -> float:
    """Equatorial static-limit radius: ``r_E(theta=pi/2) = 2 M`` for any spin."""

    if mass <= 0.0:
        raise ValueError("mass must be positive")
    return 2.0 * float(mass)


def photon_orbit_radius(*, spin: float, sense: OrbitSense, mass: float = 1.0) -> float:
    """Equatorial circular photon orbit ``r_ph`` (Bardeen 1972).

    ``r_ph = 2M {1 + cos[(2/3) arccos(∓ a/M)]}`` with the upper sign prograde:
    3M at a = 0, dropping to M (prograde) or rising to 4M (retrograde) at
    the extremal spin a = M.
    """

    _validate_spin(spin, mass)
    sign = _sense_sign(sense)
    return float(
        2.0 * mass * (1.0 + np.cos((2.0 / 3.0) * np.arccos(-sign * spin / mass)))
    )


def isco_radius(*, spin: float, sense: OrbitSense, mass: float = 1.0) -> float:
    """ISCO radius from the Bardeen-Press-Teukolsky closed form."""

    _validate_spin(spin, mass)
    sign = _sense_sign(sense)
    a = spin / mass
    z1 = 1.0 + np.cbrt(1.0 - a**2) * (np.cbrt(1.0 + a) + np.cbrt(1.0 - a))
    z2 = np.sqrt(3.0 * a**2 + z1**2)
    return float(
        mass * (3.0 + z2 - sign * np.sqrt((3.0 - z1) * (3.0 + z1 + 2.0 * z2)))
    )


def critical_impact_parameter(
    *, spin: float, sense: OrbitSense, mass: float = 1.0
) -> float:
    """Critical photon impact parameter ``b_c = ∓a + 6M cos[(1/3) arccos(∓a/M)]``.

    Upper sign prograde; ``3 sqrt(3) M`` at a = 0, and 2M / 7M for
    prograde/retrograde photons at the extremal spin.
    """

    _validate_spin(spin, mass)
    sign = _sense_sign(sense)
    return float(
        -sign * spin + 6.0 * mass * np.cos((1.0 / 3.0) * np.arccos(-sign * spin / mass))
    )


def horizon_angular_velocity(*, spin: float, mass: float = 1.0) -> float:
    """Angular velocity of the horizon ``Omega_H = a / (2 M r_+)``."""

    _validate_spin(spin, mass)
    return float(spin / (2.0 * mass * outer_horizon_radius(spin=spin, mass=mass)))


def frame_dragging_rate(
    radius_values: Sequence[float] | np.ndarray, *, spin: float, mass: float = 1.0
) -> np.ndarray:
    """Equatorial ZAMO angular velocity ``omega(r) = -g_tphi / g_phiphi``.

    ``omega = 2 M a / (r^3 + a^2 r + 2 M a^2)``: the rate at which locally
    non-rotating observers are dragged around the hole.
    """

    _validate_spin(spin, mass)
    r = np.asarray(radius_values, dtype=float)
    return 2.0 * mass * spin / (r**3 + spin**2 * r + 2.0 * mass * spin**2)


# --- orbit constants and initial states ------------------------------------


def _equatorial_metric_coefficients(
    r: float, *, spin: float, mass: float
) -> tuple[float, float, float, float]:
    """Numeric ``(g_tt, g_tphi, g_rr, g_phiphi)`` at equatorial radius ``r``."""

    delta = r**2 - 2.0 * mass * r + spin**2
    g_tt = -(1.0 - 2.0 * mass / r)
    g_tphi = -2.0 * mass * spin / r
    g_rr = r**2 / delta
    g_phiphi = r**2 + spin**2 + 2.0 * mass * spin**2 / r
    return g_tt, g_tphi, g_rr, g_phiphi


def _radial_potential(
    r: np.ndarray | float, energy: float, angular_momentum: float, *, spin: float, mass: float
) -> np.ndarray | float:
    """``(dr/dtau)^2`` for equatorial timelike Kerr geodesics."""

    e, l, a = energy, angular_momentum, spin
    return (
        e**2
        - 1.0
        + 2.0 * mass / r
        + (a**2 * (e**2 - 1.0) - l**2) / r**2
        + 2.0 * mass * (l - a * e) ** 2 / r**3
    )


def timelike_bound_constants(
    *,
    spin: float,
    semi_latus_rectum: float,
    eccentricity: float,
    sense: OrbitSense = "prograde",
    mass: float = 1.0,
) -> tuple[float, float]:
    """Specific energy and angular momentum of a bound equatorial Kerr orbit.

    The turning radii come from Darwin's parameterization
    ``r = p M / (1 + e cos chi)``; ``(E, L)`` is the numerical root of the
    radial potential vanishing at both turning points, seeded with the
    Schwarzschild closed form (retrograde seeds flip the sign of ``L``).
    This is a measured numerical solve, not a closed form.
    """

    _validate_spin(spin, mass)
    p, e = semi_latus_rectum, eccentricity
    if not 0.0 <= e < 1.0:
        raise ValueError("eccentricity must satisfy 0 <= e < 1")
    if p <= 3.0 + e**2:
        raise ValueError("semi_latus_rectum must exceed 3 + eccentricity^2")
    sign = _sense_sign(sense)
    r_peri = p * mass / (1.0 + e)
    r_apo = p * mass / (1.0 - e)

    # Schwarzschild seed (exact at a = 0).
    energy_seed = np.sqrt(((p - 2.0) ** 2 - 4.0 * e**2) / (p * (p - 3.0 - e**2)))
    momentum_seed = sign * mass * p / np.sqrt(p - 3.0 - e**2)

    def residual(unknowns: np.ndarray) -> list[float]:
        energy, momentum = unknowns
        return [
            float(_radial_potential(r_peri, energy, momentum, spin=spin, mass=mass)),
            float(_radial_potential(r_apo, energy, momentum, spin=spin, mass=mass)),
        ]

    solution, info, ier, message = fsolve(
        residual, x0=[energy_seed, momentum_seed], full_output=True
    )
    if ier != 1:
        raise ValueError(
            f"bound-orbit constants did not converge for p={p}, e={e}, "
            f"a={spin} ({sense}): {message}"
        )
    energy, momentum = float(solution[0]), float(solution[1])
    if not 0.0 < energy < 1.0:
        raise ValueError(f"bound orbit requires 0 < E < 1; solved E = {energy:.6g}")
    if momentum * sign <= 0.0:
        raise ValueError(
            f"solved angular momentum L = {momentum:.6g} contradicts sense {sense}"
        )
    return energy, momentum


def _coordinate_rates(
    r: float, energy: float, angular_momentum: float, *, spin: float, mass: float
) -> tuple[float, float]:
    """``(dt/dtau, dphi/dtau)`` from the conserved ``(E, L)`` at radius ``r``."""

    g_tt, g_tphi, _g_rr, g_phiphi = _equatorial_metric_coefficients(
        r, spin=spin, mass=mass
    )
    matrix = np.array([[-g_tt, -g_tphi], [g_tphi, g_phiphi]], dtype=float)
    t_dot, phi_dot = np.linalg.solve(matrix, np.array([energy, angular_momentum]))
    return float(t_dot), float(phi_dot)


def timelike_bound_initial_state(
    *,
    spin: float,
    semi_latus_rectum: float,
    eccentricity: float,
    sense: OrbitSense = "prograde",
    mass: float = 1.0,
) -> list[float]:
    """State ``(t, r, phi, t_dot, r_dot, phi_dot)`` at periapsis."""

    energy, momentum = timelike_bound_constants(
        spin=spin,
        semi_latus_rectum=semi_latus_rectum,
        eccentricity=eccentricity,
        sense=sense,
        mass=mass,
    )
    r_peri = semi_latus_rectum * mass / (1.0 + eccentricity)
    t_dot, phi_dot = _coordinate_rates(r_peri, energy, momentum, spin=spin, mass=mass)
    return [0.0, r_peri, 0.0, t_dot, 0.0, phi_dot]


def null_flyby_initial_state(
    *,
    spin: float,
    impact_parameter: float,
    start_radius: float,
    mass: float = 1.0,
) -> list[float]:
    """Inbound equatorial photon state with ``E = 1`` and ``L = b``.

    The sign of ``impact_parameter`` selects the orbital sense relative to the
    spin (positive = prograde). The radial rate comes from the null norm.
    """

    _validate_spin(spin, mass)
    if start_radius <= outer_horizon_radius(spin=spin, mass=mass):
        raise ValueError("start_radius must lie outside the outer horizon")
    energy, momentum = 1.0, impact_parameter
    t_dot, phi_dot = _coordinate_rates(
        start_radius, energy, momentum, spin=spin, mass=mass
    )
    g_tt, g_tphi, g_rr, g_phiphi = _equatorial_metric_coefficients(
        start_radius, spin=spin, mass=mass
    )
    r_dot_squared = (
        -(g_tt * t_dot**2 + 2.0 * g_tphi * t_dot * phi_dot + g_phiphi * phi_dot**2)
        / g_rr
    )
    if r_dot_squared <= 0.0:
        raise ValueError("start_radius is inside the null turning point")
    return [0.0, start_radius, 0.0, t_dot, -float(np.sqrt(r_dot_squared)), phi_dot]


# --- rollout diagnostics -----------------------------------------------------


def conserved_series(
    states: Sequence[Sequence[float]],
    *,
    spin: float,
    mass: float = 1.0,
) -> dict[str, list[float]]:
    """Measured ``E``, ``L``, and metric norm along an equatorial Kerr rollout."""

    _validate_spin(spin, mass)
    state_array = np.asarray(states, dtype=float)
    r = state_array[:, 1]
    t_dot = state_array[:, 3]
    r_dot = state_array[:, 4]
    phi_dot = state_array[:, 5]
    delta = r**2 - 2.0 * mass * r + spin**2
    g_tt = -(1.0 - 2.0 * mass / r)
    g_tphi = -2.0 * mass * spin / r
    g_rr = r**2 / delta
    g_phiphi = r**2 + spin**2 + 2.0 * mass * spin**2 / r
    energy = -(g_tt * t_dot + g_tphi * phi_dot)
    momentum = g_tphi * t_dot + g_phiphi * phi_dot
    norm = (
        g_tt * t_dot**2
        + 2.0 * g_tphi * t_dot * phi_dot
        + g_rr * r_dot**2
        + g_phiphi * phi_dot**2
    )
    return {
        "E": energy.astype(float).tolist(),
        "L": momentum.astype(float).tolist(),
        "metricNorm": norm.astype(float).tolist(),
    }


def assert_outside_horizon(
    radius_values: Sequence[float],
    *,
    spin: float,
    mass: float = 1.0,
    context: str = "geodesic",
) -> None:
    """Reject rollouts that reach or cross the outer Kerr horizon ``r_+``.

    Boyer-Lindquist coordinates are singular there, so any sample at or inside
    ``r_+`` (or a non-finite radius) fails loudly instead of exporting a broken
    payload.
    """

    horizon = outer_horizon_radius(spin=spin, mass=mass)
    radii = np.asarray(radius_values, dtype=float)
    if not np.all(np.isfinite(radii)):
        raise ValueError(
            f"{context} left the exterior Kerr chart (non-finite radius); "
            f"the preset crosses the outer horizon r_+ = {horizon:.6g}"
        )
    if np.any(radii <= horizon):
        min_radius = float(np.min(radii))
        raise ValueError(
            f"{context} crosses the outer Kerr horizon: min r = {min_radius:.6g} "
            f"<= r_+ = {horizon:.6g}; the Boyer-Lindquist chart is valid only "
            "for r > r_+"
        )


__all__ = [
    "OrbitSense",
    "assert_outside_horizon",
    "build_system",
    "conserved_series",
    "critical_impact_parameter",
    "ergosphere_equatorial_radius",
    "frame_dragging_rate",
    "horizon_angular_velocity",
    "isco_radius",
    "null_flyby_initial_state",
    "outer_horizon_radius",
    "photon_orbit_radius",
    "timelike_bound_constants",
    "timelike_bound_initial_state",
]
