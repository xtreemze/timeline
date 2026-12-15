import { expect, type Page, test } from "@playwright/test";
import { longPress, swipe, touchscreen } from "../support/touch-gestures.ts";

// Touch is a first-class control: every recognised gesture answers with a
// haptic pulse, and a long press has a meaning on cards and on empty time.
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(({}, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, "Touch gestures need a touchscreen project.");
});

const items = Array.from({ length: 12 }, (_, index) => ({
  id: `e${index + 1}`,
  kind: "event",
  start: `2010-${String(index + 1).padStart(2, "0")}-10`,
  title: `Event number ${index + 1}`,
}));

async function openFixture(page: Page) {
  page.on("dialog", (dialog) => dialog.accept());
  await page.addInitScript(() => {
    const record: unknown[] = [];
    (globalThis as { __haptics?: unknown[] }).__haptics = record;
    Object.defineProperty(Navigator.prototype, "vibrate", {
      configurable: true,
      value: (pattern: unknown) => {
        record.push(pattern);
        return true;
      },
    });
  });
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  await page.locator("#import-json").setInputFiles({
    name: "touch.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 4, title: "Touch fixture", items })),
  });
  await expect(page.locator("#visible-count")).toHaveText("12 shown");
  await page.locator("#reading-hint-dismiss").click();
}

const haptics = (page: Page) =>
  page.evaluate(() => ((globalThis as { __haptics?: unknown[] }).__haptics ?? []).length);

async function clearHaptics(page: Page) {
  await page.evaluate(() => {
    ((globalThis as { __haptics?: unknown[] }).__haptics ?? []).length = 0;
  });
}

async function emptyTimelinePoint(page: Page) {
  const point = await page.locator(".timeline-surface").evaluate((surface) => {
    const rect = surface.getBoundingClientRect();
    for (const fy of [0.85, 0.75, 0.65, 0.95, 0.55]) {
      for (const fx of [0.5, 0.3, 0.7, 0.1, 0.9]) {
        const x = rect.left + rect.width * fx;
        const y = rect.top + rect.height * fy;
        const hit = document.elementFromPoint(x, y);
        if (hit && surface.contains(hit) && !hit.closest(".timeline-event, button, a, input")) {
          return { x, y };
        }
      }
    }
    return null;
  });
  if (!point) throw new Error("No empty point on the timeline surface.");
  return point;
}

async function cardPoint(page: Page) {
  const box = await page.locator(".timeline-event-terminal:visible").first().boundingBox();
  if (!box) throw new Error("No visible event card.");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

type PickController = { pickedIds: Set<string>; focusedId: string | null };
const pickedIds = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector("#timeline-view") as HTMLElement & {
      ensureTimelineController(): PickController;
    };
    return [...root.ensureTimelineController().pickedIds];
  });
const focusedId = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector("#timeline-view") as HTMLElement & {
      ensureTimelineController(): PickController;
    };
    return root.ensureTimelineController().focusedId;
  });

const readout = (page: Page) => page.locator("#timeline-window-readout");
const reader = (page: Page) => page.getByRole("complementary", { name: "Event details" });

// Contract change (Carlos, 14 Dec): holding empty time no longer jumps to the whole
// chronology. It read as the view resetting itself; the fit button does that on request.
test("a long press on empty time leaves the view where it is", async ({ page }) => {
  await openFixture(page);
  const before = (await readout(page).textContent()) ?? "";

  await longPress(page, await emptyTimelinePoint(page));
  await expect(readout(page)).toHaveText(before);
  await expect(reader(page)).toBeHidden();
});

// Contract change (Carlos, 14 Dec): holding a card picks it without opening the details, so events
// that are far apart in time can be picked one by one and shown together on the map.
test("a long press on an event card picks it without opening the details, with a haptic pulse", async ({
  page,
}) => {
  await openFixture(page);
  await clearHaptics(page);
  await longPress(page, await cardPoint(page));
  await expect.poll(() => pickedIds(page)).toHaveLength(1);
  await expect(reader(page)).toBeHidden();
  expect(await haptics(page)).toBeGreaterThan(0);
});

test("holding a second card while one is open adds it to the selection and keeps the first open", async ({
  page,
}) => {
  await openFixture(page);
  const cards = page.locator(".timeline-event-terminal:visible");
  await cards.nth(0).evaluate((el: HTMLElement) => el.click());
  await expect(reader(page)).toBeVisible();
  await expect.poll(() => focusedId(page)).not.toBeNull();
  const openId = await focusedId(page);
  // Close the sheet (the event stays selected) and show the whole year so other cards are on screen.
  await reader(page).getByRole("button", { name: /close/i }).first().click();
  await expect(reader(page)).toBeHidden();
  await page.evaluate(() => {
    const root = document.querySelector("#timeline-view") as HTMLElement & {
      ensureTimelineController(): {
        viewport: unknown;
        render(): void;
        commitInteraction(): void;
      };
    };
    const controller = root.ensureTimelineController();
    controller.viewport = { start: Date.UTC(2010, 0, 1), end: Date.UTC(2010, 1, 20) };
    controller.render();
    controller.commitInteraction();
  });
  await page.waitForTimeout(900);

  // Another card that is really on screen and not under the details panel.
  const other = await page.evaluate((open) => {
    for (const terminal of document.querySelectorAll<HTMLElement>(
      ".timeline-event:not(.timeline-cluster) .timeline-event-terminal",
    )) {
      const id = (terminal.closest(".timeline-event") as HTMLElement | null)?.dataset.id;
      if (!id || id === open) continue;
      const rect = terminal.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      if (x < 0 || x > innerWidth || y < 0 || y > innerHeight) continue;
      if (document.elementFromPoint(x, y)?.closest(".timeline-event-terminal") === terminal) {
        return { x, y, id };
      }
    }
    return null;
  }, openId);
  if (!other) throw new Error("No second card is visible.");

  await longPress(page, { x: other.x, y: other.y });
  await expect.poll(() => pickedIds(page)).toHaveLength(2);
  expect(await focusedId(page)).toBe(openId);
  expect(await pickedIds(page)).toContain(openId);
  expect(await pickedIds(page)).toContain(other.id);
  // Holding a picked card again takes it out of the selection.
  await longPress(page, { x: other.x, y: other.y });
  await expect.poll(() => pickedIds(page)).toHaveLength(1);
});

test("tapping empty time clears the selection", async ({ page }) => {
  await openFixture(page);
  await longPress(page, await cardPoint(page));
  await expect.poll(() => pickedIds(page)).toHaveLength(1);
  const point = await emptyTimelinePoint(page);
  await page.touchscreen.tap(point.x, point.y);
  await expect.poll(() => pickedIds(page)).toHaveLength(0);
});

test("dragging and pinching the timeline answer with haptic pulses", async ({ page }) => {
  await openFixture(page);
  await clearHaptics(page);
  await swipe(page, await cardPoint(page), { dx: -160, dy: 0 });
  await expect.poll(() => haptics(page)).toBeGreaterThan(0);

  await clearHaptics(page);
  const before = (await readout(page).textContent()) ?? "";
  // Two fingers inside the timeline strip close towards each other.
  const centre = await emptyTimelinePoint(page);
  const fingers = await touchscreen(page);
  for (const gap of [140, 120, 100, 80, 60, 40]) {
    await fingers.move([
      { x: centre.x - gap / 2, y: centre.y },
      { x: centre.x + gap / 2, y: centre.y },
    ]);
  }
  await fingers.end();
  await expect(readout(page)).not.toHaveText(before);
  await expect.poll(() => haptics(page)).toBeGreaterThan(0);
});
