import type { VerificationProblemSummary, PackageIndexEntry, VerificationProblem } from "../../data/verification";
import type { ObligationKind } from "./status";
import { RungGlyph } from "./RungGlyph";

interface DocketItemProps {
  summary: VerificationProblemSummary;
  regime: PackageIndexEntry | undefined;
  problem: VerificationProblem | null;
  claimStatus: ObligationKind | null;
  isSelected: boolean;
  onSelect: () => void;
}

function DocketItem({
  summary,
  regime,
  claimStatus,
  isSelected,
  onSelect,
}: DocketItemProps): JSX.Element {
  const isDisturbed = regime?.regime?.kind === "disturbance-robust";
  const effectiveKind: ObligationKind = claimStatus ?? "pending";

  return (
    <button
      type="button"
      className={["v-docket-item", isSelected ? "v-docket-item--active" : ""].filter(Boolean).join(" ")}
      onClick={onSelect}
      aria-pressed={isSelected}
    >
      <span className="v-docket-item__name">{summary.name}</span>
      <span className="v-docket-item__meta">
        <RungGlyph kind={effectiveKind} />
        <span className="v-docket-item__counts">
          {summary.counts.obligations} obl · {summary.counts.candidates} cand
        </span>
        {isDisturbed && (
          <span className="v-docket-item__regime-chip">disturbed</span>
        )}
      </span>
    </button>
  );
}

interface DocketRailProps {
  summaries: VerificationProblemSummary[];
  packageIndex: Map<string, PackageIndexEntry>;
  problems: Map<string, VerificationProblem>;
  claimStatuses: Map<string, ObligationKind>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function DocketRail({
  summaries,
  packageIndex,
  problems,
  claimStatuses,
  selectedId,
  onSelect,
}: DocketRailProps): JSX.Element {
  return (
    <nav className="v-docket-rail" aria-label="Verification docket">
      <div className="v-docket-rail__eyebrow">DOCKET</div>
      {summaries.map((summary) => (
        <DocketItem
          key={summary.id}
          summary={summary}
          regime={packageIndex.get(summary.id)}
          problem={problems.get(summary.dataPath) ?? null}
          claimStatus={claimStatuses.get(summary.id) ?? null}
          isSelected={summary.id === selectedId}
          onSelect={() => { onSelect(summary.id); }}
        />
      ))}
    </nav>
  );
}
