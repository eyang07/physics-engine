import type {
  SmtVerdict,
  VerificationProblem,
  VerificationProblemSummary,
} from "../../data/verification";

// Rendering only: every standing shown here is the one exported by the Python
// engine (engine/smt/standing.py); nothing is recomputed in TypeScript.

interface SmtConditionTableProps {
  problem: VerificationProblem;
  summary: VerificationProblemSummary;
}

function verdictText(verdict: SmtVerdict | undefined): string {
  if (!verdict) return "not run";
  if (verdict.result === "sat") return verdict.modelValidated ? "sat (validated)" : "sat (unvalidated)";
  if (verdict.result === "unknown") return `unknown: ${verdict.reason}`;
  return verdict.result;
}

function queryUrl(packagePath: string | null, path: string): string | null {
  if (!packagePath) return null;
  return `${packagePath.slice(0, packagePath.lastIndexOf("/"))}/${path}`;
}

export function SmtConditionTable({ problem, summary }: SmtConditionTableProps): JSX.Element | null {
  if (problem.queries.length === 0) return null;
  const verdictFor = (queryId: string, solver: string) =>
    problem.verdicts.find((v) => v.queryId === queryId && v.solver === solver);

  return (
    <section className="v-smt" aria-label="SMT conditions">
      <p className="v-obl-table__eyebrow">
        SMT conditions <span className="v-obl-table__count">{problem.queries.length}</span>
      </p>
      {problem.claims.map((claim) => (
        <div key={claim.id} className="v-smt__claim">
          <p className="v-smt__claim-head">
            <span className={`v-smt__standing v-smt__standing--${claim.standing}`}>
              {claim.standing}
            </span>
            {claim.disagreement && <span className="v-smt__disagreement">solver disagreement</span>}
            <span className="v-smt__statement">{claim.statement}</span>
          </p>
          <table className="v-smt__table">
            <thead>
              <tr>
                <th>Condition</th>
                <th>Logic</th>
                <th>Z3</th>
                <th>cvc5</th>
                <th>Standing</th>
                <th>SMT-LIB</th>
              </tr>
            </thead>
            <tbody>
              {claim.queryIds.map((queryId) => {
                const query = problem.queries.find((q) => q.id === queryId);
                if (!query) return null;
                const url = queryUrl(summary.packagePath, query.path);
                const standing = claim.conditionStandings[queryId] ?? "open";
                return (
                  <tr key={queryId}>
                    <td>{query.meaning}</td>
                    <td><code>{query.logic}</code></td>
                    <td>{verdictText(verdictFor(queryId, "z3"))}</td>
                    <td>{verdictText(verdictFor(queryId, "cvc5"))}</td>
                    <td>
                      <span className={`v-smt__standing v-smt__standing--${standing}`}>{standing}</span>
                    </td>
                    <td>
                      {url ? (
                        <a href={url} download>
                          <code>{query.path.split("/").pop()}</code>
                        </a>
                      ) : (
                        <code>{query.path}</code>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
}
