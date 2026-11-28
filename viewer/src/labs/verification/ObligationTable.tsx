import type { VerificationProblem } from "../../data/verification";
import { deriveAllStandings } from "./status";
import { worstByObligation } from "./render/stateSpace";
import { ObligationRow } from "./ObligationRow";

interface ObligationTableProps {
  problem: VerificationProblem;
  selectedObligationId: string | null;
  onSelectObligation: (id: string | null) => void;
}

export function ObligationTable({
  problem,
  selectedObligationId,
  onSelectObligation,
}: ObligationTableProps): JSX.Element {
  const standings = deriveAllStandings(problem);
  const worsts = worstByObligation(problem.proofStatuses);

  function handleRowSelect(id: string) {
    onSelectObligation(selectedObligationId === id ? null : id);
  }

  return (
    <section className="v-obl-table" aria-label="Proof obligations">
      <p className="v-obl-table__eyebrow">
        Obligations{" "}
        <span className="v-obl-table__count">{standings.length}</span>
      </p>
      <div className="v-obl-table__rows">
        {standings.map((standing) => {
          const obligation = problem.obligations.find(
            (o) => o.id === standing.obligationId,
          );
          if (!obligation) return null;
          const worst = worsts.get(standing.obligationId);
          return (
            <ObligationRow
              key={obligation.id}
              obligation={obligation}
              standing={standing}
              worstMargin={worst?.margin ?? null}
              assumptions={problem.assumptions}
              isSelected={selectedObligationId === obligation.id}
              onSelect={() => { handleRowSelect(obligation.id); }}
            />
          );
        })}
      </div>
    </section>
  );
}
