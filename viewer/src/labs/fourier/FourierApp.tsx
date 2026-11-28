import { useEffect, useMemo, useRef, useState } from "react";
import katex from "katex";
import {
  loadFourierBundle,
  type ConvolutionData,
  type FourierBundle,
  type HilbertData,
  type SeriesData,
  type TransformData,
} from "./data";
import { clampIndex, prepareCanvas } from "./plot";
import { drawSeriesScene } from "./lessons/series";
import { drawConvolutionScene } from "./lessons/convolution";
import { drawTransformScene } from "./lessons/transform";
import { drawHilbertScene } from "./lessons/hilbert";

function MathText({ tex, display = false }: { tex: string; display?: boolean }): JSX.Element {
  return (
    <span
      className={display ? "fx-math fx-math--display" : "fx-math"}
      dangerouslySetInnerHTML={{
        __html: katex.renderToString(tex, { displayMode: display, throwOnError: false }),
      }}
    />
  );
}

/** Scan resolution for the static transform examples (pure display sweep). */
const SCAN_STEPS = 49;

type LessonView = {
  count: number;
  /** Playback speed in frames per second. */
  rate: number;
  /** Sweep back and forth instead of wrapping (parameter sweeps). */
  pingPong: boolean;
  sliderLabel: string;
  readout: string;
};

