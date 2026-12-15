import { devices, expect, test } from "@playwright/test";

// QA gate: dragging through a dense stretch of events on a throttled phone never
// leaves the view without a card or tile, and tiles keep their identity instead of
// being rebuilt as the reader drags. Fictional data only.
const items = Array.from({ length: 60 }, (_, index) => ({
  id: `d${index}`,
  kind: "event",
  start: new Date(Date.UTC(2005, 5, 1 + Math.floor(index / 6))).toISOString().slice(0, 10),
  title: `Mill event ${index}`,
  categoryId: "c",
}));
const project = {
  version: 4,
  title: "Dense fixture",
  categories: [{ id: "c", name: "Fiction", color: "#7C3AED" }],
  items,
  stories: [{ id: "s", title: "Mill", itemIds: items.map((item) => item.id) }],
};

for (const colorScheme of ["light", "dark"] as const) {
  test(`dense drag keeps cards or tiles and stable tile identity (${colorScheme})`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ ...devices["Pixel 7"], colorScheme });
    const page = await context.newPage();
    page.on("dialog", (dialog) => dialog.accept());
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.goto("/lum/");
    await page.waitForFunction(
      () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
    );
    await page.locator("#import-json").setInputFiles({
      name: "dense.lum.json",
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
      [Date.UTC(2005, 5, 1), Date.UTC(2005, 5, 13)] as const,
    );
    await page.waitForTimeout(500);

    const snapshot = () =>
      page.evaluate(() => {
        const inside = (el: Element) => {
          const r = el.getBoundingClientRect();
          return r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight;
        };
        const shown = [...document.querySelectorAll(".timeline-event:not([hidden])")].filter((node) =>
          inside(node.querySelector(".timeline-event-terminal") ?? node),
        );
        return {
          shown: shown.length,
          tiles: shown.filter((n) => n.classList.contains("timeline-cluster")).map((n) => (n as HTMLElement).dataset.id ?? ""),
        };
      });

    const box = await page.locator("#timeline-view").boundingBox();
    if (!box) throw new Error("timeline has no box");
    const y = box.y + box.height * 0.8;
    let x = box.x + box.width * 0.75;
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", px: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x: px, y, id: 1 }],
      });
    await touch("touchStart", x);
    const seen: string[][] = [];
    for (let step = 0; step < 14; step++) {
      x -= 5;
      await touch("touchMove", x);
      await page.waitForTimeout(40);
      const snap = await snapshot();
      const eventsInWindow = await page.evaluate(() => {
        const root = document.querySelector("#timeline-view") as HTMLElement & {
          ensureTimelineController(): {
            viewport: { start: number; end: number };
            items: Array<{ start: number }>;
          };
        };
        const { viewport, items: all } = root.ensureTimelineController();
        return all.filter((item) => item.start >= viewport.start && item.start <= viewport.end).length;
      });
      expect(eventsInWindow, `step ${step}: the drag must stay over the fixture's events`).toBeGreaterThan(0);
      expect(snap.shown, `step ${step}: events in view need a card or tile`).toBeGreaterThan(0);
      seen.push(snap.tiles);
    }
    await touch("touchEnd", x);
    await page.waitForTimeout(500);
    expect((await snapshot()).shown).toBeGreaterThan(0);

    // Identity: a tile present at one step should still exist at the next unless it left the view.
    let rebuilt = 0;
    let carried = 0;
    for (let i = 1; i < seen.length; i++) {
      const before = new Set(seen[i - 1]);
      for (const id of seen[i] ?? []) {
        if (before.has(id)) carried++;
        else rebuilt++;
      }
    }
    expect(rebuilt, `tiles rebuilt ${rebuilt}, carried ${carried}`).toBeLessThanOrEqual(
      Math.max(2, carried),
    );
  });
}
