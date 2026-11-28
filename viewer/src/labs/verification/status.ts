/**
 * The single source of claim/obligation standing, rung, and wording for the
 * Verification domain. Nothing else in the viewer derives these — all status
 * display flows through here so dual-derivation cannot happen.
 */

import type {
  VerificationProblem,
  IrObligation,
  ProofStatus,
  EnclosureStatus,
} from "../../data/verification";

export type ObligationKind = "violated" | "pending" | "measured" | "certified-numeric";

export interface ObligationStanding {
  obligationId: string;
  kind: ObligationKind;
  /** 0 = violated/pending, 1 = measured, 2 = certified-numeric, 3+ = external/proved */
  rung: number;
}

const KIND_RANK: Record<ObligationKind, number> = {
  violated: -1,
  pending: 0,
  measured: 1,
  "certified-numeric": 2,
};

export function deriveObligationStanding(
  obligation: IrObligation,
  proofStatuses: ProofStatus[],
  enclosureStatuses: EnclosureStatus[],
): ObligationStanding {
  const statuses = proofStatuses.filter((s) => s.obligationId === obligation.id);
  const enclosures = enclosureStatuses.filter((e) => e.obligationId === obligation.id);

  if (statuses.some((s) => s.status === "measured-violated")) {
    return { obligationId: obligation.id, kind: "violated", rung: 0 };
  }
  if (enclosures.some((e) => e.verdict === "certified-holds")) {
    return { obligationId: obligation.id, kind: "certified-numeric", rung: 2 };
  }
  if (statuses.some((s) => s.status === "measured-holds")) {
    return { obligationId: obligation.id, kind: "measured", rung: 1 };
  }
  return { obligationId: obligation.id, kind: "pending", rung: 0 };
}

/** Minimum (weakest) obligation standing across all obligations = the claim status. */
export function deriveClaimStatus(problem: VerificationProblem): ObligationKind {
  if (problem.obligations.length === 0) return "pending";

  let minRank = KIND_RANK["certified-numeric"];
  let minKind: ObligationKind = "certified-numeric";

  for (const obl of problem.obligations) {
    const standing = deriveObligationStanding(
      obl,
      problem.proofStatuses,
      problem.enclosureStatuses,
    );
    if (KIND_RANK[standing.kind] < minRank) {
      minRank = KIND_RANK[standing.kind];
      minKind = standing.kind;
    }
  }

  return minKind;
}

/** All obligation standings for a problem, in declaration order. */
export function deriveAllStandings(problem: VerificationProblem): ObligationStanding[] {
  return problem.obligations.map((obl) =>
    deriveObligationStanding(obl, problem.proofStatuses, problem.enclosureStatuses),
  );
}

/** The claim-status line wording. Every string comes from this table — nothing else. */
export const STATUS_COPY: Record<ObligationKind, string> = {
  violated: "Claim status — measured violation · not discharged.",
  pending: "Claim status — no sampled evidence · external-required.",
  measured: "Claim status — measured evidence · not discharged.",
  "certified-numeric": "Claim status — sound numeric enclosure · not discharged.",
};

/** Per-obligation badge wording shown in the obligation table rows. */
export const OBLIGATION_STATUS_COPY: Record<ObligationKind, string> = {
  violated: "violated (sampled)",
  pending: "no evidence",
  measured: "measured holds",
  "certified-numeric": "certified numeric",
};
