import { invariantResiduals, type InvariantResidual, type Trajectory } from "../data/trajectory";

type InvariantKey = "mass_shell" | "faraday_scalar" | "electric_magnetic";

type InvariantRow = {
  key: InvariantKey;
  label: string;
  state: string;
  tone: "flat" | "steady" | "drift";
};

export type CovariantEmReadoutSnapshot = {
  measuredLabel: string;
  note: string;
  rows: InvariantRow[];
};

export type CovariantEmReadout = {
  readonly element: HTMLElement;
  update(snapshot: CovariantEmReadoutSnapshot | null): void;
  hide(): void;
  dispose(): void;
};

const LABELS: Record<InvariantKey, string> = {
  mass_shell: "mass shell residual",
  faraday_scalar: "F_mu_nu F^mu_nu",
  electric_magnetic: "E dot B",
};

function standingFor(residual: InvariantResidual): Pick<InvariantRow, "state" | "tone"> {
  const relative = residual.maxRelative;
  const absolute = residual.maxAbs;
  if (relative === 0 || absolute === 0) {
    return { state: "flat in sampled rollout", tone: "flat" };
  }
  if ((relative !== undefined && relative < 1e-9) || (absolute !== undefined && absolute < 1e-9)) {
    return { state: "steady within rollout precision", tone: "steady" };
  }
  if ((relative !== undefined && relative < 1e-6) || (absolute !== undefined && absolute < 1e-6)) {
    return { state: "small measured drift", tone: "drift" };
  }
  return { state: "measured drift visible", tone: "drift" };
}

export function covariantEmReadoutSnapshot(data: Trajectory): CovariantEmReadoutSnapshot | null {
  if (data.metadata?.kind !== "covariant-em") {
    return null;
  }
  const residuals = invariantResiduals(data);
  const rows = (["mass_shell", "faraday_scalar", "electric_magnetic"] as const).flatMap((key) => {
    const residual = residuals.find((item) => item.name === key || item.series === key);
    if (!residual) {
      return [];
    }
    return [{ key, label: LABELS[key], ...standingFor(residual) }];
  });
  if (rows.length === 0) {
    return null;
  }
  return {
    measuredLabel: "measured conserved",
    note: "rollout evidence only",
    rows,
  };
}

function buildRow(row: InvariantRow): HTMLElement {
  const element = document.createElement("div");
  element.className = `covariant-em-readout__row covariant-em-readout__row--${row.tone}`;

  const label = document.createElement("span");
  label.className = "covariant-em-readout__label";
  label.textContent = row.label;

  const state = document.createElement("span");
  state.className = "covariant-em-readout__state";
  state.textContent = row.state;

  element.append(label, state);
  return element;
}

export function createCovariantEmReadout(): CovariantEmReadout {
  const element = document.createElement("aside");
  element.className = "covariant-em-readout";
  element.hidden = true;
  element.setAttribute("aria-label", "Covariant electromagnetic invariant readout");

  const head = document.createElement("div");
  head.className = "covariant-em-readout__head";

  const title = document.createElement("p");
  title.className = "covariant-em-readout__title";
  title.textContent = "EM invariants";

  const measured = document.createElement("span");
  measured.className = "covariant-em-readout__measured";

  head.append(title, measured);

  const note = document.createElement("p");
  note.className = "covariant-em-readout__note";

  const rows = document.createElement("div");
  rows.className = "covariant-em-readout__rows";

  element.append(head, note, rows);

  return {
    element,
    update(snapshot: CovariantEmReadoutSnapshot | null): void {
      if (!snapshot) {
        element.hidden = true;
        return;
      }
      measured.textContent = snapshot.measuredLabel;
      note.textContent = snapshot.note;
      rows.replaceChildren(...snapshot.rows.map(buildRow));
      element.hidden = false;
    },
    hide(): void {
      element.hidden = true;
    },
    dispose(): void {
      element.remove();
    },
  };
}
