import { useEffect, useRef } from "react";
import type { IrRegion, VerificationProblem } from "../../data/verification";
import type { StateSpaceSelection } from "./render/stateSpace";
import {
  prepareStateSpaceScene,
  renderStateSpace,
  renderStateSpaceEmpty,
  ROLE_DRAW_ORDER,
  roleStyle,
} from "./render/stateSpace";
import type { PlaybackClock } from "./playback";

interface StateSpaceFigureProps {
  problem: VerificationProblem;
  clock: PlaybackClock;
  selection: StateSpaceSelection;
}

export function StateSpaceFigure({ problem, clock, selection }: StateSpaceFigureProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef(prepareStateSpaceScene(problem));
  const selectionRef = useRef(selection);
  const phaseRef = useRef(clock.currentPhase);
  const scheduleRef = useRef<() => void>(() => {});

  // Keep selection ref current (read synchronously in the draw callback).
  selectionRef.current = selection;

  useEffect(() => {
    sceneRef.current = prepareStateSpaceScene(problem);
    scheduleRef.current();
  }, [problem]);

  useEffect(() => {
    scheduleRef.current();
  }, [selection]);

  // Set up the canvas: DPR-aware ResizeObserver + clock subscription.
  // Drawing only happens inside rAF callbacks (scheduleRef.current).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let dpr = window.devicePixelRatio || 1;
    let cssW = canvas.offsetWidth;
    let cssH = canvas.offsetHeight;
    let raf: number | null = null;

    function draw() {
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      const scene = sceneRef.current;
      if (!scene) {
        renderStateSpaceEmpty(ctx, cssW, cssH);
      } else {
        renderStateSpace(ctx, scene, selectionRef.current, phaseRef.current, cssW, cssH);
      }
      ctx.restore();
      raf = null;
    }

    function schedule() {
      if (raf !== null) return;
      raf = requestAnimationFrame(draw);
    }
    scheduleRef.current = schedule;

    function resize(w: number, h: number) {
      dpr = window.devicePixelRatio || 1;
      cssW = w;
      cssH = h;
      if (!canvas) return;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        resize(entry.contentRect.width, entry.contentRect.height);
        schedule();
      }
    });
    ro.observe(canvas);
    resize(canvas.offsetWidth, canvas.offsetHeight);

    const unsub = clock.subscribe((phase) => {
      phaseRef.current = phase;
      schedule();
    });

    schedule();

    return () => {
      ro.disconnect();
      unsub();
      if (raf !== null) cancelAnimationFrame(raf);
      scheduleRef.current = () => {};
    };
  }, [clock]);

  return (
    <figure className="v-state-space">
      <canvas
        ref={canvasRef}
        className="v-state-space__canvas"
        aria-label="State-space phase plane figure"
      />
      <SetBuilderCaption problem={problem} />
    </figure>
  );
}

function SetBuilderCaption({ problem }: { problem: VerificationProblem }): JSX.Element {
  const byRole = new Map<string, IrRegion>();
  for (const region of problem.regions) {
    if (!byRole.has(region.role)) byRole.set(region.role, region);
  }
  const entries = ROLE_DRAW_ORDER.flatMap((role) => {
    const region = byRole.get(role);
    if (!region) return [];
    return [{ role, name: region.name, expr: region.expression?.display ?? null }];
  });
  const extra = problem.regions.filter(
    (r) => !ROLE_DRAW_ORDER.includes(r.role) && !byRole.has(r.role),
  );
  for (const region of extra) {
    if (!byRole.has(region.role)) {
      byRole.set(region.role, region);
      entries.push({ role: region.role, name: region.name, expr: region.expression?.display ?? null });
    }
  }

  if (entries.length === 0) return <></>;

  return (
    <figcaption className="v-state-space__caption">
      {entries.map(({ role, name, expr }) => {
        const style = roleStyle(role);
        return (
          <span key={role} className="v-state-space__region-label">
            <span
              className="v-state-space__region-chip"
              style={{ background: style.fill, borderColor: style.stroke }}
              aria-hidden="true"
            />
            <span className="v-state-space__region-name">{name}</span>
            {expr && (
              <span className="v-state-space__region-expr">{expr}</span>
            )}
          </span>
        );
      })}
    </figcaption>
  );
}
