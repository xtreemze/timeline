import { expect, type Page, test } from "@playwright/test";
import {
  WORLD_DARK_PALETTE,
  WORLD_LIGHT_PALETTE,
  worldNodeStyle,
} from "../../src/layout/world-graph-style.ts";
import { deckGraphMarkerAlpha } from "../../site/world/deck-graph-layers.ts";

/**
 * The production app's graph area must show the globe WorldSurface with the
 * loaded project on it, on the app's own (light) theme, and respond to
 * interaction. Regression coverage for the WorldSurface receiving no places
 * (nothing could be anchored), marks too pale for the app background, and a
 * camera left at a fixed overview instead of fitting the content.
 */

async function graphCanvasBox(page: Page) {
  const canvas = page.locator(".temporal-graph-canvas canvas").first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("World canvas has no layout box.");
  return box;
}

/** Counts pixels of the entity colour and their horizontal/vertical spread. */
async function entityPixels(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
) {
  const dark = await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
  const palette = dark ? WORLD_DARK_PALETTE : WORLD_LIGHT_PALETTE;
  // The actual icon layer alpha is composited over the map's paper colour.
  // The sample uses blue, violet, and warm semantic fills.
  const alpha = deckGraphMarkerAlpha(false, false) / 255;
  const colors = ["person", "story", "evidence"].map((type) => {
    const fill = worldNodeStyle({ type }, palette).fill;
    return [1, 3, 5].map((start) =>
      Math.round(
        Number.parseInt(fill.slice(start, start + 2), 16) * alpha +
          Number.parseInt(palette.paper.slice(start, start + 2), 16) * (1 - alpha),
      ),
    );
  });
  const png = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(
    async ({ data, colors }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("2D context unavailable.");
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      let count = 0;
      let minX = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (let index = 0; index < pixels.length; index += 4) {
        const isMarker = colors.some(
          (rgb) =>
            Math.abs((pixels[index] ?? 0) - (rgb[0] ?? 0)) +
              Math.abs((pixels[index + 1] ?? 0) - (rgb[1] ?? 0)) +
              Math.abs((pixels[index + 2] ?? 0) - (rgb[2] ?? 0)) <=
            25,
        );
        if (!isMarker) continue;
        const pixel = index / 4;
        const x = pixel % image.width;
        const y = Math.floor(pixel / image.width);
        count += 1;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      return {
        count,
        spreadX: count ? (maxX - minX) / image.width : 0,
        spreadY: count ? (maxY - minY) / image.height : 0,
      };
    },
    { data: png, colors },
  );
}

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
