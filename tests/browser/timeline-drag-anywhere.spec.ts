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

const dialogHandled = new WeakSet<Page>();

async function openFixture(page: Page) {
  if (!dialogHandled.has(page)) {
    dialogHandled.add(page);
    page.on("dialog", (dialog) => dialog.accept());
  }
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

async function windowStart(page: Page): Promise<number> {
  const text = (await readout(page).textContent()) ?? "";
  const start = Date.parse(text.split("—")[0]?.trim() ?? "");
  if (Number.isNaN(start)) throw new Error(`Unreadable window readout: ${text}`);
  return start;
}

async function emptySurfacePoint(page: Page) {
  return page.locator(".timeline-surface").evaluate((surface) => {
    const rect = surface.getBoundingClientRect();
    for (let y = rect.top + 8; y < rect.bottom - 8; y += 6) {
      for (let x = rect.left + rect.width * 0.3; x < rect.right - 8; x += 6) {
        const hit = document.elementFromPoint(x, y);
        if (hit && surface.contains(hit) && !hit.closest("button, a, input")) return { x, y };
      }
    }
    throw new Error("No empty surface point.");
  });
}

async function dragFrom(page: Page, start: { x: number; y: number }, isTouch: boolean) {
  const delta = { dx: -160, dy: 0 };
  if (isTouch) {
    await swipe(page, start, delta);
    return;
  }
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let step = 1; step <= 10; step += 1) {
    await page.mouse.move(start.x + (delta.dx * step) / 10, start.y);
  }
  await page.mouse.up();
}

test("a drag from a card pans as far as the same drag from empty space", async ({ page }, testInfo) => {
  const isTouch = Boolean(testInfo.project.use.hasTouch);
  await openFixture(page);
  const emptyBefore = await windowStart(page);
  await dragFrom(page, await emptySurfacePoint(page), isTouch);
  await expect.poll(() => windowStart(page)).not.toBe(emptyBefore);
  await page.waitForTimeout(600);
  const emptyShift = Math.abs((await windowStart(page)) - emptyBefore);

  await openFixture(page);
  const cardBefore = await windowStart(page);
  await dragFrom(page, await visibleCard(page), isTouch);
  await page.waitForTimeout(600);
  const cardShift = Math.abs((await windowStart(page)) - cardBefore);

  expect(cardShift).toBeGreaterThan(emptyShift * 0.6);
  await expect(reader(page)).toBeHidden();
});
