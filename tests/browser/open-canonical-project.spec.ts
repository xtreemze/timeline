import { expect, type Page, test } from "@playwright/test";

interface TimelineAgentApi {
  getProject(): { title: string; items: Array<{ id: string }>; stories: unknown[] };
}

async function currentProject(page: Page) {
  await page.waitForFunction(
    () =>
      typeof (globalThis as typeof globalThis & { TimelineAgentAPI?: unknown }).TimelineAgentAPI ===
      "object",
  );
  return page.evaluate(() =>
    structuredClone(
      (globalThis as typeof globalThis & { TimelineAgentAPI: TimelineAgentApi }).TimelineAgentAPI.getProject(),
    ),
  );
}

function envelope(overrides: Record<string, unknown> = {}) {
  return {
    $schema: "https://xtreemze.github.io/timeline/schemas/lum-project-v1.schema.json",
    format: "lum-project",
    interchangeVersion: 1,
    schemaVersion: 3,
    projectKey: "browser-fixture",
    revision: 1,
    savedAt: "2026-12-12T10:00:00.000Z",
    project: {
      schemaVersion: 3,
      entities: [
        { id: "ent-a", type: "person", name: "Ana", alternateNames: [], sourceIds: [], attributes: {} },
        { id: "ent-b", type: "organization", name: "Agency", alternateNames: [], sourceIds: [], attributes: {} },
      ],
      relationships: [
        {
          id: "rel-notice",
          subjectId: "ent-b",
          predicate: "notified",
          objectId: "ent-a",
          time: { type: "instant", start: { value: "2026-03-02", precision: "day" }, end: null },
          itemIds: [],
          sourceIds: [],
          confidence: null,
          attributes: { description: "Agency sent a notice." },
        },
      ],
      occurrences: [],
      places: [],
      sources: [],
      categories: [],
      stories: [
        {
          id: "story-fixture",
          title: "Opened canonical fixture",
          occurrenceIds: ["rel-notice"],
          placeIds: [],
          attributes: {},
        },
      ],
      ...overrides,
    },
  };
}

async function openFile(page: Page, value: unknown) {
  await page.locator("#import-json").setInputFiles({
    name: "fixture.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(value)),
  });
}

test.beforeEach(async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
});

test("Open project loads a canonical .lum.json envelope instead of an empty timeline", async ({
  page,
}) => {
  await currentProject(page);
  await openFile(page, envelope());
  await expect
    .poll(async () => (await currentProject(page)).title)
    .toBe("Opened canonical fixture");
  const project = await currentProject(page);
  expect(project.items.map((item) => item.id)).toEqual(["rel-notice-occurrence"]);
});

test("Open project keeps the current workspace when a canonical envelope is invalid", async ({
  page,
}) => {
  const before = await currentProject(page);
  expect(before.items.length).toBeGreaterThan(0);
  const broken = envelope();
  (broken.project.relationships[0] as Record<string, unknown>).objectId = "ent-missing";
  await openFile(page, broken);
  await expect(page.getByText(/invalid and was not opened/)).toBeVisible();
  const after = await currentProject(page);
  expect(after.title).toBe(before.title);
  expect(after.items.length).toBe(before.items.length);
});

test("Open project refuses a file with no records instead of wiping the workspace", async ({
  page,
}) => {
  const before = await currentProject(page);
  await openFile(page, { unrelated: true });
  await expect(page.getByText(/no occurrences or stories/i)).toBeVisible();
  const after = await currentProject(page);
  expect(after.items.length).toBe(before.items.length);
});
