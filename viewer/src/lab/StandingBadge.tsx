import type { Claim } from "./contract.gen";
import { DISAGREEMENT_WORDS, STANDING_WORDS, VACUITY_WORDS, standingWords, toneClass } from "./standing";

interface Props {
  standing: Claim["standing"] | string;
  vacuity?: Claim["vacuity"];
  disagreement?: boolean;
  compact?: boolean;
}

/** The exported standing, with vacuity and any solver disagreement beside it. */
export function StandingBadge({ standing, vacuity, disagreement, compact }: Props): JSX.Element {
  const words = standingWords(standing);
  const vac = vacuity ? VACUITY_WORDS[vacuity] : undefined;
  return (
    <span className="lab-badges" data-standing={standing}>
      <span className={`lab-badge ${toneClass(standing)}`} title={words.meaning}>
        {words.label}
      </span>
      {!compact && vac && (
        <span className={`lab-badge lab-badge--minor ${vac.warn ? "tone-warn" : "tone-quiet"}`} title={vac.meaning}>
          {vac.label}
        </span>
      )}
      {disagreement && (
        <span className="lab-badge tone-warn" title={DISAGREEMENT_WORDS.meaning}>
          {DISAGREEMENT_WORDS.label}
        </span>
      )}
    </span>
  );
}

const ORDER = ["closed-by-both", "closed", "surveyed", "refuted", "open"] as const;

/** Counts of standings, in a fixed order. */
export function StandingCounts({ counts }: { counts: Record<string, number> }): JSX.Element {
  return (
    <span className="lab-counts">
      {ORDER.filter((s) => counts[s]).map((s) => (
        <span key={s} className={`lab-count ${toneClass(s)}`} title={STANDING_WORDS[s].meaning}>
          <strong>{counts[s]}</strong> {STANDING_WORDS[s].label}
        </span>
      ))}
    </span>
  );
}

/** The definitions, shown once per page. */
export function StandingLegend(): JSX.Element {
  return (
    <dl className="lab-legend">
      {ORDER.map((s) => (
        <div key={s} className="lab-legend__row">
          <dt>
            <span className={`lab-badge ${toneClass(s)}`}>{STANDING_WORDS[s].label}</span>
          </dt>
          <dd>{STANDING_WORDS[s].meaning}</dd>
        </div>
      ))}
      <div className="lab-legend__row">
        <dt>
          <span className="lab-badge tone-warn">vacuous / unchecked</span>
        </dt>
        <dd>
          {VACUITY_WORDS.vacuous.meaning} A claim is closed only when it is {VACUITY_WORDS["non-vacuous"].label}:{" "}
          {VACUITY_WORDS["non-vacuous"].meaning}
        </dd>
      </div>
    </dl>
  );
}
