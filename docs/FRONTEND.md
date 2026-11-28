# Frontend

The viewer (`viewer/`, Vite + TypeScript, React for the Lab and the Labs) draws
what Python exports. It never derives physics and never decides a standing.

## Running it

```sh
make casestudies          # verification packages -> viewer/public/data/casestudies/
make data                 # the Gallery's manifest and trajectories (also runs casestudies)
cd viewer && npm run dev  # http://127.0.0.1:5173/
```

## Views (one shell, hash routes)

`src/shell/app.ts` owns the app bar, navigation, theme toggle and routing
(`src/shell/router.ts`). Each view loads lazily on first visit.

| Route | View |
|---|---|
| `#/lab` (default) | **Lab**: the case-study list |
| `#/lab/<study>/<claim>?probe=&field=&trace=&step=` | a study page, scrolled to a claim, with the selected survey probe, heat-map field and trace step |
| `#/gallery/<system>/<lens>` | **Gallery**: the Systems workbench (`src/main.ts`) |
| `#/labs`, `#/labs/fourier`, `#/labs/verification` | **Labs**: Fourier Lab, the Event Horizon demo (`blackhole.html`), the legacy Verification dossier (`#fourier` still works) |

### The Lab (`src/lab/`)

Generic over any `verification-result/v1` package (`docs/verification-result.md`);
no file, branch or string in it names a case study or a system.

- Study list: title, summary, standing counts (`index.json`).
- Study page: the system (description, dynamics in KaTeX, state, bound
  parameters), then one card per claim.
- Claim card: statement; reduction and side conditions (collapsed); standing
  badge with vacuity and any solver disagreement; condition table (meaning,
  logic, one column per solver, condition standing, `.smt2` download) with
  witnesses in a separate table; the counterexample (model, trace or
  between-samples points, exact values verbatim); evidence (invariant,
  inference iterations, level-search number line with the certified level,
  decoupling).
- State-space figure: selectable field as a heat map with contours (an
  indicator field as a shaded set), vector-field strokes, curves, measured and
  simulated trajectories, counterexample traces; layer toggles; a text
  alternative on the canvas.
- Trace player: steps through the exact samples and the exact flow arcs to the
  exported exit (`trace.exit`, at a sample or between samples); exact rational
  readout; keyboard (← → Home End); no autoplay.
- Envelope strip: a survey's probes on the parameter axis, each coloured by its
  own standing, the bisection bracket and its stated assumption; selecting a
  probe shows that part's card and figure.
- `standing.ts` is the only place that words a standing. The honesty note
  ("closed" is a solver result on the stated queries, not a machine-checked
  proof; figures are illustrations, not evidence) is shown at the top of every
  Lab page.
- Missing or broken data shows the regenerate command (`make casestudies`).

### Contract

Types for the package and `index.json` are generated from the checked-in JSON
Schema (`schemas/`, written by `engine/package_schema.py`) into
`src/lab/contract.gen.ts` by `npm run contract`. `npm run build` fails when
the generated file is stale.

## Design system

- `src/design/tokens.css`: the Gallery's dark ink tokens, plus the interface
  theme (`--ui-*`, standing hues `--st-*`, plot colours `--plot-*`) in light and
  dark. Light by default, dark under `prefers-color-scheme: dark`, and a manual
  toggle (`<html data-theme>`, remembered in `localStorage`). The Lab, the
  shell and the Labs index use only these tokens; canvas colours are read from
  them at draw time (`src/figure/palette.ts`).
- `src/figure/`: the one 2-D plot kit (linear scales and ticks, DPR-aware
  canvas and resize, axes and grid, heat map, marching-squares contours,
  polylines, points, vector strokes). The Lab uses only this kit. The Gallery's
  older canvases (`phasePotentialCanvas.ts`, `labs/fourier/plot.ts`, the
  dossier's `render/stateSpace.ts`) are not migrated.
- Accessibility in the Lab: canvases carry a text alternative, toggles expose
  `aria-pressed`, visible focus rings, reduced motion disables transitions and
  the spinner, AA contrast for the standing pairs in both themes.

## Gallery and labs layout

- `src/main.ts` is the Gallery (catalog, stage, inspector). Three.js lenses go
  through the adapter registry `src/render/adapters/index.ts` (lens id ->
  adapter); optional per-lens docks through `src/render/lensPanels.ts`.
- `src/labs/` holds lab-only code: `drone/` (the drone geofence adapter and
  constraint dock, registered by `labs/galleryExtensions.ts` through the
  generic tables), `fourier/`, `blackhole/`, `verification/` (the legacy
  dossier over `verification-problem/v4`, data from `make legacy-data`), and the
  covariant-EM, twin-paradox, scalar-field-density and wavefront canvases.
- A failed manifest load shows an error on the stage with `make data`.

## Remaining debt (Gallery)

System-specific code still in the core Gallery:

- `src/render/adapters/*.ts`: one adapter per Three.js lens id (pendulum,
  sphere/surface geodesic, wormhole, charged particle, uniform gravity, ideal
  spring, Kepler, bead on hoop, Lorenz, Hénon–Heiles, symmetric top, free rigid
  body, N-body, membrane). They are keyed by exported lens id, not by branch,
  but each is written for one system.
- `src/main.ts`: the `CanvasMode` union of per-system 2-D lens ids and the
  `pendulumBounds` special case (`example.id === "pendulum"`);
  `src/rendererRegistry.ts` lists lens ids per surface.

Physics still evaluated in TypeScript:

- `render/adapters/pendulumHamiltonian.ts` (`pendulumHamiltonian`, g = 9.81):
  the H(θ, p) surface and the fallback flow; the pendulum export carries no H
  grid.
- `render/adapters/henonHeiles.ts`: the force glyphs evaluate the closed-form
  `-∇V`; points are now lifted onto the exported potential grid by
  interpolation (the closed-form `henonPotential` is gone).
- `render/primitives.ts` `symbolicFlowField`: closed-form flows for the
  exported flow kinds (`pendulumHamiltonian`, `magneticRotation`,
  `centralAttraction`) evaluated from exported parameters.

## Checks

```sh
cd viewer
npm run build        # contract check + tsc + vite build
npm run test:unit    # vitest: plot-kit scales and contouring
npm run test:visual  # Playwright; starts the dev server itself (webServer)
```

The Lab tests (`tests/lab.spec.ts`) read the generated packages, so run
`make casestudies` first. Screenshot baselines live in
`tests/lab.spec.ts-snapshots/` (darwin). The Vite chunk-size warning for the
Three.js bundle is known and non-fatal.
