import { devices, expect, test } from "@playwright/test";

// Ranges of a year or more stay off the timeline by default so they do not crowd out the events;
// a Periods toggle brings them back. Fictional data only.
const project = {
  version: 4,
  title: "Periods fixture",
  categories: [{ id: "c", name: "Fiction", color: "#7C3AED" }],
  items: [
    { id: "p-long", kind: "range", start: "2012-01-01", end: "2015-06-01", title: "Fictional long reign", categoryId: "c" },
    { id: "p-short", kind: "range", start: "2013-03-01", end: "2013-05-01", title: "Fictional short season", categoryId: "c" },
    { id: "e1", kind: "event", start: "2013-04-01", title: "Fictional bell cast", categoryId: "c" },
    { id: "e2", kind: "event", start: "2014-04-01", title: "Fictional bell recast", categoryId: "c" },
  ],
};

for (const colorScheme of ["light", "dark"] as const) {
  test(`multi-year periods are hidden until asked for (phone, ${colorScheme})`, async ({ browser }) => {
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
      name: "periods.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(project)),
    });
    await expect(page.locator("#visible-count")).toHaveText(/shown/);
    await page.waitForTimeout(1200);
    const ids = () =>
      page.evaluate(() =>
        [...document.querySelectorAll(".timeline-event[data-id], .timeline-range-segment[data-id]")]
          .map((node) => (node as HTMLElement).dataset.id)
          .sort(),
      );
    expect(await ids()).not.toContain("p-long");
    expect(await ids()).toContain("p-short");
    await page.evaluate(() => (document.querySelector("#toggle-periods") as HTMLElement).click());
    await expect.poll(ids).toContain("p-long");
    await page.evaluate(() => (document.querySelector("#toggle-periods") as HTMLElement).click());
    await expect.poll(ids).not.toContain("p-long");
  });
}
