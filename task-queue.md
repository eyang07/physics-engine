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

## Frontend Queue

_Active frontend work covers Systems-domain rendering (Direction D) and the
Verification dossier rebuild (FE-073..FE-079). The viewer renders
backend-generated manifest/trajectory data and **must not re-derive physics**;
new capability arrives as documented renderer hints and export channels, drawn by
the viewer, never recomputed in it._

_Keep the existing honesty discipline: qualitative readouts with no raw decimals,
consistent on-stage legends, renderer-hint-driven framing, and measured results
labeled as measured._

### Direction D — Relativity & electrodynamics rendering

_Render the special-relativity, relativistic-dynamics, and covariant-electrodynamics
exports produced by backend Direction D. The viewer draws backend-generated
worldlines, spacetime diagrams, relativistic trajectories,
and field/invariant readouts and **must not re-derive physics** — Lorentz transforms,
proper time, four-momentum, and EM invariants are computed in Python and arrive as
manifest/trajectory schema and renderer hints. Each task names the backend export it
consumes and may only start after that export has landed and validated._

1. **FE-071: Surface the Faraday invariants and mass-shell as qualitative readouts (consumes BE-125/BE-131)**
   - Goal: Show the EM invariants (`F_mu_nu F^mu_nu`, `E·B`) and the mass-shell residual
     as measured, qualitative on-stage readouts with no raw decimal dumps.
   - Scope: Systems-domain legend/readout, viewer data plumbing, visual test.
   - Acceptance: invariants render as measured conserved quantities; nothing reads as
     stronger than measured evidence; `npm run build` and the visual test pass.

2. **FE-072: Render the scalar field-density mode/surface and its measured conservation readout (consumes BE-134)**
   - Goal: Draw the scalar field-density configuration (mode surface) and surface the
     measured stress-energy conservation residual honestly.
   - Scope: Systems-domain renderer for `system_kind="field-density"`, reuse of existing
     surface/mode rendering, visual test.
   - Acceptance: the field-density surface renders from BE-134 export; the conservation
     residual is shown as measured evidence; `npm run build` and the visual test pass.

### Verification dossier rebuild (FE-073..FE-079)

_Rebuild the removed Verification frontend (fb7f980) as a clean React island in
the existing viewer shell, to the approved light-dossier design recorded in
`docs/verification-redesign-plan.md`. Decisions: React owns the entire
verification domain behind a single mount boundary (no legacy-DOM hybrid, no
Tailwind/Radix — plain scoped CSS + native `<details>`); the Systems domain
stays vanilla and untouched; the domain loads as a lazy chunk so the Systems
bundle is unchanged. Scope is all 12 exported problems plus packages. Consumes
existing validated exports only (`verification-problem/v3` under
`viewer/public/data/verification/`, regenerable via
`python -m scripts.generate_verification_problems`) — the viewer never
re-derives verification logic, never evaluates `sympy-srepr`, and shows
exact-rational enclosure strings verbatim._

_Honesty spine: one module (`viewer/src/verification/status.ts`) is the ONLY
source of claim/obligation standing, rung, and wording (fixes the old
dual-derivation bug). Claim status is the minimum across obligations. Nothing
ever reads as "proved"; certified-numeric always carries the "sound enclosure
on the stated box — not a proof" qualifier and its `external-required` status.
Reusable pre-removal code lives at `git show fb7f980^:<path>` — notably
`viewer/src/data/verification.ts`, `viewer/src/verification/render/stateSpace.ts`,
`render/certificateLanes.ts`, and `viewer/src/design/dossier.ts` (restore the
render modules as pure draw functions taking the palette as a parameter)._

1. **FE-073: Restore the domain switch and mount a lazy React island shell**
   - Goal: The viewer regains a Systems/Verification top-bar switch, with the
     verification domain owned entirely by a React root mounted into a bare
     `#verificationDomain` container loaded as a separate lazy chunk.
   - Scope: `viewer/package.json` (+`react`, `react-dom`, types),
     `viewer/tsconfig.json` (`"jsx": "react-jsx"`), `viewer/index.html`
     (domain-switch nav + bare section), `viewer/src/main.ts` (`setDomain`,
     dynamic import of the mount, render-loop guard so Systems stops drawing
     while hidden, unmount on domain exit), `viewer/src/verification/mount.ts`,
     placeholder `VerificationApp.tsx`, scoped `#verificationDomain` token block
     in `viewer/src/design/tokens.css` (restore from fb7f980^),
     `viewer/src/verification/verification.css` skeleton, domain-switch button
     styles in `viewer/src/styles.css`.
   - Acceptance: `npm run build` green; toggling domains shows the light
     placeholder and returns to an unchanged Systems view; verification code is
     in a separate lazy chunk (verify vite build output; Systems chunk size
     unchanged); a Playwright test covers switching both ways with the Systems
     canvas still non-blank after return; `main.ts` never pushes data into the
     React tree.

