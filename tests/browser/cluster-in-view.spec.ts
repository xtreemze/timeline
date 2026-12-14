import { devices, expect, test } from "@playwright/test";

// Regression: a cluster that contained long ranges was drawn at the middle of its
// whole span, years away from the window, so the reader saw a stem or nothing and
// no card for events that were on screen. A cluster tile must always sit inside the
// visible timeline when any of its events is visible. Fictional data only.
test.use({ ...devices["Pixel 7"], storageState: { cookies: [], origins: [] } });

const project = {
  version: 4,
  title: "Cluster fixture",
  categories: [{ id: "c", name: "Fiction", color: "#7C3AED" }],
  items: [
    ...Array.from({ length: 6 }, (_, index) => ({
      id: `r${index}`,
      kind: "range",
      start: `1990-01-0${index + 1}`,
      end: "2013-10-01",
      title: `Long ownership ${index} of the fictional mill`,
      categoryId: "c",
    })),
    { id: "a", kind: "event", start: "2000-09-22", title: "Miller objects to payments", categoryId: "c" },
    { id: "b", kind: "event", start: "2000-09-24", title: "Miller warns partners", categoryId: "c" },
  ],
  stories: [{ id: "s", title: "Mill", itemIds: ["r0", "r1", "r2", "r3", "r4", "r5", "a", "b"] }],
};

for (const colorScheme of ["light", "dark"] as const) {
  test(`cluster tile stays on screen with long ranges (${colorScheme})`, async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 7"], colorScheme });
    const page = await context.newPage();
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("/lum/");
    await page.waitForFunction(() => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object");
    await page.locator("#import-json").setInputFiles({
      name: "cluster.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(project)),
    });
    await expect(page.locator("#visible-count")).toHaveText(/shown/);
    await page.evaluate(
      ([start, end]) => {
        const root = document.querySelector("#timeline-view") as HTMLElement & {
          ensureTimelineController(): { viewport: unknown; render(): void; commitInteraction(): void };
        };
        const controller = root.ensureTimelineController();
        controller.viewport = { start, end };
        controller.render();
        controller.commitInteraction();
      },
      [Date.UTC(2000, 8, 20), Date.UTC(2000, 9, 3)] as const,
    );
    await page.waitForTimeout(600);
    const surface = await page.locator("#timeline-view").boundingBox();
    const visibleCards = await page.evaluate(() => {
      const inside = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight;
      };
      return [...document.querySelectorAll(".timeline-event:not([hidden])")]
        .filter((node) => inside(node.querySelector(".timeline-event-terminal") ?? node))
        .length;
    });
    expect(surface).not.toBeNull();
    expect(visibleCards, "events in view must show a card or a cluster tile").toBeGreaterThan(0);
  });
}
