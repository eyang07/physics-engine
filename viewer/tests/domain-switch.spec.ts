import { expect, type Page, test } from "@playwright/test";

async function expectCanvasNonBlank(page: Page, selector: string) {
  const nonBlankPixels = await page.locator(selector).evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return 0;
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    let count = 0;
    for (let i = 0; i < data.length; i += 16) {
      if (data[i + 3] > 0) count++;
    }
    return count;
  });
  expect(nonBlankPixels).toBeGreaterThan(200);
}

test("domain switch: verification dossier renders; Systems canvas non-blank after return", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto("/#/gallery");
  await page.waitForSelector("#systemsDomain.domain--active");
  await page.waitForSelector("#scene.stage__canvas--active");
  // Let the Systems render loop warm up before switching.
  await page.waitForTimeout(600);

  // Switch to the Verification dossier (Labs -> Verification).
  await page.locator("#navLabs").click();
  await page.locator("#labsVerification").click();
  await expect(page.locator("#verificationDomain")).not.toHaveAttribute("hidden", "");
  await expect(page.locator("#systemsDomain")).toHaveAttribute("hidden", "");
  // Wait for the lazy React chunk to load; then for the dossier to populate.
  await page.waitForSelector(".v-docket-rail", { timeout: 10000 });
  await expect(page.locator(".v-docket-item").first()).toBeVisible();
  await page.waitForSelector(".v-masthead", { timeout: 6000 });

  // Switch back to Systems domain.
  await page.locator("#navGallery").click();
  await expect(page.locator("#systemsDomain.domain--active")).toBeVisible();
  await expect(page.locator("#verificationDomain")).toHaveAttribute("hidden", "");
  // Give the render loop one tick to resume drawing.
  await page.waitForTimeout(400);

  // The Systems canvas must still be rendering (non-blank after return).
  await expectCanvasNonBlank(page, "#scene");
});
