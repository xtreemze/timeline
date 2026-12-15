import { expect, test } from "@playwright/test";
import { entityPixels, graphCanvasBox } from "./world-rendered-pixels.ts";

test("deployed GitHub Pages boots and renders the WorldSurface", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const response = await page.goto("./", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);

  const shell = page.locator("#app-shell");
  await expect(shell).toBeVisible();

  const worldStatus = page.locator('.temporal-graph-canvas [role="status"]');
  await expect(worldStatus).toContainText(
    /World view: [1-9]\d* places?, [1-9]\d* relationships?, [1-9]\d* entit/,
  );

  const clip = await graphCanvasBox(page);
  // The published app must actually draw the initial project without relying
  // on the reader to press Fit to content. A live DOM canvas and accessible
  // counts alone can both succeed while the GPU renders a blank frame.
  await expect
    .poll(async () => (await entityPixels(page, clip)).count, {
      message: "deployed entity marks must be visibly rendered on startup",
    })
    .toBeGreaterThan(100);
  await expect
    .poll(
      async () => {
        const fitted = await entityPixels(page, clip);
        return Math.max(fitted.spreadX, fitted.spreadY);
      },
      { message: "deployed camera must fit the initial content" },
    )
    .toBeGreaterThan(0.2);

  const renderer = page.locator("[data-world-renderer]").first();
  await expect(renderer).toHaveAttribute("data-world-renderer", /webgl|webgpu/);

  const fit = page.getByRole("button", { name: "Fit to content" });
  await expect(fit).toBeVisible();
  await fit.click();

  const outline = page.getByRole("navigation", { name: "World objects" });
  const firstEntity = outline
    .locator("h2", { hasText: "Entities" })
    .locator("xpath=following-sibling::ul[1]//button")
    .first();
  await expect(firstEntity).toBeVisible();
  await firstEntity.focus();
  await page.keyboard.press("Enter");
  await expect(worldStatus).toContainText("Selected entity");

  await page.waitForTimeout(250);
  expect(pageErrors).toEqual([]);
});
