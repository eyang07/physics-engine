import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { Claim, VerificationIndex, VerificationResult } from "../src/lab/contract.gen";
import { standingWords } from "../src/lab/standing";

// The Lab is checked against the packages Python wrote (`make casestudies`):
// every expectation below is read from the JSON, never hard-coded.
const DATA = new URL("../public/data/casestudies/", import.meta.url);

function readJson<T>(path: string): T {
  try {
    return JSON.parse(readFileSync(new URL(path, DATA), "utf8")) as T;
  } catch (error) {
    throw new Error(`missing case-study data (${path}); run \`make casestudies\` first: ${String(error)}`);
  }
}

const index = readJson<VerificationIndex>("index.json");
const studies = index.studies.map((entry) => ({ entry, result: readJson<VerificationResult>(entry.path) }));

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

test("the study list shows every study with its exported standing counts", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/#/lab");
  await expect(page.locator("[data-honesty]")).toContainText("not a machine-checked proof");
  for (const { entry } of studies) {
    const card = page.locator(`.lab-study-card[data-study="${entry.id}"]`);
    await expect(card).toContainText(entry.title);
    for (const [standing, count] of Object.entries(entry.standings)) {
      await expect(card).toContainText(`${count} ${standingWords(standing).label}`);
    }
  }
  expect(errors).toEqual([]);
});

for (const { entry, result } of studies) {
  test(`study ${entry.id}: every claim card shows the standing Python exported`, async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto(`/#/lab/${entry.id}`);
    await expect(page.locator(`.lab-study[data-study="${entry.id}"]`)).toBeVisible();
    await expect(page.locator("h1.lab-h1")).toHaveText(result.study.title);
    const cards = page.locator(".lab-claims > article.lab-claim");
    await expect(cards).toHaveCount(result.claims.length);

    const check = async (claim: Claim) => {
      const card = page.locator(`article[data-claim="${claim.id}"]`);
      await expect(card).toHaveAttribute("data-standing", claim.standing);
      const badge = card.locator(":scope > header .lab-badge").first();
      await expect(badge).toHaveText(standingWords(claim.standing).label);
      for (const condition of claim.conditions) {
        await expect(
          card.locator(`:scope > .lab-conditions tr[data-query="${condition.query}"] [data-condition-standing]`),
        ).toHaveAttribute("data-condition-standing", condition.standing);
      }
      if (claim.figure) {
        await expect(card.locator(":scope > .lab-section--figure canvas")).toHaveAttribute("aria-label", /State-space slice/);
      }
    };
    for (const claim of result.claims) {
      await check(claim);
      // A survey: select each probe and check the part it shows.
      for (const part of claim.parts) {
        await page.locator(`[data-probe="${part.id}"]`).click();
        await check(part);
      }
    }
    expect(errors).toEqual([]);
  });
}

test("a deep link restores study, claim, probe, field and trace step after reload", async ({ page }) => {
  const { result } = studies.find(({ result }) => result.claims.some((c) => c.parts.some((p) => p.figure?.traces.length)))!;
  const survey = result.claims.find((c) => c.parts.some((p) => p.figure?.traces.length))!;
  const part = survey.parts.find((p) => p.figure?.traces.length)!;
  const field = Object.keys(part.figure!.fields)[0];
  const url = `/#/lab/${result.study.id}/${encodeURIComponent(survey.id)}?probe=${encodeURIComponent(part.id)}&field=${field}&step=1`;
  const expectState = async () => {
    await expect(page.locator(`[data-probe="${part.id}"]`)).toHaveAttribute("aria-pressed", "true");
    const nested = page.locator(`article[data-claim="${part.id}"]`);
    await expect(nested).toHaveAttribute("data-standing", part.standing);
    await expect(nested.locator(`button[data-field="${field}"]`)).toHaveAttribute("aria-pressed", "true");
    await expect(nested.locator(".lab-readout")).toHaveAttribute("data-step", "1");
  };
  await page.goto(url);
  await expectState();
  await page.reload();
  await expectState();

  // In-page changes are written back to the URL and survive a reload too.
  const nested = page.locator(`article[data-claim="${part.id}"]`);
  await nested.getByRole("button", { name: "Next step" }).click();
  await expect(page).toHaveURL(/step=2/);
  await page.reload();
  await expect(page.locator(`article[data-claim="${part.id}"] .lab-readout`)).toHaveAttribute("data-step", "2");
});

test("the trace player steps from the first sample to the exported exit", async ({ page }) => {
  const { result } = studies.find(({ result }) => result.claims.some((c) => c.figure?.traces.length))!;
  const claim = result.claims.find((c) => c.figure?.traces.length)!;
  const trace = claim.figure!.traces[0];
  const exitStep = trace.exit.at === "sample" ? trace.exit.index : trace.samples.length;
  await page.goto(`/#/lab/${result.study.id}/${encodeURIComponent(claim.id)}?step=0`);
  const card = page.locator(`article[data-claim="${claim.id}"]`);
  const readout = card.locator(".lab-readout");
  await expect(readout).toHaveAttribute("data-step", "0");
  await expect(readout).toContainText(trace.samples[0][0]);
  // Keyboard: focus a control in the player and step with the arrow key.
  await card.getByRole("button", { name: "Go to exit" }).focus();
  for (let k = 0; k < exitStep; k += 1) await page.keyboard.press("ArrowRight");
  await expect(readout).toHaveAttribute("data-step", String(exitStep));
  await expect(readout).toHaveAttribute("data-exit", "true");
  await expect(readout).toContainText("leaves the safe set");
  const exitState = trace.exit.at === "sample" ? trace.samples[trace.exit.index] : trace.exit.state;
  for (const value of exitState) await expect(readout).toContainText(value);
  await page.keyboard.press("Home");
  await expect(readout).toHaveAttribute("data-step", "0");
  await page.keyboard.press("End");
  await expect(readout).toHaveAttribute("data-exit", "true");
});

test("missing data shows the regenerate command", async ({ page }) => {
  await page.route("**/data/casestudies/index.json", (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto("/#/lab");
  const state = page.locator('.lab-state[data-state="missing"]');
  await expect(state).toBeVisible();
  await expect(state).toContainText(index.regenerate);
});

test("the theme toggle switches the Lab to dark and back", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/#/lab");
  const toggle = page.locator("#themeToggle");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await toggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test.describe("screenshots", () => {
  test.use({ viewport: { width: 1280, height: 900 }, colorScheme: "light" });

  test("study list", async ({ page }) => {
    await page.goto("/#/lab");
    await expect(page.locator(".lab-study-card")).toHaveCount(studies.length);
    await expect(page).toHaveScreenshot("lab-list.png", { fullPage: true, maxDiffPixelRatio: 0.01 });
  });

  for (const { entry, result } of studies.filter(({ result }) => result.claims.length === 1 && result.claims[0].figure)) {
    test(`single-claim study ${entry.id}`, async ({ page }) => {
      await page.goto(`/#/lab/${entry.id}`);
      const card = page.locator(`article[data-claim="${result.claims[0].id}"]`);
      await expect(card).toBeVisible();
      // The sticky app bar would overlap a card taller than the viewport.
      await page.addStyleTag({ content: ".app-bar { position: static !important; }" });
      await page.waitForTimeout(300);
      await expect(card).toHaveScreenshot(`claim-${entry.id}.png`, { maxDiffPixelRatio: 0.01 });
    });
  }
});
