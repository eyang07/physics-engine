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
    __bhSim?: {
      position: { set(x: number, y: number, z: number): void; length(): number };
      thrustMultiplier: number;
    };
    __bhGame?: {
      fuel: number;
      hull: number;
      score: number;
      credits(): number;
      award(points: number): void;
    };
    __bhFlares?: { phase: string; trigger(): void };
    __bhTrial?: { running: boolean };
    __bhUpgrades?: { purchase(trackId: string): boolean };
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

    // Game chrome: mission panel, score chip, resource bars, orbital radar.
    await expect(page.locator("#bhMissionIndex")).toContainText(/MISSION \d+\/\d+/);
    await expect(page.locator("#bhMissionTitle")).toContainText("FIRST LIGHT");
    await expect(page.locator("#bhScore")).toContainText(/SCORE \d+/);
    await expect(page.locator("#bhBars")).toBeVisible();
    await expect(page.locator("#bhRadar")).toBeVisible();

    // The game opens docked at Haven Station.
    await expect(page.locator("#bhDockPrompt")).toContainText("HAVEN", {
      timeout: 10_000,
    });

    // Resonance scan: far from every target it pings without error; parked
    // in the retrograde-ISCO band it locks a scan and raises the toast.
    // A short burn first releases the dock clamps so the teleport sticks.
    await page.keyboard.press("KeyF");
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(250);
    await page.keyboard.up("KeyW");
    await page.evaluate(() => {
      window.__bhSim!.position.set(8.3, 0.4, 0);
    });
    await page.keyboard.press("KeyF");
    await expect(page.locator("#bhToast")).toContainText("RETROGRADE ISCO", {
      timeout: 5_000,
    });

    // A scan scores points.
    expect(await page.evaluate(() => window.__bhGame!.score)).toBeGreaterThan(0);

    // Burns spend propellant.
    const fuelBefore = await page.evaluate(() => window.__bhGame!.fuel);
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(700);
    await page.keyboard.up("KeyW");
    const fuelAfter = await page.evaluate(() => window.__bhGame!.fuel);
    expect(fuelAfter).toBeLessThan(fuelBefore);

    // The radar toggles from the keyboard.
    await page.keyboard.press("KeyN");
    await expect(page.locator("#bhRadarWrap")).toBeHidden();
    await page.keyboard.press("KeyN");
    await expect(page.locator("#bhRadarWrap")).toBeVisible();

    // Help toggles from the keyboard and documents the resonance scan.
    await page.keyboard.press("KeyH");
    await expect(page.locator("#bhHelp")).toBeVisible();
    await expect(page.locator("#bhHelp")).toContainText("resonance");
    await page.keyboard.press("KeyH");
    await expect(page.locator("#bhHelp")).toBeHidden();

    expect(pageErrors).toEqual([]);
  });
});

test.describe("black-hole demo — HAVEN STATION systems", () => {
  test("credits, NPC dialogue, flare hazard, gate trial, and store purchases work", async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => pageErrors.push(error));

    await page.goto("/blackhole.html");
    await page.waitForFunction(() => window.__bhReady === true, undefined, {
      timeout: 15_000,
    });

    // Credits chip renders and scoring banks credits 1:1.
    await expect(page.locator("#bhCredits")).toContainText(/CR \d+/);
    expect(await page.evaluate(() => window.__bhGame!.credits())).toBe(0);
    await page.evaluate(() => window.__bhGame!.award(5000));
    expect(await page.evaluate(() => window.__bhGame!.credits())).toBe(5000);

    // Okonkwo's Outfitters: the game starts docked at Haven, so U opens the
    // store straight away; a purchase feeds the sim's thrust multiplier.
    await page.keyboard.press("KeyU");
    await expect(page.locator("#bhUpgrades")).toBeVisible();
    await expect(page.locator("#bhUpgrades")).toContainText("OKONKWO");
    await page.keyboard.press("KeyU");
    await expect(page.locator("#bhUpgrades")).toBeHidden();
    expect(await page.evaluate(() => window.__bhUpgrades!.purchase("thrusters"))).toBe(true);
    expect(await page.evaluate(() => window.__bhSim!.thrustMultiplier)).toBeCloseTo(1.4);

    // Haven residents: X hails the nearest NPC — KIP loiters at the dock
    // cradle — and the dialogue panel offers his question chips.
    await page.keyboard.press("KeyX");
    await expect(page.locator("#bhDialogue")).toBeVisible();
    await expect(page.locator("#bhDlgName")).toHaveText("KIP");
    await expect(page.locator("#bhDlgChips .bh-dlg-chip")).toHaveCount(3);
    await page.keyboard.press("KeyX");
    await expect(page.locator("#bhDialogue")).toBeHidden();

    // Gate trial: J starts a run (chip + gates), J again aborts it.
    await page.keyboard.press("KeyJ");
    await page.waitForFunction(() => window.__bhTrial!.running === true);
    await expect(page.locator("#bhTrial")).toBeVisible();
    await expect(page.locator("#bhTrial")).toContainText(/GATE 1\/\d+/);
    await page.keyboard.press("KeyJ");
    await page.waitForFunction(() => window.__bhTrial!.running === false);
    await expect(page.locator("#bhTrial")).toBeHidden();

    // Flare director: forcing the cycle charges, then erupts.
    await page.evaluate(() => window.__bhFlares!.trigger());
    await page.waitForFunction(() => window.__bhFlares!.phase === "charging", undefined, {
      timeout: 5_000,
    });
    await page.waitForFunction(() => window.__bhFlares!.phase === "active", undefined, {
      timeout: 10_000,
    });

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

    // The Schwarzschild campaign boots at its own first mission.
    await expect(page.locator("#bhMissionIndex")).toContainText(/MISSION \d+\/\d+/);
    await expect(page.locator("#bhBars")).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
