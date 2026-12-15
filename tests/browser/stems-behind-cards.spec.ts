import { devices, expect, test } from "@playwright/test";

// Regression: the stem of an event whose card sits in a far lane was drawn over the cards of nearer
// lanes, covering their text. Stems must always render behind every card. Fictional data only.
const at = (day: number, hour: number) => new Date(Date.UTC(2014, 9, day, hour)).toISOString();
const items = [
  ...[0, 1, 2].map((n) => ({ id: `a${n}`, kind: "event", start: at(5, 12 + n), title: `Fictional ferry ${n}`, categoryId: "c" })),
  { id: "mid", kind: "event", start: at(6, 0), title: "Fictional lighthouse keeper found asleep", categoryId: "c" },
  ...[0, 1, 2].map((n) => ({ id: `b${n}`, kind: "event", start: at(6, 12 + n), title: `Fictional harbour bell ${n}`, categoryId: "c" })),
];
const project = {
  version: 4,
  title: "Stem order fixture",
  categories: [{ id: "c", name: "Fiction", color: "#7C3AED" }],
  items,
};

for (const profile of [
  { name: "phone", options: devices["Pixel 7"] },
  { name: "desktop", options: { viewport: { width: 1280, height: 800 } } },
] as const)
for (const colorScheme of ["light", "dark"] as const) {
  test(`stems never cover a card (${profile.name}, ${colorScheme})`, async ({ browser }) => {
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
      name: "stems.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(project)),
    });
    await expect(page.locator("#visible-count")).toHaveText(/shown/);
    await page.waitForTimeout(1200);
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
      [Date.UTC(2014, 9, 4, 12), Date.UTC(2014, 9, 7, 12)],
    );
    await page.waitForTimeout(800);
    const covered = await page.evaluate(() => {
      const out: string[] = [];
      let checked = 0;
      for (const terminal of document.querySelectorAll(".timeline-event-terminal")) {
        if (Number(getComputedStyle(terminal).opacity) < 0.9) continue;
        const rect = terminal.getBoundingClientRect();
        if (rect.width < 4 || rect.right <= 0 || rect.left >= innerWidth) continue;
        checked += 1;
        for (const [fx, fy] of [[0.25, 0.3], [0.5, 0.5], [0.75, 0.7]] as const) {
          const x = rect.left + rect.width * fx;
          const y = rect.top + rect.height * fy;
          if (x < 0 || x > innerWidth || y < 0 || y > innerHeight) continue;
          const hit = document.elementFromPoint(x, y);
          if (hit?.closest(".timeline-event-connector, .timeline-event-connector-turn")) {
            out.push(`${(terminal.closest(".timeline-event") as HTMLElement)?.dataset.id}`);
            break;
          }
        }
      }
      return { out, checked };
    });
    expect(covered.checked).toBeGreaterThan(0);
    expect(covered.out).toEqual([]);
  });
}
