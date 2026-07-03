from __future__ import annotations

import argparse
from pathlib import Path
from typing import Sequence

import numpy as np

from engine.dynamics import FirstOrderSystem, finite_time_lyapunov, poincare_section_crossings
from engine.export import Trajectory
from engine.export.render_hints import renderer_hints
from scripts.example_specs import HENON_HEILES
from scripts.generation import generate_lagrangian_trajectory, write_trajectory_outputs
from systems.henon_heiles import build_system


def _potential(x: np.ndarray, y: np.ndarray, stiffness: float, coupling: float) -> np.ndarray:
    return 0.5 * stiffness * (x**2 + y**2) + coupling * (x**2 * y - y**3 / 3.0)


def henon_renderer_hints(grid_x: np.ndarray, grid_y: np.ndarray, potential: np.ndarray) -> dict[str, object]:
    """Return renderer metadata for the potential-surface lens."""

    x_min = float(grid_x.min())
    x_max = float(grid_x.max())
    y_min = float(grid_y.min())
    y_max = float(grid_y.max())
    value_min = float(np.nanmin(potential))
    value_max = float(np.nanmax(potential))
    return renderer_hints(
        bounds={
            "x": [x_min, x_max],
            "y": [value_min, value_max],
            "z": [y_min, y_max],
        },
        camera={
            "position": [2.7, 1.75, 3.45],
            "target": [0.0, 0.05, 0.0],
        },
        reference_geometry=[
            {
                "kind": "potentialSurface",
                "scale": [1.38, 0.95, 1.38],
                "offset": [0.0, -0.36, 0.0],
            }
        ],
        flow={
            "kind": "potentialGradient",
            "bounds": {
                "x": [x_min * 0.78, x_max * 0.78],
                "z": [y_min * 0.72, y_max * 0.72],
            },
        },
    )


def henon_poincare_section(
    time: np.ndarray,
    states: np.ndarray,
    energy: np.ndarray,
    *,
    mass: float,
) -> dict[str, object]:
    p_x = mass * states[:, 2]
    p_y = mass * states[:, 3]
    section = poincare_section_crossings(
        time,
        states,
        state_names=["x", "y", "x_dot", "y_dot"],
        coordinate="y",
        value=0.0,
        direction="positive",
        series={"H": energy},
        extra_values={"p_x": p_x, "p_y": p_y},
    )
    return {
        "name": "y_zero_upward",
        "title": "Poincare section y = 0, y_dot > 0",
        "coordinate": section.coordinate,
        "value": section.value,
        "direction": section.direction,
        "stateNames": list(section.state_names),
        "axes": ["x", "p_x"],
        "pointCount": len(section.points),
        "points": section.points,
    }


def generate_henon_heiles_trajectory(
    *,
    mass: float = 1.0,
    stiffness: float = 1.0,
    coupling: float = 1.0,
    initial_state: Sequence[float] = (0.0, 0.1, 0.48, 0.0),
    t_span: tuple[float, float] = (0.0, 70.0),
    dt: float = 0.01,
) -> Trajectory:
    system = build_system(mass=mass, stiffness=stiffness, coupling=coupling)
    trajectory = generate_lagrangian_trajectory(
        spec=HENON_HEILES,
        system=system,
        initial_state=initial_state,
        t_span=t_span,
        dt=dt,
        state_names=["x", "y", "x_dot", "y_dot"],
        physical_parameters={"m": mass, "k": stiffness, "lambda": coupling},
    )
    assert trajectory.series is not None

    x_values = trajectory.states[:, 0]
    y_values = trajectory.states[:, 1]
    span = max(
        abs(float(x_values.min())),
        abs(float(x_values.max())),
        abs(float(y_values.min())),
        abs(float(y_values.max())),
        0.75,
    ) * 1.35
    grid_x = np.linspace(-span, span, 120)
    grid_y = np.linspace(-span, span, 120)
    xx, yy = np.meshgrid(grid_x, grid_y)
    potential = _potential(xx, yy, stiffness, coupling)
    energy = np.asarray(trajectory.series["H"], dtype=float)
    first_order_system = FirstOrderSystem(
        state=(*system.q, *system.qdot),
        rhs=system.first_order_expressions(),
        parameters=(),
        time=system.time,
    )
    lyapunov = finite_time_lyapunov(first_order_system, trajectory.time, trajectory.states[:, :4])

    metadata = dict(trajectory.metadata or {})
    diagnostics = dict(metadata.get("diagnostics", {}))
    diagnostics["lyapunov"] = {
        "kind": "finite-time-largest",
        "method": "sampled-variational-jacobian",
        "series": "ftle",
        "localGrowthSeries": "lyapunov_local_growth",
        "initialTangent": lyapunov.initial_tangent.astype(float).tolist(),
        "finalTangent": lyapunov.final_tangent.astype(float).tolist(),
        "finalEstimate": lyapunov.final_estimate,
        "sampleCount": int(len(trajectory.time)),
        "timeWindow": [float(trajectory.time[0]), float(trajectory.time[-1])],
    }
    metadata.update(
        {
            "system": "henon_heiles",
            "mass": mass,
            "stiffness": stiffness,
            "coupling": coupling,
            "diagnostics": diagnostics,
            "potentialSurface": {
                "xValues": grid_x.tolist(),
                "yValues": grid_y.tolist(),
                "values": potential.tolist(),
                "energy": float(np.mean(energy)),
            },
            "poincareSections": [
                henon_poincare_section(
                    trajectory.time,
                    trajectory.states,
                    energy,
                    mass=mass,
                )
            ],
            "rendererHints": henon_renderer_hints(grid_x, grid_y, potential),
        }
    )

    return Trajectory.from_arrays(
        time=trajectory.time,
        states=trajectory.states,
        state_names=trajectory.state_names,
        metadata=metadata,
        series={
            **trajectory.series,
            "ftle": lyapunov.estimate.astype(float).tolist(),
            "lyapunov_local_growth": lyapunov.local_growth.astype(float).tolist(),
        },
    )


def write_henon_heiles_trajectory(
    output: Path,
    *,
    viewer_output: Path | None = None,
) -> Trajectory:
    trajectory = generate_henon_heiles_trajectory()
    return write_trajectory_outputs(trajectory, output, viewer_output)


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate Hénon-Heiles trajectory data.")
    parser.add_argument("--output", type=Path, default=Path("data/generated/henon_heiles.json"))
    parser.add_argument("--viewer-output", type=Path, default=Path("viewer/public/data/henon_heiles.json"))
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> None:
    args = parse_args(argv)
    write_henon_heiles_trajectory(args.output, viewer_output=args.viewer_output)
    print(f"Wrote trajectory to {args.output}")


if __name__ == "__main__":
    main()
