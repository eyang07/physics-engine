import "katex/dist/katex.min.css";
import { ThreeScene, type ThreeMode, type Trajectory } from "./threeScene";
import { theme } from "./design/theme";
import {
  loadManifest,
  type ManifestLens,
  type ManifestNormalModes,
  type ManifestParameterVariant,
  type SystemManifest,
} from "./data/manifest";
import { StaticSource } from "./data/source";
import { drawEffectivePotentialScene } from "./effectivePotentialCanvas";
import { PlaybackClock, sampleTrajectory, trajectoryDuration } from "./playback";
import { Timeline } from "./playback/Timeline";
import {
  computePendulumBounds,
  drawPendulumScene,
  drawStageBackground,
  type Bounds,
} from "./pendulumCanvas";
import { drawPhaseScene, drawPotentialContourScene, drawPotentialScene } from "./phasePotentialCanvas";
import { StructurePanel } from "./structurePanel";
import { DiagnosticsPanel } from "./diagnosticsPanel";
import { drawWavefrontScene } from "./labs/wavefrontCanvas";
import { drawCovariantEmScene } from "./labs/covariantEmCanvas";
import { createCovariantEmReadout, covariantEmReadoutSnapshot } from "./labs/covariantEmReadout";
import { drawSpacetimeScene, drawTwinParadoxScene } from "./labs/spacetimeCanvas";
import { createSpacetimeReadout, spacetimeReadoutSnapshot } from "./labs/spacetimeReadout";
import { createTwinReadout, twinReadoutSnapshot } from "./labs/twinReadout";
import { drawPoincareSectionScene } from "./poincareSectionCanvas";
import { drawNormalModeScene } from "./normalModeCanvas";
import { drawScalarFieldScene, fieldPlotArea } from "./scalarFieldCanvas";
import { drawScalarFieldDensityScene } from "./labs/scalarFieldDensityCanvas";
import {
  createScalarFieldDensityReadout,
  scalarFieldDensityReadoutSnapshot,
} from "./labs/scalarFieldDensityReadout";
import { drawVectorFieldOverlay, robustMagnitudeMax } from "./vectorFieldCanvas";
import { drawWaveScene } from "./waveCanvas";
import { resolveRendererSurface } from "./rendererRegistry";
import { createInvariantHUD } from "./render/InvariantHUD";
import { createDroneConstraintDock } from "./render/DroneConstraintDock";
import { captureScreenshot, downloadBlob, startRecording, type Recording } from "./render/capture";
import { createScalarLegend } from "./scalarLegend";
import { createBodyLegend } from "./bodyLegend";
import { bodyColor, magma, scalarScale, viridis } from "./design/colormaps";
import {
  fieldLines,
  nBodyConfig,
  scalarField,
  scalarFieldSeriesList,
  surfaceFieldSeriesList,
  surfaceGeodesicGeometry,
  type ScalarFieldSeries,
  type SurfaceFieldSeries,
  vectorField,
} from "./data/trajectory";
import "./styles.css";

