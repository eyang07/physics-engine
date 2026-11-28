import { useState, useEffect } from "react";
import type {
  VerificationProblem,
  VerificationProblemSummary,
  PackageManifest,
  PackageComponent,
  EnclosureStatus,
  IrObligation,
} from "../../data/verification";
import { loadVerificationPackageManifest } from "../../data/verification";
import { MathSpan } from "./MathSpan";

interface AppendixProps {
  problem: VerificationProblem;
  summary: VerificationProblemSummary;
}

function packageBase(packagePath: string): string {
  return packagePath.slice(0, packagePath.lastIndexOf("/"));
}

function componentUrl(packagePath: string, component: PackageComponent): string {
  const base = packageBase(packagePath);
  const p = component.path.endsWith(".json")
    ? component.path
    : `${component.path}/index.json`;
  return `${base}/${p}`;
}

interface EnclosuresSectionProps {
  enclosures: EnclosureStatus[];
  obligations: IrObligation[];
}

function EnclosuresSection({ enclosures, obligations }: EnclosuresSectionProps): JSX.Element {
  return (
    <details className="v-appendix__subsection">
      <summary className="v-appendix__subsummary">
        Certified enclosures ({enclosures.length})
      </summary>
      <div className="v-appendix__enclosures">
        {enclosures.map((enc) => {
          const obl = obligations.find((o) => o.id === enc.obligationId);
          return (
            <div key={enc.id} className="v-appendix__enclosure">
              <div className="v-appendix__enclosure-head">
                <code className="v-appendix__id">{enc.obligationId}</code>
                <span
                  className={`v-appendix__verdict v-appendix__verdict--${enc.verdict === "certified-holds" ? "certified" : "other"}`}
                >
                  {enc.verdict}
                </span>
                <span className="v-appendix__ext-status">external-required</span>
              </div>
              {obl?.name && (
                <p className="v-appendix__enclosure-name">{obl.name}</p>
              )}
              <div className="v-appendix__enclosure-body">
                <div className="v-appendix__enclosure-block">
                  <span className="v-appendix__block-label">Box</span>
                  <dl className="v-appendix__box-dl">
                    {Object.entries(enc.box).map(([varName, [lo, hi]]) => (
                      <div key={varName} className="v-appendix__box-row">
                        <dt>
                          <code>{varName}</code>
                        </dt>
                        <dd>
                          <code>[{lo}, {hi}]</code>
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
                {enc.enclosure && (
                  <div className="v-appendix__enclosure-block">
                    <span className="v-appendix__block-label">Enclosure</span>
                    <code className="v-appendix__rational">
                      [{enc.enclosure.lower}, {enc.enclosure.upper}]
                    </code>
                    <p className="v-appendix__not-proof">
                      sound enclosure on the stated box — not a proof
                    </p>
                  </div>
                )}
              </div>
              {enc.soundnessAssumptions.length > 0 && (
                <details className="v-appendix__soundness">
                  <summary className="v-appendix__soundness-summary">
                    Soundness assumptions ({enc.soundnessAssumptions.length})
                  </summary>
                  <ol className="v-appendix__soundness-list">
                    {enc.soundnessAssumptions.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </details>
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}

interface PackageSectionProps {
  packagePath: string;
  manifest: PackageManifest | null;
}

function PackageSection({ packagePath, manifest }: PackageSectionProps): JSX.Element {
  return (
    <details className="v-appendix__subsection">
      <summary className="v-appendix__subsummary">Downloads</summary>
      {manifest ? (
        <ul className="v-appendix__pkg-list">
          {manifest.components.map((comp) => (
            <li key={comp.kind} className="v-appendix__pkg-item">
              <a
                className="v-appendix__pkg-link"
                href={componentUrl(packagePath, comp)}
                download
              >
                {comp.kind}
              </a>
              <span className="v-appendix__pkg-desc">{comp.description}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="v-app__note">Loading package manifest…</p>
      )}
    </details>
  );
}

export function Appendix({ problem, summary }: AppendixProps): JSX.Element {
  const [manifest, setManifest] = useState<PackageManifest | null>(null);

  useEffect(() => {
    if (!summary.packagePath) {
      setManifest(null);
      return;
    }
    setManifest(null);
    void loadVerificationPackageManifest(summary.packagePath).then(setManifest);
  }, [summary.packagePath]);

  const dynamics = problem.dynamics;
  const variableLatex = new Map(problem.variables.map((v) => [v.name, v.latex]));

  function stateLhsLatex(i: number, stepVar: string | null): string {
    const stateName = dynamics?.state[i] ?? `x_{${i}}`;
    const stateLatex = variableLatex.get(stateName) ?? stateName;
    if (dynamics?.kind === "discrete") {
      const k = stepVar ?? "k";
      return `${stateLatex}[${k}+1]`;
    }
    return `\\dot{${stateLatex}}`;
  }

  let dynamicsLatex: string | null = null;
  if (dynamics) {
    const exprs = dynamics.kind === "discrete" ? dynamics.update : dynamics.rhs;
    const stepVar = dynamics.stepVariable ?? null;
    if (exprs.length > 0) {
      const rows = exprs.map(
        (expr, i) => `${stateLhsLatex(i, stepVar)} &= ${expr.latex}`,
      );
      dynamicsLatex = `\\begin{aligned}${rows.join(" \\\\\n")}\\end{aligned}`;
    }
  }

  return (
    <section className="v-appendix">
      <details className="v-appendix__root">
        <summary className="v-appendix__root-summary">
          Appendix — dynamics · regions · candidates · assumptions · IR
        </summary>

        {dynamics && dynamicsLatex && (
          <details className="v-appendix__subsection" open>
            <summary className="v-appendix__subsummary">
              {dynamics.inputs.length > 0 ? "Open-loop dynamics" : "Closed-loop dynamics"}
            </summary>
            <div className="v-appendix__dynamics">
              <MathSpan display tex={dynamicsLatex} />
              {dynamics.inputs.length > 0 && (
                <div className="v-appendix__inputs">
                  {dynamics.inputs.map((inp) => (
                    <div key={inp.name} className="v-appendix__input-row">
                      <code>{inp.name}</code>
                      {inp.role && (
                        <span className="v-appendix__input-role"> {inp.role}</span>
                      )}
                      {inp.lower != null && inp.upper != null && (
                        <code className="v-appendix__input-bound">
                          {" "}
                          ∈ [{inp.lower}, {inp.upper}]
                        </code>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </details>
        )}

        {problem.regions.length > 0 && (
          <details className="v-appendix__subsection">
            <summary className="v-appendix__subsummary">
              Regions ({problem.regions.length})
            </summary>
            <dl className="v-appendix__dl">
              {problem.regions.map((region) => (
                <div key={region.id} className="v-appendix__dl-entry">
                  <dt>
                    <code className="v-appendix__id">{region.id}</code>
                    <span className="v-appendix__role-chip">{region.role}</span>
                  </dt>
                  <dd>
                    {region.expression && (
                      <div className="v-appendix__math-scroll">
                        <MathSpan
                          tex={
                            region.level != null
                              ? `${region.expression.latex} \\leq ${region.level}`
                              : region.expression.latex
                          }
                        />
                      </div>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        )}

        {problem.candidates.length > 0 && (
          <details className="v-appendix__subsection">
            <summary className="v-appendix__subsummary">
              Candidates ({problem.candidates.length})
            </summary>
            <dl className="v-appendix__dl">
              {problem.candidates.map((cand) => (
                <div key={cand.id} className="v-appendix__dl-entry">
                  <dt>
                    <code className="v-appendix__id">{cand.id}</code>
                    <span className="v-appendix__role-chip">{cand.kind}</span>
                    <span className="v-appendix__cand-status">candidate</span>
                  </dt>
                  <dd>
                    {cand.expression && (
                      <div className="v-appendix__math-scroll">
                        <MathSpan tex={cand.expression.latex} />
                      </div>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        )}

        {problem.assumptions.length > 0 && (
          <details className="v-appendix__subsection">
            <summary className="v-appendix__subsummary">
              Assumptions ({problem.assumptions.length})
            </summary>
            <dl className="v-appendix__dl">
              {problem.assumptions.map((assum) => (
                <div key={assum.id} className="v-appendix__dl-entry">
                  <dt>
                    <code className="v-appendix__id">{assum.id}</code>
                  </dt>
                  <dd>
                    {assum.description && (
                      <p className="v-appendix__desc">{assum.description}</p>
                    )}
                    {assum.expression && (
                      <div className="v-appendix__math-scroll">
                        <MathSpan tex={assum.expression.latex} />
                      </div>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        )}

        {problem.enclosureStatuses.length > 0 && (
          <EnclosuresSection
            enclosures={problem.enclosureStatuses}
            obligations={problem.obligations}
          />
        )}

        {summary.packagePath && (
          <PackageSection
            packagePath={summary.packagePath}
            manifest={manifest}
          />
        )}
      </details>
    </section>
  );
}
