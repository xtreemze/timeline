import { expect, type Page, test } from "@playwright/test";

const day = (value: string) => ({ type: "instant", start: { value, precision: "day" }, end: null });

function occurrence(
  id: string,
  title: string,
  time: unknown,
  attributes: Record<string, unknown> = {},
) {
  return {
    id,
    title,
    time,
    participantContexts: [{ entityId: "ent-a" }],
    relationshipIds: [],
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
      entities: [
        {
          id: "ent-a",
          type: "person",
          name: "Ana",
          alternateNames: [],
          sourceIds: [],
          attributes: {},
        },
      ],
      relationships: [],
      occurrences,
      places: [],
      sources: [{ id: "s1", title: "Report", kind: "press", attributes: {} }],
      categories: [],
      stories: [
        {
          id: "story-a",
          title: "Composition fixture",
          occurrenceIds: occurrences.map((o) => o.id),
          placeIds: [],
          attributes: {},
        },
      ],
    },
  };
}

async function open(page: Page, value: unknown) {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  await page.locator("#import-json").setInputFiles({
    name: "fixture.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(value)),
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
    .toBe("Composition fixture");
  await expect(page.locator(".timeline-surface")).toBeVisible();
}

const compound = occurrence(
  "compound",
  "Compound event",
  {
    type: "interval",
    start: { value: "2026-03-01", precision: "day" },
    end: { value: "2026-03-04", precision: "day" },
  },
  {
    significance: 5,
    moments: [
      { id: "m1", name: "First moment", time: day("2026-03-01"), icon: "flight" },
      { id: "m2", name: "Second moment", time: day("2026-03-02") },
      { id: "phone-call", name: "Telephone call", time: day("2026-03-03"), icon: "phone" },
      { id: "m3", name: "Last moment", time: day("2026-03-04"), icon: "telephone-unknown" },
    ],
  },
);

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} scheme`, () => {
    test.use({ colorScheme: scheme });

    test(`a compound event shows a tick per moment when it has room (${scheme})`, async ({
      page,
    }, info) => {
      await open(
        page,
        envelope([compound, occurrence("after", "After", day("2026-03-06"), { significance: 2 })]),
      );
      const marks = page.locator(".timeline-moment-tick");
      await expect(marks).toHaveCount(4);
      const authored = marks.filter({ has: page.locator("svg") });
      await expect(authored).toHaveCount(2);
      const first = marks.and(page.locator('[data-moment-id="m1"]'));
      await expect(first).toHaveAttribute("data-moment-kind", "precision-window");
      await expect(first).toHaveAttribute("data-moment-icon", "flight");
      await expect(first).toHaveAccessibleName(/Time precision window, not duration/);
      await expect(first.locator("svg.semantic-icon[aria-hidden=true]")).toBeVisible();
      const call = marks.and(page.locator('[data-moment-id="phone-call"]'));
      await expect(call).toHaveAttribute("data-moment-icon", "call");
      await expect(call.locator("svg")).toBeVisible();
      await expect(page.locator(".timeline-range-segment").first()).toHaveAttribute(
        "aria-label",
        /First moment/,
      );
      const moment = marks.and(page.getByRole("button", { name: /^Second moment.*Time precision window/ }));
      await expect(moment).toBeVisible();
      await expect(moment.locator(".timeline-moment-label")).toHaveText("Second moment");
      await expect(moment.locator(".timeline-moment-label")).toBeVisible();
      if (info.project.use.hasTouch) {
        await moment.tap();
      } else {
        await moment.hover();
        await expect(moment.locator(".timeline-moment-tooltip")).toBeVisible();
        await moment.focus();
        await moment.press("Enter");
      }
      const reader = page.locator("#occurrence-reader");
      await expect(reader).toBeVisible();
      await expect(page.locator('.timeline-event[data-id="compound"]')).toHaveClass(/is-selected/);
      await expect(page.locator('.timeline-event[data-id="after"]')).not.toHaveClass(/is-selected/);
      await expect(reader.getByRole("list", { name: "Moments" }).getByRole("listitem")).toHaveCount(
        4,
      );
      await expect(reader.locator("[data-moment-id='m2']")).toBeFocused();
      await expect(reader.locator("[data-moment-id='m2']")).toContainText("2 March 2026");
      await reader.getByRole("button", { name: /Close/ }).click();
      await expect(moment).toBeFocused();
      await page.screenshot({ path: info.outputPath(`moments-${scheme}.png`) });
    });

    test("closely spaced moments open a chooser with separate touch targets", async ({
      page,
    }, info) => {
      const first = { value: "2026-03-02T10:00Z", precision: "minute" };
      const next = { value: "2026-03-02T10:01Z", precision: "minute" };
      await open(
        page,
        envelope([
          occurrence("dense", "Dense event", compound.time, {
            moments: [
              {
                id: "m1",
                name: "First report",
                time: { type: "instant", start: first, end: null },
              },
              {
                id: "m2",
                name: "Second report",
                time: { type: "instant", start: next, end: null },
              },
            ],
          }),
          occurrence("after", "After", day("2026-03-06")),
        ]),
      );
      const tick = page.getByRole("button", { name: "2 moments · Dense event" });
      await expect(tick).toBeVisible();
      if (info.project.use.hasTouch) await tick.tap();
      else await tick.press("Enter");
      const chooser = page.getByRole("group", { name: "2 moments · Dense event" });
      const second = chooser.getByRole("button", { name: /Second report/ });
      await expect(second).toBeVisible();
      if (info.project.use.hasTouch) await second.tap();
      else await second.press("Enter");
      const reader = page.locator("#occurrence-reader");
      await expect(reader.locator('[data-moment-id="m2"]')).toBeFocused();
      await reader.getByRole("button", { name: /Close/ }).click();
      await expect(tick).toBeFocused();
    });

    test(`zoomed out, every event has a card or a reachable cluster (${scheme})`, async ({
      page,
    }, info) => {
      const many = Array.from({ length: 40 }, (_, i) =>
        occurrence(
          `e${i}`,
          `Event ${i}`,
          day(new Date(Date.UTC(2020, 0, 1 + i * 2)).toISOString().slice(0, 10)),
          {
            significance: i % 8 === 0 ? 5 : 1,
          },
        ),
      );
      await open(page, envelope(many));
      // Zoom out to the whole range: 40 events over 80 days cannot all be cards on a phone.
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
        [Date.UTC(2019, 11, 25), Date.UTC(2020, 2, 30)] as const,
      );
      await expect(page.locator(".timeline-surface[data-hidden-events]")).toHaveCount(0);
      const represented = await page.evaluate(() => {
        const root = document.querySelector("#timeline-view") as HTMLElement & {
          ensureTimelineController(): {
            committedLayout: { lanes: Record<string, number>; clusters: { itemIds: string[] }[] };
          };
        };
        const layout = root.ensureTimelineController().committedLayout;
        return [
          ...new Set([
            ...Object.keys(layout.lanes),
            ...layout.clusters.flatMap((cluster) => cluster.itemIds),
          ]),
        ];
      });
      expect(represented.filter((id) => /^e\d+$/.test(id))).toHaveLength(40);
      const cluster = page.locator(".timeline-cluster-terminal:visible").first();
      await cluster.click();
      await expect(
        page.locator(".timeline-cluster-members [data-cluster-member-id]").first(),
      ).toBeVisible();
      await page.screenshot({ path: info.outputPath(`dense-events-${scheme}.png`) });
    });
  });
}
