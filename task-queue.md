# Task Queue

This file is the shared implementation queue for coding agents working in this
repository. Tasks are ranked in the order they should be attempted, with the
most immediately implementable task first in each section.

## Agent Workflow

- Pick exactly one task from either the frontend or backend queue.
- Before editing, verify that the task still matches the current repository
  state and does not duplicate uncommitted work.
- Keep the Python-to-TypeScript boundary intact: Python computes and exports;
  TypeScript renders generated data.
- When the task is complete, remove it from this queue in the same change.
- Do not add tasks for generated data under `data/generated/` or
  `viewer/public/data/*.json`.

## Task Format

Each task should use this structure:

```md
1. **TASK-ID: Short imperative title**
   - Goal: One sentence describing the outcome.
   - Scope: Main files or modules expected to change.
   - Acceptance: Concrete checks, tests, or visible behavior that prove the task
     is done.
```

Tasks below also carry Type / Deps / Notes / Check / Risk / Reviewer lines. The
theme of the current program is **frontend rendering/animation quality**, plus
the minimal backend export additions needed for *truthful* visualization. See
"Design Context & Rationale" at the end of this file for the why behind each
task. Guardrails: no rewrite, no faked physics, no frontend-fabricated
verification claims, keep mathematical data and render hints in separate tagged
schema channels, no heavy new dependencies (three.js post-processing is already
vendored), and existing examples must keep working (visual-regression parity
before any intentional re-baseline).

## Recommended First Batch

Assign these first (biggest visual gain, lowest backend risk, no speculative
black-hole physics). Order matters — later items depend on earlier ones:
**FE-080 → FE-081 → FE-082 → FE-085 → FE-083 → FE-088 → FE-087 → BE-107.**
The remaining tasks (FE-084, FE-086, FE-089, FE-090, FE-091/DOC, BE-108,
BE-109, BE-110) follow once their dependencies land.

## Frontend Queue

1. **FE-080: Extract renderer stage core**
   - Goal: Move renderer/scene/camera/controls/lights out of `threeScene.ts`
     into a `render/stage.ts` with **no visual change yet** (pure refactor that
     unblocks the rest of the program).
   - Scope: `viewer/src/render/stage.ts` (new), `viewer/src/threeScene.ts`.
   - Acceptance: `npm run build` clean; `npm run test:visual` baselines
     unchanged; `ThreeScene.render(state, elapsed, index)` signature preserved so
     `main.ts` is untouched.
   - Type: frontend. Deps: none. Risk: medium. Reviewer: stronger.
   - Check: `cd viewer && npm run build && npm run test:visual`.

2. **FE-081: ACES tone mapping + IBL environment**
   - Goal: Set `toneMapping = ACESFilmicToneMapping`, `toneMappingExposure ≈ 1.0`,
     an explicit `outputColorSpace = SRGBColorSpace`, and add image-based lighting
     via `RoomEnvironment` + `PMREMGenerator` so `MeshStandardMaterial`
     metalness/roughness actually reflect something. Single largest quality jump.
   - Scope: `viewer/src/render/stage.ts`, `viewer/src/render/environment.ts`
     (new).
   - Acceptance: metallic/reference surfaces show reflections; no NaN/black
     frames; visual baselines re-based intentionally with a note.
   - Type: frontend. Deps: FE-080. Risk: medium. Reviewer: stronger.
   - Check: `cd viewer && npm run build && npm run test:visual`.

3. **FE-082: Bloom + SMAA post-processing composer**
   - Goal: Add an `EffectComposer` with `RenderPass` + a low-strength/low-threshold
     `UnrealBloomPass` + `SMAAPass` (or FXAA), behind a quality flag; respect
     `prefers-reduced-motion`. This is the "beautiful" look from the reference
     video. All passes are already vendored under
     `node_modules/three/examples/jsm/postprocessing/`.
   - Scope: `viewer/src/render/stage.ts`, `viewer/src/render/post.ts` (new).
   - Acceptance: emissive marker/central body glow subtly; FPS acceptable at
     `dpr ≤ 2`; toggling quality off restores the plain render.
   - Type: frontend. Deps: FE-081. Risk: medium. Reviewer: stronger.
   - Check: `cd viewer && npm run build && npm run test:visual` + manual FPS
     sanity.

