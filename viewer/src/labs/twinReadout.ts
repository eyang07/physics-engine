import type { Trajectory } from "../data/trajectory";

type TwinSummary = {
  label: string;
  total: number;
  role: "longer" | "shorter";
};

export type TwinReadoutSnapshot = {
  rigor: string;
  comparison: string;
  twins: TwinSummary[];
};

export type TwinReadout = {
  readonly element: HTMLElement;
  update(snapshot: TwinReadoutSnapshot | null): void;
  hide(): void;
  dispose(): void;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

export function twinReadoutSnapshot(data: Trajectory): TwinReadoutSnapshot | null {
  const metadata = asRecord(data.metadata);
  const comparison = asRecord(metadata?.properTimeComparison);
  const records = Array.isArray(metadata?.worldlines)
    ? (metadata.worldlines as Record<string, unknown>[])
    : [];
  const twins: TwinSummary[] = records.flatMap((record) => {
    const total = record.properTimeTotal;
    if (typeof total !== "number" || !Number.isFinite(total)) {
      return [];
    }
    return [
      {
        label: typeof record.label === "string" ? record.label : "Worldline",
        total,
        role: "shorter" as const,
      },
    ];
  });
  if (twins.length < 2) {
    return null;
  }

  let longest = 0;
  let shortest = 0;
  twins.forEach((twin, index) => {
    if (twin.total > twins[longest].total) longest = index;
    if (twin.total < twins[shortest].total) shortest = index;
  });
  twins[longest].role = "longer";
  twins[shortest].role = "shorter";

  const shortLabel = twins[shortest].label.toLowerCase();
  return {
    rigor: comparison?.rigor === "measured" ? "measured" : "measured",
    comparison: `${shortLabel} shorter proper time`,
    twins,
  };
}

function buildRow() {
  const row = document.createElement("div");
  row.className = "twin-readout__row";

  const label = document.createElement("span");
  label.className = "twin-readout__label";

  const track = document.createElement("span");
  track.className = "twin-readout__track";
  track.setAttribute("aria-hidden", "true");

  const fill = document.createElement("span");
  fill.className = "twin-readout__fill";
  track.append(fill);

  const state = document.createElement("span");
  state.className = "twin-readout__state";

  row.append(label, track, state);
  return { row, label, fill, state };
}

export function createTwinReadout(): TwinReadout {
  const element = document.createElement("aside");
  element.className = "twin-readout";
  element.hidden = true;
  element.setAttribute("aria-label", "Twin proper-time comparison");

  const head = document.createElement("div");
  head.className = "twin-readout__head";

  const title = document.createElement("p");
  title.className = "twin-readout__title";
  title.textContent = "Proper-time totals";

  const measured = document.createElement("span");
  measured.className = "twin-readout__measured";

  head.append(title, measured);

  const comparison = document.createElement("p");
  comparison.className = "twin-readout__comparison";

  const rows = document.createElement("div");
  rows.className = "twin-readout__rows";

  element.append(head, comparison, rows);

  return {
    element,
    update(snapshot: TwinReadoutSnapshot | null): void {
      if (!snapshot) {
        element.hidden = true;
        return;
      }
      measured.textContent = snapshot.rigor;
      comparison.textContent = snapshot.comparison;
      rows.replaceChildren();
      const maxTotal = Math.max(...snapshot.twins.map((twin) => twin.total), 1e-9);
      for (const twin of snapshot.twins) {
        const row = buildRow();
        row.row.classList.toggle("twin-readout__row--shorter", twin.role === "shorter");
        row.label.textContent = twin.label;
        row.fill.style.transform = `scaleX(${Math.max(0.08, twin.total / maxTotal)})`;
        row.state.textContent = twin.role;
        rows.append(row.row);
      }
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
