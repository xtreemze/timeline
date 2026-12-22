import { expect, type Page, test } from "@playwright/test";

const day = (value: string) => ({ type: "instant", start: { value, precision: "day" }, end: null });

function occurrence(
  id: string,
  title: string,
  time: unknown,
  attributes: Record<string, unknown> = {},
) {
  const relationshipIds: string[] = [];
  return {
    id,
    title,
    time,
    participantContexts: [{ entityId: "ent-a" }],
    relationshipIds,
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

async function setViewport(page: Page, start: string, end: string) {
  await page.locator("#timeline-view").evaluate(
    (root, viewport) => {
      const view = root as HTMLElement & {
        ensureTimelineController(): {
          viewport: { start: number; end: number };
          commitInteraction(): void;
        };
      };
      const controller = view.ensureTimelineController();
      controller.viewport = viewport;
      controller.commitInteraction();
    },
    { start: Date.parse(start), end: Date.parse(end) },
  );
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

test("moment ticks stay inline and the event reader carries their notes", async ({
  page,
  isMobile,
}) => {
  await page.addInitScript(() => localStorage.removeItem("lum:editing"));
  await open(page, envelope([compound, occurrence("after", "After", day("2026-03-06"))]));
  const moment = page.locator('.timeline-moment-tick[data-moment-id="m2"]');
  if (isMobile) await moment.tap();
  else await moment.click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(moment).not.toHaveAttribute("title");
  await moment.focus();
  await moment.press("Enter");
  await expect(moment).toBeFocused();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.locator('.timeline-event-terminal[data-id="compound"]').click();
  const reader = page.getByRole("complementary", { name: "Event details" });
  await expect(reader.getByText("The report records a separate follow-up.")).toBeVisible();
  await expect(reader.getByText("Last moment", { exact: true })).toBeVisible();
});

test("coincident moments share an inline mark and remain individually named", async ({ page }) => {
  const packed = {
    ...compound,
    attributes: {
      ...compound.attributes,
      moments: [
        { id: "one", name: "First record", time: day("2026-03-02") },
        {
          id: "two",
          name: "Second record",
          time: day("2026-03-02"),
          description: "Separate source.",
        },
      ],
    },
  };
  await open(page, envelope([packed]));
  const mark = page.locator('.timeline-moment-tick[data-moment-group="2"]');
  await expect(mark).toHaveAccessibleName(/First record.*Second record/);
  await mark.click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

for (const axis of ["landscape", "portrait"]) {
  test(`phone cards disclose hidden marks with the ${axis} rail`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.addInitScript(() => localStorage.removeItem("lum:editing"));
    await open(page, envelope([compound, occurrence("after", "After", day("2026-03-19"))]));
    const view = page.locator("#timeline-view");
    if ((await view.getAttribute("data-orientation")) !== axis) {
      await page.locator("#timeline-orientation-toggle").click();
    }
    await expect(view).toHaveAttribute("data-orientation", axis);
    await setViewport(page, "2026-02-20T00:00:00Z", "2026-03-25T00:00:00Z");
    const card = page.locator('.timeline-event-terminal[data-id="compound"]');
    await expect(card).toBeVisible();
    await expect(view.locator(".timeline-moment-tick")).toHaveCount(0);
    await expect(card.getByText("4 moments", { exact: true })).toBeVisible();
    await expect(card).toHaveAccessibleDescription("4 moments");
    await card.click();
    const moments = page.getByRole("list", { name: "Moments" });
    await expect(moments.getByRole("listitem")).toHaveCount(4);
    await expect(moments.getByText("Telephone call", { exact: true })).toBeVisible();
  });
}

test("moment circles stay at the recorded start in both orientations", async ({ page }) => {
  await open(page, envelope([compound, occurrence("after", "After", day("2026-03-06"))]));
  for (const orientation of ["landscape", "portrait"]) {
    const view = page.locator("#timeline-view");
    if ((await view.getAttribute("data-orientation")) !== orientation) {
      await page.locator("#timeline-orientation-toggle").click();
    }
    await expect(view).toHaveAttribute("data-orientation", orientation);
    await setViewport(page, "2026-03-02T00:00:00Z", "2026-03-04T12:00:00Z");
    const mark = page.locator('.timeline-moment-tick[data-moment-id="phone-call"]');
    await expect(mark.locator("svg")).toBeVisible();
    await expect
      .poll(() =>
        mark.evaluate((element, direction) => {
          const band = element.getBoundingClientRect();
          const icon = element.querySelector("svg")?.getBoundingClientRect();
          if (!icon) return Infinity;
          return direction === "portrait"
            ? Math.abs(icon.y + icon.height / 2 - band.y)
            : Math.abs(icon.x + icon.width / 2 - band.x);
        }, orientation),
      )
      .toBeLessThan(1);
  }
  await setViewport(page, "2026-03-03T12:00:00Z", "2026-03-05T00:00:00Z");
  const clipped = page.locator('.timeline-moment-tick[data-moment-id="phone-call"]');
  await expect(clipped).toBeVisible();
  await expect(clipped).toHaveAttribute("data-start-clipped", "");
  await expect(clipped.locator("svg")).toBeHidden();
});

test("zoom reveals the full, left-aligned labels of nearby moments", async ({ page }) => {
  const hour = (value: string) => ({
    type: "instant",
    start: { value, precision: "hour" },
    end: null,
  });
  const event = {
    ...compound,
    attributes: {
      ...compound.attributes,
      moments: [
        { id: "check-in", name: "Check-in", time: hour("2026-03-02T10Z") },
        { id: "follow-up", name: "Follow-up", time: hour("2026-03-02T11Z") },
      ],
    },
  };
  await open(page, envelope([event]));
  await setViewport(page, "2026-02-28T00:00:00Z", "2026-03-06T00:00:00Z");
  await expect(page.locator('.timeline-moment-tick[data-moment-group="2"]')).toBeVisible();

  for (const orientation of ["landscape", "portrait"]) {
    const view = page.locator("#timeline-view");
    if ((await view.getAttribute("data-orientation")) !== orientation) {
      await page.locator("#timeline-orientation-toggle").click();
    }
    await expect(view).toHaveAttribute("data-orientation", orientation);
    await setViewport(page, "2026-03-02T09:00:00Z", "2026-03-02T12:30:00Z");
    const leftEdges: number[] = [];
    for (const [id, name] of [
      ["check-in", "Check-in"],
      ["follow-up", "Follow-up"],
    ] as const) {
      const label = page.locator(
        `.timeline-moment-tick[data-moment-id="${id}"] .timeline-moment-label`,
      );
      await expect(label).toHaveText(name);
      await expect(label).toBeVisible();
      await expect(label).toHaveCSS("text-align", "left");
      const geometry = await label.evaluate((element) => ({
        left: element.getBoundingClientRect().left,
        fits: element.clientWidth >= element.scrollWidth,
      }));
      expect(geometry.fits).toBe(true);
      leftEdges.push(geometry.left);
    }
    if (orientation === "portrait")
      expect(Math.max(...leftEdges) - Math.min(...leftEdges)).toBeLessThan(3);
  }
});

test("overlapping event ranges share space for moment labels", async ({ page }) => {
  const withMoment = (id: string, name: string, value: string) => ({
    ...compound,
    id,
    title: id,
    attributes: {
      ...compound.attributes,
      moments: [
        { id, name, time: { type: "instant", start: { value, precision: "minute" }, end: null } },
      ],
    },
  });
  await open(
    page,
    envelope([
      withMoment("handoff", "Document handoff to the investigator", "2026-03-02T10:00:00Z"),
      withMoment("review", "Follow-up review of the submitted documents", "2026-03-02T13:00:00Z"),
    ]),
  );
  for (const orientation of ["landscape", "portrait"]) {
    const view = page.locator("#timeline-view");
    if ((await view.getAttribute("data-orientation")) !== orientation) {
      await page.locator("#timeline-orientation-toggle").click();
    }
    await expect(view).toHaveAttribute("data-orientation", orientation);
    await setViewport(page, "2026-03-01T00:00:00Z", "2026-03-05T00:00:00Z");

    const marks = view.locator(".timeline-moment-tick");
    await expect(marks).toHaveCount(2);
    const labels = marks.locator(".timeline-moment-label:visible");
    await expect(labels.first()).toBeVisible();
    const rects = await labels.evaluateAll((elements) =>
      elements.map((element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        return { left, right, top, bottom };
      }),
    );
    for (const [index, a] of rects.entries()) {
      for (const b of rects.slice(index + 1)) {
        expect(
          a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
        ).toBe(true);
      }
    }
  }
});

test("compact cards hug the rail in either orientation", async ({ page }) => {
  await open(page, envelope([occurrence("probe", "Card", day("2026-03-03"))]));
  for (const orientation of ["landscape", "portrait"]) {
    const view = page.locator("#timeline-view");
    if ((await view.getAttribute("data-orientation")) !== orientation) {
      await page.locator("#timeline-orientation-toggle").click();
    }
    await expect(view).toHaveAttribute("data-orientation", orientation);
    const card = view.locator('.timeline-event-terminal[data-id="probe"]');
    await expect(card).toBeVisible();
    await expect
      .poll(() =>
        card.evaluate((element) =>
          element instanceof HTMLElement ? element.offsetHeight : Infinity,
        ),
      )
      .toBeLessThanOrEqual(46);
    await expect
      .poll(() =>
        card.evaluate((element, direction) => {
          const rail = element.closest(".timeline-surface")?.querySelector(".timeline-axis");
          if (!rail) throw new Error("Missing timeline rail");
          const railRect = rail.getBoundingClientRect();
          const cardRect = element.getBoundingClientRect();
          const gap =
            direction === "portrait"
              ? railRect.left - cardRect.right
              : railRect.top - cardRect.bottom;
          return gap >= 8 && gap <= 12;
        }, orientation),
      )
      .toBe(true);
  }
});

test("crowded span labels truncate and reveal their names as the timeline zooms in", async ({
  page,
}) => {
  const title = "Field review of submitted records";
  const first = occurrence("first-period", title, {
    type: "interval",
    start: { value: "2026-03-02T10:00:00Z", precision: "minute" },
    end: { value: "2026-03-03T10:00:00Z", precision: "minute" },
  });
  const second = occurrence("second-period", "Independent review", {
    type: "interval",
    start: { value: "2026-03-02T13:00:00Z", precision: "minute" },
    end: { value: "2026-03-03T13:00:00Z", precision: "minute" },
  });
  await open(page, envelope([first, second]));
  const view = page.locator("#timeline-view");
  if ((await view.getAttribute("data-orientation")) !== "landscape") {
    await page.locator("#timeline-orientation-toggle").click();
  }
  await setViewport(page, "2026-03-02T00:00:00Z", "2026-03-04T00:00:00Z");
  const range = view.locator('.timeline-range-segment[data-id="first-period"]');
  const label = range.locator(".timeline-span-label");
  await expect(label).toHaveText(title);
  await expect(label).toBeVisible();
  await expect(label).toHaveCSS("text-overflow", "ellipsis");
  await expect
    .poll(() => label.evaluate((element) => element.scrollWidth > element.clientWidth))
    .toBe(true);
  await expect(range).toHaveAccessibleName(new RegExp(title));
  await expect(range).not.toHaveAttribute("title");

  // Zoom until the interval between starts has enough space even on the
  // narrow portrait device rotated to the horizontal timeline.
  await setViewport(page, "2026-03-02T09:55:00Z", "2026-03-02T14:00:00Z");
  await expect
    .poll(() => label.evaluate((element) => element.scrollWidth <= element.clientWidth))
    .toBe(true);
  await expect(
    view.locator('.timeline-range-segment[data-id="second-period"] .timeline-span-label'),
  ).toBeVisible();
});

test("a span and a moment that start together can both show labels", async ({ page }) => {
  await open(page, envelope([compound]));
  for (const orientation of ["landscape", "portrait"]) {
    const view = page.locator("#timeline-view");
    if ((await view.getAttribute("data-orientation")) !== orientation) {
      await page.locator("#timeline-orientation-toggle").click();
    }
    await expect(view).toHaveAttribute("data-orientation", orientation);
    await view.evaluate(async (element) => {
      const transition = Reflect.get(
        element.ownerDocument,
        "activeViewTransition",
      ) as ViewTransition | null;
      await transition?.finished;
    });
    await setViewport(page, "2026-02-28T18:00:00Z", "2026-03-02T18:00:00Z");
    const range = view.locator('.timeline-range-segment[data-id="compound"]');
    const span = range.locator(".timeline-span-label");
    const moment = view.locator(
      '.timeline-moment-tick[data-moment-id="m1"] .timeline-moment-label',
    );
    await expect(span).toBeVisible();
    await expect(moment).toBeVisible();
    const [spanBounds, momentBounds] = await Promise.all([
      span.boundingBox(),
      moment.boundingBox(),
    ]);
    expect(spanBounds).not.toBeNull();
    expect(momentBounds).not.toBeNull();
    if (spanBounds && momentBounds) {
      if (orientation === "landscape") {
        expect(momentBounds.x + momentBounds.width).toBeLessThanOrEqual(spanBounds.x);
        const trackBounds = await range.locator("..").boundingBox();
        expect(trackBounds).not.toBeNull();
        if (trackBounds) {
          expect(spanBounds.y + spanBounds.height).toBeLessThanOrEqual(trackBounds.y + 0.5);
        }
      } else expect(momentBounds.y + momentBounds.height).toBeLessThanOrEqual(spanBounds.y);
    }
  }
});

test("a range opens the existing event reader with its recorded bounds", async ({
  page,
  isMobile,
}) => {
  await page.addInitScript(() => localStorage.removeItem("lum:editing"));
  const period = occurrence(
    "period",
    "Documentary period",
    {
      type: "interval",
      start: { value: "2026-03-01T10:15:12+01:00", precision: "second" },
      end: { value: "2026-03-05", precision: "day", certainty: "approximate" },
    },
    { description: "These dates bound the available reports." },
  );
  await open(page, envelope([period]));
  const range = page.locator('.timeline-range-segment[data-id="period"]');
  if (isMobile) await range.locator(".timeline-span-label").tap();
  else await range.press("Enter");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  const reader = page.getByRole("complementary", { name: "Event details" });
  await expect(reader.getByText(/2026-03-01T10:15:12\+01:00/)).toBeVisible();
  await expect(reader.getByText(/2026-03-05 · approximate/)).toBeVisible();
  await expect(
    reader.getByText("These dates bound the available reports.", { exact: true }),
  ).toBeVisible();
});

test("a relationship period selects the relationship directly", async ({ page }) => {
  const value = envelope([{ ...compound, relationshipIds: ["appointment"] }]);
  await open(page, {
    ...value,
    project: {
      ...value.project,
      entities: [
        ...value.project.entities,
        {
          id: "agency",
          type: "organization",
          name: "Agency",
          alternateNames: [],
          sourceIds: [],
          attributes: {},
        },
      ],
      relationships: [
        {
          id: "appointment",
          subjectId: "ent-a",
          predicate: "leads",
          objectId: "agency",
          itemIds: ["compound"],
          time: compound.time,
          sourceIds: ["s1"],
          confidence: null,
          attributes: { note: "The appointment is recorded in the dispatch." },
        },
      ],
    },
  });
  const band = page.locator('.timeline-relation-segment[data-relationship-id="appointment"]');
  await band.press("Enter");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(band).toHaveAccessibleDescription(/2026-03-01 · exact.*2026-03-04 · exact/);
  await expect(band).toHaveAttribute("aria-pressed", "true");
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
          `Event ${i} in the densely documented period under review`,
          day(new Date(Date.UTC(2020, 0, 1 + i * 2)).toISOString().slice(0, 10)),
          {
            significance: i % 8 === 0 ? 5 : 1,
          },
        ),
      );
      await open(page, envelope(many));
      // Forty full-width cards exceed the lane budget over this entire period.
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
      const memberIds = await page
        .locator(".timeline-cluster-members [data-cluster-member-id]")
        .evaluateAll((elements) =>
          elements.map((element) => element.getAttribute("data-cluster-member-id")),
        );
      await page.getByRole("button", { name: "Show individual cards on timeline" }).click();
      const stillClustered = await page.evaluate(() => {
        const root = document.querySelector("#timeline-view") as HTMLElement & {
          ensureTimelineController(): { committedLayout: { clusters: { itemIds: string[] }[] } };
        };
        return root
          .ensureTimelineController()
          .committedLayout.clusters.flatMap((cluster) => cluster.itemIds);
      });
      // The cluster remains accessible when its cards exceed the lane budget.
      expect(stillClustered.filter((id) => memberIds.includes(id))).toHaveLength(memberIds.length);
      await expect(
        page.getByRole("button", { name: "Zoom in to separate these events" }),
      ).toBeVisible();
      await expect(page.locator(".timeline-cluster-members [data-cluster-member-id]")).toHaveCount(
        memberIds.length,
      );
      await page.screenshot({ path: info.outputPath(`dense-events-${scheme}.png`) });
    });
  });
}

