import { expect, test } from "@playwright/test";

// Several photo events that share one spot on the axis collapse into a cluster.
// Their thumbnails must stay readable: no document image drawn over another.
test.use({ storageState: { cookies: [], origins: [] } });

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const items = [
  ...Array.from({ length: 5 }, (_, index) => ({
    id: `p${index + 1}`,
    kind: "event",
    start: `2010-05-0${index + 1}T10:00:00`,
    title: `Photo event ${index + 1}`,
    media: [{ src: PIXEL, alt: `Photo ${index + 1}`, caption: "" }],
  })),
  { id: "far", kind: "event", start: "2012-01-01", title: "Much later" },
];

test("cluster thumbnails do not overlap each other", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  await page.locator("#import-json").setInputFiles({
    name: "photos.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 4, title: "Photos", items })),
  });
  await expect(page.locator("#visible-count")).toHaveText("6 shown");
  const tiles = page.locator(".timeline-cluster-tile");
  await page.waitForTimeout(1500);
  test.skip(
    (await tiles.count()) === 0,
    "this layout has room to show the photo events separately",
  );
  const badge = page.locator(".timeline-cluster-count").first();
  await expect(badge).toBeVisible();
  await expect(badge.locator("xpath=ancestor::button")).toHaveAccessibleName(
    new RegExp("\\" + (await badge.innerText())),
  );
  const boxes = await tiles.evaluateAll((nodes) =>
    nodes
      .map((node) => node.getBoundingClientRect())
      .filter((box) => box.width > 0)
      .map((box) => ({ left: box.left, right: box.right, top: box.top, bottom: box.bottom })),
  );
  for (let a = 0; a < boxes.length; a += 1) {
    for (let b = a + 1; b < boxes.length; b += 1) {
      const first = boxes[a];
      const second = boxes[b];
      if (!first || !second) throw new Error("Missing measured thumbnail bounds.");
      const x = Math.min(first.right, second.right) - Math.max(first.left, second.left);
      const y = Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top);
      expect(x > 4 && y > 4, `thumbnails ${a} and ${b} overlap`).toBe(false);
    }
  }
});
