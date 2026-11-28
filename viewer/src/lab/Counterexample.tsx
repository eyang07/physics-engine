import type { Counterexample as CE } from "./contract.gen";

function Assignment({ values }: { values: Record<string, string> }) {
  return (
    <span className="lab-assign">
      {Object.entries(values).map(([k, v]) => (
        <span key={k}>
          <code>{k}</code> = <code className="lab-exact">{v}</code>
        </span>
      ))}
    </span>
  );
}

const KIND_WORDS: Record<CE["kind"], string> = {
  model: "a validated model of a refuted condition",
  "sample-time-trace": "a trace that is outside the safe set at its last sample (replayed exactly)",
  "between-samples-trace": "a trace whose exact flow leaves the safe set between two samples (replayed exactly)",
  "between-samples-point": "states of the set whose exact flow leaves the safe set before the next sample",
};

/** The exported counterexample, exact values verbatim. */
export function Counterexample({ ce }: { ce: CE }): JSX.Element {
  return (
    <div className="lab-ce">
      <p className="lab-ce__kind">
        <code>{ce.kind}</code> — {KIND_WORDS[ce.kind]}
        {"solver" in ce && ce.solver ? <span className="lab-muted"> · found by {ce.solver}</span> : null}
      </p>
      {ce.kind === "model" && (
        <p>
          Query <code>{ce.query}</code>: <Assignment values={ce.model} />
        </p>
      )}
      {(ce.kind === "sample-time-trace" || ce.kind === "between-samples-trace") && (
        <div className="lab-table-wrap">
          <table className="lab-table lab-table--compact">
            <thead>
              <tr>
                <th scope="col">sample</th>
                {ce.stateNames.map((n) => (
                  <th key={n} scope="col">
                    <code>{n}</code>
                  </th>
                ))}
                {ce.kind === "between-samples-trace" && <th scope="col">held input</th>}
                {ce.disturbanceNames.length > 0 && <th scope="col">disturbance ({ce.disturbanceNames.join(", ")})</th>}
              </tr>
            </thead>
            <tbody>
              {ce.states.map((state, k) => (
                <tr key={k}>
                  <th scope="row">{k}</th>
                  {state.map((v, j) => (
                    <td key={j}>
                      <code className="lab-exact">{v}</code>
                    </td>
                  ))}
                  {ce.kind === "between-samples-trace" && (
                    <td>
                      <code className="lab-exact">{(ce.heldInputs[k] ?? []).join(", ") || "—"}</code>
                    </td>
                  )}
                  {ce.disturbanceNames.length > 0 && (
                    <td>
                      <code className="lab-exact">{(ce.disturbances[k] ?? []).join(", ") || "—"}</code>
                    </td>
                  )}
                </tr>
              ))}
              {ce.kind === "between-samples-trace" && (
                <tr className="lab-ce__exit">
                  <th scope="row">exit</th>
                  {ce.exitState.map((v, j) => (
                    <td key={j}>
                      <code className="lab-exact">{v}</code>
                    </td>
                  ))}
                  <td colSpan={1 + (ce.disturbanceNames.length > 0 ? 1 : 0)}>
                    τ = <code className="lab-exact">{ce.tau}</code> after sample {ce.exitInterval}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {ce.kind === "between-samples-point" && (
        <ol className="lab-ce__points">
          {ce.points.map((p, k) => (
            <li key={k}>
              from <Assignment values={p.state} /> with held input <Assignment values={p.heldInput} />, the flow
              reaches <Assignment values={p.exitState} /> at τ = <code className="lab-exact">{p.tau}</code>
              <span className="lab-muted"> ({p.solver})</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
