import { devices, expect, test } from "@playwright/test";

// Regression: resting a finger on empty time for half a second used to jump the
// timeline to the whole chronology, which read as the view resetting itself while
// the reader was looking at something. A hold on empty time must not move the view.
const items = Array.from({ length: 12 }, (_, index) => ({
  id: `h${index}`,
  kind: "event",
  start: new Date(Date.UTC(1995 + index * 2, 3, 1)).toISOString().slice(0, 10),
  title: `Fictional mill event ${index}`,
  categoryId: "c",
}));
const project = {
  version: 4,
  title: "Hold fixture",
  categories: [{ id: "c", name: "Fiction", color: "#7C3AED" }],
  items,
  stories: [{ id: "s", title: "Mill", itemIds: items.map((item) => item.id) }],
};

for (const colorScheme of ["light", "dark"] as const) {
  test(`holding empty time keeps the viewport (${colorScheme})`, async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 7"], colorScheme });
    const page = await context.newPage();
    page.on("dialog", (dialog) => dialog.accept());
    const cdp = await context.newCDPSession(page);
    await page.goto("/lum/");
    await page.waitForFunction(
      () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
    );
    await page.locator("#import-json").setInputFiles({
      name: "hold.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(project)),
    });
    await expect(page.locator("#visible-count")).toHaveText(/shown/);
    type Controller = { viewport: { start: number; end: number }; render(): void; commitInteraction(): void };
    const read = () =>
      page.evaluate(() => {
        const root = document.querySelector("#timeline-view") as HTMLElement & {
          ensureTimelineController(): Controller;
        };
        const { start, end } = root.ensureTimelineController().viewport;
        return { start, end };
      });
    await page.evaluate(
      ([start, end]) => {
        const root = document.querySelector("#timeline-view") as HTMLElement & {
          ensureTimelineController(): Controller;
        };
        const controller = root.ensureTimelineController();
        controller.viewport = { start, end };
        controller.render();
        controller.commitInteraction();
      },
      [Date.UTC(2004, 0, 1), Date.UTC(2006, 0, 1)] as const,
    );
    await page.waitForTimeout(500);
    const before = await read();
    const box = await page.locator("#timeline-view").boundingBox();
    if (!box) throw new Error("timeline has no box");
    const x = box.x + box.width * 0.8;
    const y = box.y + box.height * 0.83;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
    await page.waitForTimeout(900);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(500);
    expect(await read()).toEqual(before);
  });
}
