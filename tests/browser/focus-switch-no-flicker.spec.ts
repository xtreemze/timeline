import { devices, expect, test } from "@playwright/test";

// Regression: stepping from event to event (arrow keys, previous/next) ran every focus
// change inside a page-wide View Transition. For the length of the transition the page is
// replaced by snapshots, the timeline surface is painted above the details popover, and the
// timeline events cross-fade, so the popover blinked beneath timeline elements. Switching
// between events must not start a View Transition, and the popover must stay the
// top-most thing at its own centre in every frame. Fictional data only.
const items = Array.from({ length: 14 }, (_, index) => ({
  id: `p${index}`,
  kind: "event",
  start: new Date(Date.UTC(2005, 5, 1 + index * 4)).toISOString().slice(0, 10),
  title: `Fictional mill event ${index}`,
  description: "A fictional event used for QA.",
  categoryId: "c",
}));
const project = {
  version: 4,
  title: "Popover fixture",
  categories: [{ id: "c", name: "Fiction", color: "#7C3AED" }],
  items,
  stories: [{ id: "s", title: "Mill", itemIds: items.map((item) => item.id) }],
};

const profiles = [
  { name: "phone", options: devices["Pixel 7"] },
  { name: "desktop", options: { viewport: { width: 1280, height: 800 } } },
] as const;

for (const profile of profiles) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`switching events keeps the popover on top and starts no view transition (${profile.name}, ${colorScheme})`, async ({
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
        name: "popover.lum.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(project)),
      });
      await expect(page.locator("#visible-count")).toHaveText(/shown/);
      await page.waitForTimeout(1500);
      await page
        .getByRole("button", { name: "Got it" })
        .click({ timeout: 1000 })
        .catch(() => undefined);
      await page
        .locator(".timeline-event-terminal")
        .first()
        .evaluate((button: HTMLButtonElement) => button.click());
      const reader = page.getByRole("complementary", { name: "Event details" });
      await expect(reader).toBeVisible();
      // Let the opening settle: only stepping between events is under test.
      await page.waitForTimeout(1200);

      await page.evaluate(() => {
        const state = { transitions: 0, covered: 0, frames: 0, by: [] as string[] };
        (window as typeof window & { __flicker: typeof state }).__flicker = state;
        const original = document.startViewTransition?.bind(document);
        if (original) {
          document.startViewTransition = ((callback: never) => {
            state.transitions += 1;
            return original(callback);
          }) as typeof document.startViewTransition;
        }
        const element = document.querySelector("#occurrence-reader") as HTMLElement;
        const loop = () => {
          const rect = element.getBoundingClientRect();
          if (!element.hidden && rect.width > 0) {
            state.frames += 1;
            const top = document.elementFromPoint(
              rect.x + rect.width / 2,
              rect.y + rect.height / 2,
            );
            if (!top || !element.contains(top)) {
              state.covered += 1;
              if (state.by.length < 6)
                state.by.push(
                  `f${state.frames}:${top?.tagName}.${String(top?.className).slice(0, 40)}@${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)}x${Math.round(rect.height)}`,
                );
            }
          }
          requestAnimationFrame(loop);
        };
        loop();
      });

      for (const key of ["ArrowRight", "ArrowRight", "ArrowLeft", "ArrowRight"]) {
        await page.keyboard.press(key);
        await page.waitForTimeout(450);
      }

      const state = await page.evaluate(
        () =>
          (
            window as typeof window & {
              __flicker: { transitions: number; covered: number; frames: number; by: string[] };
            }
          ).__flicker,
      );
      expect(state.frames).toBeGreaterThan(20);
      expect(state.transitions, "switching events must not start a View Transition").toBe(0);
      expect(
        state.covered,
        `the popover must be the top-most element at its centre in every frame; covered by ${state.by.join(" | ")}`,
      ).toBe(0);
    });
  }
}
