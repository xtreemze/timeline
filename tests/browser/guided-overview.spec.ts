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

const VIEWPORTS = {
  portrait: { width: 390, height: 800 },
  landscape: { width: 844, height: 390 },
} as const;

for (const colorScheme of ["light", "dark"] as const) {
  for (const [orientation, viewport] of Object.entries(VIEWPORTS)) {
    test.describe(`${colorScheme} scheme, phone ${orientation}`, () => {
      test.use({ colorScheme, viewport });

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

      test("the sheet never covers the focused event card", async ({ page }) => {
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
        await guide.getByRole("button", { name: "Start" }).click();
        await page.waitForTimeout(1500);
        const overlap = await page.evaluate(() => {
          const sheet = document.querySelector("#guide-panel")?.getBoundingClientRect();
          const card = document.querySelector("[data-id='a']")?.getBoundingClientRect();
          if (!sheet || !card || card.width === 0) return 0;
          const w = Math.min(sheet.right, card.right) - Math.max(sheet.left, card.left);
          const h = Math.min(sheet.bottom, card.bottom) - Math.max(sheet.top, card.top);
          return Math.max(0, w) * Math.max(0, h);
        });
        expect(overlap).toBe(0);
      });
    });
  }
}

test("guide coexists with distinct Stories and Structures display modes", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  const mixed = {
    ...project,
    entities: [{ id: "parent", type: "organization", name: "Parent" }, { id: "child", type: "organization", name: "Child" }],
    relationships: [{ id: "ownership", subjectId: "parent", predicate: "owns", objectId: "child", itemIds: ["a"] }],
    stories: [...project.stories, { id: "structure", title: "Ownership", itemIds: ["a"], extensions: { graph: { layout: "generations", entityIds: ["parent", "child"], descent: ["owns"] } } }],
  };
  await page.locator("#import-json").setInputFiles({
    name: "mixed-guide.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(mixed)),
  });
  await expect(page.locator("#guide-panel")).toBeVisible();
  await expect(page.getByRole("group", { name: "Stories", exact: true })).toBeVisible();
  await page.getByRole("group", { name: "Structures", exact: true }).getByRole("button", { name: "Ownership" }).click();
  await expect(page.locator("#presentation-stage")).toHaveAttribute("data-display-mode", "structures");
  await expect(page.locator("#guide-panel")).toBeHidden();
  await page.locator("#story-exit").click();
  await expect(page.getByRole("button", { name: "Guide", exact: true })).toBeVisible();
});