export function FourierApp(): JSX.Element {
  const [bundle, setBundle] = useState<FourierBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lessonIndex, setLessonIndex] = useState(0);
  const [seriesExampleIndex, setSeriesExampleIndex] = useState(0);
  const [kernelIndex, setKernelIndex] = useState(0);
  const [transformIndex, setTransformIndex] = useState(0);
  const [decayIndex, setDecayIndex] = useState(1);
  const reducedMotion = useMemo(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );
  const [playing, setPlaying] = useState(!reducedMotion);
  const [displayFrame, setDisplayFrame] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const progressRef = useRef(0);
  const displayFrameRef = useRef(0);

  useEffect(() => {
    let active = true;
    void loadFourierBundle()
      .then((loaded) => {
        if (active) setBundle(loaded);
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : "Fourier lesson data failed to load.");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const lesson = bundle?.lessons[lessonIndex] ?? null;
  const seriesData = lesson?.id === "series" ? (lesson.data as unknown as SeriesData) : null;
  const convolutionData =
    lesson?.id === "convolution" ? (lesson.data as unknown as ConvolutionData) : null;
  const transformData =
    lesson?.id === "transform" ? (lesson.data as unknown as TransformData) : null;
  const hilbertData = lesson?.id === "hilbert" ? (lesson.data as unknown as HilbertData) : null;

  const seriesExample = seriesData?.examples[seriesExampleIndex] ?? null;
  const kernelVariant = convolutionData?.variants[kernelIndex] ?? null;
  const transformExample = transformData?.examples[transformIndex] ?? null;

  const view: LessonView | null = useMemo(() => {
    if (seriesExample) {
      const frame = seriesExample.frames[clampIndex(displayFrame, seriesExample.frames.length)];
      return {
        count: seriesExample.frames.length,
        rate: 1.1,
        pingPong: false,
        sliderLabel: "Partial sum order",
        readout: `N = ${frame.order}`,
      };
    }
    if (kernelVariant) {
      const frame = kernelVariant.frames[clampIndex(displayFrame, kernelVariant.frames.length)];
      return {
        count: kernelVariant.frames.length,
        rate: 9,
        pingPong: false,
        sliderLabel: "Kernel position",
        readout: `x = ${frame.position.toFixed(2)}`,
      };
    }
    if (transformExample) {
      const frames = transformExample.frames;
      if (frames && frames.length > 1) {
        const frame = frames[clampIndex(displayFrame, frames.length)];
        return {
          count: frames.length,
          rate: 8,
          pingPong: true,
          sliderLabel: "Transform parameter",
          readout: `${transformExample.parameterLabel ?? "a"} = ${frame.parameter.toFixed(2)}`,
        };
      }
      return {
        count: SCAN_STEPS,
        rate: 14,
        pingPong: false,
        sliderLabel: "Scan position",
        readout: "linked scan",
      };
    }
    if (hilbertData) {
      const frame = hilbertData.frames[clampIndex(displayFrame, hilbertData.frames.length)];
      return {
        count: hilbertData.frames.length,
        rate: 1.2,
        pingPong: false,
        sliderLabel: "Projection order",
        readout: `N = ${frame.order}`,
      };
    }
    return null;
  }, [seriesExample, kernelVariant, transformExample, hilbertData, displayFrame]);

  // One continuous render loop: advances the playhead while playing, and
  // always redraws so resizes and control changes take effect immediately.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !lesson || !view) return undefined;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const period = view.pingPong ? 2 * (view.count - 1) : view.count;
      if (playing && period > 0) {
        progressRef.current = (progressRef.current + dt * view.rate) % period;
      }
      const frameFloat = view.pingPong
        ? view.count - 1 - Math.abs(progressRef.current - (view.count - 1))
        : Math.min(progressRef.current, view.count - 1);
      const whole = clampIndex(Math.floor(frameFloat), view.count);
      if (whole !== displayFrameRef.current) {
        displayFrameRef.current = whole;
        setDisplayFrame(whole);
      }
      const { ctx, width, height } = prepareCanvas(canvas);
      const mobile = width < 640;
      if (seriesData && seriesExample) {
        drawSeriesScene(ctx, width, height, seriesData, seriesExample, frameFloat, mobile);
      } else if (convolutionData && kernelVariant) {
        drawConvolutionScene(ctx, width, height, convolutionData, kernelVariant, frameFloat, mobile);
      } else if (transformData && transformExample) {
        drawTransformScene(
          ctx,
          width,
          height,
          transformData,
          transformExample,
          frameFloat,
          view.count,
          mobile,
        );
      } else if (hilbertData) {
        drawHilbertScene(ctx, width, height, hilbertData, frameFloat, decayIndex, mobile);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [
    lesson,
    view,
    playing,
    decayIndex,
    seriesData,
    seriesExample,
    convolutionData,
    kernelVariant,
    transformData,
    transformExample,
    hilbertData,
  ]);

  const resetPlayhead = () => {
    progressRef.current = 0;
    displayFrameRef.current = 0;
    setDisplayFrame(0);
  };

  const activeFormula = useMemo(() => {
    if (!lesson) return "";
    if (lesson.id === "transform" && transformExample) return transformExample.formula;
    return lesson.formula;
  }, [lesson, transformExample]);

  if (error) {
    return (
      <div className="fx-state">
        <strong>Fourier Lab unavailable</strong>
        <span>{error}</span>
      </div>
    );
  }
  if (!bundle || !lesson || !view) {
    return <div className="fx-state">Loading Fourier lesson data...</div>;
  }

  const renderInspector = () => {
    if (seriesData && seriesExample) {
      const frame = seriesExample.frames[clampIndex(displayFrame, seriesExample.frames.length)];
      return (
        <>
          <div className="fx-field">
            <span className="fx-label">signal</span>
            <div className="fx-segments" role="group" aria-label="Series signal">
              {seriesData.examples.map((item, index) => (
                <button
                  type="button"
                  key={item.id}
                  className={index === seriesExampleIndex ? "is-active" : ""}
                  onClick={() => {
                    setSeriesExampleIndex(index);
                    resetPlayhead();
                  }}
                >
                  {item.title}
                </button>
              ))}
            </div>
          </div>
          <MathText tex={seriesExample.formula} />
          <dl className="fx-readout">
            <div>
              <dt>L2 error</dt>
              <dd>{frame.l2Error.toFixed(4)}</dd>
            </div>
            <div>
              <dt>max error</dt>
              <dd>{frame.maxError.toFixed(4)}</dd>
            </div>
          </dl>
          {seriesExample.id === "step" ? (
            <p className="fx-note">
              The max error stays near the jump even as the mean-square error falls — that plateau
              is the Gibbs overshoot ringed on stage.
            </p>
          ) : null}
        </>
      );
    }
    if (convolutionData && kernelVariant) {
      const maxOuterMass = Math.max(
        ...convolutionData.variants.map((variant) => variant.outerMass),
        1e-9,
      );
      const massOk = Math.abs(kernelVariant.mass - 1) < 0.02;
      const positiveOk = kernelVariant.minimum >= -1e-6;
      return (
        <>
          <div className="fx-field">
            <span className="fx-label">kernel</span>
            <div className="fx-segments" role="group" aria-label="Convolution kernel">
              {convolutionData.variants.map((item, index) => (
                <button
                  type="button"
                  key={item.id}
                  className={index === kernelIndex ? "is-active" : ""}
                  onClick={() => {
                    setKernelIndex(index);
                    resetPlayhead();
                  }}
                >
                  {item.title}
                </button>
              ))}
            </div>
          </div>
          <p className={`fx-standing ${kernelVariant.isGoodKernel ? "fx-standing--good" : ""}`}>
            {kernelVariant.isGoodKernel ? "good kernel" : "comparison"} · {kernelVariant.quality}
          </p>
          <ul className="fx-props" aria-label="Good kernel properties">
            <li className={massOk ? "is-ok" : "is-bad"}>
              <span>unit mass</span>
              <b>{kernelVariant.mass.toFixed(3)}</b>
            </li>
            <li className={positiveOk ? "is-ok" : "is-bad"}>
              <span>minimum ≥ 0</span>
              <b>{kernelVariant.minimum.toFixed(2)}</b>
            </li>
            <li>
              <span>mass away from 0</span>
              <b>{kernelVariant.outerMass.toFixed(2)}</b>
              <i
                className="fx-meter"
                style={{ ["--fill" as string]: `${Math.min(100, (100 * kernelVariant.outerMass) / maxOuterMass)}%` }}
                aria-hidden="true"
              />
            </li>
          </ul>
          <p className="fx-note">Smaller outside mass means the average is more local.</p>
        </>
      );
    }
    if (transformData && transformExample) {
      return (
        <>
          <div className="fx-field">
            <span className="fx-label">example</span>
            <div className="fx-segments" role="group" aria-label="Transform example">
              {transformData.examples.map((item, index) => (
                <button
                  type="button"
                  key={item.id}
                  className={index === transformIndex ? "is-active" : ""}
                  onClick={() => {
                    setTransformIndex(index);
                    resetPlayhead();
                  }}
                >
                  {item.title}
                </button>
              ))}
            </div>
          </div>
          <p className="fx-note">{transformExample.note}.</p>
          {transformExample.frames ? (
            <p className="fx-note">
              Scrub the parameter sweep to move one domain and watch its paired effect in the
              other.
            </p>
          ) : (
            <p className="fx-note">
              A static pair: the scan links points of the two curves without changing either.
            </p>
          )}
        </>
      );
    }
    if (hilbertData) {
      const frame = hilbertData.frames[clampIndex(displayFrame, hilbertData.frames.length)];
      const space = hilbertData.decay.spaces[clampIndex(decayIndex, hilbertData.decay.spaces.length)];
      return (
        <>
          <dl className="fx-readout">
            <div>
              <dt>L2 residual</dt>
              <dd>{frame.residualNorm.toFixed(4)}</dd>
            </div>
            <div>
              <dt>energy</dt>
              <dd>{(100 * frame.capturedEnergy).toFixed(1)}%</dd>
            </div>
          </dl>
          <div className="fx-field">
            <span className="fx-label">decay class</span>
            <div className="fx-segments" role="group" aria-label="Function space example">
              {hilbertData.decay.spaces.map((item, index) => (
                <button
                  type="button"
                  key={item.id}
                  className={index === decayIndex ? "is-active" : ""}
                  onClick={() => setDecayIndex(index)}
                >
                  {item.title}
                </button>
              ))}
            </div>
          </div>
          <MathText tex={space.formula} />
          <p className="fx-note">{space.note}</p>
          <p className="fx-note">
            These classes bound pointwise decay on the line; the projection geometry above is a
            separate L2 statement about the circle.
          </p>
        </>
      );
    }
    return null;
  };

  return (
    <div className="fx-shell">
      <aside className="fx-rail" aria-label="Fourier lessons">
        <div className="fx-rail__head">
          <span>FOURIER LAB</span>
          <small>Stein &amp; Shakarchi · first ideas</small>
        </div>
        <nav className="fx-lessons">
          {bundle.lessons.map((item, index) => (
            <button
              type="button"
              key={item.id}
              className={index === lessonIndex ? "is-active" : ""}
              aria-current={index === lessonIndex ? "true" : undefined}
              onClick={() => {
                setLessonIndex(index);
                resetPlayhead();
                setPlaying(!reducedMotion);
              }}
            >
              <span>0{index + 1}</span>
              <strong>{item.kicker}</strong>
            </button>
          ))}
        </nav>
        <details className="fx-conventions">
          <summary>Conventions</summary>
          {Object.entries(bundle.conventions).map(([key, value]) =>
            key === "evidence" ? (
              <p key={key}>{value}</p>
            ) : (
              <MathText tex={value} display key={key} />
            ),
          )}
        </details>
      </aside>

      <main className="fx-workspace">
        <header className="fx-header">
          <p className="fx-eyebrow">{lesson.kicker}</p>
          <h1>{lesson.title}</h1>
        </header>
        <section className="fx-stage" aria-label={`${lesson.title} animation`}>
          <canvas ref={canvasRef} className="fx-canvas" />
        </section>
        <div className="fx-transport">
          <button
            type="button"
            className="fx-play"
            aria-pressed={playing}
            onClick={() => setPlaying((value) => !value)}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <input
            type="range"
            aria-label={view.sliderLabel}
            min={0}
            max={view.count - 1}
            step={1}
            value={displayFrame}
            onChange={(event) => {
              const value = Number(event.target.value);
              setPlaying(false);
              progressRef.current = value;
              displayFrameRef.current = value;
              setDisplayFrame(value);
            }}
          />
          <span className="fx-transport__readout">{view.readout}</span>
        </div>
        <section className="fx-caption">
          <MathText tex={activeFormula} display />
          <p>{lesson.explanation}</p>
        </section>
      </main>

      <aside className="fx-inspector" aria-label="Lesson controls">
        <p className="fx-label">active study</p>
        <h2>{lesson.kicker}</h2>
        {renderInspector()}
      </aside>
    </div>
  );
}
