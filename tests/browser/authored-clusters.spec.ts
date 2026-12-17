import { devices, expect, test } from "@playwright/test";

// Authored structure in the .lum file (attributes.cluster, partOf) beats automatic clustering.
// Fictional data only.
test.use({ ...devices["Pixel 7"], storageState: { cookies: [], origins: [] } });

const occ = (id: string, title: string, day: number, attributes: Record<string, unknown> = {}) => ({
  id,
  title,
  time: {
    type: "instant",
    start: { value: `2001-04-${String(day).padStart(2, "0")}`, precision: "day" },
    end: null,
  },
  participantContexts: [{ entityId: "ana" }],
  relationshipIds: [],
  sourceIds: ["s1"],
  confidence: null,
  attributes: { description: title, ...attributes },
});

const occurrences = [
  // Far enough apart that distance alone would never group them.
  occ("r1", "Raid planning", 2, { cluster: "raid", significance: 2 }),
  occ("r2", "Raid night", 9, { cluster: "raid", clusterLead: true, significance: 1 }),
  occ("r3", "Raid aftermath", 16, { cluster: "raid", significance: 3 }),
  occ("far", "Unrelated later event", 28),
];

const envelope = {
  $schema: "https://xtreemze.github.io/timeline/schemas/lum-project-v1.schema.json",
  format: "lum-project",
  interchangeVersion: 1,
  schemaVersion: 3,
  projectKey: "authored",
  revision: 1,
  savedAt: "2026-12-14T10:00:00.000Z",
  project: {
    schemaVersion: 3,
    entities: [
      { id: "ana", type: "person", name: "Ana", alternateNames: [], sourceIds: [], attributes: {} },
    ],
    relationships: [],
    occurrences,
    places: [],
    sources: [{ id: "s1", title: "Report", kind: "press", attributes: {} }],
    categories: [],
    stories: [
      {
        id: "st",
        title: "Authored fixture",
        occurrenceIds: occurrences.map((o) => o.id),
        placeIds: [],
        attributes: {},
      },
    ],
  },
};

for (const colorScheme of ["light", "dark"] as const) {
  test(`an authored cluster is one tile led by its declared lead, and opens when a member is chosen (${colorScheme})`, async ({
    browser,
  }, info) => {
    const context = await browser.newContext({ ...devices["Pixel 7"], colorScheme });
    const page = await context.newPage();
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("/lum/");
    await page.waitForFunction(
      () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
    );
    await page.locator("#import-json").setInputFiles({
      name: "authored.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(envelope)),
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
      .toBe("Authored fixture");
    await page.evaluate(
      ([start, end]) => {
        const root = document.querySelector("#timeline-view") as HTMLElement & {
          ensureTimelineController(): {
            viewport: unknown;
            render(): void;
            commitInteraction(): void;
          };
        };
        const controller = root.ensureTimelineController();
        controller.viewport = { start, end };
        controller.render();
        controller.commitInteraction();
      },
      [Date.UTC(2001, 3, 1), Date.UTC(2001, 3, 19)] as const,
    );
    await page.waitForTimeout(600);

    const tile = page.locator(".timeline-cluster-terminal");
    await expect(tile).toHaveCount(1);
    await expect(tile.locator(".timeline-event-copy strong")).toHaveText("Raid night");
    await page.screenshot({ path: info.outputPath(`authored-${colorScheme}.png`) });
    await tile.click();
    await page.locator(".timeline-cluster-members button", { hasText: "Raid aftermath" }).click();
    // The reader chose a member: the authored group opens. Cards that then still collide on a
    // phone may fall back to automatic clustering, but the authored tile is gone.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const root = document.querySelector("#timeline-view") as HTMLElement & {
            ensureTimelineController(): {
              committedLayout: { clusters: Array<{ authored: boolean }> };
            };
          };
          return root
            .ensureTimelineController()
            .committedLayout.clusters.some((cluster) => cluster.authored);
        }),
      )
      .toBe(false);
    await context.close();
  });
}
