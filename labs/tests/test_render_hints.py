from __future__ import annotations

import numpy as np
import pytest

from engine.export.render_hints import (
    RENDER_HINTS_SCHEMA_VERSION,
    bounds,
    camera,
    flow,
    reference_geometry,
    renderer_hints,
)
from scripts.generate_bead_on_hoop import bead_renderer_hints
from scripts.generate_charged_particle import charged_particle_renderer_hints
from scripts.generate_coupled_oscillators import coupled_oscillator_renderer_hints
from scripts.generate_double_pendulum import double_pendulum_renderer_hints
from scripts.generate_free_rigid_body import free_rigid_body_renderer_hints
from scripts.generate_henon_heiles import henon_renderer_hints
from scripts.generate_kepler_problem import kepler_renderer_hints
from scripts.generate_lorenz_attractor import lorenz_renderer_hints
from scripts.generate_n_body_gravity import n_body_renderer_hints
from labs.scripts.generate_scalar_field_density import scalar_field_density_renderer_hints
from labs.scripts.generate_schwarzschild import schwarzschild_renderer_hints
from scripts.generate_sphere_geodesic import sphere_renderer_hints
from labs.scripts.generate_surface_geodesic import _renderer_hints as surface_renderer_hints
from scripts.generate_symmetric_top import symmetric_top_renderer_hints
from scripts.generate_uniform_gravity import uniform_gravity_renderer_hints
from labs.scripts.generate_variable_speed_wavefront import wavefront_renderer_hints
from labs.scripts.generate_wormhole import _renderer_hints as wormhole_renderer_hints
from labs.systems.crossed_eb_drift import (
    spacetime_renderer_hints as crossed_eb_drift_hints,
)
from labs.systems.relativistic_charged_particle import (
    spacetime_renderer_hints as relativistic_charged_particle_hints,
)
from labs.systems.relativistic_cyclotron import (
    spacetime_renderer_hints as relativistic_cyclotron_hints,
)
from labs.systems.relativistic_free_particle import (
    spacetime_renderer_hints as relativistic_free_particle_hints,
)
from systems.relativistic_particle_in_potential import (
    spacetime_renderer_hints as relativistic_particle_in_potential_hints,
)
from labs.systems.surface_geodesic import sphere_surface
from labs.systems.twin_paradox import twin_renderer_hints
from labs.systems.uniform_proper_acceleration import (
    spacetime_renderer_hints as uniform_proper_acceleration_hints,
)


def _without_schema_version(hints: dict[str, object]) -> dict[str, object]:
    return {key: value for key, value in hints.items() if key != "schemaVersion"}


# A wide synthetic state array so every column-slicing builder has data.
_SYNTHETIC_STATES = np.arange(1.0, 41.0).reshape(4, 10)
_SYNTHETIC_POSITIONS = np.array(
    [[0.0, 0.0, 1.0], [0.5, -0.5, 0.8], [-0.5, 0.5, 0.6], [0.2, 0.1, 0.4]]
)
_SYNTHETIC_RAYS = np.linspace(-1.0, 1.0, 3 * 4 * 2).reshape(3, 4, 2)
_TWIN_SAMPLES = {
    "coordinateTime": [0.0, 1.0, 2.0],
    "traveler": {"points": [[0.0, 0.0], [1.0, 0.5], [2.0, 0.0]]},
}

MIGRATED_HINT_BUILDERS = {
    "free_rigid_body": lambda: free_rigid_body_renderer_hints(),
    "charged_particle": lambda: charged_particle_renderer_hints(
        _SYNTHETIC_STATES, mass=1.0, charge=-1.0, magnetic_field_z=1.0
    ),
    "henon_heiles": lambda: henon_renderer_hints(
        np.linspace(-1.0, 1.0, 5),
        np.linspace(-1.0, 1.0, 5),
        np.abs(np.linspace(-1.0, 1.0, 25)).reshape(5, 5),
    ),
    "symmetric_top": lambda: symmetric_top_renderer_hints(1.0),
    "schwarzschild": lambda: schwarzschild_renderer_hints(
        _SYNTHETIC_STATES, schwarzschild_radius=1.0
    ),
    "wavefront": lambda: wavefront_renderer_hints(
        _SYNTHETIC_RAYS, x0=-3.0, y_span=(-1.8, 1.8)
    ),
    "n_body": lambda: n_body_renderer_hints(_SYNTHETIC_STATES, 2),
    "lorenz": lambda: lorenz_renderer_hints(_SYNTHETIC_STATES),
    "uniform_gravity": lambda: uniform_gravity_renderer_hints(_SYNTHETIC_STATES),
    "sphere_geodesic": lambda: sphere_renderer_hints(1.0),
    "double_pendulum": lambda: double_pendulum_renderer_hints(1.0, 1.0),
    "surface_geodesic": lambda: surface_renderer_hints(
        sphere_surface(1.0), _SYNTHETIC_POSITIONS
    ),
    "wormhole": lambda: wormhole_renderer_hints(_SYNTHETIC_STATES, throat_radius=1.0),
    "coupled_oscillators": lambda: coupled_oscillator_renderer_hints(3),
    "scalar_field_density": lambda: scalar_field_density_renderer_hints(),
    "uniform_proper_acceleration": lambda: uniform_proper_acceleration_hints(
        _SYNTHETIC_STATES, acceleration=1.0
    ),
    "relativistic_free_particle": lambda: relativistic_free_particle_hints(
        _SYNTHETIC_STATES
    ),
    "relativistic_particle_in_potential": lambda: (
        relativistic_particle_in_potential_hints(_SYNTHETIC_STATES)
    ),
    "relativistic_charged_particle": lambda: relativistic_charged_particle_hints(
        _SYNTHETIC_STATES
    ),
    "relativistic_cyclotron": lambda: relativistic_cyclotron_hints(_SYNTHETIC_STATES),
    "crossed_eb_drift": lambda: crossed_eb_drift_hints(_SYNTHETIC_STATES),
    "twin_paradox": lambda: twin_renderer_hints(_TWIN_SAMPLES),
}


