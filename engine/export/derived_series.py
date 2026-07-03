"""Measured derived-series and event-marker metadata records.

These helpers describe the *measured overlay* channels that ride alongside a
`Trajectory` so the viewer can label and render them without re-deriving physics:

- A derived series is an extra numeric lane in `trajectory.series[name]`
  (velocity, energy split, safety margin, control magnitude, ...). Each lane is
  described by a `metadata.seriesMetadata[]` record built with
  `measured_series_record` (schema `derived-series/v1`). The record names the
  lane, its `kind`/`label`/`description`, optional `units`, and points back to
  its data via `source="trajectory.series.{name}"`.
- An event is a discrete happening along the rollout (guard-band firing, closest
  approach, threshold crossing). Each is declared in `metadata.events[]` via
  `measured_event_marker` (schema `event-markers/v1`) with a `time`,
  `sampleIndex`, and optional linked `series`/`values`.

Both record kinds are tagged `rigor="measured"`: they are backend-sampled
evidence aligned to the trajectory samples, never recomputed physics in the
viewer and never a proof or certification. The `measured` tag keeps them
distinct from certified-numeric enclosures and proved results. Producers:
`scripts/generate_drone.py` (`safety_margin` / `control_magnitude` series plus
guard-band events), `scripts/generate_kepler_problem.py` and
`scripts/generate_bead_on_hoop.py` (`kinetic_energy` / `potential_energy`
energy-split series). The contract is documented in `docs/BACKEND.md`.
"""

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
