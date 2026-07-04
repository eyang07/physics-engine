"""Generate the data bundle for the cinematic black-hole exploration demo.

The demo (``viewer/blackhole.html``) is an interactive scene, so its probe is
integrated client-side with a clearly-labeled pseudo-Newtonian approximation.
Everything genuinely relativistic in the scene comes from this generator:

- exterior-chart radii (event horizon, photon sphere, ISCO) in geometrized
  units with ``M = 1`` and ``r_s = 2``,
- timelike bound Schwarzschild geodesics (Darwin ``p, e`` parameterization)
  whose measured periapsis precession draws the companion-star rosettes, and
- one null geodesic flyby near the critical impact parameter, rendered as a
  repeating photon pulse, with its quadrature bending angle.

Every rollout is guarded by ``assert_outside_horizon`` so an invalid preset
fails here instead of producing a broken viewer payload.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
from pathlib import Path
from typing import Any, Sequence

import numpy as np

from engine.numerics import integrate_fixed_step
from systems.schwarzschild import (
    assert_outside_horizon,
    build_system,
    embedding_xy,
    null_light_bending,
    null_scattering_initial_state,
    periapsis_precession,
    photon_sphere_radius,
    timelike_bound_initial_state,
    weak_field_precession,
)

SCHWARZSCHILD_RADIUS = 2.0
ISCO_RADIUS = 3.0 * SCHWARZSCHILD_RADIUS


@dataclass(frozen=True)
class CompanionSpec:
    """A bound-orbit companion drawn as a luminous rosette in the demo."""

    name: str
    semi_latus_rectum: float
    eccentricity: float
    t_span: tuple[float, float]
    dt: float = 0.5

    def __post_init__(self) -> None:
        p, e = self.semi_latus_rectum, self.eccentricity
        if not 0.0 <= e < 1.0:
            raise ValueError("eccentricity must satisfy 0 <= e < 1")
        # Stable bound orbits require p > 6 + 2e (Darwin separatrix).
        if p <= 6.0 + 2.0 * e:
            raise ValueError("semi_latus_rectum must exceed 6 + 2e for stability")


COMPANIONS: tuple[CompanionSpec, ...] = (
    CompanionSpec("inner-rosette", 9.0, 0.30, (0.0, 1400.0)),
    CompanionSpec("middle-rosette", 14.0, 0.45, (0.0, 2600.0)),
    CompanionSpec("outer-ring", 24.0, 0.15, (0.0, 3200.0)),
)

PHOTON_IMPACT_PARAMETER = 5.6
PHOTON_START_RADIUS = 80.0
PHOTON_SPAN = (0.0, 260.0)
PHOTON_DT = 0.05


def _downsample(count: int, limit: int) -> np.ndarray:
    """Evenly spaced sample indices, always keeping the final sample."""

    if count <= limit:
        return np.arange(count)
    indices = np.linspace(0, count - 1, limit)
    return np.unique(indices.round().astype(int))


def _companion_payload(spec: CompanionSpec, *, max_points: int = 2200) -> dict[str, Any]:
    initial_state = timelike_bound_initial_state(
        schwarzschild_radius=SCHWARZSCHILD_RADIUS,
        semi_latus_rectum=spec.semi_latus_rectum,
        eccentricity=spec.eccentricity,
    )
    system = build_system(schwarzschild_radius=SCHWARZSCHILD_RADIUS)
    time, states = integrate_fixed_step(
        system.numerical_rhs(),
        initial_state=initial_state,
        t_span=spec.t_span,
        dt=spec.dt,
    )
    assert_outside_horizon(
        states[:, 1],
        schwarzschild_radius=SCHWARZSCHILD_RADIUS,
        context=f"companion {spec.name}",
    )
    precession = periapsis_precession(states)
    precession["weakFieldPrediction"] = weak_field_precession(
        semi_latus_rectum=spec.semi_latus_rectum
    )
    keep = _downsample(len(time), max_points)
    xy = embedding_xy(states)[keep]
    return {
        "name": spec.name,
        "kind": "timelike-bound-geodesic",
        "parameters": {
            "semi_latus_rectum": spec.semi_latus_rectum,
            "eccentricity": spec.eccentricity,
        },
        "properTime": np.asarray(time)[keep].astype(float).tolist(),
        "xy": xy.astype(float).tolist(),
        "radialRange": [float(np.min(states[:, 1])), float(np.max(states[:, 1]))],
        "periapsisPrecession": precession,
        "evaluation": "integrated-schwarzschild-geodesic",
    }


def _photon_payload(*, max_points: int = 1400) -> dict[str, Any]:
    initial_state = null_scattering_initial_state(
        schwarzschild_radius=SCHWARZSCHILD_RADIUS,
        impact_parameter=PHOTON_IMPACT_PARAMETER,
        start_radius=PHOTON_START_RADIUS,
    )
    system = build_system(schwarzschild_radius=SCHWARZSCHILD_RADIUS)
    time, states = integrate_fixed_step(
        system.numerical_rhs(),
        initial_state=initial_state,
        t_span=PHOTON_SPAN,
        dt=PHOTON_DT,
    )
    assert_outside_horizon(
        states[:, 1],
        schwarzschild_radius=SCHWARZSCHILD_RADIUS,
        context="photon flyby",
    )
    keep = _downsample(len(time), max_points)
    xy = embedding_xy(states)[keep]
    bending = null_light_bending(
        schwarzschild_radius=SCHWARZSCHILD_RADIUS,
        impact_parameter=PHOTON_IMPACT_PARAMETER,
    )
    return {
        "name": "photon-flyby",
        "kind": "null-geodesic",
        "impactParameter": PHOTON_IMPACT_PARAMETER,
        "affineParameter": np.asarray(time)[keep].astype(float).tolist(),
        "xy": xy.astype(float).tolist(),
        "closestApproach": float(np.min(states[:, 1])),
        "lightBending": bending,
        "evaluation": "integrated-schwarzschild-null-geodesic",
    }


def build_bundle() -> dict[str, Any]:
    return {
        "kind": "blackhole-demo-bundle",
        "generatedBy": "scripts/generate_blackhole_demo.py",
        "units": "geometrized (G = c = 1, M = 1)",
        "schwarzschildRadius": SCHWARZSCHILD_RADIUS,
        "photonSphereRadius": photon_sphere_radius(
            schwarzschild_radius=SCHWARZSCHILD_RADIUS
        ),
        "iscoRadius": ISCO_RADIUS,
        "companions": [_companion_payload(spec) for spec in COMPANIONS],
        "photonFlyby": _photon_payload(),
        "probeModel": {
            "kind": "paczynski-wiita",
            "note": (
                "The interactive probe is integrated client-side with the "
                "pseudo-Newtonian Paczynski-Wiita potential -M/(r - r_s), an "
                "approximation that reproduces the ISCO at r = 3 r_s. It is "
                "not a geodesic rollout; the geodesic content of the scene is "
                "the data in this bundle."
            ),
            "rigor": "approximation",
        },
    }


def write_bundle(output: Path, *, viewer_output: Path | None = None) -> dict[str, Any]:
    bundle = build_bundle()
    payload = json.dumps(bundle, separators=(",", ":"))
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(payload, encoding="utf-8")
    if viewer_output is not None:
        viewer_output.parent.mkdir(parents=True, exist_ok=True)
        viewer_output.write_text(payload, encoding="utf-8")
    return bundle


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Generate the black-hole demo data bundle."
    )
    parser.add_argument(
        "--output", type=Path, default=Path("data/generated/blackhole_demo.json")
    )
    parser.add_argument(
        "--viewer-output",
        type=Path,
        default=Path("viewer/public/data/blackhole_demo.json"),
    )
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> None:
    args = parse_args(argv)
    bundle = write_bundle(args.output, viewer_output=args.viewer_output)
    companion_count = len(bundle["companions"])
    print(f"Wrote black-hole demo bundle ({companion_count} companions) to {args.output}")
    if args.viewer_output is not None:
        print(f"Wrote viewer copy to {args.viewer_output}")


if __name__ == "__main__":
    main()