type CanvasMode =
  | "pendulumMotionPhase"
  | "effectivePotential"
  | "pendulumPotential"
  | "uniformGravityVerticalPhase"
  | "uniformGravityPotential"
  | "idealSpringPhase"
  | "idealSpringPotential"
  | "keplerRadialPhase"
  | "beadHoopPhase"
  | "beadHoopPotential"
  | "henonHeilesPhase"
  | "henonHeilesPotential"
  | "henonHeilesPoincare"
  | "variableSpeedWavefront"
  | "electromagneticField"
  | "vibratingString"
  | "wavePacket"
  | "relativisticWorldline"
  | "twinParadoxWorldlines"
  | "relativisticCyclotron"
  | "crossedEbDrift"
  | "relativisticChargedParticle"
  | "scalarFieldDensity";

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Missing required element: ${selector}`);
  }
  return element;
}

const systemsDomain = requireElement<HTMLElement>("#systemsDomain");
const verificationDomain = requireElement<HTMLElement>("#verificationDomain");
const domainSystemsButton = requireElement<HTMLButtonElement>("#domainSystems");
const domainVerificationButton = requireElement<HTMLButtonElement>("#domainVerification");
const domainSwitch = requireElement<HTMLElement>(".domain-switch");
const workbench = requireElement<HTMLElement>("#workbench");

// The Fourier Lab is a TypeScript-mounted third domain. Keeping its host and
// switch here preserves the single existing HTML entry while still allowing a
// direct #fourier route and a lazy frontend bundle.
const domainFourierButton = document.createElement("button");
domainFourierButton.id = "domainFourier";
domainFourierButton.className = "domain-switch__button";
domainFourierButton.type = "button";
domainFourierButton.textContent = "Fourier";
domainSwitch.append(domainFourierButton);

const fourierDomain = document.createElement("section");
fourierDomain.id = "fourierDomain";
fourierDomain.className = "domain";
fourierDomain.setAttribute("aria-label", "Fourier learning lab");
fourierDomain.hidden = true;
workbench.append(fourierDomain);
const aboutButton = requireElement<HTMLButtonElement>("#aboutButton");
const aboutDialog = requireElement<HTMLDialogElement>("#aboutDialog");
const aboutClose = requireElement<HTMLButtonElement>("#aboutClose");
const systemCatalog = requireElement<HTMLElement>("#systemCatalog");
const stage = requireElement<HTMLElement>("#systemsDomain .stage");
const canvas = requireElement<HTMLCanvasElement>("#scene");
const threeCanvas = requireElement<HTMLCanvasElement>("#hamiltonianScene");
const systemTitle = requireElement<HTMLElement>("#systemTitle");
const systemSelect = requireElement<HTMLSelectElement>("#systemSelect");
const visualizationModes = requireElement<HTMLElement>("#visualizationModes");
const variantSection = requireElement<HTMLElement>("#variantSection");
const variantModes = requireElement<HTMLElement>("#variantModes");
const waveSeriesSection = requireElement<HTMLElement>("#waveSeriesSection");
const waveSeriesModes = requireElement<HTMLElement>("#waveSeries");
const membraneModesSection = requireElement<HTMLElement>("#membraneModesSection");
const membraneModesSelector = requireElement<HTMLElement>("#membraneModes");
const modeControlsSection = requireElement<HTMLElement>("#modeControlsSection");
const modeSelector = requireElement<HTMLElement>("#modeSelector");
const modeBlend = requireElement<HTMLInputElement>("#modeBlend");
const modeBlendLabel = requireElement<HTMLElement>("#modeBlendLabel");
const playButton = requireElement<HTMLButtonElement>("#playButton");
const fitToSystem = requireElement<HTMLButtonElement>("#fitToSystem");
const speedControl = requireElement<HTMLInputElement>("#speedControl");
const timelineScrub = requireElement<HTMLInputElement>("#timelineScrub");
const timelineReadout = requireElement<HTMLElement>("#timelineReadout");
const slowMoButton = requireElement<HTMLButtonElement>("#slowMoButton");
const screenshotButton = requireElement<HTMLButtonElement>("#screenshotButton");
const recordButton = requireElement<HTMLButtonElement>("#recordButton");
const cinematicToggle = requireElement<HTMLButtonElement>("#cinematicToggle");
const principlesPanel = requireElement<HTMLElement>("#principles");
const invariantsPanel = requireElement<HTMLElement>("#invariants");
const parametersPanel = requireElement<HTMLElement>("#parameters");
const loopPhaseArc = requireElement<SVGCircleElement>("#loopPhaseArc");
const diagnosticsSection = requireElement<HTMLElement>("#diagnosticsSection");
const diagnosticsPanel_ = requireElement<HTMLElement>("#diagnostics");

const context = canvas.getContext("2d");
if (!context) {
  throw new Error("Canvas 2D context is unavailable.");
}
const ctx: CanvasRenderingContext2D = context;
const threeScene = new ThreeScene(threeCanvas);

// One shared scalar legend overlay on the mechanics stage (FE-038). Scalar
// lenses (potential field today; field magnitude / curvature / intensity later)
// reveal it with their own caption; every other lens keeps it hidden.
const scalarLegend = createScalarLegend({ title: "potential", low: "low", high: "high" });
stage.appendChild(scalarLegend.element);

// A second scalar legend for the vector-field lens (FE-045): the glyph quiver is
// colored by field magnitude through its own colormap, so it carries its own key
// in the opposite corner from the scalar (potential) legend.
const magnitudeLegend = createScalarLegend({
  title: "field magnitude",
  colormap: magma,
  low: "weak",
  high: "strong",
  corner: "bottom-right",
});
stage.appendChild(magnitudeLegend.element);

// One shared categorical body legend overlay (FE-042) keyed to the per-body
// orbit-trail palette; the N-body orbit lens reveals it, others keep it hidden.
const bodyLegend = createBodyLegend({ title: "bodies", corner: "top-left" });
stage.appendChild(bodyLegend.element);

// FE-068: measured spacetime readout for the relativistic-worldline lens. The
// bars and interval label read backend-exported series/residual metadata only.
const spacetimeReadout = createSpacetimeReadout();
stage.appendChild(spacetimeReadout.element);

// FE-069: dual-worldline proper-time comparison readout for the twin paradox.
const twinReadout = createTwinReadout();
stage.appendChild(twinReadout.element);

// FE-071: qualitative, measured-only invariant readout for covariant EM lenses.
const covariantEmReadout = createCovariantEmReadout();
stage.appendChild(covariantEmReadout.element);

// FE-072: measured stress-energy residual readout for scalar field-density data.
const scalarFieldDensityReadout = createScalarFieldDensityReadout();
stage.appendChild(scalarFieldDensityReadout.element);

// FE-088: the invariant HUD — playhead readout of every exported series channel
// (conserved quantities, measured margins). Hidden for lenses that carry their
// own dedicated measured readout so the corner never doubles up.
const invariantHUD = createInvariantHUD();
stage.appendChild(invariantHUD.element);

// FE-092 — the drone lens' self-contained constraint dock (geofence / keep-out /
// disturbance-robustness). Selecting a constraint emphasizes its 3D geometry;
// the highlight stays inside the Systems view (no Verification cross-link).
const constraintDock = createDroneConstraintDock();
stage.appendChild(constraintDock.element);
constraintDock.onSelect((id) => threeScene.highlightConstraint(id));

const trajectorySource = new StaticSource();
const structurePanel = new StructurePanel(principlesPanel, invariantsPanel, parametersPanel, loopPhaseArc);
const diagnosticsPanel = new DiagnosticsPanel(diagnosticsSection, diagnosticsPanel_);
const clock = new PlaybackClock();
// FE-087: the shared timeline — scrub + readout over the exported time span,
// with a slow-mo toggle whose factor scales the speed slider below.
const timeline = new Timeline({
  scrub: timelineScrub,
  readout: timelineReadout,
  slowMo: slowMoButton,
  clock,
});

type Domain = "systems" | "verification" | "fourier";
let activeDomain: Domain = "systems";
let unmountVerification: (() => void) | null = null;
let unmountFourier: (() => void) | null = null;

let examples: SystemManifest[] = [];
let lensById = new Map<string, ManifestLens>();
let selectedExample: SystemManifest | null = null;
let selectedVisualization: ManifestLens | null = null;
let selectedVariant: ManifestParameterVariant | null = null;
// The selected normal mode for the normal-mode lens (0-based, ascending freq).
let selectedModeIndex = 0;
// The selected 1D wave series (FE-046) for a field-evolution lens, e.g. the
// string's standing vs traveling solution (0-based, declaration order).
let selectedSeriesIndex = 0;
// The selected membrane shape family (FE-047) for the membrane lens, i.e. the
// rectangular vs circular displacement surface (0-based, declaration order).
let selectedMembraneIndex = 0;
let trajectory: Trajectory | null = null;
let pendulumBounds: Bounds | null = null;
// Monotonic guard so a slow trajectory load can't overwrite a newer selection.
let loadToken = 0;

function syncPlayButton() {
  // Playback loops continuously, so the control is only ever Play/Pause.
  playButton.textContent = clock.playing ? "Pause" : "Play";
}

playButton.addEventListener("click", () => {
  clock.toggle();
  syncPlayButton();
});

fitToSystem.addEventListener("click", () => {
  threeScene.resetCamera();
});

// FE-089 — stage capture + cinematic mode. Captures read the live canvas
// (PNG via toBlob, WebM via captureStream), so they show exactly what the
// viewer rendered; cinematic strips every piece of chrome for presentation.
function activeStageCanvas(): HTMLCanvasElement {
  return selectedVisualization && isThreeMode(selectedVisualization.id) ? threeCanvas : canvas;
}

function captureBasename(): string {
  const system = selectedExample?.id ?? "stage";
  const lens = selectedVisualization?.id ?? "view";
  return `${system}--${lens}`;
}

screenshotButton.addEventListener("click", () => {
  void captureScreenshot(activeStageCanvas())
    .then((blob) => downloadBlob(blob, `${captureBasename()}.png`))
    .catch((error) => console.warn("Screenshot failed:", error));
});

let recording: Recording | null = null;
recordButton.addEventListener("click", () => {
  if (recording) {
    const active = recording;
    recording = null;
    recordButton.textContent = "Record";
    recordButton.classList.remove("stage__action--active");
    void active
      .stop()
      .then((blob) => downloadBlob(blob, `${captureBasename()}.webm`))
      .catch((error) => console.warn("Recording failed:", error));
    return;
  }
  try {
    recording = startRecording(activeStageCanvas());
    recordButton.textContent = "Stop";
    recordButton.classList.add("stage__action--active");
  } catch (error) {
    console.warn("Recording unavailable:", error);
  }
});

let cinematic = false;
function setCinematic(on: boolean) {
  cinematic = on;
  document.body.classList.toggle("cinematic", on);
  systemsDomain.classList.toggle("domain--cinematic", on);
  cinematicToggle.textContent = on ? "Exit" : "Cinematic";
  cinematicToggle.setAttribute("aria-pressed", String(on));
  // The stage geometry changes when the rails collapse; refit both canvases.
  resize2dCanvas();
  threeScene.resize();
}

cinematicToggle.addEventListener("click", () => {
  setCinematic(!cinematic);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && cinematic) {
    setCinematic(false);
  }
});

// Update the superposition caption as the blend scrub moves (the frame loop
// reads the slider value directly for the animation).
modeBlend.addEventListener("input", () => {
  const modes = activeNormalModes();
  if (modes) {
    updateModeBlendLabel(modes);
  }
});

aboutButton.addEventListener("click", () => {
  aboutDialog.showModal();
});

aboutClose.addEventListener("click", () => {
  aboutDialog.close();
});

domainSystemsButton.addEventListener("click", () => {
  if (window.location.hash === "#fourier") {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  }
  setDomain("systems");
});

domainVerificationButton.addEventListener("click", () => {
  if (window.location.hash === "#fourier") {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  }
  setDomain("verification");
});

domainFourierButton.addEventListener("click", () => {
  if (window.location.hash !== "#fourier") {
    window.location.hash = "fourier";
  } else {
    setDomain("fourier");
  }
});

window.addEventListener("hashchange", () => {
  if (window.location.hash === "#fourier") {
    setDomain("fourier");
  } else if (activeDomain === "fourier") {
    setDomain("systems");
  }
});

systemSelect.addEventListener("change", () => {
  void selectExample(systemSelect.value);
});

function isCanvasMode(id: string): id is CanvasMode {
  return resolveRendererSurface(id) === "2d";
}

function isThreeMode(id: string): id is ThreeMode {
  return resolveRendererSurface(id) === "3d";
}

// A lens whose primitive does not exist yet (a new backend hint the viewer can't
// draw): routed to a graceful placeholder on the 2D stage, never a blank scene.
function isFallbackMode(id: string): boolean {
  return resolveRendererSurface(id) === "fallback";
}

// Turn an exported scalar-field name ("electricPotential") into a qualitative
// legend caption ("electric potential"). The legend stays decimal-free; this
// only humanizes the channel name the field was exported under.
function humanizeFieldName(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
}

function lensFor(id: string): ManifestLens {
  const lens = lensById.get(id);
  if (!lens) {
    throw new Error(`System references unknown lens: ${id}`);
  }
  return lens;
}

function populateSystemSelect() {
  systemSelect.replaceChildren();
  examples.forEach((example) => {
    const option = document.createElement("option");
    option.value = example.id;
    option.textContent = example.title;
    systemSelect.append(option);
  });
  if (selectedExample) {
    systemSelect.value = selectedExample.id;
  }
}

function renderSystemCatalog() {
  systemCatalog.replaceChildren();
  examples.forEach((example) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "catalog-item";
    button.dataset.systemId = example.id;
    button.classList.toggle("catalog-item--active", example.id === selectedExample?.id);
    button.innerHTML = `
      <span class="catalog-item__category">${example.category}</span>
      <strong>${example.title}</strong>
    `;
    // The catalog rail swaps the stage directly — no separate gallery page.
    button.addEventListener("click", () => {
      void selectExample(example.id);
    });
    systemCatalog.append(button);
  });
}

function updateCatalogActive() {
  systemCatalog.querySelectorAll<HTMLButtonElement>(".catalog-item").forEach((item) => {
    item.classList.toggle("catalog-item--active", item.dataset.systemId === selectedExample?.id);
  });
}

function renderVisualizationButtons() {
  visualizationModes.replaceChildren();
  if (!selectedExample || !selectedVisualization) {
    return;
  }
  const activeLensId = selectedVisualization.id;
  selectedExample.lenses.map(lensFor).forEach((visualization) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mode-switch__button";
    button.textContent = visualization.title;
    button.classList.toggle("mode-switch__button--active", visualization.id === activeLensId);
    button.addEventListener("click", () => {
      selectedVisualization = visualization;
      applyVisualization();
      renderVisualizationButtons();
    });
    visualizationModes.append(button);
  });
}

// The variant whose data matches the system's default export, or the first one
// — the family member shown when a system is first selected.
function defaultVariant(example: SystemManifest): ManifestParameterVariant | null {
  const variants = example.variants ?? [];
  if (variants.length === 0) {
    return null;
  }
  return variants.find((variant) => variant.dataPath === example.dataPath) ?? variants[0];
}

function renderVariantButtons() {
  variantModes.replaceChildren();
  const variants = selectedExample?.variants ?? [];
  variantSection.hidden = variants.length === 0;
  if (variants.length === 0) {
    return;
  }
  variants.forEach((variant) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mode-switch__button";
    button.textContent = variant.label;
    button.classList.toggle("mode-switch__button--active", variant.id === selectedVariant?.id);
    button.addEventListener("click", () => {
      if (variant.id === selectedVariant?.id) {
        return;
      }
      selectedVariant = variant;
      renderVariantButtons();
      void loadAndRender();
    });
    variantModes.append(button);
  });
}

// The normal-mode lens (FE-043) exposes a mode selector and a superposition
// scrub. The selector picks one exported mode shape; the blend slider scrubs a
// superposition toward the next mode (their two frequencies beat). Frequencies
// stay qualitative — buttons are numbered low→high, never labelled with decimals.
function activeNormalModes(): ManifestNormalModes | null {
  if (!selectedExample?.normalModes || selectedVisualization?.kind !== "normal-modes") {
    return null;
  }
  return selectedExample.normalModes;
}

function updateModeBlendLabel(modes: ManifestNormalModes) {
  const count = modes.coordinates.length;
  const blend = Number(modeBlend.value);
  if (blend > 0.001) {
    const next = ((selectedModeIndex + 1) % count) + 1;
    modeBlendLabel.textContent = `superpose → mode ${next}`;
  } else {
    modeBlendLabel.textContent = "superpose";
  }
}

// The exported 1D wave series for the active field-evolution lens (FE-046), or
// an empty array for any other lens. A system can export several (standing vs
// traveling string; packet amplitude vs envelope intensity), toggled on stage.
function activeWaveSeries(): ScalarFieldSeries[] {
  if (!trajectory || selectedVisualization?.kind !== "field-evolution") {
    return [];
  }
  return scalarFieldSeriesList(trajectory);
}

function renderWaveSeriesControls() {
  const series = activeWaveSeries();
  // A toggle only earns its place when there is more than one series to choose.
  waveSeriesSection.hidden = series.length < 2;
  waveSeriesModes.replaceChildren();
  if (series.length < 2) {
    return;
  }
  if (selectedSeriesIndex >= series.length) {
    selectedSeriesIndex = 0;
  }
  series.forEach((entry, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mode-switch__button";
    button.textContent = humanizeFieldName(entry.name);
    button.classList.toggle("mode-switch__button--active", index === selectedSeriesIndex);
    button.addEventListener("click", () => {
      if (index === selectedSeriesIndex) {
        return;
      }
      selectedSeriesIndex = index;
      renderWaveSeriesControls();
    });
    waveSeriesModes.append(button);
  });
}

// The exported membrane displacement surfaces for the membrane lens (FE-047), or
// an empty array for any other lens. The membrane exports one per shape family
// (rectangular and circular), switched on stage by the selector below.
function activeMembraneSurfaces(): SurfaceFieldSeries[] {
  if (!trajectory || selectedVisualization?.id !== "membraneModes") {
    return [];
  }
  return surfaceFieldSeriesList(trajectory);
}

// The membrane shape selector (rectangular / circular). It earns its place only
// when more than one surface is exported; switching rebuilds the Three.js surface
// from the chosen series without reloading the trajectory.
function renderMembraneControls() {
  const surfaces = activeMembraneSurfaces();
  membraneModesSection.hidden = surfaces.length < 2;
  membraneModesSelector.replaceChildren();
  if (surfaces.length < 2) {
    return;
  }
  if (selectedMembraneIndex >= surfaces.length) {
    selectedMembraneIndex = 0;
  }
  surfaces.forEach((entry, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mode-switch__button";
    button.textContent = humanizeFieldName(entry.name);
    button.classList.toggle("mode-switch__button--active", index === selectedMembraneIndex);
    button.addEventListener("click", () => {
      if (index === selectedMembraneIndex) {
        return;
      }
      selectedMembraneIndex = index;
      threeScene.selectMembraneSurface(index);
      renderMembraneControls();
    });
    membraneModesSelector.append(button);
  });
}

function renderModeControls() {
  const modes = activeNormalModes();
  modeControlsSection.hidden = modes === null;
  if (!modes) {
    return;
  }
  if (selectedModeIndex >= modes.frequencies.length) {
    selectedModeIndex = 0;
  }
  modeSelector.replaceChildren();
  modes.frequencies.forEach((_frequency, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mode-switch__button";
    button.textContent = `Mode ${index + 1}`;
    button.classList.toggle("mode-switch__button--active", index === selectedModeIndex);
    button.addEventListener("click", () => {
      if (index === selectedModeIndex) {
        return;
      }
      selectedModeIndex = index;
      // Picking a mode shows it pure; the scrub then superposes from there.
      modeBlend.value = "0";
      renderModeControls();
    });
    modeSelector.append(button);
  });
  updateModeBlendLabel(modes);
}

function loadActiveTrajectory(): Promise<Trajectory> {
  // Behind the StaticSource seam: a future GeneratedSource (Python server)
  // implements the same interface, so parameter-driven generation can drop in
  // here without changing the call site. A selected variant loads its own
  // exported data file, cached separately under a per-variant id.
  const example = selectedExample!;
  if (selectedVariant) {
    return trajectorySource.get({
      id: `${example.id}:${selectedVariant.id}`,
      dataPath: selectedVariant.dataPath,
    });
  }
  return trajectorySource.get(example);
}

function setCanvasMode(mode: "2d" | "3d") {
  const is2d = mode === "2d";
  canvas.classList.toggle("stage__canvas--active", is2d);
  threeCanvas.classList.toggle("stage__canvas--active", !is2d);
  threeScene.setActive(!is2d);
  // The fit-to-system control only applies to the orbit-controlled Three.js
  // scenes; the 2D canvas lenses have no camera to reset.
  fitToSystem.hidden = is2d;
}

function setDomain(domain: Domain) {
  activeDomain = domain;
  const systemsActive = domain === "systems";
  const verificationActive = domain === "verification";
  const fourierActive = domain === "fourier";
  systemsDomain.classList.toggle("domain--active", systemsActive);
  systemsDomain.hidden = !systemsActive;
  verificationDomain.classList.toggle("domain--active", verificationActive);
  verificationDomain.hidden = !verificationActive;
  fourierDomain.classList.toggle("domain--active", fourierActive);
  fourierDomain.hidden = !fourierActive;
  domainSystemsButton.classList.toggle("domain-switch__button--active", systemsActive);
  domainVerificationButton.classList.toggle("domain-switch__button--active", verificationActive);
  domainFourierButton.classList.toggle("domain-switch__button--active", fourierActive);
  threeScene.setActive(
    systemsActive && selectedVisualization !== null && isThreeMode(selectedVisualization.id),
  );
  if (systemsActive) {
    if (unmountVerification) {
      unmountVerification();
      unmountVerification = null;
    }
    if (unmountFourier) {
      unmountFourier();
      unmountFourier = null;
    }
    resize2dCanvas();
    threeScene.resize();
  } else if (verificationActive) {
    if (unmountFourier) {
      unmountFourier();
      unmountFourier = null;
    }
    void import("./verification/mount").then(({ mountVerificationApp, unmountVerificationApp }) => {
      if (activeDomain === "verification") {
        mountVerificationApp(verificationDomain);
        unmountVerification = unmountVerificationApp;
      }
    });
  } else {
    if (unmountVerification) {
      unmountVerification();
      unmountVerification = null;
    }
    void import("./labs/fourier/mount").then(({ mountFourierApp, unmountFourierApp }) => {
      if (activeDomain === "fourier") {
        mountFourierApp(fourierDomain);
        unmountFourier = unmountFourierApp;
      }
    });
  }
}

function activateSystemsDomain() {
  systemsDomain.classList.add("domain--active");
  systemsDomain.hidden = false;
  threeScene.setActive(
    selectedVisualization !== null && isThreeMode(selectedVisualization.id),
  );
  resize2dCanvas();
  threeScene.resize();
}

function applyVisualization() {
  if (!trajectory || !selectedVisualization) {
    return;
  }

  if (isThreeMode(selectedVisualization.id)) {
    setCanvasMode("3d");
    threeScene.setVisualization(selectedVisualization.id, trajectory);
  } else {
    // Both the 2D lenses and the fallback placeholder draw on the 2D canvas.
    setCanvasMode("2d");
  }

  // The scalar legend captions every scalar field the viewer paints: the
  // potential contour and the FE-044 scalar-field lens (an exported potential /
  // curvature / intensity grid). It stays hidden for non-scalar lenses rather
  // than leaving a stale key.
  if (selectedVisualization.kind === "potential-contour") {
    scalarLegend.setColormap(viridis, "potential", "low", "high");
    scalarLegend.show();
  } else if (selectedVisualization.kind === "static-fields") {
    const field = scalarField(trajectory);
    if (field) {
      scalarLegend.setColormap(viridis, humanizeFieldName(field.name), "low", "high");
      scalarLegend.show();
    } else {
      scalarLegend.hide();
    }
  } else if (selectedVisualization.id === "variableSpeedWavefront") {
    // The wavefront lens (FE-048) colors the front by the measured intensity proxy;
    // the legend keys the magma ramp qualitatively (spread → focused at caustics).
    scalarLegend.setColormap(magma, "wavefront intensity", "spread", "focused");
    scalarLegend.show();
  } else if (selectedVisualization.id === "surfaceGeodesic" && surfaceGeodesicGeometry(trajectory)?.curvature) {
    // FE-050: the surface mesh is tinted by exported Gaussian curvature; the legend
    // keys the viridis ramp qualitatively (saddle K<0 → dome K>0, flat in between).
    scalarLegend.setColormap(viridis, "Gaussian curvature", "saddle", "dome");
    scalarLegend.show();
  } else if (selectedVisualization.kind === "field-density") {
    scalarLegend.setColormap(viridis, "field amplitude", "trough", "crest");
    scalarLegend.show();
  } else {
    scalarLegend.hide();
  }

  // The field-magnitude legend keys the FE-045 glyph quiver; show it only when the
  // static-fields lens has an exported vector field to color.
  if (selectedVisualization.kind === "static-fields" && vectorField(trajectory)) {
    magnitudeLegend.show();
  } else {
    magnitudeLegend.hide();
  }

  // The body legend keys the N-body orbit-trail colors; it shows only when the
  // active trajectory carries an N-body orbit configuration.
  const nBody = nBodyConfig(trajectory);
  if (nBody) {
    bodyLegend.setEntries(
      Array.from({ length: nBody.bodyCount }, (_value, index) => ({
        label: `Body ${index + 1}`,
        color: bodyColor(index),
      })),
    );
    bodyLegend.show();
  } else {
    bodyLegend.hide();
  }

  // FE-088: the invariant HUD shows for any lens whose trajectory exports
  // series, except where a dedicated measured readout already owns that corner.
  const hasDedicatedReadout =
    selectedVisualization.id === "relativisticWorldline" ||
    selectedVisualization.id === "twinParadoxWorldlines" ||
    selectedVisualization.kind === "covariant-em-trajectory" ||
    selectedVisualization.kind === "field-density";
  if (hasDedicatedReadout) {
    invariantHUD.hide();
  } else {
    invariantHUD.show();
  }

  // FE-092: the constraint dock is the drone lens' own panel; other lenses clear
  // any active highlight and hide it.
  if (selectedVisualization.id === "droneGeofence") {
    constraintDock.show();
  } else {
    constraintDock.hide();
  }

  // The normal-mode selector + superposition scrub show only for the mode lens.
  renderModeControls();
  // The 1D wave series toggle (standing/traveling, amplitude/intensity) shows
  // only for a field-evolution lens carrying more than one exported series.
  renderWaveSeriesControls();
  // The membrane shape selector (rectangular/circular) shows only for the membrane
  // lens carrying more than one exported displacement surface.
  renderMembraneControls();
}

async function selectExample(exampleId: string) {
  const nextExample = examples.find((example) => example.id === exampleId) ?? examples[0];
  if (!nextExample) {
    return;
  }
  selectedExample = nextExample;
  selectedVisualization = lensFor(nextExample.lenses[0]);
  selectedVariant = defaultVariant(nextExample);
  selectedModeIndex = 0;
  selectedSeriesIndex = 0;
  selectedMembraneIndex = 0;
  modeBlend.value = "0";
  systemTitle.textContent = nextExample.title;
  systemSelect.value = nextExample.id;
  updateCatalogActive();
  renderVisualizationButtons();
  renderVariantButtons();
  await loadAndRender();
}

// Load the active system/variant trajectory and refresh every panel. Shared by
// system selection and variant switching; the load guard drops a stale result
// when a newer selection has already started loading.
async function loadAndRender() {
  if (!selectedExample) {
    return;
  }
  const example = selectedExample;
  const token = ++loadToken;
  clock.reset();
  syncPlayButton();
  structurePanel.clear();
  diagnosticsPanel.clear();

  const loaded = await loadActiveTrajectory();
  if (token !== loadToken) {
    return;
  }
  trajectory = loaded;
  pendulumBounds = example.id === "pendulum" ? computePendulumBounds(loaded) : null;
  invariantHUD.setTrajectory(loaded);
  constraintDock.setTrajectory(loaded);
  timeline.setDuration(trajectoryDuration(loaded));
  applyVisualization();
  void structurePanel.show(example.id, loaded);
  diagnosticsPanel.show(loaded);
}

function resize2dCanvas() {
  // Size the 2D canvas for both the canvas lenses and the fallback placeholder
  // (anything that is not a Three.js scene).
  if (!selectedVisualization || isThreeMode(selectedVisualization.id)) {
    return;
  }
  const pixelRatio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  canvas.width = Math.max(1, Math.floor(width * pixelRatio));
  canvas.height = Math.max(1, Math.floor(height * pixelRatio));
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
}

window.addEventListener("resize", () => {
  resize2dCanvas();
  threeScene.resize();
});

// A graceful placeholder for a lens whose viewer primitive does not exist yet:
// the backend already exports the data, the rendering primitive is on the way.
// Drawn instead of a blank stage so the new physics systems read honestly.
function drawFallbackStage(title: string, width: number, height: number) {
  drawStageBackground(ctx, width, height);
  ctx.save();
  ctx.textAlign = "center";
  ctx.fillStyle = theme.textPrimary;
  ctx.font = '18px "IBM Plex Sans", system-ui, sans-serif';
  ctx.fillText(title, width / 2, height / 2 - 10);
  ctx.fillStyle = theme.textMuted;
  ctx.font = '14px "IBM Plex Sans", system-ui, sans-serif';
  ctx.fillText("Visualization coming soon", width / 2, height / 2 + 16);
  ctx.restore();
}

function render(now: number) {
  if (activeDomain !== "systems") {
    requestAnimationFrame(render);
    return;
  }
  if (!trajectory || !selectedVisualization) {
    resize2dCanvas();
    drawStageBackground(ctx, canvas.clientWidth, canvas.clientHeight);
    ctx.fillStyle = theme.textMuted;
    ctx.font = '16px "IBM Plex Sans", system-ui, sans-serif';
    ctx.fillText("Loading example data...", 32, 48);
    requestAnimationFrame(render);
    return;
  }

  const time = clock.advance(now, Number(speedControl.value) * timeline.speedFactor);
  const duration = trajectoryDuration(trajectory);
  // Loop continuously: wrap the elapsed time so a finished run restarts instead
  // of dead-ending at the final sample.
  const wrappedTime = duration > 0 ? time % duration : time;
  const current = sampleTrajectory(trajectory, wrappedTime);
  timeline.update(wrappedTime);
  spacetimeReadout.hide();
  twinReadout.hide();
  covariantEmReadout.hide();
  scalarFieldDensityReadout.hide();
  if (isFallbackMode(selectedVisualization.id)) {
    resize2dCanvas();
    drawFallbackStage(selectedVisualization.title, canvas.clientWidth, canvas.clientHeight);
  } else if (selectedVisualization.id === "pendulumMotionPhase") {
    resize2dCanvas();
    drawPendulumScene(ctx, trajectory, pendulumBounds, current, canvas.clientWidth, canvas.clientHeight);
  } else if (isCanvasMode(selectedVisualization.id) && selectedVisualization.kind === "effective-potential") {
    drawEffectivePotentialScene(ctx, trajectory, current, canvas.clientWidth, canvas.clientHeight);
  } else if (selectedExample && isCanvasMode(selectedVisualization.id) && selectedVisualization.kind === "configuration-phase") {
    drawPhaseScene(ctx, trajectory, selectedExample, selectedVisualization, current, canvas.clientWidth, canvas.clientHeight);
  } else if (selectedExample && isCanvasMode(selectedVisualization.id) && selectedVisualization.kind === "potential-contour") {
    drawPotentialContourScene(ctx, trajectory, current, canvas.clientWidth, canvas.clientHeight);
  } else if (selectedExample && isCanvasMode(selectedVisualization.id) && selectedVisualization.kind === "potential-energy") {
    drawPotentialScene(ctx, trajectory, selectedExample, selectedVisualization, current, canvas.clientWidth, canvas.clientHeight);
  } else if (isCanvasMode(selectedVisualization.id) && selectedVisualization.kind === "static-fields") {
    const field = scalarField(trajectory);
    const vfield = vectorField(trajectory);
    if (field || vfield) {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (field) {
        drawScalarFieldScene(ctx, field, width, height);
      }
      // The vector field (glyphs + field lines) overlays the scalar heatmap on
      // the shared plot area, so the electric field rides its own potential.
      if (vfield) {
        const magnitudeScale = scalarScale(magma, [0, robustMagnitudeMax(vfield)]);
        drawVectorFieldOverlay(ctx, {
          field: vfield,
          lines: fieldLines(trajectory),
          magnitudeScale,
          area: fieldPlotArea(width, height),
        });
      }
    } else {
      resize2dCanvas();
      drawFallbackStage(selectedVisualization.title, canvas.clientWidth, canvas.clientHeight);
    }
  } else if (selectedVisualization.id === "variableSpeedWavefront") {
    drawWavefrontScene(ctx, trajectory, current, canvas.clientWidth, canvas.clientHeight);
  } else if (selectedVisualization.id === "relativisticWorldline") {
    resize2dCanvas();
    drawSpacetimeScene(ctx, trajectory, current, canvas.clientWidth, canvas.clientHeight);
    spacetimeReadout.update(spacetimeReadoutSnapshot(trajectory, current));
  } else if (selectedVisualization.id === "twinParadoxWorldlines") {
    resize2dCanvas();
    drawTwinParadoxScene(ctx, trajectory, current, canvas.clientWidth, canvas.clientHeight);
    twinReadout.update(twinReadoutSnapshot(trajectory));
  } else if (selectedVisualization.kind === "covariant-em-trajectory") {
    resize2dCanvas();
    drawCovariantEmScene(ctx, trajectory, current, canvas.clientWidth, canvas.clientHeight);
    covariantEmReadout.update(covariantEmReadoutSnapshot(trajectory));
  } else if (selectedVisualization.kind === "field-density") {
    resize2dCanvas();
    const series = scalarFieldSeriesList(trajectory)[0];
    if (series) {
      drawScalarFieldDensityScene(ctx, series, current, canvas.clientWidth, canvas.clientHeight);
      scalarFieldDensityReadout.update(scalarFieldDensityReadoutSnapshot(trajectory));
    } else {
      drawFallbackStage(selectedVisualization.title, canvas.clientWidth, canvas.clientHeight);
    }
  } else if (selectedVisualization.id === "henonHeilesPoincare") {
    drawPoincareSectionScene(ctx, trajectory, current, canvas.clientWidth, canvas.clientHeight);
  } else if (isCanvasMode(selectedVisualization.id) && selectedVisualization.kind === "field-evolution") {
    resize2dCanvas();
    const series = scalarFieldSeriesList(trajectory);
    const active = series[selectedSeriesIndex] ?? series[0];
    if (active) {
      drawWaveScene(ctx, active, time, canvas.clientWidth, canvas.clientHeight);
    } else {
      drawFallbackStage(selectedVisualization.title, canvas.clientWidth, canvas.clientHeight);
    }
  } else if (selectedVisualization.kind === "normal-modes" && selectedExample?.normalModes) {
    resize2dCanvas();
    drawNormalModeScene(
      ctx,
      selectedExample.normalModes,
      { modeIndex: selectedModeIndex, blend: Number(modeBlend.value), time },
      canvas.clientWidth,
      canvas.clientHeight,
    );
  } else {
    threeScene.render(current.state, time, current.index);
  }

  structurePanel.update(current.phase);
  diagnosticsPanel.update(current.phase);
  invariantHUD.update(current.index);
  constraintDock.update(current.index);
  requestAnimationFrame(render);
}

activateSystemsDomain();
if (window.location.hash === "#fourier") {
  setDomain("fourier");
}

async function initialize() {
  try {
    const manifest = await loadManifest();
    examples = manifest.systems;
    lensById = new Map(manifest.lenses.map((lens) => [lens.id, lens]));
    selectedExample = examples[0] ?? null;
    selectedVisualization = selectedExample ? lensFor(selectedExample.lenses[0]) : null;
    populateSystemSelect();
    renderSystemCatalog();
    // Boot straight into the workbench: render the first system's stage
    // immediately instead of waiting behind a splash gate.
    if (selectedExample) {
      await selectExample(selectedExample.id);
    }
  } catch (error) {
    console.warn("Manifest preload failed:", error);
  }
}

void initialize();

requestAnimationFrame(render);
