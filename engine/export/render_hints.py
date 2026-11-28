from __future__ import annotations

from collections.abc import Mapping, Sequence
from numbers import Integral, Real
from typing import Any

import numpy as np

RENDER_HINTS_SCHEMA_VERSION = "render-hints/v1"

#: Renderer-hint vocabulary for field channels (grids and polylines) in exports.
SCALAR_FIELD_HINT = "scalar-field"
VECTOR_FIELD_HINT = "vector-field"
FIELD_LINES_HINT = "field-lines"

AxisBounds = Mapping[str, Sequence[float]]
Vector3 = Sequence[float]


def _number(value: object, *, field: str) -> float:
    if isinstance(value, bool) or not isinstance(value, Real):
        raise TypeError(f"{field} must be a real number")
    return float(value)


def _vector3(values: Vector3, *, field: str) -> list[float]:
    vector = [_number(value, field=field) for value in values]
    if len(vector) != 3:
        raise ValueError(f"{field} must contain exactly three values")
    return vector


def _bounds_pair(values: Sequence[float], *, field: str) -> list[float]:
    pair = [_number(value, field=field) for value in values]
    if len(pair) != 2:
        raise ValueError(f"{field} must contain exactly two values")
    if pair[0] > pair[1]:
        raise ValueError(f"{field} lower bound must be <= upper bound")
    return pair


def _json_value(value: object, *, field: str) -> Any:
    if isinstance(value, np.ndarray):
        return _json_value(value.tolist(), field=field)
    if isinstance(value, np.generic):
        return _json_value(value.item(), field=field)
    if isinstance(value, Integral) and not isinstance(value, bool):
        return int(value)
    if isinstance(value, Real) and not isinstance(value, bool):
        return float(value)
    if isinstance(value, str | bool) or value is None:
        return value
    if isinstance(value, Mapping):
        return {str(key): _json_value(item, field=f"{field}.{key}") for key, item in value.items()}
    if isinstance(value, Sequence):
        return [_json_value(item, field=field) for item in value]
    raise TypeError(f"{field} must be JSON-serializable")


def camera(
    *,
    position: Vector3,
    target: Vector3 = (0.0, 0.0, 0.0),
) -> dict[str, Any]:
    return {
        "position": _vector3(position, field="camera.position"),
        "target": _vector3(target, field="camera.target"),
    }


def bounds(
    *,
    x: Sequence[float] | None = None,
    y: Sequence[float] | None = None,
    z: Sequence[float] | None = None,
) -> dict[str, list[float]]:
    result: dict[str, list[float]] = {}
    for axis, axis_bounds in (("x", x), ("y", y), ("z", z)):
        if axis_bounds is not None:
            result[axis] = _bounds_pair(axis_bounds, field=f"bounds.{axis}")
    if not result:
        raise ValueError("bounds must include at least one axis")
    return result


def reference_geometry(kind: str, **properties: object) -> dict[str, Any]:
    if not kind:
        raise ValueError("reference geometry kind must be non-empty")
    return {
        "kind": kind,
        **{
            name: _json_value(value, field=f"referenceGeometry.{kind}.{name}")
            for name, value in properties.items()
        },
    }


def flow(
    kind: str,
    *,
    bounds: AxisBounds | None = None,
    **properties: object,
) -> dict[str, Any]:
    if not kind:
        raise ValueError("flow kind must be non-empty")
    result = {
        "kind": kind,
        **{name: _json_value(value, field=f"flow.{kind}.{name}") for name, value in properties.items()},
    }
    if bounds is not None:
        result["bounds"] = _json_value(bounds, field="flow.bounds")
    return result


def renderer_hints(
    *,
    bounds: AxisBounds | None = None,
    camera: Mapping[str, object] | None = None,
    reference_geometry: Sequence[Mapping[str, object]] | None = None,
    flow: Mapping[str, object] | None = None,
    viewport_bounds: AxisBounds | None = None,
    transform: Mapping[str, object] | None = None,
    **properties: object,
) -> dict[str, Any]:
    hints: dict[str, Any] = {"schemaVersion": RENDER_HINTS_SCHEMA_VERSION}
    if bounds is not None:
        hints["bounds"] = _json_value(bounds, field="rendererHints.bounds")
    if viewport_bounds is not None:
        hints["viewportBounds"] = _json_value(
            viewport_bounds,
            field="rendererHints.viewportBounds",
        )
    if camera is not None:
        hints["camera"] = _json_value(camera, field="rendererHints.camera")
    if reference_geometry is not None:
        hints["referenceGeometry"] = _json_value(
            reference_geometry,
            field="rendererHints.referenceGeometry",
        )
    if flow is not None:
        hints["flow"] = _json_value(flow, field="rendererHints.flow")
    if transform is not None:
        hints["transform"] = _json_value(transform, field="rendererHints.transform")
    for name, value in properties.items():
        hints[name] = _json_value(value, field=f"rendererHints.{name}")
    return hints
