import type { VerificationProblem } from "../../data/verification";
import { deriveClaimStatus, deriveAllStandings, STATUS_COPY } from "./status";
import { CertificationScale } from "./CertificationScale";

interface MastheadProps {
  problem: VerificationProblem;
}

export function Masthead({ problem }: MastheadProps): JSX.Element {
  const claimStatus = deriveClaimStatus(problem);
  const standings = deriveAllStandings(problem);
  const allCertified =
    standings.length > 0 && standings.every((s) => s.kind === "certified-numeric");

  return (
    <header className="v-masthead">
      <div className="v-masthead__title-row">
        <h1 className="v-masthead__title">{problem.name}</h1>
        {problem.id && (
          <code className="v-masthead__model-id">{problem.id}</code>
        )}
      </div>
      <p className={`v-masthead__claim-status v-masthead__claim-status--${claimStatus}`}>
        {STATUS_COPY[claimStatus]}
      </p>
      <CertificationScale claimStatus={claimStatus} allCertified={allCertified} />
    </header>
  );
}
