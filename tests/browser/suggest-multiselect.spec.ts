import { expect, type Page, test } from "@playwright/test";
import { longPress } from "../support/touch-gestures.ts";

// Suggest change takes the events picked with a long press (#1265) as targets, once each.
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(({}, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, "Long press needs a touchscreen project.");
});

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
    name: "suggest.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 4, title: "Suggest fixture", items })),
  });
  await expect(page.locator("#visible-count")).toHaveText("12 shown");
  await page.locator("#reading-hint-dismiss").click();
  await page.evaluate(() => {
    const root = document.querySelector("#timeline-view") as HTMLElement & {
      ensureTimelineController(): { viewport: unknown; render(): void; commitInteraction(): void };
    };
    const controller = root.ensureTimelineController();
    controller.viewport = { start: Date.UTC(2010, 0, 1), end: Date.UTC(2010, 1, 20) };
    controller.render();
    controller.commitInteraction();
  });
  await page.waitForTimeout(900);
}

async function visibleCards(page: Page, count: number) {
  return page.evaluate((wanted) => {
    const found: { x: number; y: number; id: string }[] = [];
    for (const terminal of document.querySelectorAll<HTMLElement>(
      ".timeline-event:not(.timeline-cluster) .timeline-event-terminal",
    )) {
      const id = (terminal.closest(".timeline-event") as HTMLElement | null)?.dataset.id;
      const rect = terminal.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      if (!id || x < 0 || x > innerWidth || y < 0 || y > innerHeight) continue;
      if (document.elementFromPoint(x, y)?.closest(".timeline-event-terminal") !== terminal)
        continue;
      found.push({ x, y, id });
      if (found.length === wanted) break;
    }
    return found;
  }, count);
}

for (const scheme of ["light", "dark"] as const) {
  test(`long-pressed events are listed once in Suggest change and can be removed (${scheme})`, async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openFixture(page);
    const cards = await visibleCards(page, 2);
    if (cards.length < 2) throw new Error("Two visible cards are needed.");
    for (const card of cards) await longPress(page, { x: card.x, y: card.y });
    await page.locator("#suggest-change-toggle").evaluate((el: HTMLElement) => el.click());
    const sheet = page.locator("#edit-request-sheet");
    const chips = sheet.locator(".chips li");
    await expect(chips).toHaveCount(2);
    const labels = await chips.allTextContents();
    expect(new Set(labels).size).toBe(2);
    await page.screenshot({ path: testInfo.outputPath(`suggest-${scheme}.png`) });
    await sheet
      .getByRole("button", { name: /^Remove / })
      .first()
      .click();
    await expect(chips).toHaveCount(1);
  });
}