@pytest.mark.parametrize("kind", sorted(MIGRATED_HINT_BUILDERS))
def test_migrated_renderer_hints_carry_schema_tag(kind: str) -> None:
    hints = MIGRATED_HINT_BUILDERS[kind]()

    assert hints["schemaVersion"] == RENDER_HINTS_SCHEMA_VERSION
    # The schema tag is the only intentional addition; every builder still
    # emits at least one payload channel beside it.
    assert _without_schema_version(hints)


def test_render_hints_builder_tags_schema_and_normalizes_numpy_values() -> None:
    hints = renderer_hints(
        bounds=bounds(x=np.array([-1, 1])),
        camera=camera(position=np.array([1, 2, 3])),
        reference_geometry=[
            reference_geometry("radialRings", radii=np.array([0.5, 1.0])),
        ],
        flow=flow("centralAttraction", bounds=bounds(z=(-2, 2))),
    )

    assert hints["schemaVersion"] == RENDER_HINTS_SCHEMA_VERSION
    assert hints["bounds"] == {"x": [-1.0, 1.0]}
    assert hints["camera"] == {
        "position": [1.0, 2.0, 3.0],
        "target": [0.0, 0.0, 0.0],
    }
    assert hints["referenceGeometry"] == [
        {"kind": "radialRings", "radii": [0.5, 1.0]},
    ]
    assert hints["flow"] == {
        "kind": "centralAttraction",
        "bounds": {"z": [-2.0, 2.0]},
    }


def test_render_hints_builder_rejects_malformed_geometry() -> None:
    with pytest.raises(ValueError, match="exactly three"):
        camera(position=(1.0, 2.0))
    with pytest.raises(ValueError, match="lower bound"):
        bounds(x=(1.0, -1.0))
    with pytest.raises(ValueError, match="non-empty"):
        reference_geometry("")


def test_bead_renderer_hints_match_legacy_payload_with_schema_tag() -> None:
    hints = bead_renderer_hints(radius=1.0)

    assert hints["schemaVersion"] == RENDER_HINTS_SCHEMA_VERSION
    assert _without_schema_version(hints) == {
        "bounds": {"x": [-1.0, 1.0], "y": [-1.0, 1.0], "z": [-1.0, 1.0]},
        "camera": {"position": [2.35, 1.35, 2.65], "target": [0.0, 0.0, 0.0]},
        "referenceGeometry": [
            {
                "kind": "constraintHoop",
                "radius": 1.0,
                "axis": [0.0, 1.0, 0.0],
                "echoAngles": [
                    float(np.pi / 5),
                    float(2 * np.pi / 5),
                    float(3 * np.pi / 5),
                    float(4 * np.pi / 5),
                ],
            },
            {
                "kind": "rotationAxis",
                "start": [0.0, -1.18, 0.0],
                "end": [0.0, 1.18, 0.0],
            },
        ],
    }


def test_kepler_renderer_hints_match_legacy_payload_with_schema_tag() -> None:
    states = np.array(
        [
            [1.0, 0.0, 0.0, 1.0, 1.0, 0.0],
            [1.2, 1.0, 0.0, 0.8, 0.6483627670417677, 1.0097651817694757],
            [0.9, 2.0, 0.1, 1.1, -0.3745321528924282, 0.8183676841431136],
        ]
    )
    extent = float(max(np.max(np.abs(states[:, 4])), np.max(np.abs(states[:, 5])), 1.0))
    plane_radius = extent * 1.18
    flow_radius = plane_radius * 0.9

    hints = kepler_renderer_hints(states)

    assert hints["schemaVersion"] == RENDER_HINTS_SCHEMA_VERSION
    assert _without_schema_version(hints) == {
        "bounds": {
            "x": [float(np.min(states[:, 4])), float(np.max(states[:, 4]))],
            "y": [0.0, 0.0],
            "z": [float(np.min(states[:, 5])), float(np.max(states[:, 5]))],
        },
        "camera": {
            "position": [
                plane_radius * 1.35,
                plane_radius * 0.9,
                plane_radius * 1.65,
            ],
            "target": [0.0, 0.0, 0.0],
        },
        "referenceGeometry": [
            {
                "kind": "centralBody",
                "position": [0.0, 0.0, 0.0],
                "radius": plane_radius * 0.061,
            },
            {"kind": "orbitalPlane", "radius": plane_radius},
            {
                "kind": "radialRings",
                "radii": [
                    float(radius)
                    for radius in np.linspace(plane_radius * 0.28, plane_radius * 0.9, 4)
                ],
            },
            {
                "kind": "centralForceSamples",
                "radii": [
                    float(radius)
                    for radius in np.linspace(flow_radius * 0.36, flow_radius, 3)
                ],
                "angles": 8,
            },
        ],
        "flow": {
            "kind": "centralAttraction",
            "evaluation": "symbolic",
            "variables": ["x", "z"],
            "components": [
                "-mu * x / (x^2 + z^2 + softening)^exponent",
                "-mu * z / (x^2 + z^2 + softening)^exponent",
            ],
            "parameters": {
                "mu": 1.0,
                "softening": 0.18,
                "exponent": 1.25,
            },
            "bounds": {
                "x": [-flow_radius, flow_radius],
                "z": [-flow_radius, flow_radius],
            },
        },
    }
