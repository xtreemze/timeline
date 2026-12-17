import { devices, expect, test } from "@playwright/test";

// A tap or click on empty timeline space (no event, no control) deselects the focused event and
// returns to the overview. Fictional data only.
const items = Array.from({ length: 4 }, (_, index) => ({
  id: `d${index}`,
  kind: "event",
  start: new Date(Date.UTC(2015, 4, 1 + index * 6, 9)).toISOString(),
  title: `Fictional regatta ${index}`,
  categoryId: "c",
}));
const project = {
  version: 4,
  title: "Deselect fixture",
  categories: [{ id: "c", name: "Fiction", color: "#7C3AED" }],
  items,
};

type Controller = {
  focusedId: string | null;
  viewport: unknown;
  render(): void;
  commitInteraction(): void;
};

for (const profile of [
  { name: "phone", options: devices["Pixel 7"] },
  { name: "desktop", options: { viewport: { width: 1280, height: 800 } } },
] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`tapping empty timeline space deselects the event (${profile.name}, ${colorScheme})`, async ({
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
        name: "deselect.lum.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(project)),
      });
      await expect(page.locator("#visible-count")).toHaveText(/shown/);
      await page.waitForTimeout(1200);
      await page
        .getByRole("button", { name: "Got it" })
        .click({ timeout: 1000 })
        .catch(() => undefined);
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
        [Date.UTC(2015, 4, 1), Date.UTC(2015, 4, 25)],
      );
      await page.waitForTimeout(800);
      const focused = () =>
        page.evaluate(() => {
          const root = document.querySelector("#timeline-view") as HTMLElement & {
            ensureTimelineController(): Controller;
          };
          return root.ensureTimelineController().focusedId;
        });
      await page
        .locator(".timeline-event-terminal")
        .first()
        .evaluate((el: HTMLElement) => el.click());
      await expect.poll(focused).not.toBeNull();
      await page.waitForTimeout(900);

      // Empty time: a spot whose hit element is the timeline surface itself, so no card, stem,
      // control or detail panel is there.
      const point = await page.evaluate(() => {
        const surface = document.querySelector(".timeline-surface") as HTMLElement;
        const rect = surface.getBoundingClientRect();
        for (let y = rect.bottom - 8; y > rect.top + 8; y -= 8) {
          for (let x = 24; x < innerWidth - 24; x += 8) {
            if (document.elementFromPoint(x, y) === surface) return { x, y };
          }
        }
        return null;
      });
      expect(point).not.toBeNull();
      if (!point) throw new Error("No empty timeline surface hit target");
      if (profile.name === "phone") await page.touchscreen.tap(point.x, point.y);
      else {
        // A drag that returns to the starting point is not a tap.
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
        await page.mouse.move(point.x + 25, point.y, { steps: 4 });
        await page.mouse.move(point.x, point.y, { steps: 4 });
        await page.mouse.up();
        await expect.poll(focused).not.toBeNull();
        await page.mouse.click(point.x, point.y);
      }
      await expect.poll(focused, { timeout: 3000 }).toBeNull();
    });
  }
}
