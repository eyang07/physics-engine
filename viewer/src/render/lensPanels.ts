/**
 * Lens panels: optional docks that sit on the Gallery stage beside one lens
 * (a constraint list, an inset). The core registers none; a lab registers a
 * panel for its exported lens id (labs/galleryExtensions.ts). The Gallery asks
 * this table which panel, if any, belongs to the active lens: no branch in the
 * core is named for a system.
 */
import type { Trajectory } from "../data/trajectory";

export interface LensPanel {
  readonly element: HTMLElement;
  setTrajectory(trajectory: Trajectory | null): boolean;
  update(index: number): void;
  onSelect(handler: (id: string | null) => void): void;
  show(): void;
  hide(): void;
}

const FACTORIES = new Map<string, () => LensPanel>();

export function registerLensPanel(lensId: string, factory: () => LensPanel): void {
  FACTORIES.set(lensId, factory);
}

export interface LensPanels {
  select(lensId: string): void;
  setTrajectory(trajectory: Trajectory | null): void;
  update(index: number): void;
}

/** Build every registered panel into `stage`; selection highlights go to `onHighlight`. */
export function createLensPanels(stage: HTMLElement, onHighlight: (id: string | null) => void): LensPanels {
  const panels = new Map<string, LensPanel>();
  for (const [id, factory] of FACTORIES) {
    const panel = factory();
    stage.appendChild(panel.element);
    panel.onSelect(onHighlight);
    panels.set(id, panel);
  }
  let active: LensPanel | null = null;
  return {
    select(lensId) {
      for (const [id, panel] of panels) {
        if (id === lensId) panel.show();
        else panel.hide();
      }
      active = panels.get(lensId) ?? null;
    },
    setTrajectory(trajectory) {
      for (const panel of panels.values()) panel.setTrajectory(trajectory);
    },
    update(index) {
      active?.update(index);
    },
  };
}
