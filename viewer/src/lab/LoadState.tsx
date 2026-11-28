import type { Load } from "./data";
import { REGENERATE } from "./data";

/** Loading, missing-data and error states, with the command that regenerates the data. */
export function LoadState({ load, what }: { load: Load<unknown>; what: string }): JSX.Element | null {
  if (load.state === "ready") return null;
  if (load.state === "loading") {
    return (
      <div className="lab-state" role="status" aria-live="polite">
        <span className="lab-spinner" aria-hidden="true" /> Loading {what}…
      </div>
    );
  }
  return (
    <div className="lab-state lab-state--problem" role="alert" data-state={load.state}>
      <p className="lab-state__title">{load.state === "missing" ? `No ${what} found.` : `Could not load ${what}.`}</p>
      <p className="lab-muted">{load.detail}</p>
      <p>Generate the case-study packages from the repository root, then reload:</p>
      <pre className="lab-command">{REGENERATE}</pre>
    </div>
  );
}
