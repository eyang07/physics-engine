# Frontend Status

The frontend is a Vite/TypeScript viewer. It consumes Python-generated manifest
and trajectory data; it must not re-derive physics.

## Current Capabilities

- Systems-only workbench shell: top bar, About dialog, always-visible system
  catalog, visualization stage, and inspector. The app boots straight into the
  Systems workbench.
- Parameter-family switch: for systems exporting manifest `variants` (e.g. the
  Lorenz rho family and ideal-spring stiffness family), the inspector loads each
  backend-generated variant's data in place.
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

## Verification Dossier

The Verification domain is a clean React island mounted behind a single boundary
at `#verificationDomain` (lazy chunk, no Systems bundle impact). It renders all
12 exported verification problems from the `verification-problem/v3` schema under
`viewer/public/data/verification/`, regenerable via
`python -m scripts.generate_verification_problems`.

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

## Checks

Build/type-check:

```sh
cd viewer
npm run build
```

Visual regression tests require the Vite dev server at `http://127.0.0.1:5173/`:

```sh
cd viewer
npm run dev
cd viewer
npm run test:visual
```

The Vite main-bundle chunk-size warning is known and non-fatal.

## Next Work

Continue Systems-domain renderer work against backend-generated relativity and
electrodynamics exports. The Verification dossier rebuild (FE-073–FE-079) is
complete; further verification frontend work should be driven by new backend
export contracts or Playwright-caught regressions.
