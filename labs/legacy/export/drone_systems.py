from __future__ import annotations

from collections.abc import Mapping, Sequence
from math import isfinite
from typing import Any

from engine.export.trajectory import Trajectory
from labs.legacy.verification.ir import RegionGeometrySpec

DRONE_SYSTEMS_SCHEMA_VERSION = "drone-systems/v1"
DRONE_DISTURBANCE_FAN_SCHEMA_VERSION = "drone-disturbance-fan/v1"
DRONE_DISTURBANCE_FAN_KIND = "tier3-one-step-reachable"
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


def drone_disturbance_fan_metadata(
    *,
    disturbance_bound: float,
    altitude: float,
    sample_indices: Sequence[int],
    nominal_successors: Sequence[Sequence[float]],
    vertices: Sequence[Sequence[Sequence[float]]],
) -> dict[str, Any]:
    """Tier-3 disturbance fan: the measured one-step reachable successor set.

    Each entry is the exact one-step reachable ``(q1, q2)`` position set from a
    trajectory sample under the matched additive disturbance box ``W = [-w, w]^2``
    -- an axis-aligned rectangle given by its four corner successors (see
    :func:`systems.drone_point_mass.horizontal_plane_disturbed_successor_vertices`).
    The fan lives at the rollout altitude ``q3``; the frontend renders it at the
    playhead so the spread of admissible next states moves with the drone. It is
    measured visualization metadata, not a proof or certificate.
    """

    if len(sample_indices) != len(nominal_successors) or len(sample_indices) != len(vertices):
        raise ValueError("disturbance fan inputs must be the same length")
    samples: list[dict[str, Any]] = []
    for index, successor, corner_states in zip(sample_indices, nominal_successors, vertices):
        corner_points = [[float(corner[0]), float(corner[1])] for corner in corner_states]
        if len(corner_points) != 4:
            raise ValueError("each disturbance fan entry needs four reachable-set vertices")
        samples.append(
            {
                "sampleIndex": int(index),
                "nominalSuccessor": [float(successor[0]), float(successor[1])],
                "vertices": corner_points,
            }
        )
    return {
        "schemaVersion": DRONE_DISTURBANCE_FAN_SCHEMA_VERSION,
        "rigor": "measured",
        "kind": DRONE_DISTURBANCE_FAN_KIND,
        "disturbanceBound": float(disturbance_bound),
        "altitude": float(altitude),
        "model": (
            "Matched additive acceleration disturbance w in W=[-w, w]^2 on the "
            "guard-band closed loop; each entry is the exact one-step reachable "
            "(q1, q2) successor set (an axis-aligned rectangle) from that sample."
        ),
        "note": (
            "Measured reachable set of the exported plant model; it is a set of "
            "admissible next states under bounded disturbance, not a proof or "
            "certificate of robust safety."
        ),
        "samples": samples,
    }


def _validate_disturbance_fan(fan: Mapping[str, Any]) -> None:
    if fan.get("schemaVersion") != DRONE_DISTURBANCE_FAN_SCHEMA_VERSION:
        raise ValueError("unsupported disturbanceFan schema version")
    if fan.get("rigor") != "measured":
        raise ValueError("disturbanceFan must be labeled measured")
    bound = fan.get("disturbanceBound")
    if not isinstance(bound, (int, float)) or not isfinite(bound) or bound <= 0:
        raise ValueError("disturbanceFan.disturbanceBound must be a positive number")
    samples = fan.get("samples")
    if not isinstance(samples, Sequence) or isinstance(samples, str) or not samples:
        raise ValueError("disturbanceFan.samples must be a non-empty list")
    for entry in samples:
        if not isinstance(entry, Mapping):
            raise ValueError("disturbanceFan.samples entries must be objects")
        if not isinstance(entry.get("sampleIndex"), int):
            raise ValueError("disturbanceFan sample needs an integer sampleIndex")
        nominal = entry.get("nominalSuccessor")
        if not isinstance(nominal, Sequence) or len(nominal) != 2:
            raise ValueError("disturbanceFan sample nominalSuccessor must be a 2-vector")
        corners = entry.get("vertices")
        if not isinstance(corners, Sequence) or len(corners) != 4:
            raise ValueError("disturbanceFan sample must carry four reachable-set vertices")
        for point in (nominal, *corners):
            if not isinstance(point, Sequence) or len(point) != 2:
                raise ValueError("disturbanceFan points must be 2-vectors")
            if not all(isinstance(value, (int, float)) and isfinite(value) for value in point):
                raise ValueError("disturbanceFan points must be finite")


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
    disturbance_fan = metadata.get("disturbanceFan")
    if disturbance_fan is not None:
        if not isinstance(disturbance_fan, Mapping):
            raise ValueError("drone Systems trajectory disturbanceFan must be an object")
        _validate_disturbance_fan(disturbance_fan)
