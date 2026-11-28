/**
 * Loading the case-study packages written by `make casestudies`
 * (viewer/public/data/casestudies/: index.json and <id>/result.json). Typed by
 * the generated contract; nothing is recomputed here.
 */

import type { VerificationIndex, VerificationResult } from "./contract.gen";

export const DATA_ROOT = "/data/casestudies";
export const REGENERATE = "make casestudies";

export type Load<T> =
  | { state: "loading" }
  | { state: "ready"; value: T }
  | { state: "missing"; detail: string }
  | { state: "error"; detail: string };

/** Fetch JSON; a 404 or a non-JSON reply (Vite's HTML fallback) is "missing". */
async function fetchJson<T>(path: string, schema: string): Promise<Load<T>> {
  let response: Response;
  try {
    response = await fetch(path);
  } catch (error) {
    return { state: "error", detail: `${path}: ${String(error)}` };
  }
  const type = response.headers.get("content-type") ?? "";
  if (response.status === 404 || (response.ok && !type.includes("json"))) {
    return { state: "missing", detail: `${path} was not found` };
  }
  if (!response.ok) return { state: "error", detail: `${path}: HTTP ${response.status}` };
  let value: unknown;
  try {
    value = await response.json();
  } catch (error) {
    return { state: "error", detail: `${path} is not valid JSON: ${String(error)}` };
  }
  const found = (value as { schema?: unknown } | null)?.schema;
  if (found !== schema) {
    return { state: "error", detail: `${path} has schema ${JSON.stringify(found)}, expected ${schema}` };
  }
  return { state: "ready", value: value as T };
}

let indexPending: Promise<Load<VerificationIndex>> | null = null;
const studies = new Map<string, Promise<Load<VerificationResult>>>();

export function loadIndex(): Promise<Load<VerificationIndex>> {
  if (!indexPending) {
    indexPending = fetchJson<VerificationIndex>(`${DATA_ROOT}/index.json`, "verification-index/v1");
    void indexPending.then((result) => {
      if (result.state !== "ready") indexPending = null;
    });
  }
  return indexPending;
}

export function loadStudy(path: string): Promise<Load<VerificationResult>> {
  let pending = studies.get(path);
  if (!pending) {
    pending = fetchJson<VerificationResult>(`${DATA_ROOT}/${path}`, "verification-result/v1");
    studies.set(path, pending);
    void pending.then((result) => {
      if (result.state !== "ready") studies.delete(path);
    });
  }
  return pending;
}

/** URL of a file inside a study's package (e.g. its smt/*.smt2). */
export function packageFile(studyId: string, path: string): string {
  return `${DATA_ROOT}/${studyId}/${path}`;
}

/** An exported exact rational ("589/256") as a float, for positioning on screen only. */
export function rationalToNumber(text: string): number {
  const [num, den] = text.split("/");
  const value = den === undefined ? Number(num) : Number(num) / Number(den);
  return Number.isFinite(value) ? value : Number.NaN;
}
