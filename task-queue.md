# Task Queue

Shared implementation queue for coding agents. Pick one task (frontend or
backend), keep the Python-computes / TypeScript-renders boundary intact, and
remove the task from this file in the same change. Never queue generated data
under `data/generated/` or `viewer/public/data/*.json`.

## Task Format

```md
1. **TASK-ID: Short imperative title**
   - Goal: One sentence describing the outcome.
   - Scope: Main files or modules expected to change.
   - Acceptance: Concrete checks or visible behavior that prove it done.
   - Check: Commands to run (e.g. `pytest -q`, `cd viewer && npm run build`).
```

## Frontend Queue

_No open frontend tasks._

## Backend Queue

_No open backend tasks._
