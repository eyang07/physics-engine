from __future__ import annotations

import argparse
from pathlib import Path
from typing import Sequence

import numpy as np

from engine.export import (
    Trajectory,
    measured_event_marker,
    measured_series_record,
)
from labs.legacy.export import (
    DRONE_STATE_NAMES,
    drone_disturbance_fan_metadata,
    drone_systems_metadata,
    validate_drone_systems_trajectory,
)
from engine.export.render_hints import bounds, camera, reference_geometry, renderer_hints
from labs.legacy.scripts.export_verification_problems import drone_geofence_obstacle_problem
from scripts.generation import write_trajectory_outputs
from systems.drone_point_mass import (
    DEFAULT_DISTURBANCE,
    DEFAULT_OBSTACLE,
    DEFAULT_PLANE_INITIAL_STATE,
    DisturbanceSpec,
    DroneParams,
    ObstacleSpec,
    horizontal_plane_disturbed_successor_vertices,
    horizontal_plane_rollout,
)


def _lift_plane_rollout_to_3d(states: np.ndarray, *, altitude: float) -> np.ndarray:
    q1 = states[:, 0]
    q2 = states[:, 1]
    v1 = states[:, 2]
    v2 = states[:, 3]
    q3 = np.full_like(q1, float(altitude))
    v3 = np.zeros_like(q1)
    return np.column_stack([q1, q2, q3, v1, v2, v3])


def _sample_aligned_controls(controls: np.ndarray, *, hover_thrust: float) -> np.ndarray:
    thrust = np.column_stack(
        [
            controls[:, 0],
            controls[:, 1],
            np.full(controls.shape[0], float(hover_thrust)),
        ]
    )
    return np.vstack([thrust, thrust[-1]])


def _safety_margin(
    states: np.ndarray,
    *,
    params: DroneParams,
    obstacle: ObstacleSpec,
) -> np.ndarray:
    q1 = states[:, 0]
    q2 = states[:, 1]
    q3 = states[:, 2]
    cx, cy = obstacle.center
    obstacle_margin = np.sqrt((q1 - cx) ** 2 + (q2 - cy) ** 2) - obstacle.radius
    return np.minimum.reduce(
        [
            q1 - params.q1_bounds[0],
            params.q1_bounds[1] - q1,
            q2 - params.q2_bounds[0],
            params.q2_bounds[1] - q2,
            q3 - params.q3_bounds[0],
            params.q3_bounds[1] - q3,
            obstacle_margin,
        ]
    )


def _guard_band_events(
    *,
    time: np.ndarray,
    controls: np.ndarray,
    safety_margin: np.ndarray,
) -> list[dict[str, object]]:
    events = []
    for index, control in enumerate(controls[:-1]):
        if np.linalg.norm(control[:2], ord=2) <= 0.0:
            continue
        events.append(
            measured_event_marker(
                event_id=f"guard-band-control-{index:03d}",
                kind="guard-band-control",
                label="guard-band control",
                time=float(time[index]),
                sample_index=index,
                series="control_magnitude",
                description=(
                    "The backend guard-band controller applied nonzero horizontal "
                    "corrective thrust at this sample."
                ),
                values={
                    "control": control.astype(float).tolist(),
                    "safetyMargin": float(safety_margin[index]),
                },
            )
        )
    return events


def _disturbance_fan(
    *,
    plane_states: np.ndarray,
    altitude: float,
    params: DroneParams,
    disturbance: DisturbanceSpec,
) -> dict[str, object]:
    """The Tier-3 one-step reachable successor set from each rollout sample.

    ``plane_states`` are the ``(q1, q2, v1, v2)`` rollout states; the last has no
    successor, so the fan spans samples ``0..N-1``. Each entry is the exact
    reachable ``(q1, q2)`` rectangle under the matched disturbance box.
    """

    sample_indices: list[int] = []
    nominal_successors: list[list[float]] = []
    vertices: list[list[list[float]]] = []
    for index in range(len(plane_states) - 1):
        corner_states = horizontal_plane_disturbed_successor_vertices(
            plane_states[index],
            params=params,
            disturbance=disturbance,
        )
        sample_indices.append(index)
        nominal_successors.append([float(plane_states[index + 1][0]), float(plane_states[index + 1][1])])
        vertices.append([[float(state[0]), float(state[1])] for state in corner_states])
    return drone_disturbance_fan_metadata(
        disturbance_bound=disturbance.bound,
        altitude=altitude,
        sample_indices=sample_indices,
        nominal_successors=nominal_successors,
        vertices=vertices,
    )


