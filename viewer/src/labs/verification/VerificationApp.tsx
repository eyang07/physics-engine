import { useState, useEffect } from "react";
import type {
  VerificationProblemSummary,
  VerificationProblem,
  PackageIndexEntry,
} from "../../data/verification";
import {
  loadVerificationIndex,
  loadVerificationPackageIndex,
  loadVerificationProblem,
} from "../../data/verification";
import type { ObligationKind } from "./status";
import { deriveClaimStatus } from "./status";
import { DocketRail } from "./DocketRail";
import { Masthead } from "./Masthead";
import { StateSpaceFigure } from "./StateSpaceFigure";
import { PlaybackBar } from "./PlaybackBar";
import { ObligationTable } from "./ObligationTable";
import { SmtConditionTable } from "./SmtConditionTable";
import { CertificateTraces } from "./CertificateTraces";
import { Appendix } from "./Appendix";
import { PlaybackClock } from "./playback";

const REGEN_CMD = "python -m scripts.generate_verification_problems";

export function VerificationApp(): JSX.Element {
  const [summaries, setSummaries] = useState<VerificationProblemSummary[]>([]);
  const [packageIndex, setPackageIndex] = useState<Map<string, PackageIndexEntry>>(new Map());
  const [problems, setProblems] = useState<Map<string, VerificationProblem>>(new Map());
  const [claimStatuses, setClaimStatuses] = useState<Map<string, ObligationKind>>(new Map());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedObligationId, setSelectedObligationId] = useState<string | null>(null);
  const [indexFailed, setIndexFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [clock, setClock] = useState<PlaybackClock>(() => new PlaybackClock());

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      const [index, pkgIndex] = await Promise.all([
        loadVerificationIndex(),
        loadVerificationPackageIndex(),
      ]);

      if (cancelled) return;

      if (index.problems.length === 0) {
        setIndexFailed(true);
        setLoading(false);
        return;
      }

      setSummaries(index.problems);
      setPackageIndex(pkgIndex);
      setSelectedId(index.problems[0].id);
      setLoading(false);

      // Eagerly load all problems in parallel for docket rung glyphs.
      for (const summary of index.problems) {
        void loadVerificationProblem(summary.dataPath).then((problem) => {
          if (cancelled) return;
          setProblems((prev) => new Map(prev).set(summary.dataPath, problem));
          setClaimStatuses((prev) =>
            new Map(prev).set(summary.id, deriveClaimStatus(problem)),
          );
        });
      }
    }

    void bootstrap();
    return () => { cancelled = true; };
  }, []);

  // Reset obligation selection and auto-play the clock whenever the selected problem changes.
  useEffect(() => {
    setSelectedObligationId(null);
    const newClock = new PlaybackClock(4);
    newClock.play();
    setClock((prev) => { prev.destroy(); return newClock; });
    return () => { newClock.destroy(); };
  }, [selectedId]);

  function handleSelect(id: string) {
    setSelectedId(id);
  }

  if (loading) {
    return (
      <div className="v-app">
        <p className="v-app__eyebrow">Verification Dossier</p>
        <p className="v-app__note">Loading…</p>
      </div>
    );
  }

  if (indexFailed || summaries.length === 0) {
    return (
      <div className="v-app">
        <p className="v-app__eyebrow">Verification Dossier</p>
        <p className="v-app__note v-app__note--error">
          Verification index not found. Regenerate with:
        </p>
        <pre className="v-app__regen-cmd">{REGEN_CMD}</pre>
      </div>
    );
  }

  const selectedSummary = summaries.find((s) => s.id === selectedId) ?? summaries[0];
  const selectedProblem = problems.get(selectedSummary.dataPath) ?? null;

  return (
    <div className="v-app v-app--dossier">
      <DocketRail
        summaries={summaries}
        packageIndex={packageIndex}
        problems={problems}
        claimStatuses={claimStatuses}
        selectedId={selectedId}
        onSelect={handleSelect}
      />
      <main className="v-dossier-main">
        {selectedProblem ? (
          <>
            <Masthead problem={selectedProblem} />
            <StateSpaceFigure
              problem={selectedProblem}
              clock={clock}
              selection={{ focusedObligationId: selectedObligationId }}
            />
            <PlaybackBar clock={clock} />
            <ObligationTable
              problem={selectedProblem}
              selectedObligationId={selectedObligationId}
              onSelectObligation={setSelectedObligationId}
            />
            <SmtConditionTable problem={selectedProblem} summary={selectedSummary} />
            <CertificateTraces
              problem={selectedProblem}
              clock={clock}
              selectedObligationId={selectedObligationId}
            />
            <Appendix problem={selectedProblem} summary={selectedSummary} />
          </>
        ) : (
          <div className="v-dossier-loading">
            <p className="v-app__note">Loading {selectedSummary.name}…</p>
          </div>
        )}
      </main>
    </div>
  );
}
