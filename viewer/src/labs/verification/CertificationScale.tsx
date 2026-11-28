import type { ObligationKind } from "./status";

interface CertificationScaleProps {
  claimStatus: ObligationKind;
  /** True only when every obligation has reached certified-numeric. */
  allCertified: boolean;
}

const RUNGS = [
  { index: 1, kind: "measured" as const, label: "① measured" },
  { index: 2, kind: "certified-numeric" as const, label: "② num. cert." },
  { index: 3, kind: "certificate-accepted" as const, label: "③ cert. accepted" },
  { index: 4, kind: "proved" as const, label: "④ proved" },
] as const;

function claimRung(status: ObligationKind): number {
  if (status === "certified-numeric") return 2;
  if (status === "measured") return 1;
  return 0;
}

/**
 * Horizontal 4-rung certification scale. The current rung is filled; higher
 * rungs are open with a dashed track ("not yet established"). Rung 2 shows
 * hatched fill when allCertified is true (i.e. every obligation is certified-numeric).
 */
export function CertificationScale({
  claimStatus,
  allCertified,
}: CertificationScaleProps): JSX.Element {
  const currentRung = claimRung(claimStatus);
  const violated = claimStatus === "violated";

  return (
    <div className="v-cert-scale" aria-label="certification scale">
      <div className="v-cert-scale__label">RIGOR</div>
      <div className="v-cert-scale__track">
        {RUNGS.map((rung, idx) => {
          const reached = !violated && currentRung >= rung.index;
          const isCurrentRung = !violated && currentRung === rung.index;
          const isCertRung = rung.index === 2;
          const showHatch = isCertRung && allCertified && reached;
          const isLast = idx === RUNGS.length - 1;

          return (
            <div key={rung.index} className="v-cert-scale__segment">
              <div
                className={[
                  "v-cert-scale__node",
                  reached ? "v-cert-scale__node--reached" : "v-cert-scale__node--open",
                  isCurrentRung ? "v-cert-scale__node--current" : "",
                  showHatch ? "v-cert-scale__node--hatched" : "",
                  violated ? "v-cert-scale__node--violated" : "",
                ].filter(Boolean).join(" ")}
                aria-current={isCurrentRung ? "true" : undefined}
              >
                {showHatch && (
                  <svg className="v-cert-scale__hatch" aria-hidden="true">
                    <defs>
                      <pattern id="scale-hatch" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)">
                        <line x1="0" y1="0" x2="0" y2="4" stroke="currentColor" strokeWidth="1.2" />
                      </pattern>
                    </defs>
                    <rect width="100%" height="100%" fill="url(#scale-hatch)" />
                  </svg>
                )}
              </div>
              <span className={[
                "v-cert-scale__node-label",
                reached ? "v-cert-scale__node-label--reached" : "",
              ].filter(Boolean).join(" ")}>
                {rung.label}
              </span>
              {!isLast && (
                <div
                  className={[
                    "v-cert-scale__connector",
                    reached && currentRung > rung.index
                      ? "v-cert-scale__connector--solid"
                      : "v-cert-scale__connector--dashed",
                  ].join(" ")}
                  aria-hidden="true"
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
