import type { VerificationIndex } from "./contract.gen";
import { StandingCounts } from "./StandingBadge";
import { Prose } from "./util";

export function StudyList({ index }: { index: VerificationIndex }): JSX.Element {
  return (
    <section className="lab-list" aria-labelledby="lab-list-title">
      <h2 id="lab-list-title" className="lab-h2">
        Case studies <span className="lab-muted">{index.studies.length}</span>
      </h2>
      <ul className="lab-list__grid">
        {index.studies.map((study) => (
          <li key={study.id}>
            <a className="lab-study-card" href={`#/lab/${encodeURIComponent(study.id)}`} data-study={study.id}>
              <span className="lab-study-card__title">{study.title}</span>
              <span className="lab-study-card__summary">
                <Prose text={study.summary} />
              </span>
              <span className="lab-study-card__foot">
                <span className="lab-muted">
                  {study.claims} claim{study.claims === 1 ? "" : "s"}
                </span>
                <StandingCounts counts={study.standings} />
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
