from __future__ import annotations

from typing import Any

DERIVED_SERIES_SCHEMA_VERSION = "derived-series/v1"
EVENT_MARKERS_SCHEMA_VERSION = "event-markers/v1"


def measured_series_record(
    *,
    name: str,
    kind: str,
    label: str,
    description: str,
    units: str | None = None,
) -> dict[str, Any]:
    record: dict[str, Any] = {
        "schemaVersion": DERIVED_SERIES_SCHEMA_VERSION,
        "name": name,
        "kind": kind,
        "label": label,
        "description": description,
        "rigor": "measured",
        "source": f"trajectory.series.{name}",
    }
    if units is not None:
        record["units"] = units
    return record


def measured_event_marker(
    *,
    event_id: str,
    kind: str,
    label: str,
    time: float,
    sample_index: int,
    description: str,
    series: str | None = None,
    values: dict[str, Any] | None = None,
) -> dict[str, Any]:
    marker: dict[str, Any] = {
        "schemaVersion": EVENT_MARKERS_SCHEMA_VERSION,
        "id": event_id,
        "kind": kind,
        "label": label,
        "time": float(time),
        "sampleIndex": int(sample_index),
        "description": description,
        "rigor": "measured",
    }
    if series is not None:
        marker["series"] = series
    if values is not None:
        marker["values"] = dict(values)
    return marker
