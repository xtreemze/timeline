import { expect, type Page, test } from "@playwright/test";
import { swipe } from "../support/touch-gestures.ts";

// Reading mode (a first visit): dragging is how a reader moves through time,
// so a drag must pan wherever it starts, event cards included.
test.use({ storageState: { cookies: [], origins: [] } });

const items = Array.from({ length: 12 }, (_, index) => ({
  id: `e${index + 1}`,
  kind: "event",
  start: `2010-${String(index + 1).padStart(2, "0")}-10`,
  title: `Event number ${index + 1}`,
}));

async function openFixture(page: Page) {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  await page.locator("#import-json").setInputFiles({
    name: "drag.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 4, title: "Drag fixture", items })),
  });
  await expect(page.locator("#visible-count")).toHaveText("12 shown");
}

async function visibleCard(page: Page) {
  const card = page.locator(".timeline-event-terminal:visible").first();
  await expect(card).toBeVisible();
  const box = await card.boundingBox();
  if (!box) throw new Error("No visible event card.");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const readout = (page: Page) => page.locator("#timeline-window-readout");
const reader = (page: Page) => page.getByRole("complementary", { name: "Event details" });

test("a drag that starts on an event card pans the timeline", async ({ page }, testInfo) => {
  await openFixture(page);
  const before = await readout(page).textContent();
  const start = await visibleCard(page);
  const delta = { dx: -160, dy: 0 };

  if (testInfo.project.use.hasTouch) {
    await swipe(page, start, delta);
  } else {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let step = 1; step <= 10; step += 1) {
      await page.mouse.move(start.x + (delta.dx * step) / 10, start.y + (delta.dy * step) / 10);
    }
    await page.mouse.up();
  }

  await expect(readout(page)).not.toHaveText(before ?? "");
  await expect(reader(page)).toBeHidden();
});

test("a click on an event card still opens its details", async ({ page }, testInfo) => {
  await openFixture(page);
  const start = await visibleCard(page);
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(start.x, start.y);
  else await page.mouse.click(start.x, start.y);
  await expect(reader(page)).toBeVisible();
});
