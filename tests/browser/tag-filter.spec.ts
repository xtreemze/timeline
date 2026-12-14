import { expect, type Page, test } from "@playwright/test";

const project = {
  version: 4,
  title: "Tag filter fixture",
  categories: [{ id: "general", name: "General", color: "#2563EB" }],
  items: [
    { id: "a", kind: "event", start: "2010-01-01", title: "Official record", categoryId: "general", tags: [{ label: "Official record" }] },
    { id: "b", kind: "event", start: "2010-02-01", title: "Family account", categoryId: "general", tags: [{ label: "Family account" }] },
    { id: "c", kind: "event", start: "2010-03-01", title: "Both", categoryId: "general", tags: [{ label: "Official record" }, { label: "Press" }] },
  ],
  stories: [{ id: "s", title: "Fixture", itemIds: ["a", "b", "c"] }],
};

async function openFixture(page: Page) {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(() => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object");
  await page.locator("#import-json").setInputFiles({
    name: "fixture.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("3 shown");
}

test("tag filter lists every tag and narrows the chronology to tagged occurrences", async ({ page }) => {
  await openFixture(page);
  const filter = page.locator("#tag-filter");
  await expect(filter.locator("option")).toHaveText(["All tags", "Family account", "Official record", "Press"]);
  await filter.selectOption("Official record", { force: true });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  await filter.selectOption("Family account", { force: true });
  await expect(page.locator("#visible-count")).toHaveText("1 shown");
});

test("Reset filters clears the tag filter", async ({ page }) => {
  await openFixture(page);
  await page.locator("#tag-filter").selectOption("Press", { force: true });
  await expect(page.locator("#visible-count")).toHaveText("1 shown");
  await page.locator("#clear-filters").dispatchEvent("click");
  await expect(page.locator("#tag-filter")).toHaveValue("all");
  await expect(page.locator("#visible-count")).toHaveText("3 shown");
});
