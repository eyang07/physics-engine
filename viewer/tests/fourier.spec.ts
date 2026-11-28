import { expect, type Page, test } from "@playwright/test";

/**
 * The Fourier Lab draws on a dark ink stage, so a healthy scene contains
 * thousands of luminous pixels (curves, bars, chips) well above the
 * background gradient. Sampling every 16th pixel keeps the check fast.
 */
async function expectStageNonBlank(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.locator(".fx-canvas").evaluate((canvas: HTMLCanvasElement) => {
          const context = canvas.getContext("2d");
          if (!context) return 0;
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
          let count = 0;
          for (let index = 0; index < pixels.length; index += 16) {
            if (pixels[index] + pixels[index + 1] + pixels[index + 2] > 200) count += 1;
          }
          return count;
        }),
      { timeout: 5000 },
    )
    .toBeGreaterThan(300);
}

async function openLesson(page: Page, kicker: string): Promise<void> {
  await page.locator(".fx-lessons button", { hasText: kicker }).click();
}

for (const viewport of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test(`Fourier Lab renders all four lessons at ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/#fourier");
    await page.waitForSelector("#fourierDomain.domain--active .fx-canvas");
    await expect(page.locator("#navLabs")).toHaveClass(/domain-switch__button--active/);

    // Lesson 1 — series reconstruction.
    await expect(page.locator(".fx-header h1")).toHaveText("Build a function from frequencies");
    await expectStageNonBlank(page);
    await page.getByRole("button", { name: "Step wave" }).click();
    await page.getByLabel("Partial sum order").fill("8");
    await expect(page.locator(".fx-transport__readout")).toHaveText("N = 18");
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    await expectStageNonBlank(page);

    // Lesson 2 — convolution with good and signed kernels.
    await openLesson(page, "Convolution and good kernels");
    await expect(page.locator(".fx-standing")).toContainText("good kernel");
    await expectStageNonBlank(page);
    await page.getByRole("button", { name: "Dirichlet N = 12" }).click();
    await expect(page.locator(".fx-standing")).toContainText("comparison");
    await page.getByLabel("Kernel position").fill("24");
    await expect(page.locator(".fx-transport__readout")).toContainText("x =");
    await expectStageNonBlank(page);

    // Lesson 3 — paired spatial/frequency stage with parameter sweeps.
    await openLesson(page, "Fourier transform and decrease");
    await page.getByRole("button", { name: "Moderate decrease" }).click();
    await expect(page.locator(".fx-note").first()).toContainText("polynomial decay");
    await expectStageNonBlank(page);
    await page.getByRole("button", { name: "Translate in space" }).click();
    await page.getByLabel("Transform parameter").fill("10");
    await expect(page.locator(".fx-transport__readout")).toContainText("a = 1.00");
    await expectStageNonBlank(page);

    // Lesson 4 — projection geometry and decay classes.
    await openLesson(page, "Mean square, Schwartz, and Hilbert space");
    await page.getByLabel("Projection order").fill("5");
    await expect(page.locator(".fx-readout dd").first()).not.toHaveText("1.0000");
    await page.getByRole("button", { name: "Moderate decrease" }).click();
    await expect(page.locator(".fx-note").first()).toContainText("decay");
    await expectStageNonBlank(page);

    // No horizontal overflow at either breakpoint.
    const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(documentWidth).toBeLessThanOrEqual(viewport.width);

    // Navigating away to the Gallery clears the route and restores Systems.
    await page.locator("#navGallery").click();
    await expect(page.locator("#systemsDomain.domain--active")).toBeVisible();
    await expect(page).not.toHaveURL(/fourier$/);

    // And Labs -> Fourier re-enters the lab through its route.
    await page.locator("#navLabs").click();
    await page.locator("#labsFourier").click();
    await expect(page).toHaveURL(/#\/labs\/fourier$/);
    await page.waitForSelector("#fourierDomain.domain--active .fx-canvas");
  });
}

test("Fourier Lab starts paused when reduced motion is requested", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#fourier");
  await page.waitForSelector("#fourierDomain.domain--active .fx-canvas");
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await expectStageNonBlank(page);
});

test("Scrubbing the transport pauses playback", async ({ page }) => {
  await page.goto("/#fourier");
  await page.waitForSelector("#fourierDomain.domain--active .fx-canvas");
  await page.getByLabel("Partial sum order").fill("4");
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await expect(page.locator(".fx-transport__readout")).toHaveText("N = 4");
});
