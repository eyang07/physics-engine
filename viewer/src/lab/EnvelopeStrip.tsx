import { useRef, type KeyboardEvent } from "react";
import { formatTick, linearScale } from "../figure";
import type { Claim } from "./contract.gen";
import { rationalToNumber } from "./data";
import { OUTCOME_WORDS, standingWords, toneClass } from "./standing";

interface Props {
  claim: Claim;
  selected: string | null;
  onSelect: (partId: string) => void;
}

/**
 * The probes of a survey along its parameter axis, each coloured by its own
 * exported standing. Nothing is drawn between probes: nothing is claimed there.
 * The bisection bracket, when exported, is marked with its stated assumption.
 */
export function EnvelopeStrip({ claim, selected, onSelect }: Props): JSX.Element | null {
  const probes = claim.evidence.probes ?? [];
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  if (probes.length === 0) return null;
  const parts = new Map(claim.parts.map((p) => [p.id, p]));
  const values = probes.map((p) => rationalToNumber(p.value));
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo || 1) * 0.08;
  const x = linearScale([lo - pad, hi + pad], [0, 100]);
  const bisection = claim.evidence.bisection;
  const bracket =
    bisection?.safeEnd && bisection.unsafeEnd
      ? [rationalToNumber(bisection.safeEnd), rationalToNumber(bisection.unsafeEnd)].sort((a, b) => a - b)
      : null;
  const parameter = claim.evidence.parameter ?? "parameter";
  const keyMove = (event: KeyboardEvent, k: number) => {
    const next = event.key === "ArrowRight" ? k + 1 : event.key === "ArrowLeft" ? k - 1 : -1;
    if (next < 0 || next >= probes.length || (event.key !== "ArrowRight" && event.key !== "ArrowLeft")) return;
    event.preventDefault();
    onSelect(probes[next].claim);
    buttons.current[next]?.focus();
  };
  return (
    <div className="lab-strip">
      <p className="lab-strip__title">
        Probed values of <code>{parameter}</code> — select one to see its claim
      </p>
      <div className="lab-strip__track" role="group" aria-label={`Probes of ${parameter}`}>
        <div className="lab-strip__rail" aria-hidden="true" />
        {bracket && (
          <div
            className="lab-strip__bracket"
            style={{ left: `${x(bracket[0])}%`, width: `${x(bracket[1]) - x(bracket[0])}%` }}
            title={bisection?.assumption}
            aria-hidden="true"
          />
        )}
        {probes.map((probe, k) => {
          const part = parts.get(probe.claim);
          const standing = part?.standing ?? "open";
          const isSelected = probe.claim === selected;
          return (
            <button
              key={probe.claim}
              ref={(el) => {
                buttons.current[k] = el;
              }}
              type="button"
              className={`lab-strip__probe ${toneClass(standing)}${isSelected ? " is-selected" : ""}`}
              style={{ left: `${x(values[k])}%` }}
              aria-pressed={isSelected}
              aria-label={`${parameter} = ${probe.value}: ${OUTCOME_WORDS[probe.outcome]}, ${standingWords(standing).label}`}
              onClick={() => onSelect(probe.claim)}
              onKeyDown={(event) => keyMove(event, k)}
              data-probe={probe.claim}
            >
              <span className="lab-strip__dot" aria-hidden="true" />
              <span className="lab-strip__value">{probe.value}</span>
              <span className="lab-strip__outcome">{OUTCOME_WORDS[probe.outcome]}</span>
            </button>
          );
        })}
      </div>
      <div className="lab-strip__axis" aria-hidden="true">
        <span>{formatTick(lo)}</span>
        <span>{formatTick(hi)}</span>
      </div>
      {bisection && (
        <p className="lab-strip__note">
          {bracket && (
            <>
              Bisection bracket {bisection.safeEnd} – {bisection.unsafeEnd} (shaded).{" "}
            </>
          )}
          {bisection.assumption}
          {bisection.stopped ? ` Stopped: ${bisection.stopped}` : ""}
        </p>
      )}
    </div>
  );
}
