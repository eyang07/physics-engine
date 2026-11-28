/**
 * Certificate-trace small multiples synchronized to the shared playhead (FE-077).
 *
 * One canvas lane per `certificateSeries` entry, driven by the shared
 * `PlaybackClock` so the playhead stays frame-locked with the state-space figure.
 * Obligation selection surfaces the worst sampled margin on bearing lanes.
 * Measured evidence — never a proof.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { VerificationProblem } from "../../data/verification";
import type { PlaybackClock } from "./playback";
import { MathSpan } from "./MathSpan";
import {
  drawCertificateLane,
  prepareCertificateLanes,
  type CertificateLaneDescriptor,
} from "./render/certificateLanes";
import { worstByObligation } from "./render/stateSpace";
import type { ObligationWorst } from "./render/stateSpace";
import { TraceLane } from "./TraceLane";

interface CertificateTracesProps {
  problem: VerificationProblem;
  clock: PlaybackClock;
  selectedObligationId: string | null;
}

// Intersection safe-set semantics stated once above named barrier lanes.
function IntersectionNote(): JSX.Element {
  return (
    <div className="diagnostic-intersection">
      <span className="diagnostic-intersection__lead">
        Safe set is the intersection of these candidate barriers:
      </span>
      <MathSpan tex="\{\max_i B_i \le 0\}" className="diagnostic-intersection__math" />
      <span className="diagnostic-intersection__tail">
        — safe only where every barrier holds. Both stay candidates, not certified.
      </span>
    </div>
  );
}

export function CertificateTraces({
  problem,
  clock,
  selectedObligationId,
}: CertificateTracesProps): JSX.Element {
  const trajectory = problem.trajectory;
  const { lanes, isIntersection } = useMemo(() => {
    if (!trajectory) return { lanes: [], isIntersection: false };
    return prepareCertificateLanes(trajectory.series, trajectory.certificateSeries);
  }, [trajectory]);

  const worsts = useMemo(
    () => worstByObligation(problem.proofStatuses),
    [problem.proofStatuses],
  );

  const laneRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const phaseRef = useRef(clock.currentPhase);
  const scheduleRef = useRef<() => void>(() => {});
  const selectedIdRef = useRef(selectedObligationId);
  selectedIdRef.current = selectedObligationId;
  const worstsRef = useRef(worsts);
  worstsRef.current = worsts;
  const lanesRef = useRef(lanes);
  lanesRef.current = lanes;

  const worstFor = useCallback(
    (descriptor: CertificateLaneDescriptor): ObligationWorst | null => {
      const selId = selectedIdRef.current;
      if (!selId || !descriptor.obligationIds.includes(selId)) return null;
      return worstsRef.current.get(selId) ?? null;
    },
    [],
  );

  // Redraw when selection changes so the closest-approach level updates while paused.
  useEffect(() => {
    scheduleRef.current();
  }, [selectedObligationId]);

  // Canvas draw loop: rAF-deduped, driven by the shared clock.
  useEffect(() => {
    let raf: number | null = null;

    function draw() {
      raf = null;
      lanesRef.current.forEach((descriptor, i) => {
        const canvas = laneRefs.current[i];
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        drawCertificateLane(
          {
            canvas,
            ctx,
            values: descriptor.values,
            baseline: descriptor.baseline,
            amplitude: descriptor.amplitude,
            selectedWorst: worstFor(descriptor),
          },
          phaseRef.current,
        );
      });
    }

    function schedule() {
      if (raf !== null) return;
      raf = requestAnimationFrame(draw);
    }
    scheduleRef.current = schedule;

    const unsub = clock.subscribe((phase) => {
      phaseRef.current = phase;
      schedule();
    });
    schedule();

    return () => {
      unsub();
      if (raf !== null) cancelAnimationFrame(raf);
      scheduleRef.current = () => {};
    };
  }, [clock, worstFor]);

  if (!trajectory || trajectory.certificateSeries.length === 0) {
    return (
      <p className="diagnostic-empty">No measured certificate series for this problem.</p>
    );
  }

  if (lanes.length === 0) {
    return (
      <p className="diagnostic-empty">No measured certificate series for this problem.</p>
    );
  }

  return (
    <div className="verif-certificate-traces">
      {isIntersection && <IntersectionNote />}
      {lanes.map((descriptor, i) => (
        <TraceLane
          key={descriptor.series}
          ref={(el) => {
            laneRefs.current[i] = el;
          }}
          descriptor={descriptor}
          selectedWorst={worstFor(descriptor)}
        />
      ))}
    </div>
  );
}
