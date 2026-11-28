# Frontend Status

The frontend is a Vite/TypeScript viewer. It consumes Python-generated manifest
and trajectory data; it must not re-derive physics.

## Layout

Lab-only views live under `viewer/src/labs/`: the EVENT HORIZON demo
(`labs/blackhole/`, entry `viewer/blackhole.html`), the Fourier Lab
(`labs/fourier/`), and the covariant-EM, twin-paradox, scalar-field-density and
wavefront canvases/readouts. Everything else, including the spacetime canvas
(it also renders the core relativistic-particle-in-a-potential system) and the
generic scalar/vector field canvases, stays in `viewer/src/`. `vite.config.ts`
builds both `index.html` and `blackhole.html`.

## Current Capabilities

- Systems workbench shell: top bar, About dialog, always-visible system
  catalog, visualization stage, and inspector. The app boots straight into the
  Systems workbench.
- Parameter-family switch: for systems exporting manifest `variants` (e.g. the
  Lorenz rho family and ideal-spring stiffness family), the inspector loads each
  backend-generated variant's data in place.
- A lazy Fourier Learning Lab domain mounted entirely by TypeScript and directly
  addressable at `#fourier`. It renders four backend-generated lessons on the
  shared dark-stage design language (compact lesson rail, dominant animated
  canvas, transport scrub, contextual inspector) with KaTeX captions,
  reduced-motion behavior, and mobile layouts. See `docs/FOURIER_LAB.md`.
- Mathematical structure panels for symbolic backend exports.
- Diagnostics panel for exported phase-space structure: finite-time Lyapunov
  estimate, Poincare-section crossings, per-invariant conservation-drift lanes,
  and measured geodesic-deviation lanes where exported.
- 2D canvas lenses for pendulum, effective-potential views, normal modes,
  wave/string systems, Poincare sections, scalar fields, vector fields,
  wavefront/ray bundles, and spacetime diagrams.
- Three.js scenes for configuration-space, phase-space, orbit, field, spring,
  attitude, rigid-body, N-body, membrane, and attractor views.
- Rigid-body lenses driven by exported geometry: the heavy symmetric top's
  attitude playback and the free asymmetric top's polhode lens both render
  backend-exported attitude/geometry data.
- N-body orbit lens: per-body trails and live markers, framed on exported
  center-of-mass data, with backend-generated variants loading in place.
- Normal-mode lens: exported mode shapes, frequencies, and superposition scrub
  are rendered without solving the eigenproblem in the browser.
