import { expect, type Page, test } from "@playwright/test";

const day = (value: string) => ({ type: "instant", start: { value, precision: "day" }, end: null });

function occurrence(id: string, title: string, time: unknown, attributes: Record<string, unknown> = {}) {
  return {
    id,
    title,
    time,
    participantContexts: [{ entityId: "ent-a" }],
    relationshipIds: [] as string[],
    sourceIds: ["s1"],
    confidence: null,
    attributes: { description: title, ...attributes },
  };
}

function envelope(occurrences: ReturnType<typeof occurrence>[]) {
  return {
    $schema: "https://xtreemze.github.io/timeline/schemas/lum-project-v1.schema.json",
    format: "lum-project",
    interchangeVersion: 1,
    schemaVersion: 3,
    projectKey: "composition-fixture",
    revision: 1,
    savedAt: "2026-12-14T10:00:00.000Z",
    project: {
      schemaVersion: 3,
      entities: [{ id: "ent-a", type: "person", name: "Ana", alternateNames: [], sourceIds: [], attributes: {} }],
      relationships: [],
      occurrences,
      places: [],
      sources: [{ id: "s1", title: "Report", kind: "press", attributes: {} }],
      categories: [],
      stories: [
        { id: "story-a", title: "Composition fixture", occurrenceIds: occurrences.map((o) => o.id), placeIds: [], attributes: {} },
      ],
    },
  };
}

async function open(page: Page, value: unknown) {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(() => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object");
  await page.locator("#import-json").setInputFiles({
    name: "fixture.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(value)),
  });
  await expect
    .poll(() =>
      page.evaluate(
        () => (globalThis as unknown as { TimelineAgentAPI: { getProject(): { title: string } } }).TimelineAgentAPI.getProject().title,
      ),
    )
    .toBe("Composition fixture");
  await expect(page.locator(".timeline-surface")).toBeVisible();
}

const compound = occurrence(
  "compound",
  "Compound event",
  { type: "interval", start: { value: "2026-03-01", precision: "day" }, end: { value: "2026-03-04", precision: "day" } },
  {
    significance: 5,
    moments: [
      { id: "m1", name: "First moment", time: day("2026-03-01") },
      { id: "m2", name: "Second moment", time: day("2026-03-02") },
      { id: "m3", name: "Last moment", time: day("2026-03-04") },
    ],
  },
);

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} scheme`, () => {
    test.use({ colorScheme: scheme });

    test(`a compound event shows a tick per moment when it has room (${scheme})`, async ({ page }, info) => {
      await open(page, envelope([compound, occurrence("after", "After", day("2026-03-06"), { significance: 2 })]));
      const ticks = page.locator(".timeline-range-segment .timeline-moment-tick");
      await expect(ticks).toHaveCount(3);
      await expect(page.locator('[data-moment-id="m2"].timeline-moment-tick')).toHaveAttribute("title", "2026-03-02 · Second moment");
      await page.screenshot({ path: info.outputPath(`moments-${scheme}.png`) });
    });

    test(`linked actions have their own dated ticks (${scheme})`, async ({ page }) => {
      const fixture = envelope([{ ...compound, relationshipIds: ["rel-a", "rel-b", "rel-unknown"] }]);
      const relation = (id: string, predicate: string, time: unknown) => ({
        id, subjectId: "ent-a", objectId: "ent-b", predicate, time,
        itemIds: [], sourceIds: ["s1"], confidence: null, attributes: {},
      });
      const value = {
        ...fixture,
        project: {
          ...fixture.project,
          entities: [...fixture.project.entities, { id: "ent-b", type: "person", name: "Ben", alternateNames: [], sourceIds: [], attributes: {} }],
          relationships: [
            relation("rel-a", "notified", { type: "instant", start: { value: "2026-03-02T09:30", precision: "minute" }, end: null }),
            relation("rel-b", "contacted", { type: "instant", start: { value: "2026-03-02T09:30", precision: "minute" }, end: null }),
            relation("rel-unknown", "knows", null),
          ],
        },
      };
      await open(page, value);
      const first = page.locator('.timeline-moment-tick[data-moment-id="relationship:rel-a"]');
      const second = page.locator('.timeline-moment-tick[data-moment-id="relationship:rel-b"]');
      await expect(first).toHaveAttribute("title", "2026-03-02T09:30 · Ana notified Ben");
      await expect(second).toHaveAttribute("title", "2026-03-02T09:30 · Ana contacted Ben");
      await expect(page.locator('.timeline-moment-tick[data-moment-id="relationship:rel-unknown"]')).toHaveCount(0);
      expect(await first.evaluate(el => (el as HTMLElement).style.getPropertyValue("--moment-offset"))).toBe(
        await second.evaluate(el => (el as HTMLElement).style.getPropertyValue("--moment-offset")),
      );
    });

    test(`zoomed out, rated events stay available without an inaccessible hidden count (${scheme})`, async ({ page }, info) => {
      const many = Array.from({ length: 40 }, (_, i) =>
        occurrence(`e${i}`, `Event ${i}`, day(new Date(Date.UTC(2020, 0, 1 + i * 2)).toISOString().slice(0, 10)), {
          significance: i % 8 === 0 ? 5 : 1,
        }),
      );
      await open(page, envelope(many));
      // Zoom out to the whole range: 40 events over 80 days cannot all be cards on a phone.
      await page.evaluate(([start, end]) => {
        const root = document.querySelector("#timeline-view") as HTMLElement & {
          ensureTimelineController(): { viewport: unknown; render(): void; commitInteraction(): void };
        };
        const controller = root.ensureTimelineController();
        controller.viewport = { start, end };
        controller.render();
        controller.commitInteraction();
      }, [Date.UTC(2019, 11, 25), Date.UTC(2020, 2, 30)] as const);
      await expect(page.locator(".timeline-surface[data-hidden-events]")).toHaveCount(0);
      await page.screenshot({ path: info.outputPath(`thinned-${scheme}.png`) });
    });
  });
}
