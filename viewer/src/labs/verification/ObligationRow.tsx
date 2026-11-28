import type { IrObligation, IrAssumption } from "../../data/verification";
import type { ObligationStanding } from "./status";
import { OBLIGATION_STATUS_COPY } from "./status";
import { MathSpan } from "./MathSpan";
import { RungGlyph } from "./RungGlyph";

interface ObligationRowProps {
  obligation: IrObligation;
  standing: ObligationStanding;
  worstMargin: number | null;
  assumptions: IrAssumption[];
  isSelected: boolean;
  onSelect: () => void;
}

const COMPARISON_LATEX: Record<string, string> = {
  "<=": "\\leq",
  ">=": "\\geq",
  "<": "<",
  ">": ">",
  "=": "=",
};

function buildClaimLatex(obligation: IrObligation): string | null {
  if (!obligation.expression) return null;
  const cmpLatex = COMPARISON_LATEX[obligation.comparison] ?? obligation.comparison;
  const rhs = obligation.rhs !== null ? String(obligation.rhs) : "0";
  return `${obligation.expression.latex} ${cmpLatex} ${rhs}`;
}

function formatMargin(margin: number): string {
  const sign = margin >= 0 ? "+" : "−";
  const abs = Math.abs(margin);
  if (abs === 0) return "0";
  if (abs < 0.001 || abs >= 1e6) return `${sign}${abs.toExponential(2)}`;
  if (abs >= 100) return `${sign}${abs.toFixed(1)}`;
  return `${sign}${abs.toPrecision(3)}`;
}

export function ObligationRow({
  obligation,
  standing,
  worstMargin,
  assumptions,
  isSelected,
  onSelect,
}: ObligationRowProps): JSX.Element {
  const claimLatex = buildClaimLatex(obligation);
  const statusText = OBLIGATION_STATUS_COPY[standing.kind];

  const obligationAssumptions = obligation.assumptionIds
    .map((id) => assumptions.find((a) => a.id === id))
    .filter((a): a is IrAssumption => a !== undefined);

  const assumptionSummary =
    obligationAssumptions.length === 0
      ? null
      : obligationAssumptions.length <= 3
        ? obligationAssumptions.map((a) => a.id.replace(/-/g, " ")).join(", ")
        : `${obligationAssumptions.length} assumptions`;

  const showDetail = isSelected && (worstMargin !== null || assumptionSummary !== null);

  return (
    <button
      type="button"
      className={[
        "v-obl-row",
        `v-obl-row--${standing.kind}`,
        isSelected ? "v-obl-row--selected" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-expanded={isSelected}
      onClick={onSelect}
    >
      <div className="v-obl-row__main">
        <span className="v-obl-row__glyph" aria-hidden="true">
          <RungGlyph kind={standing.kind} size={13} />
        </span>
        <span className="v-obl-row__claim">
          {claimLatex ? (
            <MathSpan tex={claimLatex} className="v-obl-row__math" />
          ) : (
            <code className="v-obl-row__name">{obligation.name}</code>
          )}
        </span>
        <span
          className={`v-obl-row__badge v-obl-row__badge--${standing.kind}`}
        >
          {statusText}
        </span>
      </div>
      {showDetail && (
        <div className="v-obl-row__detail">
          {worstMargin !== null && (
            <span
              className={`v-obl-row__margin v-obl-row__margin--${worstMargin >= 0 ? "holds" : "violated"}`}
            >
              margin {formatMargin(worstMargin)}
            </span>
          )}
          {assumptionSummary !== null && (
            <span className="v-obl-row__within">
              within{" "}
              <code className="v-obl-row__assumptions-text">{assumptionSummary}</code>
            </span>
          )}
        </div>
      )}
    </button>
  );
}
