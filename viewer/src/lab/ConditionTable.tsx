import type { Claim, QueryRecord, VerdictRecord } from "./contract.gen";
import { packageFile } from "./data";
import { standingWords, toneClass, verdictText, verdictTone } from "./standing";

function solversOf(claim: Claim): string[] {
  const seen: string[] = [];
  for (const v of claim.verdicts) if (!seen.includes(v.solver)) seen.push(v.solver);
  return seen.length ? seen : ["z3", "cvc5"];
}

const SOLVER_NAMES: Record<string, string> = { z3: "Z3", cvc5: "cvc5" };

function VerdictCell({ verdict, role, solver }: { verdict: VerdictRecord | undefined; role: QueryRecord["role"]; solver: string }) {
  return (
    <td data-label={SOLVER_NAMES[solver] ?? solver}>
      <span className={`lab-verdict tone-${verdictTone(verdict, role)}`}>{verdictText(verdict)}</span>
      {verdict?.resourceUsage != null && (
        <span className="lab-verdict__cost" title="solver resource count (deterministic, not wall-clock)">
          {verdict.resourceUsage.toLocaleString("en-US")} res.
        </span>
      )}
    </td>
  );
}

function SmtLink({ studyId, query }: { studyId: string; query: QueryRecord }) {
  const name = query.path.split("/").pop() ?? query.path;
  return (
    <a className="lab-smt-link" href={packageFile(studyId, query.path)} download={name} title={`download ${name}`}>
      .smt2
    </a>
  );
}

/** One row per query: conditions first, then the witnesses that show the hypotheses are non-empty. */
export function ConditionTable({ claim, studyId }: { claim: Claim; studyId: string }): JSX.Element | null {
  if (claim.queries.length === 0) return null;
  const solvers = solversOf(claim);
  const verdict = (queryId: string, solver: string) =>
    claim.verdicts.find((v) => v.queryId === queryId && v.solver === solver);
  const standingOf = (queryId: string) => claim.conditions.find((c) => c.query === queryId);
  const conditions = claim.queries.filter((q) => q.role === "condition");
  const witnesses = claim.queries.filter((q) => q.role === "witness");
  const head = (last: string) => (
    <thead>
      <tr>
        <th scope="col">Query</th>
        <th scope="col">Logic</th>
        {solvers.map((s) => (
          <th key={s} scope="col">
            {SOLVER_NAMES[s] ?? s}
          </th>
        ))}
        <th scope="col">{last}</th>
        <th scope="col">SMT-LIB</th>
      </tr>
    </thead>
  );
  return (
    <div className="lab-conditions">
      <div className="lab-table-wrap">
        <table className="lab-table lab-table--stack" aria-label={`Condition queries of ${claim.id}`}>
          <caption>
            Conditions — each holds when the solver answers <code>unsat</code>
          </caption>
          {head("Condition")}
          <tbody>
            {conditions.map((q) => {
              const c = standingOf(q.id);
              return (
                <tr key={q.id} data-query={q.id}>
                  <th scope="row">
                    <span className="lab-query__meaning">{q.meaning}</span>
                    <code className="lab-query__id">{q.id}</code>
                  </th>
                  <td data-label="Logic">
                    <code>{q.logic}</code>
                  </td>
                  {solvers.map((s) => (
                    <VerdictCell key={s} solver={s} verdict={verdict(q.id, s)} role="condition" />
                  ))}
                  <td data-label="Condition">
                    {c ? (
                      <span className={`lab-badge ${toneClass(c.standing)}`} title={c.detail} data-condition-standing={c.standing}>
                        {standingWords(c.standing).label}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td data-label="SMT-LIB">
                    <SmtLink studyId={studyId} query={q} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {witnesses.length > 0 && (
        <div className="lab-table-wrap">
          <table className="lab-table lab-table--stack lab-table--witness" aria-label={`Witness queries of ${claim.id}`}>
            <caption>
              Witnesses — the hypotheses alone; a validated <code>sat</code> model shows they are non-empty
            </caption>
            {head("Shows")}
            <tbody>
              {witnesses.map((q) => (
                <tr key={q.id} data-query={q.id}>
                  <th scope="row">
                    <span className="lab-query__meaning">{q.meaning}</span>
                    <code className="lab-query__id">{q.id}</code>
                  </th>
                  <td data-label="Logic">
                    <code>{q.logic}</code>
                  </td>
                  {solvers.map((s) => (
                    <VerdictCell key={s} solver={s} verdict={verdict(q.id, s)} role="witness" />
                  ))}
                  <td className="lab-muted" data-label="Shows">non-vacuity</td>
                  <td data-label="SMT-LIB">
                    <SmtLink studyId={studyId} query={q} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
