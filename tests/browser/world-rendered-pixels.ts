import { expect, type Page } from "@playwright/test";
import {
  WORLD_DARK_PALETTE,
  WORLD_LIGHT_PALETTE,
  worldNodeStyle,
} from "../../src/layout/world-graph-style.ts";
import { deckGraphMarkerAlpha } from "../../site/world/deck-graph-layers.ts";

export async function graphCanvasBox(page: Page) {
  const canvas = page.locator(".temporal-graph-canvas canvas").first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("World canvas has no layout box.");
  return box;
}

/** Counts pixels of the entity colour and their horizontal/vertical spread. */
export async function entityPixels(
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