4. **FE-085: Reusable Trail primitive**
   - Goal: Add `render/Trail.ts` — a fat-line (`Line2`/`LineMaterial`) or
     additive-glow trail with head fade, replacing `makeFadingTrail`
     (`LineBasicMaterial.linewidth` is ignored on most platforms, so current
     trails are thin/aliased). Immediate orbit/attractor upgrade.
   - Scope: `viewer/src/render/Trail.ts` (new); adapters/scenes that used trails
     (incl. N-body per-body trails).
   - Acceptance: trails visibly thicker/smoother; N-body per-body trails intact.
   - Type: frontend. Deps: FE-080. Risk: low. Reviewer: cheap.
   - Check: `cd viewer && npm run build && npm run test:visual` + a unit test on
     trail buffer length/fade.

5. **FE-083: System visual-adapter interface + registry**
   - Goal: Define a `SystemAdapter` interface (`build(ctx)`, `update(frame)`,
     `cameraDefault()`, `dispose()`) and convert the 13-branch `if/else` on
     `ThreeMode` (in both `setVisualization()` and `render()`) into a registry
     lookup; port **2** adapters (pendulumHamiltonian, kepler) as the pattern.
     Unblocks per-system polish and the drone demo with no backend change.
   - Scope: `viewer/src/render/SystemAdapter.ts` (new),
     `viewer/src/render/adapters/*` (new), `viewer/src/rendererRegistry.ts`,
     `viewer/src/threeScene.ts`.
   - Acceptance: the two ported modes are visually identical; all other modes
     still work via the legacy path.
   - Type: frontend. Deps: FE-080. Risk: medium. Reviewer: stronger.
   - Check: `cd viewer && npm run build && npm run test:visual`.

6. **FE-088: Invariant HUD from exported series**
   - Goal: Add `render/InvariantHUD.ts` — a compact, collapsible corner HUD
     (energy/invariant/margin) driven entirely by `Trajectory.series` (already
     exported). Honest overlays, no backend change.
   - Scope: `viewer/src/render/InvariantHUD.ts` (new), `viewer/index.html` slot,
     `viewer/src/main.ts`.
   - Acceptance: shows only exported series (never recomputed); hidden in
     cinematic mode.
   - Type: frontend. Deps: FE-080. Risk: low. Reviewer: cheap.
   - Check: `cd viewer && npm run build && npm run test:visual`.

7. **FE-087: Shared Timeline (scrub + time readout) in Systems view**
   - Goal: Add `playback/Timeline.ts` — a scrubber + time readout wired to
     `sampleTrajectory`, plus a slow-mo (0.25×) toggle and speed ramping.
     Promotes the Verification `PlaybackBar` concept into a shared engine.
   - Scope: `viewer/src/playback/Timeline.ts` (new), `viewer/index.html`,
     `viewer/src/main.ts`, `viewer/src/playback.ts` (`PlaybackClock` ramping).
   - Acceptance: dragging seeks the trajectory; slow-mo halves speed; play/pause
     unchanged; Verification playback unaffected.
   - Type: frontend. Deps: none (uses `playback.ts`). Risk: low. Reviewer: cheap.
   - Check: `cd viewer && npm run build` + a `viewer/tests/domain-switch.spec.ts`
     style spec.

8. **FE-084: Port remaining visual adapters**
   - Goal: Move each remaining `make*Group` + its `render()` branch into a
     `SystemAdapter`, deleting the `if/else` chain from `threeScene.ts`. Splittable
     per-system so cheap workers can take one adapter at a time.
   - Scope: `viewer/src/render/adapters/*`, `viewer/src/threeScene.ts`.
   - Acceptance: per-mode visual parity; the `threeScene.ts` mode `if/else` is
     gone.
   - Type: frontend. Deps: FE-083. Risk: low–medium. Reviewer: cheap per adapter.
   - Check: `cd viewer && npm run build && npm run test:visual`.

9. **FE-086: CameraRig with cinematic presets + remove sway hack**
   - Goal: Add `render/CameraRig.ts` with named presets (`hero`, `top`, `phase`,
     `follow`) and smooth tweened (damped) transitions; replace the per-mode
     `this.root.rotation.y = Math.sin(elapsed…)` idle sway with an optional slow
     auto-orbit that disables on user interaction and re-arms after idle.
   - Scope: `viewer/src/render/CameraRig.ts` (new), `viewer/src/render/stage.ts`,
     adapters' `cameraDefault()`.
   - Acceptance: fit-to-system reset still works; no `root.rotation.y` sway
     remains; preset transitions are smooth.
   - Type: frontend. Deps: FE-080, FE-083. Risk: medium. Reviewer: stronger.
   - Check: `cd viewer && npm run build && npm run test:visual`.