- Measured overlay channels: derived-series lanes (extra `trajectory.series`
  entries described by `metadata.seriesMetadata`, e.g. the drone's
  `safety_margin` / `control_magnitude` and the Kepler / bead-on-hoop
  `kinetic_energy` / `potential_energy`) and `metadata.events` markers (e.g. the
  drone's guard-band-firing events) are backend-sampled evidence tagged
  `rigor="measured"`. The viewer renders these verbatim: it must not recompute
  them and must never present them as certified or proved. Contract in
  `docs/BACKEND.md`.
- Renderer-hint-based camera framing and a fit-to-system reset control.
- Playwright visual regression coverage for all examples and fit-to-system
  behavior on desktop/mobile.

### Render pipeline & presentation (FE-080–FE-090)

- **Stage core** (`render/stage.ts`): the shared renderer/scene/camera/
  controls/lights, with ACES filmic tone mapping, explicit sRGB output, and
  image-based lighting from a PMREM'd RoomEnvironment
  (`render/environment.ts`) balanced against the analytic lights.
- **Post-processing** (`render/post.ts`): half-resolution UnrealBloom (high
  threshold — only emissive elements glow) + FXAA + OutputPass + a
  premultiply-alpha pass that keeps the transparent stage compositing
  correctly; toggleable quality flag, off under `prefers-reduced-motion`.
- **System adapters** (`render/SystemAdapter.ts`, `render/adapters/*`): every
  Three.js lens is one adapter behind a registry; `threeScene.ts` is a thin
  facade over the stage and shared marker/trail/flow plumbing.
- **Fat-line trails** (`render/Trail.ts`): pixel-width Line2 motion trails
  with quadratic head fade; per-body N-body trails; node-side unit tests.
- **Camera rig** (`render/CameraRig.ts`): hero/top/phase/follow presets with
  damped transitions, plus a slow idle auto-orbit that user interaction
  disarms (replaces the old per-mode sway hack).
- **Invariant HUD** (`render/InvariantHUD.ts`): collapsible corner readout of
  every exported `Trajectory.series` channel — sparkline, playhead dot, live
  value; nothing recomputed.
- **Timeline** (`playback/Timeline.ts`): scrubber + wrapped-time readout over
  the exported span, 0.25× slow-mo, ramped clock speed.
- **Capture + cinematic** (`render/capture.ts`): PNG screenshot and WebM
  recording of the live canvas; a chrome-off cinematic mode (Esc exits).
- **Drone flagship** (`render/adapters/drone.ts`, `render/RegionMesh.ts`,
  `render/DroneConstraintDock.ts`): exported geofence/keep-out region meshes
  labeled "measured", guard-band rollout + thrust-event glyphs, margin HUD.
  FE-092 adds the Tier-3 disturbance "fan" — the backend-exported one-step
  reachable successor set (`metadata.disturbanceFan`) rendered at the playhead
  — and a self-contained constraint dock: a measured constraint list plus a
  top-down (q1, q2) phase inset where selecting a constraint emphasizes its 3D
  geometry and inset locus. The dock stays inside the Systems view (no
  Verification cross-link). See `docs/demos/drone.md`.

Flagship demo notes live in `docs/demos/` (drone, kepler, double-pendulum,
geodesic), each stating what is shown, its rigor labels, and MVP vs stretch.

## Verification Dossier

The Verification domain is a clean React island mounted behind a single boundary
at `#verificationDomain` (lazy chunk, no Systems bundle impact). It renders all
12 exported verification problems from the `verification-problem/v4` schema under
`viewer/public/data/verification/`, regenerable via
`uv run python -m scripts.generate_verification_problems`.

Capabilities shipped (FE-073–FE-079):

- **Docket rail** — typeset catalog of all problems with rung glyphs and
  obligation/candidate counts; collapses to a horizontal scroll strip below
  1040 px.
- **Masthead** — problem title, model-id, claim-status line, and the
  **certification scale** (horizontal four-rung rigor gauge from ① measured to
  ④ proved, with the gap to higher rungs drawn explicitly).
- **State-space figure** — light-paper canvas showing the safe set, barrier
  sublevel contours, controlled rollout, and worst sampled point; driven by a
  shared `PlaybackClock`; selected obligation is highlighted.
- **Playback bar** — shared scrubber that drives the figure and certificate
  traces.
- **Obligation table** — theorem-environment rows: claim as math (KaTeX),
  assumptions, signed margin, and status badge in its semantic hue; row
  selection links to the figure.
- **SMT conditions** (`SmtConditionTable.tsx`, v4 problems only) — one plain
  table per claim: condition meaning, logic, Z3 and cvc5 verdicts, the
  standing exported by Python, and a download link to each `.smt2` file in the
  package. Rendering only; the standing is never recomputed in TypeScript.
- **Certificate traces** — small-multiple sparklines per candidate on a shared
  playhead.
- **Appendix** — collapsed `<details>` IR: dynamics, regions, candidates,
  assumptions, certified enclosures with rational strings verbatim, and
  package download links.
- **Honesty spine** — `status.ts` is the single source of claim/obligation
  standing, rung, and copy; claim status is the minimum across obligations;
  nothing reads as "proved" or "guaranteed" from the current data.
- **Quality floor** — AA contrast on paper, visible keyboard focus rings,
  `prefers-reduced-motion` applied to all CSS transitions.

Backend verification IR/export support is documented in `docs/BACKEND.md`.

## Scope

- In: manifest-driven rendering, controls, lens polish, diagnostics display,
  visual regression coverage, frontend ergonomics, and viewer-only styling.
- Out: physics derivation, solver behavior, new systems, export-contract design,
  generated data shape, backend diagnostics, and proof discharge. Those belong in
  `docs/BACKEND.md`.

The Fourier Lab follows the same boundary: TypeScript selects frames and draws
exported arrays but does not compute coefficients, transforms, convolution
integrals, or `L2` norms.

## Checks

Build/type-check (or `make viewer` from the repo root):

```sh
cd viewer
npm run build
```

Visual regression tests require the Vite dev server at `http://127.0.0.1:5173/`:

```sh
cd viewer && npm run dev        # in one shell
cd viewer && npm run test:visual  # in another
```

The Vite main-bundle chunk-size warning is known and non-fatal.

## Next Work

The render-pipeline/presentation program (FE-080–FE-092) is complete: stage
core, ACES+IBL, bloom/FXAA composer, adapter registry (no mode `if/else`
remains), fat-line trails, camera rig, invariant HUD, timeline, capture/
cinematic mode, and the geofenced-drone flagship (MVP + FE-092 disturbance fan
and self-contained constraint dock / phase inset).

Remaining:

- Prefer exported flow/potential descriptors everywhere as the backend adds
  them, and delete the remaining TS-side fallbacks (pendulum
  H surface, Hénon potential lift).
- Fill the remaining graceful fallbacks when their exports justify them:
  `doublePendulumMotion`, `schwarzschildOrbit` (see `docs/demos/`).

The next frontend program is Phase 5 in `task-queue.md` (one shell and design
system, typed contract, and the Lab view for SMT verdicts and traces). Until
then, verification frontend work stays driven by new backend export contracts
or Playwright-caught regressions.
