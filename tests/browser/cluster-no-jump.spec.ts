import { devices, expect, test } from "@playwright/test";

// Tapping a cluster must not move the timeline or pick an event for the reader: it opens the
// members in place, most significant first, and the reader chooses. Fictional data only.
test.use({ ...devices["Pixel 7"], storageState: { cookies: [], origins: [] } });

const rated = (id: string, day: number, title: string, significance?: number) => ({
  id,
  kind: "event",
  start: `2001-04-${String(day).padStart(2, "0")}`,
  title,
  categoryId: "c",
  ...(significance ? { extensions: { eventComposition: { significance } } } : {}),
});

const project = {
  version: 4,
  title: "Cluster no-jump fixture",
  categories: [{ id: "c", name: "Fiction", color: "#7C3AED" }],
  items: [
    rated("e1", 10, "Minor first", 1),
    rated("e2", 10, "Minor second", 2),
    rated("e3", 11, "Defining event", 5),
    rated("e4", 11, "Minor third", 1),
    rated("e5", 12, "Minor fourth", 2),
    rated("e6", 12, "Minor fifth", 1),
  ],
  stories: [{ id: "s", title: "Dense", itemIds: ["e1", "e2", "e3", "e4", "e5", "e6"] }],
};

for (const colorScheme of ["light", "dark"] as const) {
  test(`tapping a cluster opens its members in place without moving the view (${colorScheme})`, async ({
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
      name: "dense.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(project)),
    });
    await expect(page.locator("#visible-count")).toHaveText(/shown/);
    const view = () =>
      page.evaluate(() => {
        const root = document.querySelector("#timeline-view") as HTMLElement & {
          ensureTimelineController(): {
            viewport: { start: number; end: number };
            focusedId: string | null;
          };
        };
        const controller = root.ensureTimelineController();
        return { ...controller.viewport, focused: controller.focusedId };
      });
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
      [Date.UTC(2001, 2, 20), Date.UTC(2001, 4, 25)] as const,
    );
    await page.waitForTimeout(600);

    const cluster = page.locator(".timeline-cluster-terminal").first();
    await expect(cluster).toBeVisible();
    await expect(cluster.locator(".timeline-event-copy strong")).toHaveText("Defining event");
    const before = await view();
    await cluster.click();
    const tray = page.locator(".timeline-cluster-members");
    await expect(tray).toBeVisible();
    const names = await tray.locator("button").allTextContents();
    expect(names[0]).toContain("Defining event");
    expect(await view()).toEqual(before);
    await page.screenshot({ path: info.outputPath(`cluster-members-${colorScheme}.png`) });

    // The selection must be committed before the reader receives its open request.
    await page.locator("#timeline-view").evaluate((root) => {
      root.addEventListener(
        "timelineoccurrenceeditrequest",
        () => {
          const card = root.querySelector("luum-event-card[data-focused]");
          root.setAttribute("data-focus-at-open", card?.getAttribute("data-id") ?? "");
        },
        { once: true },
      );
    });
    await tray.locator("button", { hasText: "Minor fourth" }).click();
    await expect(page.locator("#timeline-view")).toHaveAttribute("data-focus-at-open", "e5");
    const after = await view();
    expect(after.focused).toBe("e5");
    expect({ start: after.start, end: after.end }).toEqual({
      start: before.start,
      end: before.end,
    });
    await context.close();
  });
}

test("the member list groups events that relate to the lead before the rest", async ({
  browser,
}) => {
  const context = await browser.newContext({ ...devices["Pixel 7"], colorScheme: "light" });
  const page = await context.newPage();
  page.on("dialog", (dialog) => dialog.accept());
  const entity = (id: string, name: string) => ({
    id,
    type: "person",
    name,
    alternateNames: [],
    sourceIds: [],
    attributes: {},
  });
  const occurrence = (
    id: string,
    title: string,
    day: number,
    who: string,
    significance: number,
  ) => ({
    id,
    title,
    time: { type: "instant", start: { value: `2001-04-${day}`, precision: "day" }, end: null },
    participantContexts: [{ entityId: who }],
    relationshipIds: [],
    sourceIds: ["s1"],
    confidence: null,
    attributes: { description: title, significance },
  });
  const occurrences = [
    occurrence("o1", "Lead event", 11, "ana", 5),
    occurrence("o2", "Other one", 10, "cy", 1),
    occurrence("o3", "Shares Ana", 12, "ana", 1),
    occurrence("o4", "Other two", 13, "cy", 2),
    occurrence("o5", "Other three", 14, "cy", 1),
    occurrence("o6", "Other four", 15, "cy", 1),
  ];
  const envelope = {
    $schema: "https://xtreemze.github.io/timeline/schemas/lum-project-v1.schema.json",
    format: "lum-project",
    interchangeVersion: 1,
    schemaVersion: 3,
    projectKey: "affinity",
    revision: 1,
    savedAt: "2026-12-14T10:00:00.000Z",
    project: {
      schemaVersion: 3,
      entities: [entity("ana", "Ana"), entity("cy", "Cy")],
      relationships: [],
      occurrences,
      places: [],
      sources: [{ id: "s1", title: "Report", kind: "press", attributes: {} }],
      categories: [],
      stories: [
        {
          id: "st",
          title: "Affinity fixture",
          occurrenceIds: occurrences.map((o) => o.id),
          placeIds: [],
          attributes: {},
        },
      ],
    },
  };
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  await page.locator("#import-json").setInputFiles({
    name: "a.lum.json",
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
    .toBe("Affinity fixture");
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
    [Date.UTC(2001, 2, 20), Date.UTC(2001, 4, 25)] as const,
  );
  await page.waitForTimeout(600);
  await page.locator(".timeline-cluster-terminal").first().click();
  const tray = page.locator(".timeline-cluster-members");
  await expect(tray).toBeVisible();
  const text = (await tray.innerText())
    .replace(/RELATED TO THE LEAD/, "Related to the lead")
    .replace(/NEARBY/, "Nearby");
  expect(text.indexOf("Lead event")).toBeLessThan(text.indexOf("Related to the lead"));
  expect(text.indexOf("Related to the lead")).toBeLessThan(text.indexOf("Shares Ana"));
  expect(text.indexOf("Shares Ana")).toBeLessThan(text.indexOf("Nearby"));
  expect(text.indexOf("Nearby")).toBeLessThan(text.indexOf("Other two"));
  await context.close();
});