10. **FE-089: Screenshot + cinematic mode**
    - Goal: Add `render/capture.ts` — PNG screenshot (uses the already-set
      `preserveDrawingBuffer: true`) and an optional `MediaRecorder` WebM capture,
      plus a debug↔cinematic toggle that hides HUD/labels/controls for capture.
    - Scope: `viewer/src/render/capture.ts` (new), `viewer/index.html`,
      `viewer/src/main.ts`.
    - Acceptance: capture returns a PNG blob; cinematic mode hides
      HUD/controls/labels.
    - Type: frontend. Deps: FE-082, FE-088. Risk: low. Reviewer: cheap.
    - Check: `cd viewer && npm run build` + manual.

11. **FE-090: 3D drone geofence adapter (flagship)**
    - Goal: Add `render/adapters/drone.ts` — geofence box + obstacle cylinder as
      translucent region meshes, the drone as a live glowing body with a trail,
      guard-band thrust arrows when firing, a per-axis safety-margin HUD, and a
      cinematic flythrough camera. Ties Systems + Verification together.
    - Scope: `viewer/src/render/adapters/drone.ts` (new),
      `viewer/src/render/RegionMesh.ts` (new).
    - Acceptance: renders exported region geometry + rollout; labels read
      "safe set (measured)"; nothing reads as "proved"; links to the existing
      obligation table / certification scale.
    - Type: frontend/demo. Deps: FE-084, FE-085, FE-088, BE-108, BE-109. Risk:
      medium. Reviewer: stronger (honesty review required).
    - Check: `cd viewer && npm run build && npm run test:visual`.
    - MVP: static geofence box + obstacle + drone trail on the nominal rollout.
      Stretch: Tier-3 disturbance "fan" of successors, thrust glyphs, synced
      3D ↔ 2D-phase ↔ obligation selection.

12. **FE-091 (DOC): Flagship demo READMEs + presentation notes**
    - Goal: Write `docs/demos/*.md` for drone / kepler / double-pendulum /
      geodesic: what each shows, MVP vs stretch, and rigor labels.
    - Scope: `docs/demos/*.md` (new), `docs/FRONTEND.md` ("Next Work" update).
    - Acceptance: each doc cites real files; `docs/FRONTEND.md` reflects this
      program.
    - Type: docs. Deps: FE-090. Risk: low. Reviewer: cheap.
    - Check: docs review.

## Backend Queue

1. **BE-108: Export drone viewer trajectory + region geometry for Systems**
   - Goal: Emit a Systems-consumable drone trajectory plus 3D geofence/obstacle
     geometry, reusing the verification `regionGeometry` (grids + boundary
     polylines) so Systems and Verification share one artifact
     (`VISION.md` §11.3).
   - Scope: `scripts/` (new drone systems generator), an export helper in
     `engine/export/`.
   - Acceptance: deterministic JSON; round-trip/validation test; rigor labeled
     `measured`.
   - Type: backend/schema. Deps: BE-107. Risk: medium. Reviewer: stronger.
   - Check: `pytest -q` + `python -m scripts.generate_all_examples`.

2. **BE-109: Optional derived series (margin, control, energy split) + events**
   - Goal: Let generators optionally sample safety margin (signed distance to
     unsafe set), control-input magnitude (drone), kinetic/potential energy
     split, and an `metadata.events` marker list (unsafe-set entry / Poincaré
     crossing times) — all tagged `measured`, via the existing
     `Trajectory.series` channel (no contract change needed).
   - Scope: relevant `scripts/generate_*`, `engine/export/manifest.py` usage.
   - Acceptance: series/events present and labeled `measured`; the viewer can draw
     them without any TS recomputation.
   - Type: backend. Deps: none. Risk: low–medium. Reviewer: stronger.
   - Check: `pytest -q tests/test_manifest.py`.

3. **BE-110: Export phase-flow fields as hints (retire TS-side ODEs)**
   - Goal: Export the advected vector field for the pendulum / charged-particle /
     Kepler flows as a `flow` hint (bounds + sampled field or a closed-form
     descriptor tagged `evaluation: symbolic`) so the viewer stops hardcoding the
     ODE (`threeScene.ts:290`, `pendulumHamiltonian`/`PENDULUM_GRAVITY` at
     `threeScene.ts:48,220`, `henonPotential` at `threeScene.ts:1002`).
   - Scope: `scripts/generate_*`, `engine/export/render_hints.py`.
   - Acceptance: viewer flow reads the hint; the follow-up FE task removes the
     hardcoded ODE/potential from `threeScene.ts`.
   - Type: schema. Deps: BE-107. Risk: medium. Reviewer: stronger.
   - Check: `pytest -q` + `cd viewer && npm run build`.

