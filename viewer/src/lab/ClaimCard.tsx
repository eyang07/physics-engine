import { ClaimFigure, type FigureState } from "./ClaimFigure";
import { ConditionTable } from "./ConditionTable";
import type { Claim } from "./contract.gen";
import { Counterexample } from "./Counterexample";
import { EnvelopeStrip } from "./EnvelopeStrip";
import { Evidence } from "./Evidence";
import { StandingBadge } from "./StandingBadge";
import { Section } from "./util";

export interface ClaimState extends FigureState {
  probe?: string;
}

interface Props {
  claim: Claim;
  studyId: string;
  state: ClaimState;
  onChange: (next: ClaimState) => void;
  nested?: boolean;
  focused?: boolean;
}

export function ClaimCard({ claim, studyId, state, onChange, nested, focused }: Props): JSX.Element {
  const Heading = nested ? "h4" : "h3";
  const selectedPart = claim.parts.length
    ? (claim.parts.find((p) => p.id === state.probe) ?? claim.parts[0])
    : null;
  return (
    <article
      className={`lab-claim${nested ? " lab-claim--nested" : ""}${focused ? " is-focused" : ""}`}
      id={nested ? undefined : `claim-${claim.id}`}
      data-claim={claim.id}
      data-standing={claim.standing}
      aria-labelledby={`title-${claim.id}`}
    >
      <header className="lab-claim__head">
        <div className="lab-claim__ids">
          <Heading className="lab-claim__title" id={`title-${claim.id}`}>
            <code>{claim.id}</code>
          </Heading>
          <span className="lab-tag">{claim.kind}</span>
        </div>
        <StandingBadge standing={claim.standing} vacuity={claim.vacuity} disagreement={claim.disagreement} />
      </header>
      <p className="lab-claim__statement">{claim.statement}</p>
      <details className="lab-claim__reduction">
        <summary>Reduction and side conditions</summary>
        <p>{claim.reduction}</p>
        {claim.sideConditions.length > 0 && (
          <ul>
            {claim.sideConditions.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        )}
      </details>

      {claim.parts.length > 0 && (
        <>
          <EnvelopeStrip claim={claim} selected={selectedPart?.id ?? null} onSelect={(id) => onChange({ probe: id })} />
          {selectedPart && (
            <ClaimCard
              claim={selectedPart}
              studyId={studyId}
              state={state}
              onChange={(next) => onChange({ ...next, probe: selectedPart.id })}
              nested
            />
          )}
        </>
      )}

      {claim.queries.length > 0 && <ConditionTable claim={claim} studyId={studyId} />}

      {claim.counterexample && (
        <Section title="Counterexample">
          <Counterexample ce={claim.counterexample} />
        </Section>
      )}

      {claim.parts.length === 0 && <Evidence evidence={claim.evidence} />}

      {claim.figure && (
        <Section title="State space" className="lab-section--figure">
          <ClaimFigure figure={claim.figure} claimId={claim.id} state={state} onChange={onChange} />
        </Section>
      )}
    </article>
  );
}
