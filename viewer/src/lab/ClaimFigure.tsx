import { useMemo, useState } from "react";
import { extent, formatTick } from "../figure";
import type { Figure } from "./contract.gen";
import { StateSpaceFigure, type FigureView, type Layer } from "./StateSpaceFigure";
import { TracePlayer } from "./TracePlayer";
import { clampStep, exitStep } from "./trace";

export interface FigureState {
  field?: string;
  trace?: number;
  step?: number;
}

interface Props {
  figure: Figure;
  claimId: string;
  state: FigureState;
  onChange: (next: FigureState) => void;
}

const LAYER_LABELS: Record<Layer, string> = {
  vectors: "vector field",
  curves: "curves",
  trajectories: "trajectories",
  traces: "counterexample",
};

function Swatch({ token, dashed }: { token: string; dashed?: boolean }) {
  return <span className={`lab-swatch${dashed ? " lab-swatch--dashed" : ""}`} style={{ color: `var(${token})` }} aria-hidden="true" />;
}

/** The state-space figure of one claim, its controls, legend and (when exported) the trace player. */
export function ClaimFigure({ figure, claimId, state, onChange }: Props): JSX.Element {
  const fields = Object.keys(figure.fields);
  const field = state.field !== undefined ? (state.field === "none" ? null : state.field) : (fields[0] ?? null);
  const available: Layer[] = (["vectors", "curves", "trajectories", "traces"] as Layer[]).filter((layer) =>
    layer === "vectors"
      ? Boolean(figure.vectorField)
      : layer === "curves"
        ? figure.curves.length > 0
        : layer === "trajectories"
          ? figure.trajectories.length > 0
          : figure.traces.length > 0,
  );
  const [layers, setLayers] = useState<Set<Layer>>(() => new Set(available));
  const traceIndex = Math.min(state.trace ?? 0, Math.max(0, figure.traces.length - 1));
  const trace = figure.traces[traceIndex];
  const step = trace ? clampStep(trace, state.step ?? exitStep(trace)) : null;
  const view: FigureView = useMemo(
    () => ({ field, layers, trace: traceIndex, step }),
    [field, layers, traceIndex, step],
  );
  const range = field && figure.fieldKinds[field] === "scalar" ? extent(figure.fields[field]) : null;
  const diverging = range !== null && range[0] < 0 && range[1] > 0;
  const toggle = (layer: Layer) => {
    const next = new Set(layers);
    if (next.has(layer)) next.delete(layer);
    else next.add(layer);
    setLayers(next);
  };
  const embedding = Object.entries(figure.embedding);
  return (
    <figure className="lab-figure" data-claim-figure={claimId}>
      <div className="lab-figure__main">
        <StateSpaceFigure figure={figure} view={view} label={`Figure for ${claimId}`} />
        <figcaption className="lab-figure__note">
          {figure.note}
          {embedding.length > 0 && (
            <>
              {" "}
              · slice: {embedding.map(([k, v]) => `${k} = ${v}`).join(", ")}
            </>
          )}
        </figcaption>
      </div>
      <div className="lab-figure__side">
        {fields.length > 0 && (
          <div className="lab-control">
            <p className="lab-control__label">Field</p>
            <div className="lab-toggles" role="group" aria-label="Field shown as a heat map">
              {fields.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={field === name}
                  onClick={() => onChange({ ...state, field: name })}
                  data-field={name}
                >
                  {name}
                </button>
              ))}
              <button type="button" aria-pressed={field === null} onClick={() => onChange({ ...state, field: "none" })}>
                none
              </button>
            </div>
            {range && (
              <div className="lab-colorbar">
                <span className={`lab-colorbar__ramp${diverging ? " is-diverging" : ""}`} aria-hidden="true" />
                <span className="lab-colorbar__ticks">
                  <span>{formatTick(range[0])}</span>
                  {diverging && <span>0</span>}
                  <span>{formatTick(range[1])}</span>
                </span>
              </div>
            )}
            {field && figure.fieldKinds[field] === "indicator" && (
              <p className="lab-legend-line">
                <Swatch token="--plot-set-edge" /> shaded where <code>{field}</code> holds
              </p>
            )}
          </div>
        )}
        {available.length > 0 && (
          <div className="lab-control">
            <p className="lab-control__label">Layers</p>
            <div className="lab-toggles" role="group" aria-label="Figure layers">
              {available.map((layer) => (
                <button key={layer} type="button" aria-pressed={layers.has(layer)} onClick={() => toggle(layer)}>
                  {LAYER_LABELS[layer]}
                </button>
              ))}
            </div>
          </div>
        )}
        <ul className="lab-figure-legend">
          {figure.curves.map((curve, k) => (
            <li key={`c${k}`}>
              <Swatch token={`--plot-cat-${(k % 6) + 1}`} dashed={curve.kind === "polygon"} /> {curve.label}
            </li>
          ))}
          {figure.trajectories.some((t) => t.label === "measured") && (
            <li>
              <Swatch token="--plot-measured" /> measured (RK4, floats)
            </li>
          )}
          {figure.trajectories.some((t) => t.label === "simulated") && (
            <li>
              <Swatch token="--plot-simulated" /> simulated (exact sampled run)
            </li>
          )}
          {figure.traces.length > 0 && (
            <li>
              <Swatch token="--plot-trace" /> counterexample (exact samples, exact flow between)
            </li>
          )}
          {figure.vectorField && (
            <li>
              <Swatch token="--plot-vector" /> vector field direction
            </li>
          )}
        </ul>
        {figure.traces.length > 1 && (
          <div className="lab-control">
            <p className="lab-control__label">Trace</p>
            <div className="lab-toggles" role="group" aria-label="Counterexample trace">
              {figure.traces.map((_, k) => (
                <button key={k} type="button" aria-pressed={k === traceIndex} onClick={() => onChange({ ...state, trace: k, step: undefined })}>
                  {k + 1}
                </button>
              ))}
            </div>
          </div>
        )}
        {trace && step !== null && (
          <TracePlayer trace={trace} step={step} onStep={(s) => onChange({ ...state, trace: traceIndex, step: s })} />
        )}
      </div>
    </figure>
  );
}