---

## Design Context & Rationale

Reference material behind the tasks above (previously `docs/physics-engine-improvement-plan.md`).
Vision reference for *visual ambition*: high-quality physics animation (e.g. the
black-hole simulation video) — beautiful animation, cinematic camera, strong
rendering — while staying mathematically serious and honest about rigor. The
reference is inspiration, **not** a mandate to build black-hole physics.

### What is already good (preserve this)
- **Backend layering** is clean and correct: `engine/mechanics`, `engine/dynamics`,
  `engine/verification`, `engine/numerics`, `engine/export`; thin symbolic
  `systems/`; thin `scripts/` generators. Symbolic-first: `manifest.py` derives
  Lagrangian/Hamiltonian/Euler–Lagrange/Noether as LaTeX; `SystemSpec.series()`
  samples *declared* conserved quantities so the viewer never recomputes them.
- **Rigor discipline** (`VISION.md` §7 ladder) is enforced in code and copy;
  `engine/export/verification_package.py` is a real, round-trip-tested bundle.
- **Drone flagship backend** (`systems/drone_point_mass.py`) is unusually
  complete (exact ZOH sampled-data dynamics, guard-band feedback, decoupled
  axes, Tier-2 obstacle keep-out, Tier-3 disturbance-robust set-valued dynamics).
- **`Trajectory` contract** (`engine/export/trajectory.py`): `time`, `states`,
  authoritative `state_names`, optional `metadata`, `series`, `orientation`.
- **Frontend primitives worth keeping:** `viewer/src/flow.ts` `FlowField`
  (particle-advection field — the strongest rendering idea, designed to scale);
  `viewer/src/fieldSurface.ts` `FieldSurface`; `viewer/src/design/colormaps.ts`
  (viridis/magma/twilight + `scalarScale`/`bodyPalette`);
  `viewer/src/design/theme.ts` + `tokens.css` (single design-token source).
- **Verification domain** (`viewer/src/verification/`): a well-structured React
  island (`Masthead`, `DocketRail`, `StateSpaceFigure` Canvas2D, `ObligationTable`,
  `CertificateTraces`, `Appendix`) with `status.ts` as the single honesty spine;
  renders 12 problems from `verification-problem/v3`. Keep Systems and
  Verification as separate views that share deterministic artifacts.

### Key problems the tasks address
- **No modern render pipeline.** `threeScene.ts:1381` builds a bare
  `WebGLRenderer` — no tone mapping, no explicit `outputColorSpace`, no IBL/env,
  **no post-processing** (only `preserveDrawingBuffer` appears in `src/`).
  Lighting is one `HemisphereLight` + one `DirectionalLight`
  (`threeScene.ts:1401`); `MeshStandardMaterial` with no env map reads flat. This
  is the biggest gap vs. the reference. → FE-081, FE-082.
- **`threeScene.ts` is a 1,870-line monolith** with a 13-branch `if/else` on
  `ThreeMode` in both `setVisualization()` and `render()`; no per-system adapter
  interface. This blocks nearly every other frontend improvement. → FE-080,
  FE-083, FE-084.
- **Trails are thin aliased GL lines** (`makeFadingTrail`/`lineFromPoints` use
  `LineBasicMaterial`). → FE-085.
- **Idle-motion hack:** per-mode `root.rotation.y = Math.sin(elapsed…)` fights
  user orbit and isn't a real camera system. → FE-086.
- **No timeline scrub / capture / cinematic mode in Systems view** (only
  play/pause + speed slider), despite Verification already having a `PlaybackBar`
  and `preserveDrawingBuffer: true` already being set. → FE-087, FE-089.
- **Physics recomputed in TypeScript** (boundary smell): `pendulumHamiltonian`/
  `PENDULUM_GRAVITY` (`threeScene.ts:48,220`), the pendulum phase-flow ODE
  (`threeScene.ts:290`), `henonPotential` (`threeScene.ts:1002`). → BE-110.
- **Renderer hints are hand-authored per generator** with no versioned/typed
  contract in `engine/export/`. → BE-107.
