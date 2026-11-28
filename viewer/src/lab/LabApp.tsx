import { useEffect, useState } from "react";
import { currentRoute, onRoute, type Route } from "../shell/router";
import { loadIndex } from "./data";
import { LoadState } from "./LoadState";
import { StandingLegend } from "./StandingBadge";
import { HONESTY_NOTE } from "./standing";
import { StudyList } from "./StudyList";
import { StudyPage } from "./StudyPage";
import { useLoad } from "./util";

/** The Lab: every case-study package, rendered from the exported data alone. */
export function LabApp(): JSX.Element {
  const [route, setRoute] = useState<Route>(currentRoute);
  useEffect(() => onRoute((next) => next.view === "lab" && setRoute(next)), []);
  const index = useLoad(loadIndex, "index");
  const studyId = route.path[0];
  const entry = index.state === "ready" ? index.value.studies.find((s) => s.id === studyId) : undefined;
  return (
    <div className="lab">
      <div className="lab__inner">
        <header className="lab-head">
          <p className="lab-eyebrow">Lab · verification results</p>
          <p className="lab-honesty" data-honesty>
            {HONESTY_NOTE}
          </p>
          <details className="lab-head__legend" open={!studyId}>
            <summary>What the standings mean</summary>
            <StandingLegend />
          </details>
        </header>
        {index.state !== "ready" ? (
          <LoadState load={index} what="case-study data" />
        ) : !studyId ? (
          <StudyList index={index.value} />
        ) : entry ? (
          <StudyPage key={entry.id} entry={entry} route={route} />
        ) : (
          <LoadState load={{ state: "missing", detail: `no study "${studyId}" in index.json` }} what="such case study" />
        )}
      </div>
    </div>
  );
}
