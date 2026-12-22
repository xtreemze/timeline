import { expect, test } from "@playwright/test";

// Synthetic structures; the chart renderer must not survive its closed display session.
const project = {
  version: 4,
  title: "Structure lifecycle fixture",
  categories: [{ id: "general", name: "General", color: "#2563EB" }],
  entities: ["a", "b", "c", "d"].map((id) => ({ id, type: "organization", name: `Company ${id}` })),
  relationships: [
    { id: "ra", subjectId: "a", predicate: "owns", objectId: "b", itemIds: ["ea"] },
    { id: "rb", subjectId: "c", predicate: "owns", objectId: "d", itemIds: ["eb"] },
  ],
  items: [
    { id: "ea", kind: "event", start: "2010-01-01", title: "A formed", categoryId: "general" },
    { id: "eb", kind: "event", start: "2020-01-01", title: "B formed", categoryId: "general" },
  ],
  stories: [
    {
      id: "sa",
      title: "Structure A",
      itemIds: ["ea"],
      extensions: { graph: { layout: "generations", entityIds: ["a", "b"], descent: ["owns"] } },
    },
    {
      id: "sb",
      title: "Structure B",
      itemIds: ["eb"],
      extensions: { graph: { layout: "generations", entityIds: ["c", "d"], descent: ["owns"] } },
    },
  ],
};
test.use({ storageState: { cookies: [], origins: [] }, reducedMotion: "reduce" });
const fixture = {
  ...project,
  stories: [
    ...Array.from({ length: 10 }, (_, i) => ({
      id: "s" + i,
      title: "Background chapter " + i,
      itemIds: ["ea"],
    })),
    ...project.stories,
    { id: "narrative", title: "Founding", itemIds: ["ea", "eb"] },
  ],
};
async function loadProject(page: import("@playwright/test").Page) {
  page.on("dialog", (dialog) => dialog.accept());
  await page.waitForFunction(() => "TimelineAgentAPI" in window);
  await page.locator("#import-json").setInputFiles({
    name: "test.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.locator('[data-structure-id="sa"]')).toBeVisible();
}

test("a comparison link survives refresh and waits for the matching file on another device", async ({
  page,
  browser,
}) => {
  await page.goto("/lum/");
  await loadProject(page);
  for (const id of ["sa", "sb"]) await page.locator('[data-structure-id="' + id + '"]').click();
  const selected = '[data-structure-id][aria-pressed="true"]';
  await expect(page.locator(selected)).toHaveCount(2);
  await page.locator("#project-menu-toggle").click();
  await page.getByRole("menuitem", { name: "Copy view link" }).click();
  await expect(page).toHaveURL(/#\/view\/1\//);
  const url = page.url();
  expect(url).not.toContain("Structure");
  await page.reload();
  await expect(page.locator(selected)).toHaveCount(2);
  const recipient = await browser.newPage({ reducedMotion: "reduce" });
  try {
    await recipient.goto(url);
    await expect(recipient.getByText(/This view needs its matching project/)).toBeVisible();
    await expect(recipient.locator(selected)).toHaveCount(0);
    await loadProject(recipient);
    await expect(recipient.locator(selected)).toHaveCount(2);
    await expect(recipient.locator(selected).first()).toBeInViewport();
  } finally {
    await recipient.close();
  }
});

test("story position and timeline viewport survive a refresh", async ({ page }) => {
  await page.goto("/lum/");
  await loadProject(page);
  await page.getByRole("button", { name: "Founding", exact: true }).click();
  // Begin with an existing bookmark so a stale first-step URL cannot mask a lost update.
  await expect(page).toHaveURL(/#\/view\/1\//);
  await page.locator("#story-next").click();
  await expect(page.locator("#story-focus-position")).toContainText("2 / 2");
  const viewport = () =>
    page.locator("#timeline-view").evaluate((el) =>
      (
        el as HTMLElement & {
          ensureTimelineController(): { getViewport(): { start: number; end: number } };
        }
      )
        .ensureTimelineController()
        .getViewport(),
    );
  await expect(page).toHaveURL(/#\/view\/1\//);
  const before = await viewport();
  await page.reload();
  await expect(page.locator("#story-focus-position")).toContainText("2 / 2");
  await expect.poll(viewport).toEqual(before);
});

test("links copied after renaming an open project use the saved inventory", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("lum:editing", "on"));
  await page.goto("/lum/");
  await loadProject(page);
  await page.locator('[data-structure-id="sa"]').click();
  await expect(page).toHaveURL(/#\/view\/1\//);
  await page.locator("#editor-toggle").dispatchEvent("click");
  await page.locator("#timeline-title").evaluate((input: HTMLInputElement) => {
    input.value = "Revised title";
    input.dispatchEvent(new Event("input"));
  });
  expect(await page.evaluate(() => Reflect.get(globalThis, "TimelineAgentAPI").whenSaved())).toBe(
    true,
  );
  await page.locator("#editor-toggle").dispatchEvent("click");
  await page.locator('[data-structure-id="sb"]').click();
  const selected = '[data-structure-id][aria-pressed="true"]';
  await expect(page.locator(selected)).toHaveCount(2);
  const previous = page.url();
  await page.locator("#project-menu-toggle").click();
  await page.locator("#copy-view-link").click();
  await expect(page).not.toHaveURL(previous);
  await page.reload();
  await expect(page.locator("#timeline-title")).toHaveValue("Revised title");
  await expect(page.locator(selected)).toHaveCount(2);
});
