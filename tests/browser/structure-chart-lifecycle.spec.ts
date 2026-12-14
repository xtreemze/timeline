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

test("closing and switching structural charts releases the old interactive canvas", async ({
  page,
}) => {
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  page.on("dialog", (dialog) => dialog.accept());
  await page.locator("#import-json").setInputFiles({
    name: "structures.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  const chart = page.locator("#story-chart");
  for (const name of ["Structure A", "Structure B", "Structure A"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(chart).toBeVisible();
    await expect(chart.locator("canvas").first()).toBeVisible();
    await expect(page.locator("#timeline-surface")).toBeVisible();
    await page.locator("#story-exit").click();
    await expect(chart).toBeHidden();
    await expect(chart.locator("canvas")).toHaveCount(0);
  }
});

test("structures are distinct from narrative stories and keep the interactive timeline", async ({
  page,
}) => {
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  page.on("dialog", (dialog) => dialog.accept());
  const mixed = {
    ...project,
    items: [
      ...project.items,
      {
        id: "ec",
        kind: "event",
        start: "2030-01-01",
        title: "A restructured",
        categoryId: "general",
      },
    ],
    relationships: project.relationships.map((relationship) =>
      relationship.id === "ra" ? { ...relationship, itemIds: ["ea", "ec"] } : relationship,
    ),
    stories: [
      ...project.stories,
      { id: "narrative", title: "Narrative journey", itemIds: ["ea", "eb"] },
    ],
  };
  await page.locator("#import-json").setInputFiles({
    name: "mixed.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(mixed)),
  });
  await expect(page.locator("#visible-count")).toHaveText("3 shown");
  const stage = page.locator("#presentation-stage");
  await expect(stage).toHaveAttribute("data-display-mode", "explore");
  await page
    .getByRole("group", { name: "Structures", exact: true })
    .getByRole("button", { name: "Structure A" })
    .click();
  await expect(stage).toHaveAttribute("data-display-mode", "structures");
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  await expect(page.locator("#story-prev")).toBeHidden();
  await expect(page.locator("#story-next")).toBeHidden();
  await expect(page.locator("#story-chart canvas").first()).toBeVisible();
  await expect(page.locator("#timeline-surface")).toBeVisible();
  await page.locator("#story-exit").click();
  await expect(stage).toHaveAttribute("data-display-mode", "explore");
  await page
    .getByRole("group", { name: "Stories", exact: true })
    .getByRole("button", { name: "Narrative journey" })
    .click();
  await expect(stage).toHaveAttribute("data-display-mode", "stories");
  await expect(page.locator("#story-chart")).toBeHidden();
  await expect(page.locator("#story-next")).toBeVisible();
  await expect(page.locator("#timeline-surface")).toBeVisible();
});
