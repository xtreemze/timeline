import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

// Fictional project: a curated chapter makes the guide open on its own.
const project = {
  version: 4,
  title: "Guide fixture",
  categories: [{ id: "c", name: "Works", color: "#7C3AED" }],
  items: [
    { id: "a", kind: "event", start: "1998-04-02", title: "Survey", categoryId: "c" },
    { id: "b", kind: "event", start: "1999-09-14", title: "Funding vote", categoryId: "c" },
    { id: "c", kind: "event", start: "2004-11-03", title: "Lens returns", categoryId: "c" },
  ],
  stories: [
    { id: "s1", title: "Decline", itemIds: ["a", "b"], extensions: { guide: { order: 1 } } },
    { id: "s2", title: "Restoration", itemIds: ["c"], extensions: { guide: { order: 2 } } },
  ],
  entities: [],
  relationships: [],
};

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} scheme`, () => {
    test.use({ colorScheme, viewport: { width: 390, height: 800 } });

    test("the guide opens, steps through the path and closes", async ({ page }) => {
      page.on("dialog", (dialog) => dialog.accept());
      await page.goto("/lum/");
      await page.waitForFunction(
        () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
      );
      await page.locator("#import-json").setInputFiles({
        name: "guide.lum.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(project)),
      });
      const guide = page.locator("#guide-panel");
      await expect(guide).toBeVisible();
      await expect(guide.getByText("3 events · 2 chapters")).toBeVisible();
      await guide.getByRole("button", { name: "Start" }).click();
      await expect(guide.getByText("Survey", { exact: true })).toBeVisible();
      await guide.getByRole("button", { name: "Next step" }).click();
      await expect(guide.getByText("Funding vote")).toBeVisible();
      await guide.getByRole("button", { name: "Next step" }).click();
      await expect(guide.getByText("Restoration · 2004-11-03")).toBeVisible();
      await expect(guide.getByRole("button", { name: "Next step" })).toBeDisabled();
      await guide.getByRole("button", { name: "Explore freely" }).click();
      await expect(guide).toBeHidden();
    });
  });
}