2. **FE-074: Build the data layer, status module, docket, masthead, and certification scale**
   - Goal: All 12 problems are listed in a typeset docket and selecting one
     renders the masthead (serif title, mono model id, claim-status line) and
     the signature horizontal 4-rung certification scale, all driven by one
     status derivation.
   - Scope: `viewer/src/data/verification.ts` (restore/adapt from fb7f980^ with
     `loadManifest`-style pending-promise caches; certificate-series parsing
     lives here, not in `data/trajectory.ts`),
     `viewer/src/verification/status.ts` (`deriveObligationStanding`,
     `deriveClaimStatus` = minimum across obligations, `STATUS_COPY` vocabulary
     table), `DocketRail.tsx`, `Masthead.tsx`, `CertificationScale.tsx`,
     `RungGlyph.tsx`, `MathSpan.tsx` (KaTeX via ref + `throwOnError: false`).
   - Acceptance: all 12 problems listed with rung glyph, `N obl · M cand`
     counts, and regime chip for disturbed variants; claim-status wording comes
     exactly from `STATUS_COPY` (e.g. "Claim status — measured evidence · not
     discharged."); rung-2 shows hatched fill only when every obligation is
     certified; missing index shows the regeneration command verbatim;
     `npm run build` green.

3. **FE-075: Render the state-space figure with shared playback**
   - Goal: Each problem draws its light journal-style phase-plane figure —
     filled region washes by role, barrier sublevel rule, animated controlled
     rollout, worst-sampled-point markers, set-builder caption.
   - Scope: restore `viewer/src/verification/render/stateSpace.ts` and
     `viewer/src/design/dossier.ts` from fb7f980^ (palette passed as a
     parameter, `theme.ts` untouched), `StateSpaceFigure.tsx` (ref + DPR-aware
     ResizeObserver, drawing only in clock callbacks),
     `viewer/src/verification/playback.ts` (`PlaybackClock`: plain-field phase,
     one rAF loop, subscribe/invalidate, idempotent cleanup), `PlaybackBar.tsx`.
   - Acceptance: every problem's figure renders regions, rollout with
     measured-hue head animating under the playhead, worst-point markers, and
     caption; viewport resize neither blurs nor blanks the canvas; Playwright
     non-blank assertions pass for all problems (validate the 200-pixel
     threshold on the sparsest problem); `npm run build` green.

4. **FE-076: Add the obligation table with declarative selection linking**
   - Goal: Obligations render as theorem-style rows (claim as math, "within …"
     assumptions in mono, signed margin, status badge + rung glyph) and
     selecting a row emphasizes its worst-point marker on the figure.
   - Scope: `ObligationTable.tsx`, `ObligationRow.tsx`, one
     `selectedObligationId` state atom in `VerificationApp.tsx` threaded to the
     figure via the `renderStateSpace` selection argument.
   - Acceptance: row status/margins come only from `deriveObligationStanding`;
     clicking a row expands it and emphasizes its marker while dimming others;
     `drone-obstacle-keepout-violation` shows "violated (sampled)" in the brick
     hue; row count matches the index `counts.obligations`; Playwright
     selection-linking test with screenshot passes.

5. **FE-077: Render certificate-trace small multiples on the shared playhead**
   - Goal: Each exported certificate series renders as a compact labeled
     sparkline lane with its `≤ 0` baseline, synchronized to the figure's
     playhead, with obligation selection drawing the worst-margin level on the
     lanes that bear it.
   - Scope: restore `viewer/src/verification/render/certificateLanes.ts` from
     fb7f980^ (palette-parameterized), `CertificateTraces.tsx`, `TraceLane.tsx`,
     shared-clock and `selectedObligationId` wiring.
   - Acceptance: one lane per `certificateSeries` entry labeled with its symbol
     and kind; traces that cross positive do so visibly (honestly); playhead
     stays synchronized with the figure; problems without certificate series
     state that explicitly; `npm run build` green.

6. **FE-078: Add the appendix — IR detail, certified enclosures, package downloads**
   - Goal: A collapsed typeset appendix exposes dynamics, regions, candidates,
     assumptions, certified-numeric enclosure records, and working package/IR
     download links.
   - Scope: `Appendix.tsx` + section components (native `<details>`), dynamics
     rendered from `.latex` via KaTeX (closed- and open-loop), definition lists
     for regions/candidates/assumptions, `EnclosuresSection` (verdict,
     exact-rational box/enclosure strings verbatim in mono,
     `soundnessAssumptions`, `external-required` shown side by side),
     `PackageSection` (`loadPackageManifest`/`loadPackagesIndex`, component
     URLs derived from the manifest — verify the reachability directory's index
     filename on disk; wide piecewise dynamics get horizontal scroll).
   - Acceptance: enclosure records show rationals verbatim (e.g. `-57/32` on
     the flagship) with the "sound enclosure on the stated box — not a proof"
     qualifier; every package component listed in the manifest has a link that
     returns 200; candidates read "candidate" everywhere; Playwright appendix
     test passes.

7. **FE-079: Land the quality floor, full visual matrix, and docs**
   - Goal: The dossier meets the design spec's quality floor and the docs/queue
     reflect the rebuilt verification frontend.
   - Scope: single-column collapse `< 1040px`, visible focus rings,
     `prefers-reduced-motion`, AA contrast on paper; full Playwright matrix
     (all 12 problems at desktop, flagship/disturbed/violation subset at mobile
     390×844); rewrite the "Removed Verification Frontend" section of
     `docs/FRONTEND.md`; update the stale "implemented" status line in
     `docs/verification-redesign-plan.md` to record the rebuild; restore this
     queue's preamble to its post-rebuild state.
   - Acceptance: full `npm run test:visual` green on desktop and mobile;
     `npm run build` green; a copy audit finds "proved"/"verified"/"guaranteed"
     only in the certification scale's rung ③/④ labels, which current data
     never fills; docs updated.

## Backend Queue

_No backend tasks queued. Backend implementations are marked complete for now._
