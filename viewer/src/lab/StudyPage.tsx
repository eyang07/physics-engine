import { useCallback, useEffect, useRef, useState } from "react";
import { navigate, type Route } from "../shell/router";
import { ClaimCard, type ClaimState } from "./ClaimCard";
import type { IndexEntry, VerificationResult } from "./contract.gen";
import { loadStudy } from "./data";
import { LoadState } from "./LoadState";
import { StandingBadge } from "./StandingBadge";
import { Prose, TeX, useLoad } from "./util";

function stateFromParams(params: Record<string, string>): ClaimState {
  const number = (v: string | undefined) => (v === undefined || v === "" || Number.isNaN(Number(v)) ? undefined : Number(v));
  return { probe: params.probe, field: params.field, trace: number(params.trace), step: number(params.step) };
}

function paramsFromState(state: ClaimState): Record<string, string> {
  const out: Record<string, string> = {};
  if (state.probe) out.probe = state.probe;
  if (state.field) out.field = state.field;
  if (state.trace !== undefined) out.trace = String(state.trace);
  if (state.step !== undefined) out.step = String(state.step);
  return out;
}

function System({ result }: { result: VerificationResult }) {
  const { system } = result;
  const parameters = Object.entries(system.parameters);
  return (
    <section className="lab-system" aria-labelledby="lab-system-title">
      <h2 id="lab-system-title" className="lab-h2">
        System <span className="lab-tag">{system.kind}</span>
      </h2>
      {system.description && (
        <p className="lab-system__description">
          <Prose text={system.description} />
        </p>
      )}
      <div className="lab-system__grid">
        <div>
          <p className="lab-control__label">Dynamics</p>
          <ul className="lab-dynamics">
            {system.dynamics.map((line) => (
              <li key={line.lhs} title={`${line.lhs} = ${line.text}`}>
                <TeX tex={line.latex} />
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="lab-control__label">State</p>
          <p className="lab-chips">
            {system.state.map((s) => (
              <code key={s}>{s}</code>
            ))}
          </p>
          {parameters.length > 0 && (
            <>
              <p className="lab-control__label">Bound parameters</p>
              <dl className="lab-params">
                {parameters.map(([k, v]) => (
                  <div key={k}>
                    <dt>
                      <code>{k}</code>
                    </dt>
                    <dd>
                      <code className="lab-exact">{v}</code>
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export function StudyPage({ entry, route }: { entry: IndexEntry; route: Route }): JSX.Element {
  const load = useLoad(() => loadStudy(entry.path), entry.path);
  const focus = route.path[1];
  const [states, setStates] = useState<Record<string, ClaimState>>(() =>
    focus ? { [focus]: stateFromParams(route.params) } : {},
  );
  // Follow the URL when it changes from outside (back/forward, a pasted link).
  useEffect(() => {
    if (focus) setStates((prev) => ({ ...prev, [focus]: stateFromParams(route.params) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, JSON.stringify(route.params)]);
  const scrolled = useRef(false);
  useEffect(() => {
    if (load.state !== "ready" || scrolled.current || !focus) return;
    scrolled.current = true;
    document.getElementById(`claim-${focus}`)?.scrollIntoView({ block: "start" });
  }, [load.state, focus]);

  const change = useCallback(
    (claimId: string, next: ClaimState) => {
      setStates((prev) => ({ ...prev, [claimId]: next }));
      navigate({ view: "lab", path: [entry.id, claimId], params: paramsFromState(next) }, true);
    },
    [entry.id],
  );

  if (load.state !== "ready") return <LoadState load={load} what={`the ${entry.id} package`} />;
  const result = load.value;
  return (
    <div className="lab-study" data-study={entry.id}>
      <nav className="lab-crumbs" aria-label="Breadcrumb">
        <a href="#/lab">All case studies</a> <span aria-hidden="true">/</span> <span>{entry.id}</span>
      </nav>
      <h1 className="lab-h1">{result.study.title}</h1>
      <p className="lab-summary">
        <Prose text={result.study.summary} />
      </p>
      <System result={result} />
      <section className="lab-claims" aria-labelledby="lab-claims-title">
        <h2 id="lab-claims-title" className="lab-h2">
          Claims <span className="lab-muted">{result.claims.length}</span>
        </h2>
        <ol className="lab-toc">
          {result.claims.map((claim) => (
            <li key={claim.id}>
              <a href={`#/lab/${encodeURIComponent(entry.id)}/${encodeURIComponent(claim.id)}`}
                 onClick={(event) => {
                   event.preventDefault();
                   document.getElementById(`claim-${claim.id}`)?.scrollIntoView({ block: "start" });
                   change(claim.id, states[claim.id] ?? {});
                 }}>
                <code>{claim.id}</code>
              </a>
              <StandingBadge standing={claim.standing} compact />
            </li>
          ))}
        </ol>
        {result.claims.map((claim) => (
          <ClaimCard
            key={claim.id}
            claim={claim}
            studyId={entry.id}
            state={states[claim.id] ?? {}}
            onChange={(next) => change(claim.id, next)}
            focused={claim.id === focus}
          />
        ))}
      </section>
    </div>
  );
}