test("imported event galleries retain every safe frame and its exact moment", async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem("lum:editing"));
  const src =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC9sAAAAASUVORK5CYII=";
  const media = Array.from({ length: 6 }, (_, index) => ({
    src,
    alt: `Archive photo ${index + 1}`,
    caption: `Archive context ${index + 1}`,
    ...(index === 5 ? { momentId: "m2" } : {}),
  }));
  const withMedia = {
    ...compound,
    attributes: {
      ...compound.attributes,
      media: [...media.slice(0, 3), { src: "javascript:alert(1)" }, ...media.slice(3)],
    },
  };
  await open(page, envelope([withMedia]));
  await page
    .locator('.timeline-event-terminal[data-id="compound"]')
    .evaluate((button: HTMLButtonElement) => button.click());
  const reader = page.getByRole("complementary", { name: "Event details" });
  const gallery = reader.locator(".occurrence-reader-media");
  await expect(gallery.locator("img")).toHaveCount(6);
  await expect(gallery.locator("img").first()).toHaveAttribute("alt", "Archive photo 1");
  const linked = gallery.locator('figure[data-moment-id="m2"]');
  await expect(linked).toContainText("Moment: Second moment");
  await expect(linked.getByRole("img")).toHaveAttribute("alt", "Archive photo 6");
  const enlarge = linked.getByRole("button", { name: "Enlarge: Archive photo 6" });
  await enlarge.click();
  const explorer = page.getByRole("dialog", { name: "Archive photo 6" });
  await expect(explorer).toBeVisible();
  await expect(explorer.locator("img")).toHaveAttribute("src", src);
  await explorer.getByRole("button", { name: "Close viewer" }).click();
  await expect(explorer).toBeHidden();
  await expect(gallery.locator("img")).toHaveCount(6);
  await expect(linked).toContainText("Moment: Second moment");
});
test("a broad precision window and a nested point share a reachable moment mark", async ({
  page,
}) => {
  const event = occurrence(
    "review",
    "Document review",
    {
      type: "interval",
      start: { value: "2026-03-01", precision: "day" },
      end: { value: "2026-03-31", precision: "day" },
    },
    {
      significance: 5,
      moments: [
        {
          id: "broad",
          name: "Month-only record",
          time: { type: "instant", start: { value: "2026-03", precision: "month" }, end: null },
        },
        { id: "nested", name: "Dated follow-up", time: day("2026-03-15") },
      ],
    },
  );
  await page.addInitScript(() => localStorage.removeItem("lum:editing"));
  await open(page, envelope([event, occurrence("after-review", "After", day("2026-04-04"))]));
  for (const orientation of ["landscape", "portrait"]) {
    const view = page.locator("#timeline-view");
    if ((await view.getAttribute("data-orientation")) !== orientation) {
      await page.locator("#timeline-orientation-toggle").click();
    }
    await expect(view).toHaveAttribute("data-orientation", orientation);
    await setViewport(page, "2026-03-01T00:00:00Z", "2026-04-01T00:00:00Z");
    const marks = view.locator(".timeline-moment-tick");
    await expect(marks).toHaveCount(1);
    await expect(marks.first()).toHaveAttribute("data-moment-group", "2");
    await expect(marks.first()).toHaveAccessibleName(/Month-only record.*Dated follow-up/);
  }
  await page.locator('.timeline-event-terminal[data-id="review"]').click();
  const reader = page.getByRole("complementary", { name: "Event details" });
  await expect(reader.getByText("Month-only record", { exact: true })).toBeVisible();
  await expect(reader.getByText("Dated follow-up", { exact: true })).toBeVisible();
});
