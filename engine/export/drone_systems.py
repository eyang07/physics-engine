from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from engine.export.trajectory import Trajectory
from engine.verification.ir import RegionGeometrySpec

DRONE_SYSTEMS_SCHEMA_VERSION = "drone-systems/v1"
DRONE_STATE_NAMES = ("q1", "q2", "q3", "v1", "v2", "v3")


def drone_region_geometry(
    region_geometry: Sequence[RegionGeometrySpec],
) -> list[dict[str, Any]]:
    return [geometry.to_dict() for geometry in region_geometry]


def drone_systems_metadata(
    *,
    geofence: Mapping[str, Sequence[float]],
    obstacle: Mapping[str, object],
    region_geometry: Sequence[RegionGeometrySpec],
) -> dict[str, Any]:
    return {
        "schemaVersion": DRONE_SYSTEMS_SCHEMA_VERSION,
        "rigor": "measured",
        "geofence": {
            "kind": "axis-aligned-box",
            "bounds": {axis: [float(values[0]), float(values[1])] for axis, values in geofence.items()},
            "rigor": "measured",
        },
        "obstacle": dict(obstacle),
        "regionGeometry": drone_region_geometry(region_geometry),
        "note": (
            "Systems-view drone geometry is measured visualization metadata "
            "shared with verification regionGeometry; it is not a proof or certificate."
        ),
    }


def validate_drone_systems_trajectory(trajectory: Trajectory) -> None:
    if trajectory.state_names != DRONE_STATE_NAMES:
        raise ValueError("drone Systems trajectory has unexpected state names")
    if trajectory.metadata is None:
        raise ValueError("drone Systems trajectory must carry metadata")
    metadata = trajectory.metadata
    if metadata.get("rigor") != "measured":
        raise ValueError("drone Systems trajectory must be labeled measured")
    drone_geometry = metadata.get("droneGeometry")
    if not isinstance(drone_geometry, Mapping):
        raise ValueError("drone Systems trajectory must carry droneGeometry")
    if drone_geometry.get("schemaVersion") != DRONE_SYSTEMS_SCHEMA_VERSION:
        raise ValueError("unsupported droneGeometry schema version")
    if drone_geometry.get("rigor") != "measured":
        raise ValueError("droneGeometry must be labeled measured")
    region_geometry = drone_geometry.get("regionGeometry")
    if not isinstance(region_geometry, Sequence) or isinstance(region_geometry, str):
        raise ValueError("droneGeometry.regionGeometry must be a list")
    if not region_geometry:
        raise ValueError("droneGeometry.regionGeometry must not be empty")
    for item in region_geometry:
        if not isinstance(item, Mapping):
            raise ValueError("droneGeometry.regionGeometry entries must be objects")
        RegionGeometrySpec.from_dict(item)
