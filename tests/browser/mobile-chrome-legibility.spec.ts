import { expect, type Page, test } from "@playwright/test";

// A first visit in a dark-themed phone: reading mode with stories listed.
test.use({ storageState: { cookies: [], origins: [] }, colorScheme: "dark" });

const project = {
  version: 4,
  title: "Mobile chrome fixture",
  categories: [{ id: "violence", name: "Kidnappings, killings and attacks", color: "#B91C1C" }],
  items: [
    {
      id: "e1",
      kind: "event",
      start: "2012-05-04",
      title: "Release at Riverbend",
      categoryId: "violence",
    },
    {
      id: "e2",
      kind: "event",
      start: "2012-06-14",
      title: "Warning call recorded",
      categoryId: "violence",
    },
  ],
  stories: [
    { id: "s1", title: "May 2012 rescue", itemIds: ["e1", "e2"] },
    { id: "s2", title: "Warnings", itemIds: ["e2"] },
  ],
};

async function openFixture(page: Page) {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  await page.locator("#import-json").setInputFiles({
    name: "fixture.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
}

/** WCAG contrast ratio between an element's text colour and its own opaque background. */
async function contrastOf(page: Page, selector: string): Promise<number> {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const probe = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
      const rgb = (css: string): [number, number, number] => {
        probe.fillStyle = "#000";
        probe.fillStyle = css;
        probe.fillRect(0, 0, 1, 1);
        const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
        if (r === undefined || g === undefined || b === undefined)
          throw new Error("Missing RGB sample.");
        return [r, g, b];
      };
      const luminance = (css: string) => {
        const [r, g, b] = rgb(css);
        const linear = (channel: number) => {
          const value = channel / 255;
          return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
      };
      const style = getComputedStyle(element);
      const foreground = luminance(style.color);
      const background = luminance(style.backgroundColor);
      const lighter = Math.max(foreground, background);
      const darker = Math.min(foreground, background);
      return (lighter + 0.05) / (darker + 0.05);
    });
}

test("story chips stay legible in the dark theme", async ({ page }) => {
  await openFixture(page);
  const chip = page.locator(".story-strip-chip").first();
  test.skip(!(await chip.isVisible()), "story strip hidden in this layout");
  expect(await contrastOf(page, ".story-strip-chip")).toBeGreaterThanOrEqual(4.5);
});

test("the reading hint stays legible in the dark theme", async ({ page }) => {
  await openFixture(page);
  const hint = page.locator("#reading-hint");
  test.skip(!(await hint.isVisible()), "reading hint not shown in this layout");
  expect(await contrastOf(page, "#reading-hint")).toBeGreaterThanOrEqual(4.5);
});
