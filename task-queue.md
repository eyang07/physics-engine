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

_Active frontend work covers the Verification dossier rebuild (FE-073..FE-079).
The viewer renders backend-generated manifest/trajectory data and **must not
re-derive physics**; new capability arrives as documented renderer hints and
export channels, drawn by the viewer, never recomputed in it._

_Keep the existing honesty discipline: qualitative readouts with no raw decimals,
consistent on-stage legends, renderer-hint-driven framing, and measured results
labeled as measured._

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

4. **FE-077: Render certificate-trace small multiples on the shared playhead**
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
