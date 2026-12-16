import { devices, expect, test } from "@playwright/test";

// Clustered events retain identities but must not be double-drawn on top of their
// aggregate terminals. Fictional data only.
const items = Array.from({ length: 16 }, (_, index) => ({
  id: `e${index}`,
  kind: "event",
  start: `2013-04-${String(1 + index).padStart(2, "0")}`,
  title: `Fictional chime ${index}`,
  categoryId: "c",
  extensions: { eventComposition: { significance: index % 2 === 0 ? 5 : 1 } },
}));
const project = {
  version: 4,
  title: "Dense events fixture",
  categories: [{ id: "c", name: "Fiction", color: "#7C3AED" }],
  items,
};

for (const colorScheme of ["light", "dark"] as const) {
  test(`cluster members remain reachable without double-drawing (phone, ${colorScheme})`, async ({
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
      name: "dense-events.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(project)),
    });
    await expect(page.locator("#visible-count")).toHaveText(/shown/);
    await page.evaluate(() => {
      const controller = (
        document.querySelector("#timeline-view") as HTMLElement & {
          ensureTimelineController: () => {
            viewport: { start: number; end: number };
            render: () => void;
            commitInteraction: () => void;
          };
        }
      ).ensureTimelineController();
      controller.viewport = { start: Date.parse("2013-03-30"), end: Date.parse("2013-04-19") };
      controller.render();
      controller.commitInteraction();
    });
    await page.waitForTimeout(1500);
    const result = await page.evaluate(() => {
      const controller = (
        document.querySelector("#timeline-view") as HTMLElement & {
          ensureTimelineController: () => {
            displayPlan: { visibleIds: Set<string>; hiddenCount: number };
            committedLayout: { clusters: { itemIds: string[] }[] };
          };
        }
      ).ensureTimelineController();
      const planned = controller.displayPlan;
      const drawn = [...document.querySelectorAll<HTMLElement>(".timeline-event[data-id]")]
        .filter((node) => {
          const terminal = node.querySelector<HTMLElement>(".timeline-event-terminal");
          const box = terminal?.getBoundingClientRect();
          return !node.hidden && !!box && box.width > 0 && box.height > 0;
        })
        .map((node) => node.dataset.id as string);
      const clustered = controller.committedLayout.clusters.flatMap((cluster) => cluster.itemIds);
      const individual = drawn.filter((id) => !id.startsWith("cluster:"));
      return {
        hiddenCount: planned.hiddenCount,
        represented: [...new Set([...individual, ...clustered])],
        doubleDrawn: individual.filter((id) => clustered.includes(id)),
      };
    });
    expect(result.hiddenCount).toBe(0);
    expect(result.represented.sort()).toEqual(items.map((item) => item.id).sort());
    expect(result.doubleDrawn).toEqual([]);
  });
}
