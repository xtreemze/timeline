import { devices, expect, test } from "@playwright/test";

// Regression: at deep zoom the ticks lost their labels and nothing said which year, month or day
// the reader was in, and stems of events just outside the window were drawn without any card.
// Every tick now names itself at its finest unit and fixed viewport edge labels give the broader context.
// Fictional data only.
const items = Array.from({ length: 6 }, (_, index) => ({
  id: `d${index}`,
  kind: "event",
  start: `2012-06-${String(10 + index * 3).padStart(2, "0")}T09:00:00Z`,
  title: `Fictional harvest ${index}`,
  categoryId: "c",
}));
const project = {
  version: 4,
  title: "Deep zoom fixture",
  categories: [{ id: "c", name: "Fiction", color: "#7C3AED" }],
  items,
};
const centre = Date.UTC(2012, 5, 15, 9);
const depths = [
  { span: 90 * 864e5, left: ["", "MAY", ""], right: ["", "JUL", "2012"] },
  { span: 10 * 864e5, left: ["10", "", ""], right: ["20", "JUN", "2012"] },
  { span: 6 * 36e5, left: ["", "", ""], right: ["15", "JUN", "2012"] },
];

for (const colorScheme of ["light", "dark"] as const) {
  test(`ticks are labelled and the context label names the date (phone, ${colorScheme})`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      ...devices["Pixel 7"],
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
      name: "deep.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(project)),
    });
    await expect(page.locator("#visible-count")).toHaveText(/shown/);
    await page.waitForTimeout(1200);
    for (const depth of depths) {
      await page.evaluate(
        ([start, end]) => {
          const root = document.querySelector("#timeline-view") as HTMLElement & {
            ensureTimelineController(): {
              viewport: unknown;
              render(): void;
              commitInteraction(): void;
            };
          };
          const controller = root.ensureTimelineController();
          controller.viewport = { start, end };
          controller.render();
          controller.commitInteraction();
        },
        [centre - depth.span / 2, centre + depth.span / 2],
      );
      await page.waitForTimeout(500);
      await expect(page.locator('[data-date-edge="left"] [data-date-current]')).toHaveText(
        depth.left,
      );
      await expect(page.locator('[data-date-edge="right"] [data-date-current]')).toHaveText(
        depth.right,
      );
      const labels = await page.evaluate(() =>
        [...document.querySelectorAll(".timeline-tick")]
          .filter((tick) => {
            const rect = tick.getBoundingClientRect();
            return rect.right > 0 && rect.left < innerWidth;
          })
          .map((tick) => tick.querySelector(".timeline-tick-label")?.textContent ?? ""),
      );
      expect(labels.filter(Boolean).length).toBeGreaterThan(0);
      // No bare stems: a visible stem must belong to an event whose card is shown.
      const bare = await page.evaluate(() =>
        [...document.querySelectorAll(".timeline-event")]
          .filter((node) => {
            const connector = node.querySelector(".timeline-event-connector");
            const terminal = node.querySelector(".timeline-event-terminal");
            return (
              connector &&
              terminal &&
              Number(getComputedStyle(connector).opacity) > 0.05 &&
              Number(getComputedStyle(terminal).opacity) < 0.05
            );
          })
          .map((node) => (node as HTMLElement).dataset.id),
      );
      expect(bare).toEqual([]);
    }
  });
}
