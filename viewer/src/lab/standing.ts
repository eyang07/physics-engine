/**
 * The one place that words a standing. Every label, sentence and hue the Lab
 * shows for a standing, vacuity or verdict comes from here. Nothing in this
 * file decides a standing: the value always comes from the exported package
 * (engine/smt/standing.py computes it; engine/package.py re-checks it).
 */

import type { Claim, VerdictRecord } from "./contract.gen";

export type Standing = Claim["standing"];
export type Vacuity = Claim["vacuity"];
export type Tone = "both" | "closed" | "refuted" | "open" | "surveyed" | "warn";

interface StandingWords {
  label: string;
  tone: Tone;
  meaning: string;
}

export const STANDING_WORDS: Record<Standing, StandingWords> = {
  "closed-by-both": {
    label: "closed by both",
    tone: "both",
    meaning: "Z3 and cvc5 both answered unsat on every condition query.",
  },
  closed: {
    label: "closed",
    tone: "closed",
    meaning: "one solver answered unsat on every condition query; the other did not decide it.",
  },
  refuted: {
    label: "refuted",
    tone: "refuted",
    meaning: "a counterexample was found and validated exactly (a model, or a trace replayed in exact arithmetic).",
  },
  open: {
    label: "open",
    tone: "open",
    meaning: "undecided: some condition was not answered unsat, or the hypotheses were not shown non-empty.",
  },
  surveyed: {
    label: "surveyed",
    tone: "surveyed",
    meaning: "a survey, not a claim: every probed value was decided separately; each keeps its own standing.",
  },
};

export const VACUITY_WORDS: Record<Vacuity, { label: string; meaning: string; warn: boolean }> = {
  "non-vacuous": {
    label: "non-vacuous",
    meaning: "every witness query (the hypotheses alone) has a validated model.",
    warn: false,
  },
  vacuous: {
    label: "vacuous",
    meaning: "a witness query is unsat: the hypotheses are empty, so the conditions say nothing.",
    warn: true,
  },
  unchecked: {
    label: "vacuity unchecked",
    meaning: "no witness model was validated; the claim cannot be closed.",
    warn: true,
  },
  "not-assessed": {
    label: "vacuity not assessed",
    meaning: "this record carries no witness queries.",
    warn: true,
  },
};

export const DISAGREEMENT_WORDS = {
  label: "solver disagreement",
  meaning: "one solver answered unsat and another sat on the same query; the claim is left open.",
};

/** Shown once, at the top of every Lab page. */
export const HONESTY_NOTE =
  "“Closed” is a solver result: Z3 and/or cvc5 answered unsat on the stated queries, under the listed side " +
  "conditions. It is not a machine-checked proof. Figures are illustrations (floats, grids, numerical " +
  "integration), not evidence.";

export const OUTCOME_WORDS: Record<string, string> = {
  safe: "safe",
  unsafe: "unsafe",
  open: "open",
};

export function standingWords(standing: string): StandingWords {
  return STANDING_WORDS[standing as Standing] ?? STANDING_WORDS.open;
}

export function toneClass(standing: string): string {
  return `tone-${standingWords(standing).tone}`;
}

/** One verdict as words: the exported result plus what makes it count (or not). */
export function verdictText(verdict: VerdictRecord | undefined): string {
  if (!verdict) return "not run";
  if (verdict.result === "sat") return verdict.modelValidated ? "sat, model validated" : "sat, model not validated";
  if (verdict.result === "unknown") return verdict.reason ? `unknown (${verdict.reason})` : "unknown";
  return "unsat";
}

/** Tone of a verdict cell, by its exported result only. */
export function verdictTone(verdict: VerdictRecord | undefined, role: "condition" | "witness"): Tone {
  if (!verdict || verdict.result === "unknown") return "open";
  if (verdict.result === "unsat") return role === "condition" ? "both" : "warn";
  if (!verdict.modelValidated) return "open";
  return role === "condition" ? "refuted" : "both";
}
