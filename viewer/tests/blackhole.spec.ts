import { expect, test } from "@playwright/test";

// Smoke coverage for the cinematic black-hole demo (blackhole.html): the page
// must boot, render frames, expose live telemetry, and stay free of runtime
// errors. Requires `npm run dev` (and ideally the generated data bundle).

test.describe("black-hole demo", () => {
  test("boots, renders, and reports telemetry without errors", async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => pageErrors.push(error));

    await page.goto("/blackhole.html");
    await expect(page.locator("#bhCanvas")).toBeVisible();

    // The render loop marks readiness after its first frames.
    await page.waitForFunction(() => (window as { __bhReady?: boolean }).__bhReady === true, undefined, {
      timeout: 15_000,
    });

    // Telemetry populates once the loop runs.
    await expect(page.locator("#bhRadius")).toContainText("rs", { timeout: 10_000 });
    await expect(page.locator("#bhDilation")).not.toHaveText("—");

    // The science-survey chip reflects the target roster (9 with the full
    // bundle, fewer under analytic fallback).
    await expect(page.locator("#bhSurvey")).toContainText(/SURVEY \d+\/\d+/);

    // Help toggles from the keyboard.
    await page.keyboard.press("KeyH");
    await expect(page.locator("#bhHelp")).toBeVisible();
    await page.keyboard.press("KeyH");
    await expect(page.locator("#bhHelp")).toBeHidden();

    expect(pageErrors).toEqual([]);
  });
});
