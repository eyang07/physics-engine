import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { FigureTrace } from "./contract.gen";
import { clampStep, exitStep, stepCount } from "./trace";
import { prefersReducedMotion } from "./util";

interface Props {
  trace: FigureTrace;
  step: number;
  onStep: (step: number) => void;
}

function Values({ names, values }: { names: string[]; values: string[] }) {
  return (
    <dl className="lab-readout__values">
      {names.map((name, k) => (
        <div key={name}>
          <dt>
            <code>{name}</code>
          </dt>
          <dd>
            <code className="lab-exact">{values[k] ?? "—"}</code>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Step or play through a counterexample trace; the exit step is the exported `trace.exit`. */
export function TracePlayer({ trace, step, onStep }: Props): JSX.Element {
  const count = stepCount(trace);
  const exit = exitStep(trace);
  const [playing, setPlaying] = useState(false);
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(
      () => {
        const next = stepRef.current + 1;
        if (next >= count) {
          setPlaying(false);
          return;
        }
        onStep(next);
      },
      prefersReducedMotion() ? 1200 : 650,
    );
    return () => window.clearInterval(timer);
  }, [playing, count, onStep]);

  const go = (target: number) => onStep(clampStep(trace, target));
  const onKey = (event: KeyboardEvent) => {
    const actions: Record<string, () => void> = {
      ArrowRight: () => go(step + 1),
      ArrowLeft: () => go(step - 1),
      Home: () => go(0),
      End: () => go(exit),
    };
    const action = actions[event.key];
    if (action && !(event.target instanceof HTMLInputElement)) {
      event.preventDefault();
      setPlaying(false);
      action();
    }
  };

  const atExit = step === exit;
  const isSample = step < trace.samples.length;
  const held = isSample && trace.disturbanceNames.length > 0 ? trace.disturbances[step] : undefined;
  return (
    <div className="lab-player" onKeyDown={onKey} role="group" aria-label="Counterexample trace player">
      <div className="lab-player__controls">
        <button type="button" onClick={() => go(0)} aria-disabled={step === 0} aria-label="First step">
          ⏮
        </button>
        <button type="button" onClick={() => go(step - 1)} aria-disabled={step === 0} aria-label="Previous step">
          ◀
        </button>
        <button
          type="button"
          className="lab-player__play"
          aria-pressed={playing}
          onClick={() => {
            if (!playing && step >= count - 1) go(0);
            setPlaying(!playing);
          }}
        >
          {playing ? "Pause" : "Play"}
        </button>
        <button type="button" onClick={() => go(step + 1)} aria-disabled={step >= count - 1} aria-label="Next step">
          ▶
        </button>
        <button type="button" onClick={() => go(exit)} aria-disabled={atExit} className="lab-player__exit">
          Go to exit
        </button>
        <input
          type="range"
          min={0}
          max={count - 1}
          step={1}
          value={step}
          aria-label="Trace step"
          aria-valuetext={atExit ? `step ${step}, exit` : `step ${step}`}
          onChange={(event) => {
            setPlaying(false);
            go(Number(event.target.value));
          }}
        />
      </div>
      <div className={`lab-readout${atExit ? " is-exit" : ""}`} aria-live="polite" data-step={step} data-exit={atExit}>
        <p className="lab-readout__head">
          Step {step} of {count - 1}
          {isSample ? ` · sample ${step}` : " · between samples"}
          {atExit && (
            <strong className="lab-readout__exit">
              {trace.exit.at === "sample"
                ? " · leaves the safe set at this sample"
                : ` · leaves the safe set τ = ${trace.exit.tau} after sample ${trace.exit.interval}`}
            </strong>
          )}
        </p>
        <Values
          names={trace.stateNames}
          values={isSample ? trace.samples[step] : trace.exit.at === "between" ? trace.exit.state : []}
        />
        {held && held.length > 0 && (
          <p className="lab-readout__held">
            held over the next interval: <Values names={trace.disturbanceNames} values={held} />
          </p>
        )}
        <p className="lab-muted lab-readout__hint">Exact values from the package. Keys: ← → step, Home, End = exit.</p>
      </div>
    </div>
  );
}
