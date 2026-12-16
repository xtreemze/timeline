import { expect, type Page, test } from "@playwright/test";

// A story's title must never be drawn over its own position counter or controls.
test.use({ storageState: { cookies: [], origins: [] } });

const project = {
  version: 4,
  title: "Lighthouse restoration: master chronology",
  categories: [{ id: "violence", name: "Renovation, engineering work and community consultations", color: "#B91C1C" }],
  items: Array.from({ length: 6 }, (_, index) => ({
    id: `e${index + 1}`,
    kind: "event",
    start: `2010-0${index + 1}-10`,
    title: `Event ${index + 1}`,
    categoryId: "violence",
  })),
  stories: [
    {
      id: "s1",
      title: "Renovation, engineering work and community consultations",
      itemIds: ["e1", "e2", "e3", "e4", "e5", "e6"],
    },
  ],
};

async function openStory(page: Page) {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  await page.locator("#import-json").setInputFiles({
    name: "story.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("6 shown");
  await page.getByRole("button", { name: "Guide", exact: true }).click();
  const story = project.stories[0];
  if (!story) throw new Error("Story layout fixture is missing its route");
  await page.locator("#guide-panel").getByRole("button", { name: story.title }).click();
  await expect(page.locator("#story-focus")).toBeVisible();
}

test("the story title does not overlap the position counter or controls", async ({ page }) => {
  await openStory(page);
  const boxes = await page.evaluate(() => {
    const rect = (selector: string) => {
      const box = document.querySelector("#guide-panel")?.shadowRoot?.querySelector(selector)?.getBoundingClientRect();
      if (!box) throw new Error(`Missing ${selector}`);
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    };
    return {
      title: rect("#story-focus-title"),
      position: rect("#story-focus-position"),
      copy: rect(".story-focus-copy"),
    };
  });
  const overlaps = (a: typeof boxes.title, b: typeof boxes.title) =>
    a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  expect(overlaps(boxes.title, boxes.position)).toBe(false);
  expect(boxes.title.right).toBeLessThanOrEqual(boxes.copy.right + 1);
});
