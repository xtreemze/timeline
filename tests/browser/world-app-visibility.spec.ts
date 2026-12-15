import { expect, test } from "@playwright/test";
import { entityPixels, graphCanvasBox } from "./world-rendered-pixels.ts";

/**
 * The production app's graph area must show the globe WorldSurface with the
 * loaded project on it, on the app's own (light) theme, and respond to
 * interaction. Regression coverage for the WorldSurface receiving no places
 * (nothing could be anchored), marks too pale for the app background, and a
 * camera left at a fixed overview instead of fitting the content.
 */

test.describe("production WorldSurface in the app", () => {
  test("shows the loaded project on a fitted globe and responds to interaction", async ({
    page,
  }) => {
    const glErrors: string[] = [];
    page.on("console", (message) => {
      if (/WebGL: [A-Z_]+/.test(message.text())) glErrors.push(message.text());
    });
    page.on("pageerror", (error) => glErrors.push(error.message));
    await page.goto("/lum/");
    const webgl2 = await page.evaluate(() =>
      Boolean(document.createElement("canvas").getContext("webgl2")),
    );
    test.skip(!webgl2, "WebGL2 unavailable in this environment.");

    const status = page.locator('.temporal-graph-canvas [role="status"]');
    await expect(status).toContainText(
      /World view: [1-9]\d* places?, [1-9]\d* relationships?, [1-9]\d* entit/,
    );

    const box = await graphCanvasBox(page);
    const clip = { x: box.x, y: box.y, width: box.width, height: box.height };

    // The initial content must be visibly rendered without a fit button or
    // a camera gesture. The accessible count alone does not certify pixels.
    await expect
      .poll(async () => (await entityPixels(page, clip)).count, {
        message: "entity marks must be drawn in a colour visible on the app background",
      })
      // Nodes expose the same >=44px physical footprint used for touch and
      // collision. This assertion certifies a stable patch of semantic colour;
      // the spread assertion below independently certifies readable framing.
      .toBeGreaterThan(100);
    await expect
      .poll(
        async () => {
          const fitted = await entityPixels(page, clip);
          return Math.max(fitted.spreadX, fitted.spreadY);
        },
        { message: "the camera fits the content instead of leaving it as a speck" },
      )
      .toBeGreaterThan(0.2);

    // Selection through the synchronized outline reaches the globe.
    const outline = page.getByRole("navigation", { name: "World objects" });
    const firstEntity = outline
      .locator("h2", { hasText: "Entities" })
      .locator("xpath=following-sibling::ul[1]//button")
      .first();
    await firstEntity.focus();
    await page.keyboard.press("Enter");
    await expect(status).toContainText("Selected entity");

    // Wheel input over the globe changes what is rendered (camera moves).
    const before = await page.screenshot({ clip });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -500);
    await expect
      .poll(async () => Buffer.compare(await page.screenshot({ clip }), before) !== 0)
      .toBe(true);

    // Visible camera controls: zoom in changes the view, fit restores it.
    const controls = page.getByRole("group", { name: "World camera controls" });
    await expect(controls).toBeVisible();
    const beforeZoom = await page.screenshot({ clip });
    await controls.getByRole("button", { name: "Zoom in" }).click();
    await expect
      .poll(async () => Buffer.compare(await page.screenshot({ clip }), beforeZoom) !== 0)
      .toBe(true);
    await controls.getByRole("button", { name: "Fit to content" }).click();
    await expect
      .poll(async () => {
        const refit = await entityPixels(page, clip);
        return Math.max(refit.spreadX, refit.spreadY);
      })
      .toBeGreaterThan(0.2);
    expect(glErrors, "the world renders without WebGL or page errors").toEqual([]);
  });
});
