import { expect, test } from "@playwright/test";

// Smoke coverage for the cinematic black-hole demo (blackhole.html): both
// regimes must boot, render frames, expose live telemetry, and stay free of
// runtime errors. SPIN (Kerr a = 0.9) is the default; ?mode=schw selects the
// Schwarzschild regime. Requires `npm run dev` (and ideally the generated
// data bundle).

declare global {
  interface Window {
    __bhReady?: boolean;
    __bhMode?: string;
    __bhErgo?: boolean;
    __bhSim?: { position: { set(x: number, y: number, z: number): void; length(): number } };
  }
}

test.describe("black-hole demo — SPIN (Kerr) default", () => {
  test("boots in Kerr mode with ergosphere, telemetry, and resonance scan", async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => pageErrors.push(error));

    await page.goto("/blackhole.html");
    await expect(page.locator("#bhCanvas")).toBeVisible();

    // The render loop marks readiness after its first frames.
    await page.waitForFunction(() => window.__bhReady === true, undefined, {
      timeout: 15_000,
    });

    // Regime plumbing: Kerr is the default and brings the ergosphere.
    expect(await page.evaluate(() => window.__bhMode)).toBe("kerr");
    expect(await page.evaluate(() => window.__bhErgo)).toBe(true);
    await expect(page.locator("#bhMode")).toContainText("SPIN");

    // Telemetry populates once the loop runs (M units in SPIN mode) and the
    // frame-drag readout is visible.
    await expect(page.locator("#bhRadius")).toContainText("M", { timeout: 10_000 });
    await expect(page.locator("#bhDilation")).not.toHaveText("—");
    await expect(page.locator("#bhDragWrap")).toBeVisible();

    // The survey chip reflects the SPIN target roster.
    await expect(page.locator("#bhSurvey")).toContainText(/SURVEY \d+\/\d+/);

    // Resonance scan: far from every target it pings without error; parked
    // in the retrograde-ISCO band it locks a scan and raises the toast.
    await page.keyboard.press("KeyF");
    await page.evaluate(() => {
      window.__bhSim!.position.set(8.3, 0.4, 0);
    });
    await page.keyboard.press("KeyF");
    await expect(page.locator("#bhToast")).toContainText("RETROGRADE ISCO", {
      timeout: 5_000,
    });

    // Help toggles from the keyboard and documents the resonance scan.
    await page.keyboard.press("KeyH");
    await expect(page.locator("#bhHelp")).toBeVisible();
    await expect(page.locator("#bhHelp")).toContainText("resonance");
    await page.keyboard.press("KeyH");
    await expect(page.locator("#bhHelp")).toBeHidden();

    expect(pageErrors).toEqual([]);
  });
});

test.describe("black-hole demo — Schwarzschild regime", () => {
  test("boots via ?mode=schw without ergosphere or drag readout", async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => pageErrors.push(error));

    await page.goto("/blackhole.html?mode=schw");
    await page.waitForFunction(() => window.__bhReady === true, undefined, {
      timeout: 15_000,
    });

    expect(await page.evaluate(() => window.__bhMode)).toBe("schw");
    expect(await page.evaluate(() => window.__bhErgo)).toBe(false);
    await expect(page.locator("#bhMode")).toContainText("SCHWARZSCHILD");
    await expect(page.locator("#bhRadius")).toContainText("rs", { timeout: 10_000 });
    await expect(page.locator("#bhDragWrap")).toBeHidden();
    await expect(page.locator("#bhSurvey")).toContainText(/SURVEY \d+\/\d+/);

    expect(pageErrors).toEqual([]);
  });
});
