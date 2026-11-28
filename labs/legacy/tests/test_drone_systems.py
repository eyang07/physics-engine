from __future__ import annotations

import json

import numpy as np

from labs.legacy.export import (
    DRONE_DISTURBANCE_FAN_SCHEMA_VERSION,
    DRONE_SYSTEMS_SCHEMA_VERSION,
    validate_drone_systems_trajectory,
)
from labs.legacy.verification.ir import RegionGeometrySpec
from scripts.example_specs import DRONE
from scripts.generate_drone import generate_drone_trajectory, write_drone_trajectory
from engine.export.manifest import system_entry
from systems.drone_point_mass import DEFAULT_DISTURBANCE, DroneParams


def test_drone_systems_trajectory_exports_measured_geometry() -> None:
    trajectory = generate_drone_trajectory()

    assert trajectory.state_names == ("q1", "q2", "q3", "v1", "v2", "v3")
    assert trajectory.states.shape == (33, 6)
    assert np.allclose(np.diff(trajectory.time), 0.25)
    assert trajectory.series is not None
    assert set(trajectory.series) == {"safety_margin", "control_magnitude"}
    assert len(trajectory.series["safety_margin"]) == len(trajectory.time)
    assert len(trajectory.series["control_magnitude"]) == len(trajectory.time)
    assert min(trajectory.series["safety_margin"]) > 0.0
    assert trajectory.metadata is not None
    assert trajectory.metadata["rigor"] == "measured"
    assert trajectory.metadata["rendererHints"]["schemaVersion"] == "render-hints/v1"
    assert trajectory.metadata["rendererHints"]["referenceGeometry"][0]["kind"] == (
        "droneGeofenceBox"
    )
    assert trajectory.metadata["rendererHints"]["referenceGeometry"][1]["kind"] == (
        "droneObstacleCylinder"
    )
    assert {record["name"] for record in trajectory.metadata["seriesMetadata"]} == {
        "safety_margin",
        "control_magnitude",
    }
    assert all(
        record["rigor"] == "measured"
        for record in trajectory.metadata["seriesMetadata"]
    )
    assert trajectory.metadata["events"]
    event = trajectory.metadata["events"][0]
    assert event["kind"] == "guard-band-control"
    assert event["rigor"] == "measured"
    assert event["series"] == "control_magnitude"
    assert event["sampleIndex"] == 24

    geometry = trajectory.metadata["droneGeometry"]
    assert geometry["schemaVersion"] == DRONE_SYSTEMS_SCHEMA_VERSION
    assert geometry["rigor"] == "measured"
    assert geometry["geofence"]["bounds"] == {
        "q1": [-1.0, 1.0],
        "q2": [-1.0, 1.0],
        "q3": [0.0, 2.0],
    }
    assert geometry["obstacle"]["rigor"] == "measured"
    assert len(geometry["regionGeometry"]) == 4
    assert {item["regionId"] for item in geometry["regionGeometry"]} == {
        "safe-geofence-and-keepout",
        "initial-inner-and-standoff",
        "domain-geofence-box",
        "domain-keep-out",
    }
    assert all(item["rigor"] == "measured" for item in geometry["regionGeometry"])

    validate_drone_systems_trajectory(trajectory)


def test_drone_disturbance_fan_is_measured_one_step_reachable_set() -> None:
    trajectory = generate_drone_trajectory()
    params = DroneParams()

    fan = trajectory.metadata["disturbanceFan"]
    assert fan["schemaVersion"] == DRONE_DISTURBANCE_FAN_SCHEMA_VERSION
    assert fan["rigor"] == "measured"
    assert fan["kind"] == "tier3-one-step-reachable"
    assert fan["disturbanceBound"] == DEFAULT_DISTURBANCE.bound
    # One reachable set per sample that has a successor (all but the last).
    assert len(fan["samples"]) == trajectory.states.shape[0] - 1
    assert [entry["sampleIndex"] for entry in fan["samples"]] == list(range(trajectory.states.shape[0] - 1))

    # The reachable set is exactly the axis-aligned rectangle centered on the
    # nominal successor with half-width dt^2/2 * w on each axis (the matched
    # additive disturbance box mapped one step forward).
    half_width = params.timestep**2 / 2 * DEFAULT_DISTURBANCE.bound
    for entry in fan["samples"]:
        vertices = np.asarray(entry["vertices"])
        assert vertices.shape == (4, 2)
        centroid = vertices.mean(axis=0)
        assert np.allclose(centroid, entry["nominalSuccessor"], atol=1e-9)
        assert np.allclose(vertices.max(axis=0) - vertices.min(axis=0), 2 * half_width, atol=1e-9)

    validate_drone_systems_trajectory(trajectory)


def test_drone_region_geometry_round_trips_through_json(tmp_path) -> None:
    output = tmp_path / "drone.json"
    viewer_output = tmp_path / "viewer" / "drone.json"
    trajectory = write_drone_trajectory(output, viewer_output=viewer_output)

    assert output.exists()
    assert viewer_output.exists()
    payload = json.loads(output.read_text(encoding="utf-8"))
    region_geometry = payload["metadata"]["droneGeometry"]["regionGeometry"]
    parsed = tuple(RegionGeometrySpec.from_dict(item) for item in region_geometry)

    assert len(parsed) == len(trajectory.metadata["droneGeometry"]["regionGeometry"])
    assert all(geometry.rigor == "measured" for geometry in parsed)


def test_drone_manifest_registration() -> None:
    entry = system_entry(DRONE)

    assert entry["id"] == "drone"
    assert entry["systemKind"] == "discrete-controlled"
    assert entry["dataPath"] == "/data/drone.json"
    assert entry["lenses"] == ["droneGeofence"]
    assert entry["projections"]["embedding3d"] == ["q1", "q2", "q3"]
