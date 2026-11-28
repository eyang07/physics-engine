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
- **Tier-3 disturbance fan** (FE-092) — the exported one-step reachable
  successor set (`metadata.disturbanceFan`): a translucent rectangle with
  corner markers and spokes at the playhead showing where the drone could be
  next under the worst-case bounded wind `W = [-w, w]^2`. It is the *exact*
  reachable `(q1, q2)` set of the matched-disturbance guard-band closed loop
  (affine in the disturbance, so the box corners are its vertices), tagged
  `rigor: "measured"` — an admissible-next-state set, never a robustness proof.
- **Constraint dock** (FE-092) — a self-contained corner panel listing the
  measured constraints (geofence safe set, obstacle keep-out, disturbance
  robustness) with a top-down `(q1, q2)` phase inset synced to the playhead.
  Selecting a constraint emphasizes its 3D geometry and its inset locus. The
  dock stays inside the Systems view; it does **not** link to the Verification
  obligation table (the two domains are intentionally decoupled).

## Rigor

Everything on this stage is **measured**: backend-sampled geometry, events,
and series (BE-108/BE-109), tagged `rigor: "measured"` in the export. No
label, color, or copy claims proof or certification. Proof obligations for
the same system live in the Verification view's obligation table and
certification scale; the Systems lens and the Verification dossier share one
artifact (`droneGeometry.regionGeometry` mirrors the verification
`regionGeometry`).

## Files

- `viewer/src/labs/drone/adapter.ts` — the lens (`droneGeofence`) + fan.
- `viewer/src/labs/drone/ConstraintDock.ts` — the constraint dock + phase inset (both registered by `viewer/src/labs/galleryExtensions.ts`).
- `viewer/src/render/RegionMesh.ts` — translucent region box/cylinder.
- `viewer/src/render/InvariantHUD.ts` — the measured-series readout.
- `systems/drone_point_mass.py`, `scripts/generate_drone.py` — the backend
  source of truth (BE-108; the disturbance fan reuses the Tier-3 set-valued
  plane closed loop, `horizontal_plane_disturbed_successor_vertices`).

## Status

Complete (MVP + FE-092 stretch): static geofence + obstacle + standoff shell,
nominal rollout with trail, guard-band thrust glyphs, measured margin/control
HUD, rigor labels, the Tier-3 disturbance fan, and the self-contained
constraint dock with a synced `(q1, q2)` phase inset. Obligation-table sync was
deliberately kept inside the Systems view (a local measured-constraint dock)
rather than cross-linking the Verification workbench, per the domain-separation
rule.
