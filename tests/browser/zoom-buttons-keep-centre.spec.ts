import { devices, expect, test } from "@playwright/test";

// Regression: the timeline zoom buttons recentred the view (on the first event, or on the middle
// of the whole chronology) instead of zooming around what the reader is looking at. Pressing zoom in
// or out any number of times must keep the centre of the visible window. Fictional data only.
const items = Array.from({ length: 12 }, (_, index) => ({
  id: `z${index}`,
  kind: "event",
  start: new Date(Date.UTC(1995 + index * 3, 3, 1)).toISOString().slice(0, 10),
  title: `Fictional mill event ${index}`,
  categoryId: "c",
}));
const project = {
  version: 4,
  title: "Zoom fixture",
  categories: [{ id: "c", name: "Fiction", color: "#7C3AED" }],
  items,
  stories: [{ id: "s", title: "Mill", itemIds: items.map((item) => item.id) }],
};

type Controller = { viewport: { start: number; end: number }; render(): void; commitInteraction(): void };

for (const profile of [
  { name: "phone", options: devices["Pixel 7"] },
  { name: "desktop", options: { viewport: { width: 1280, height: 800 } } },
] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`zoom buttons keep the centre of the visible window (${profile.name}, ${colorScheme})`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        ...profile.options,
        colorScheme,
        storageState: { cookies: [], origins: [] },
      });
      const page = await context.newPage();
      page.on("dialog", (dialog) => dialog.accept());
      await page.goto("/lum/");
      await page.waitForFunction(
        () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
      );
      await page.locator("#import-json").setInputFiles({
        name: "zoom.lum.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(project)),
      });
      await expect(page.locator("#visible-count")).toHaveText(/shown/);
      await page.waitForTimeout(1500);
      await page.getByRole("button", { name: "Mill" }).first().click({ timeout: 1500 }).catch(() => undefined);
      await page.waitForTimeout(800);

      const read = () =>
        page.evaluate(() => {
          const root = document.querySelector("#timeline-view") as HTMLElement & {
            ensureTimelineController(): Controller;
          };
          const { start, end } = root.ensureTimelineController().viewport;
          return { centre: (start + end) / 2, span: end - start };
        });
      // Look somewhere that is neither the first event nor the middle of the chronology.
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
        [Date.UTC(2017, 0, 1), Date.UTC(2018, 6, 1)] as const,
      );
      await page.waitForTimeout(600);
      const before = await read();

      const presses = [...Array(12).fill("#timeline-zoom-out"), ...Array(12).fill("#timeline-zoom-in")];
      for (const [index, selector] of presses.entries()) {
        await page.locator(selector).click();
        await page.waitForTimeout(250);
        const now = await read();
        expect(
          Math.abs(now.centre - before.centre) / now.span,
          `press ${index + 1} (${selector}) moved the centre by ${Math.round(Math.abs(now.centre - before.centre) / 86_400_000)} days`,
        ).toBeLessThan(0.02);
      }
    });
  }
}