def drone_renderer_hints(
    *,
    params: DroneParams,
    obstacle: ObstacleSpec,
) -> dict[str, object]:
    q1_min, q1_max = params.q1_bounds
    q2_min, q2_max = params.q2_bounds
    q3_min, q3_max = params.q3_bounds
    cx, cy = obstacle.center
    q3_mid = 0.5 * (q3_min + q3_max)

    return renderer_hints(
        bounds=bounds(x=params.q1_bounds, y=params.q3_bounds, z=params.q2_bounds),
        camera=camera(position=(2.25, 2.15, 2.65), target=(0.0, q3_mid, 0.0)),
        reference_geometry=[
            reference_geometry(
                "droneGeofenceBox",
                bounds={
                    "x": [q1_min, q1_max],
                    "y": [q3_min, q3_max],
                    "z": [q2_min, q2_max],
                },
                rigor="measured",
            ),
            reference_geometry(
                "droneObstacleCylinder",
                center=[cx, q3_mid, cy],
                radius=obstacle.radius,
                height=q3_max - q3_min,
                standoffRadius=obstacle.standoff_radius,
                rigor="measured",
            ),
        ],
    )


def generate_drone_trajectory(
    *,
    params: DroneParams = DroneParams(),
    obstacle: ObstacleSpec = DEFAULT_OBSTACLE,
    step_count: int = 32,
) -> Trajectory:
    rollout = horizontal_plane_rollout(
        params,
        initial_state=DEFAULT_PLANE_INITIAL_STATE,
        step_count=step_count,
    )
    time = rollout.steps.astype(float) * params.timestep
    altitude = 0.5 * (params.q3_bounds[0] + params.q3_bounds[1])
    states = _lift_plane_rollout_to_3d(rollout.states, altitude=altitude)
    controls = _sample_aligned_controls(
        rollout.controls,
        hover_thrust=params.hover_thrust,
    )
    safety_margin = _safety_margin(states, params=params, obstacle=obstacle)
    control_magnitude = np.linalg.norm(controls, axis=1)
    problem = drone_geofence_obstacle_problem(params=params, obstacle=obstacle)
    q1_min, q1_max = params.q1_bounds
    q2_min, q2_max = params.q2_bounds
    q3_min, q3_max = params.q3_bounds
    trajectory = Trajectory.from_arrays(
        time=time,
        states=states,
        state_names=DRONE_STATE_NAMES,
        metadata={
            "system": "drone_point_mass",
            "kind": "discrete-controlled",
            "rigor": "measured",
            "timestep": params.timestep,
            "initialState": list(DEFAULT_PLANE_INITIAL_STATE),
            "parameters": {
                "gravity": params.gravity,
                "horizontalThrust": params.horizontal_thrust,
                "verticalThrustMin": params.vertical_thrust_min,
                "verticalThrustMax": params.vertical_thrust_max,
                "horizontalBand": params.horizontal_band,
                "floorBand": params.floor_band,
                "ceilingBand": params.ceiling_band,
            },
            "rendererHints": drone_renderer_hints(params=params, obstacle=obstacle),
            "seriesMetadata": [
                measured_series_record(
                    name="safety_margin",
                    kind="safety-margin",
                    label="safety margin",
                    description=(
                        "Minimum measured distance to the geofence walls and obstacle "
                        "keep-out boundary; positive values are inside the exported "
                        "safe operating region."
                    ),
                ),
                measured_series_record(
                    name="control_magnitude",
                    kind="control-magnitude",
                    label="control magnitude",
                    description=(
                        "Euclidean norm of the backend-sampled thrust command aligned "
                        "to trajectory samples."
                    ),
                ),
            ],
            "events": _guard_band_events(
                time=time,
                controls=controls,
                safety_margin=safety_margin,
            ),
            "disturbanceFan": _disturbance_fan(
                plane_states=rollout.states,
                altitude=altitude,
                params=params,
                disturbance=DEFAULT_DISTURBANCE,
            ),
            "droneGeometry": drone_systems_metadata(
                geofence={
                    "q1": (q1_min, q1_max),
                    "q2": (q2_min, q2_max),
                    "q3": (q3_min, q3_max),
                },
                obstacle={
                    "kind": "vertical-cylinder",
                    "center": [float(obstacle.center[0]), float(obstacle.center[1])],
                    "radius": float(obstacle.radius),
                    "standoffRadius": float(obstacle.standoff_radius),
                    "height": [float(q3_min), float(q3_max)],
                    "rigor": "measured",
                },
                region_geometry=problem.region_geometry,
            ),
        },
        series={
            "safety_margin": safety_margin.astype(float).tolist(),
            "control_magnitude": control_magnitude.astype(float).tolist(),
        },
    )
    validate_drone_systems_trajectory(trajectory)
    return trajectory


def write_drone_trajectory(
    output: Path,
    *,
    viewer_output: Path | None = None,
) -> Trajectory:
    trajectory = generate_drone_trajectory()
    return write_trajectory_outputs(trajectory, output, viewer_output)


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate drone Systems trajectory data.")
    parser.add_argument("--output", type=Path, default=Path("data/generated/drone.json"))
    parser.add_argument("--viewer-output", type=Path, default=Path("viewer/public/data/drone.json"))
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> None:
    args = parse_args(argv)
    write_drone_trajectory(args.output, viewer_output=args.viewer_output)
    print(f"Wrote trajectory to {args.output}")


if __name__ == "__main__":
    main()
