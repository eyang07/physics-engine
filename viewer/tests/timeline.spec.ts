import { expect, test } from "@playwright/test";

// FE-087 — the shared Systems timeline: scrubbing seeks the trajectory, the
// readout shows wrapped time over the exported duration, and the slow-mo
// toggle latches. Style follows domain-switch.spec.ts (one flow, no pixels).

test("timeline scrub seeks the trajectory and slow-mo latches", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto("/#/gallery");
  await page.waitForSelector("#systemsDomain.domain--active");
  await page.waitForSelector("#scene.stage__canvas--active");
  // Let the first trajectory load; the readout leaves its "—" placeholder.
  await expect(page.locator("#timelineReadout")).toContainText("/", { timeout: 10_000 });

  // Pause so the playhead only moves when we scrub.
  await page.locator("#playButton").click();
  await expect(page.locator("#playButton")).toHaveText("Play");

  // Drag to the middle of the span: the readout should show roughly half the
  // duration. fill() + input event mirrors a pointer drag on a range input.
  const readoutBefore = await page.locator("#timelineReadout").textContent();
  await page.locator("#timelineScrub").fill("500");
  await page.waitForTimeout(200);
  const readoutAfter = await page.locator("#timelineReadout").textContent();
  expect(readoutAfter).not.toEqual(readoutBefore);

  const match = /([\d.]+)s \/ ([\d.]+)s/.exec(readoutAfter ?? "");
  expect(match).not.toBeNull();
  const [, currentText, durationText] = match!;
  const current = Number(currentText);
  const duration = Number(durationText);
  expect(duration).toBeGreaterThan(0);
  expect(current).toBeGreaterThan(duration * 0.4);
  expect(current).toBeLessThan(duration * 0.6);

  // Paused: the scrubbed time must hold still.
  await page.waitForTimeout(400);
  await expect(page.locator("#timelineReadout")).toHaveText(readoutAfter ?? "");

  // Slow-mo latches on and off.
  const slowMo = page.locator("#slowMoButton");
  await slowMo.click();
  await expect(slowMo).toHaveClass(/timeline__slowmo--active/);
  await expect(slowMo).toHaveAttribute("aria-pressed", "true");
  await slowMo.click();
  await expect(slowMo).not.toHaveClass(/timeline__slowmo--active/);

  // Play still resumes from the scrubbed position (readout advances).
  await page.locator("#playButton").click();
  await page.waitForTimeout(500);
  const readoutResumed = await page.locator("#timelineReadout").textContent();
  expect(readoutResumed).not.toEqual(readoutAfter);
});
