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
      {
        id: "m2",
        name: "Second moment",
        description: "The report records a separate follow-up.",
        time: day("2026-03-02"),
      },
      { id: "phone-call", name: "Telephone call", time: day("2026-03-03"), icon: "phone" },
      { id: "m3", name: "Last moment", time: day("2026-03-04"), icon: "telephone-unknown" },
    ],
  },
);

test("moment ticks open their own context by pointer or keyboard", async ({ page, isMobile }) => {
  await open(page, envelope([compound, occurrence("after", "After", day("2026-03-06"))]));
  const moment = page.getByRole("button", { name: /Second moment.*2026-03-02/ });
  if (isMobile) await moment.tap();
  else await moment.click();
  const context = page.getByRole("dialog", { name: "Moments in Compound event" });
  await expect(context).toBeVisible();
  await expect(context.getByText("The report records a separate follow-up.")).toBeVisible();
  await expect(context.getByText("First moment", { exact: true })).toBeVisible();
  await context.getByRole("button", { name: "Close" }).click();
  await expect(context).toBeHidden();
  await moment.focus();
  await moment.press("Enter");
  await expect(context).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(context).toBeHidden();
  await expect(moment).toBeFocused();
  await page.locator('.timeline-event-terminal[data-id="compound"]').click();
  await page.getByRole("button", { name: "Moments", exact: true }).click();
  await expect(context.getByText("Last moment", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(context).toBeHidden();
  await expect(page.getByRole("button", { name: "Moments", exact: true })).toBeFocused();
});

test("coincident moments open a list without hiding individual context", async ({ page }) => {
  const packed = {
    ...compound,
    attributes: {
      ...compound.attributes,
      moments: [
        { id: "one", name: "First record", time: day("2026-03-02") },
        { id: "two", name: "Second record", time: day("2026-03-02"), description: "Separate source." },
      ],
    },
  };
  await open(page, envelope([packed]));
  await page.getByRole("button", { name: "Open 2 moments" }).click();
  const context = page.getByRole("dialog", { name: "Moments in Compound event" });
  await expect(context.getByText("First record", { exact: true })).toBeVisible();
  await context.getByText("Second record", { exact: true }).click();
  await expect(context.getByText("Separate source.")).toBeVisible();
});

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
      await expect(marks.first()).toHaveAttribute("data-moment-kind", "precision-window");
      await expect(marks.first()).toHaveAttribute(
        "aria-label",
        /Time precision window, not duration/,
      );
      await expect(page.locator(".timeline-range-segment").first()).toHaveAttribute(
        "aria-label",
        /First moment/,
      );
      const authored = page.locator('.timeline-moment-tick[data-moment-id="m1"]');
      await expect(authored).toHaveAttribute("data-moment-icon", "flight");
      await expect(authored.locator("svg.semantic-icon[aria-hidden=true]")).toBeVisible();
      const call = page.locator('.timeline-moment-tick[data-moment-id="phone-call"]');
      await expect(call).toHaveAttribute("data-moment-icon", "call");
      await expect(call.locator("svg.semantic-icon[aria-hidden=true]")).toBeVisible();
      await expect(authored).toHaveCSS("outline-style", "dashed");
      await expect(page.locator('.timeline-moment-tick[data-moment-id="m2"] svg')).toHaveCount(0);
      await expect(page.locator('.timeline-moment-tick[data-moment-id="m3"] svg')).toHaveCount(0);
      await page.screenshot({ path: info.outputPath(`moments-${scheme}.png`) });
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
