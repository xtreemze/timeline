import { expect, type Page, test } from "@playwright/test";

// The composer opens only while editing is on.
test.use({
  storageState: {
    cookies: [],
    origins: [
      {
        origin: "http://localhost:5173",
        localStorage: [{ name: "lum:editing", value: "on" }],
      },
    ],
  },
});

// Category and tags belong to one chronology item. The composer must offer them
// only when the selected occurrence resolves to exactly one item, and say why
// when it cannot, instead of failing at commit.
const project = {
  version: 4,
  title: "Item scope fixture",
  categories: [
    { id: "c1", name: "Meeting", color: "#7C3AED" },
    { id: "c2", name: "Travel", color: "#0F766E" },
  ],
  items: [
    { id: "e1", kind: "event", start: "2012-07-10", title: "First event", categoryId: "c1" },
    { id: "e2", kind: "event", start: "2012-08-25", title: "Second event", categoryId: "c2" },
  ],
  stories: [{ id: "s1", title: "Chronology", itemIds: ["e1", "e2"] }],
  entities: [
    { id: "a", type: "person", name: "Ana" },
    { id: "b", type: "organization", name: "Agency" },
    { id: "c", type: "organization", name: "Ministry" },
    { id: "d", type: "organization", name: "Court" },
  ],
  places: [
    {
      id: "p1",
      name: "p1",
      geographicIdentifier: "p1",
      address: "",
      geometry: { type: "Point", coordinates: [10, 50] },
    },
    {
      id: "p2",
      name: "p2",
      geographicIdentifier: "p2",
      address: "",
      geometry: { type: "Point", coordinates: [14, 52] },
    },
  ],
  relationships: [
    {
      id: "r-single",
      subjectId: "a",
      predicate: "meets",
      objectId: "b",
      itemIds: ["e1"],
      placeId: "p2",
    },
    {
      id: "r-multi",
      subjectId: "a",
      predicate: "meets",
      objectId: "c",
      itemIds: ["e1", "e2"],
      placeId: "p1",
    },
    { id: "r-none", subjectId: "a", predicate: "meets", objectId: "d", itemIds: [] },
  ],
};

async function open(page: Page) {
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
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            globalThis as typeof globalThis & {
              TimelineAgentAPI: { getProject(): { title: string } };
            }
          ).TimelineAgentAPI.getProject().title,
      ),
    )
    .toBe("Item scope fixture");
}

/** The same event the timeline emits; an edge picked on the World map carries no itemId. */
async function selectRelationship(page: Page, id: string, itemId?: string) {
  await page.evaluate(
    ({ id, itemId }) => {
      const root = document.querySelector("#timeline-view");
      if (!root) throw new Error("timeline root missing");
      root.dispatchEvent(
        new CustomEvent("timelinerelationshipselect", {
          detail: { selection: { kind: "relationship", id, ...(itemId ? { itemId } : {}) } },
          bubbles: true,
        }),
      );
    },
    { id, itemId },
  );
}

async function openCategoryChoices(page: Page) {
  const composer = page.locator("#occurrence-composer");
  await expect(composer).toHaveAttribute("active", "");
  const input = composer.locator("input").first();
  await input.fill("");
  await input.pressSequentially("[category: ");
  return composer;
}

test.describe("item scope in the composer", () => {
  test("World edge with several linked items hides category and explains why", async ({ page }) => {
    await open(page);
    await selectRelationship(page, "r-multi");
    const composer = await openCategoryChoices(page);
    await expect(composer.locator('[data-chip-kind="item-scope"]')).toHaveText(
      "Select one timeline event to edit category or tags",
    );
    await expect(composer.getByRole("option", { name: /Meeting|Travel/ })).toHaveCount(0);
  });

  test("an edge target that keeps its exact event offers category", async ({ page }) => {
    await open(page);
    await selectRelationship(page, "r-multi", "e1");
    const composer = await openCategoryChoices(page);
    await expect(composer.locator('[data-chip-kind="item-scope"]')).toHaveCount(0);
    await expect(composer.getByRole("option", { name: /Meeting/ }).first()).toBeVisible();
  });

  test("a relationship with one linked item is exact", async ({ page }) => {
    await open(page);
    await selectRelationship(page, "r-single");
    const composer = await openCategoryChoices(page);
    await expect(composer.locator('[data-chip-kind="item-scope"]')).toHaveCount(0);
    await expect(composer.getByRole("option", { name: /Meeting/ }).first()).toBeVisible();
  });

  test("a relationship with no linked item says none is linked", async ({ page }) => {
    await open(page);
    await selectRelationship(page, "r-none");
    const composer = await openCategoryChoices(page);
    await expect(composer.locator('[data-chip-kind="item-scope"]')).toHaveText(
      "No timeline event linked; category and tags unavailable",
    );
    await expect(composer.getByRole("option", { name: /Meeting|Travel/ })).toHaveCount(0);
  });
});

test("a real tap on a rendered World edge carries no event and explains why", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "Desktop Chrome", "Edge positions are measured at desktop size.");
  await open(page);
  test.skip(
    !(await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")))),
    "WebGL2 unavailable in this environment.",
  );
  const canvas = page.locator(".temporal-graph-canvas canvas").first();
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => {
    const picked: unknown[] = [];
    (globalThis as { __picked?: unknown[] }).__picked = picked;
    document
      .querySelector(".temporal-graph-canvas")
      ?.addEventListener("worldselectionchange", (event) =>
        picked.push((event as CustomEvent).detail.selection),
      );
  });
  const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
  const picked = () =>
    page.evaluate(
      () =>
        (
          (globalThis as { __picked?: Array<{ kind: string; id: string } | null> }).__picked ?? []
        ).at(-1) ?? null,
    );
  // Walk the straight edge between its two endpoint nodes until a tap lands on it.
  const from = { x: 443 / 1280, y: 252 / 720 };
  const to = { x: 620 / 1280, y: 335 / 720 };
  let hit = false;
  for (let step = 4; step <= 16 && !hit; step++) {
    const t = step / 20;
    await page.mouse.click(
      viewport.width * (from.x + (to.x - from.x) * t),
      viewport.height * (from.y + (to.y - from.y) * t),
    );
    await page.waitForTimeout(250);
    hit = (await picked())?.id === "r-multi";
  }
  expect(hit, "a tap on the edge selects the relationship").toBe(true);
  expect(await picked()).toEqual({ kind: "relationship", id: "r-multi" });
  await expect(
    page.locator("#occurrence-composer").locator('[data-chip-kind="item-scope"]'),
  ).toHaveText("Select one timeline event to edit category or tags");
});
