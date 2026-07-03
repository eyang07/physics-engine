# Demo: Geofenced Drone (flagship)

A guard-band controlled point-mass drone flies a backend-computed rollout
inside an exported safe-set geofence, around an obstacle keep-out cylinder.
This is the demo that ties the Systems and Verification views together: both
render the same deterministic artifacts.

## What it shows

- **Safe-set geofence** — the exported axis-aligned box
  (`metadata.droneGeometry.geofence`), drawn as a translucent volume with edge
  lines and labeled **"safe set (measured)"**.
- **Obstacle keep-out** — the exported cylinder plus its faint standoff shell
  (the guard band the controller defends), labeled **"keep-out (measured)"**.
- **The rollout** — the exported sampled-data trajectory as a glowing live
  body with a fading fat-line trail. The viewer never integrates the drone
  dynamics; it plays back `viewer/public/data/drone.json`.
- **Guard-band thrust glyphs** — arrows at the exported `guard-band-control`
  events (`metadata.events`, BE-109), pointing along the corrective thrust the
  backend controller applied at that sample.
- **Measured margin HUD** — the exported `safety_margin` and
  `control_magnitude` series render in the invariant HUD with sparklines and a
  live playhead value; the control spike at the guard-band sample is visible
  during playback.

## Rigor

Everything on this stage is **measured**: backend-sampled geometry, events,
and series (BE-108/BE-109), tagged `rigor: "measured"` in the export. No
label, color, or copy claims proof or certification. Proof obligations for
the same system live in the Verification view's obligation table and
certification scale; the Systems lens and the Verification dossier share one
artifact (`droneGeometry.regionGeometry` mirrors the verification
`regionGeometry`).

## Files

- `viewer/src/render/adapters/drone.ts` — the lens (`droneGeofence`).
- `viewer/src/render/RegionMesh.ts` — translucent region box/cylinder.
- `viewer/src/render/InvariantHUD.ts` — the measured-series readout.
- `systems/drone_point_mass.py`, `scripts/generate_drone.py` — the backend
  source of truth (BE-108).

## MVP vs stretch

- **Shipped (MVP+)**: static geofence + obstacle + standoff shell, nominal
  rollout with trail, guard-band thrust glyphs, measured margin/control HUD,
  rigor labels.
- **Stretch (queued as FE-092)**: Tier-3 disturbance "fan" of successor
  states (needs a backend successor export) and synced
  3D ↔ 2D-phase ↔ obligation-table selection.
