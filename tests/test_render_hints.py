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
from scripts.generate_kepler_problem import kepler_renderer_hints


def _without_schema_version(hints: dict[str, object]) -> dict[str, object]:
    return {key: value for key, value in hints.items() if key != "schemaVersion"}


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