- **`series` carries only conserved quantities** — no velocity/accel/force/
  energy-split/margin/event channels for honest overlays. → BE-109.
- **No safe-set/region geometry in the Systems view** (only 2D in Verification),
  so the drone flagship has no 3D visualization. → BE-108, FE-090.

### Visual design direction
Identity: a **clean scientific instrument** with *selective* game-engine polish —
mathematically serious, never arcade ("orbital-mechanics console / observatory
readout"). Keep the ink-900 dark base + amber accent (`--accent #f0b46a`) + cool
teal (`--cool`) from `tokens.css`; reserve amber for the live object, teal for
reference/context, viridis/magma for scalar fields. ACES tone mapping + subtle
IBL for soft realism; bloom only on emissive/live elements, kept low. Live bodies
slightly emissive/low-roughness; reference surfaces translucent/matte with faint
IBL sheen + guide lines. Keep KaTeX + Space Grotesk/IBM Plex; upgrade 3D labels
toward crisper SDF/DOM overlays without increasing label density. One compact
collapsible corner HUD from `series`. Safe-set meshes labeled by rigor
("safe set — measured", never "proved"). Slow, deliberate hero framing with eased
preset changes and an optional idle auto-orbit; calm pacing + slow-mo toggle. A
chrome-off "presentation/cinematic" mode mirrors the restraint of the existing
Verification "dossier" presentation.

### Reference-derived ideas (feasibility-labeled)
- **Copy conceptually (pure frontend):** tone-mapped HDR + gentle bloom (the main
  reason the reference reads as "beautiful"); deep non-flat background
  (gradient/vignette) so objects sit in space; long additive fading trails; slow
  eased camera.
- **Adapt:** accretion-disk color ramp → reuse as an honest scalar-field ramp
  (viridis/magma) for energy density / curvature; particle streams → the existing
  `FlowField`, made data-driven (BE-110).
- **Needs backend support:** any geodesic/lensing demo must come from the
  *existing* Schwarzschild/wormhole exports (`systems/schwarzschild.py`,
  `systems/wormhole.py` + their Flamm/Ellis embedding meshes) — render the
  exported embedding + geodesic; do not add a lensing shader implying physics the
  export doesn't contain.
- **Out of scope / cinematic metaphor only (must be visibly labeled as
  stylization):** true gravitational lensing / photon rings, volumetric accretion
  disks, relativistic beaming as *simulation* (`VISION.md` §6, §14).

### Flagship demos (prefer existing systems)
1. **Geofenced drone** (roadmap flagship, `VISION.md` §13): backend already rich;
   3D geofence + obstacle + live drone/trail + margin HUD; link to obligation
   table. MVP: static box + obstacle + nominal-rollout trail. Stretch: Tier-3
   disturbance fan, thrust glyphs, synced 3D↔2D↔obligation. → FE-090, BE-108/109.
2. **Kepler / central force** (cleanest beautiful orbit; `makeKeplerGroup` already
   has focus body, plane, force samples, flow): long additive trail, glowing
   central body + bloom, eased hero camera, energy/L HUD; data-drive the flow.
3. **Double pendulum** (iconic chaos; variants exist): fading bob trail,
   phase-space inset, slow-mo to watch divergence; stretch: two nearby ICs
   (measured sensitive dependence).
4. **Schwarzschild / wormhole geodesic** (the black-hole-inspired demo done
   honestly): re-light the existing embedding lens with IBL + bloom +
   curvature-colored funnel; no new physics.

### Architecture changes (targeted, incremental — no rewrite)
New `viewer/src/render/**` layer: `stage.ts` (renderer/scene/camera/lights/env/
composer), `SystemAdapter.ts` + registry (replaces the `if/else`), `Trail.ts`,
`InvariantHUD.ts`, `RegionMesh.ts`, `CameraRig.ts`, `post.ts`, `environment.ts`,
`capture.ts`; `viewer/src/playback/Timeline.ts` (shared scrub + event markers).
Backend: `engine/export/render_hints.py` (`render-hints/v1`), derived-series/event
export, and a shared region-geometry helper. `threeScene.ts` shrinks to a thin
facade; `main.ts` stays largely unchanged; every new schema field is versioned,
tested (`tests/test_manifest.py`, `tests/test_verification_package.py`), and
justified by a named consuming demo (case-study-driven, `VISION.md` §10) — never
added speculatively. Keep mathematical data (top-level `series`/`states`) and
render hints (`metadata.rendererHints`) in separate tagged channels.
