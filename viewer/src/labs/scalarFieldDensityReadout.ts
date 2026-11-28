import type { Trajectory } from "../data/trajectory";

export type ScalarFieldDensityReadoutSnapshot = {
  measuredLabel: string;
  state: string;
  operator: string;
  note: string;
};

export type ScalarFieldDensityReadout = {
  readonly element: HTMLElement;
  update(snapshot: ScalarFieldDensityReadoutSnapshot | null): void;
  hide(): void;
  dispose(): void;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function qualitativeState(residualMaxAbs: unknown): string {
  if (residualMaxAbs === 0) {
    return "flat in sampled grid";
  }
  if (typeof residualMaxAbs === "number" && residualMaxAbs < 1e-3) {
    return "small measured residual";
  }
  return "measured residual visible";
}

export function scalarFieldDensityReadoutSnapshot(
  data: Trajectory,
): ScalarFieldDensityReadoutSnapshot | null {
  if (data.metadata?.kind !== "field-density") {
    return null;
  }
  const diagnostics = asRecord(data.metadata.diagnostics);
  const residual = asRecord(diagnostics?.stressEnergyConservation);
  if (!residual) {
    return null;
  }
  return {
    measuredLabel: residual.rigor === "measured" ? "measured evidence" : "measured evidence",
    state: qualitativeState(residual.residualMaxAbs),
    operator:
      typeof residual.operator === "string"
        ? residual.operator.replace(/-/g, " ")
        : "stress energy divergence",
    note: "not a proof or certificate",
  };
}

export function createScalarFieldDensityReadout(): ScalarFieldDensityReadout {
  const element = document.createElement("aside");
  element.className = "field-density-readout";
  element.hidden = true;
  element.setAttribute("aria-label", "Scalar field-density conservation readout");

  const head = document.createElement("div");
  head.className = "field-density-readout__head";

  const title = document.createElement("p");
  title.className = "field-density-readout__title";
  title.textContent = "Stress-energy residual";

  const measured = document.createElement("span");
  measured.className = "field-density-readout__measured";

  head.append(title, measured);

  const state = document.createElement("p");
  state.className = "field-density-readout__state";

  const operator = document.createElement("p");
  operator.className = "field-density-readout__operator";

  const note = document.createElement("p");
  note.className = "field-density-readout__note";

  element.append(head, state, operator, note);

  return {
    element,
    update(snapshot: ScalarFieldDensityReadoutSnapshot | null): void {
      if (!snapshot) {
        element.hidden = true;
        return;
      }
      measured.textContent = snapshot.measuredLabel;
      state.textContent = snapshot.state;
      operator.textContent = snapshot.operator;
      note.textContent = snapshot.note;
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
