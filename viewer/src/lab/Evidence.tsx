import { formatTick, linearScale } from "../figure";
import type { Evidence as EvidenceRecord, InferenceIteration, LevelSearchRecord } from "./contract.gen";
import { rationalToNumber } from "./data";
import { standingWords, toneClass } from "./standing";
import { Section } from "./util";

function Invariant({ evidence }: { evidence: EvidenceRecord }) {
  if (!evidence.invariant) return null;
  return (
    <Section title={evidence.given ? "Invariant (given)" : "Invariant (found)"}>
      <pre className="lab-formula">{evidence.invariant.display}</pre>
    </Section>
  );
}

function exampleText(example: NonNullable<InferenceIteration["example"]>): string {
  const parts: string[] = [String(example.kind)];
  for (const key of ["state", "successor", "tau", "exitState"]) {
    const value = example[key];
    if (value === undefined) continue;
    const text = Array.isArray(value)
      ? `(${value.join(", ")})`
      : typeof value === "object" && value
        ? Object.entries(value as Record<string, string>).map(([k, v]) => `${k} = ${v}`).join(", ")
        : String(value);
    parts.push(`${key}: ${text}`);
  }
  return parts.join(" · ");
}

function Inference({ evidence }: { evidence: EvidenceRecord }) {
  const inference = evidence.inference;
  if (!inference) return null;
  return (
    <Section title={`Inference — ${inference.iterations.length} iteration${inference.iterations.length === 1 ? "" : "s"}`}>
      <p className="lab-muted">
        {inference.method}
        {inference.spacerSeed ? ` · seed: ${inference.spacerSeed}` : ""}
      </p>
      <p>
        <strong>Outcome:</strong> {inference.outcome}
      </p>
      <details className="lab-iterations__all" open={inference.iterations.length <= 4}>
        <summary>
          {inference.iterations.length} iteration{inference.iterations.length === 1 ? "" : "s"}: each candidate and the
          example that broke it
        </summary>
        <ol className="lab-iterations" start={0}>
          {inference.iterations.map((it) => (
            <li key={it.index}>
              <span className="lab-iterations__head">
                <span className="lab-tag">{it.source}</span>
                {it.failedCondition ? (
                  <span>
                    failed <code>{it.failedCondition}</code>
                  </span>
                ) : (
                  <span>passed the verifier</span>
                )}
              </span>
              <details>
                <summary>candidate</summary>
                <pre className="lab-formula">{it.candidate}</pre>
              </details>
              {it.example && <span className="lab-iterations__example">counterexample to induction: {exampleText(it.example)}</span>}
            </li>
          ))}
        </ol>
      </details>
    </Section>
  );
}

/** Bisection probes on a number line, each coloured by its exported standing; the certified level marked. */
export function LevelLine({ search }: { search: LevelSearchRecord }): JSX.Element {
  const values = search.probes.map((p) => rationalToNumber(p.level));
  const all = [...values, ...search.bracket.map(rationalToNumber)].filter(Number.isFinite);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = (hi - lo || 1) * 0.06;
  const width = 640;
  const x = linearScale([lo - pad, hi + pad], [24, width - 24]);
  const certified = search.certifiedLevel ? rationalToNumber(search.certifiedLevel) : null;
  const summary =
    `Level search: ${search.probes.length} probes between ${formatTick(lo)} and ${formatTick(hi)}; ` +
    (search.certifiedLevel ? `certified level ${search.certifiedLevel}.` : "no level certified.");
  return (
    <figure className="lab-levelline">
      <svg viewBox={`0 0 ${width} 74`} role="img" aria-label={summary} preserveAspectRatio="xMidYMid meet">
        <line className="lab-levelline__axis" x1={x(lo - pad)} x2={x(hi + pad)} y1={40} y2={40} />
        {x.ticks(6).map((t) => (
          <g key={t}>
            <line className="lab-levelline__tick" x1={x(t)} x2={x(t)} y1={40} y2={45} />
            <text className="lab-levelline__label" x={x(t)} y={60} textAnchor="middle">
              {formatTick(t)}
            </text>
          </g>
        ))}
        {certified !== null && (
          <g className="lab-levelline__certified">
            <line x1={x(certified)} x2={x(certified)} y1={14} y2={40} />
            <text x={x(certified)} y={10} textAnchor={x(certified) > width * 0.7 ? "end" : "start"}>
              certified {search.certifiedLevel}
            </text>
          </g>
        )}
        {search.probes.map((p, k) => (
          <circle key={k} className={`lab-levelline__probe ${toneClass(p.standing)}`} cx={x(values[k])} cy={40} r={5}>
            <title>
              level {p.level}: {standingWords(p.standing).label}
            </title>
          </circle>
        ))}
      </svg>
      <figcaption>
        <details>
          <summary>{search.probes.length} probes (in search order)</summary>
          <ol className="lab-probes">
            {search.probes.map((p, k) => (
              <li key={k}>
                <code className="lab-exact">{p.level}</code>{" "}
                <span className={`lab-badge ${toneClass(p.standing)}`}>{standingWords(p.standing).label}</span>
              </li>
            ))}
          </ol>
        </details>
      </figcaption>
    </figure>
  );
}

function Decoupling({ evidence }: { evidence: EvidenceRecord }) {
  const d = evidence.decoupling;
  if (!d) return null;
  return (
    <Section title={`Decoupling — ${d.decoupled ? "checked: the groups decouple" : "the groups do not decouple"}`}>
      <ul className="lab-groups">
        {(d.groups ?? []).map((g) => (
          <li key={g.group}>
            group {g.group}: <code>{g.state.join(", ")}</code>
          </li>
        ))}
      </ul>
      {evidence.invariants && (
        <ul className="lab-groups">
          {Object.entries(evidence.invariants).map(([name, inv]) => (
            <li key={name}>
              invariant of <code>{name}</code>
              <pre className="lab-formula">{inv.display}</pre>
            </li>
          ))}
        </ul>
      )}
      {evidence.failed && <p>Failed group: {evidence.failed}</p>}
    </Section>
  );
}

/** Claim-specific evidence: invariant, inference, level search, decoupling. Envelope keys are drawn by the strip. */
export function Evidence({ evidence }: { evidence: EvidenceRecord }): JSX.Element | null {
  const has =
    evidence.invariant || evidence.inference || evidence.search || evidence.decoupling || evidence.proposer ||
    evidence.level || evidence.outcome;
  if (!has) return null;
  return (
    <div className="lab-evidence">
      {(evidence.outcome || evidence.level) && (
        <p className="lab-evidence__line">
          {evidence.outcome && (
            <span>
              <strong>Outcome:</strong> {evidence.outcome}
              {evidence.detail ? ` — ${evidence.detail}` : ""}
            </span>
          )}
          {evidence.level && !evidence.search && (
            <span>
              <strong>Level:</strong> <code className="lab-exact">{evidence.level}</code>
            </span>
          )}
        </p>
      )}
      {evidence.proposer && <p className="lab-muted">Proposer: {evidence.proposer}</p>}
      <Invariant evidence={evidence} />
      {evidence.search && (
        <Section title={`Level search — certified ${evidence.search.certifiedLevel ?? "none"}`}>
          <LevelLine search={evidence.search} />
        </Section>
      )}
      <Inference evidence={evidence} />
      <Decoupling evidence={evidence} />
    </div>
  );
}
