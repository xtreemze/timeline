import { expect, test } from "@playwright/test";

test.use({ colorScheme: "dark" });

test("journey playback selects timed moments, skips a gap and exposes the route", async ({
  page,
  isMobile,
}, testInfo) => {
  const instant = (value: string) => ({
    type: "instant",
    start: { value, precision: "minute" },
    end: null,
  });
  const start = "2026-01-01T08:00+01:00";
  const middle = "2026-01-01T10:10+01:00";
  const finish = "2026-01-01T09:10-06:00";
  const duringWait = "2026-01-01T04:50-05:00";
  const project = {
    $schema: "https://xtreemze.github.io/timeline/schemas/lum-project-v1.schema.json",
    format: "lum-project",
    interchangeVersion: 1,
    schemaVersion: 3,
    projectKey: "journey-fixture",
    revision: 1,
    savedAt: "2026-01-01T00:00:00.000Z",
    project: {
      schemaVersion: 3,
      relationships: [],
      sources: [],
      categories: [],
      entities: [
        {
          id: "traveller",
          name: "Anika",
          type: "person",
          alternateNames: [],
          sourceIds: [],
          attributes: {},
        },
      ],
      occurrences: [
        {
          id: "start",
          title: "Departure episode",
          time: { ...instant(start), type: "interval", end: instant(middle).start },
          attributes: {
            moments: [
              { id: "scheduled", name: "Scheduled departure", time: instant(start) },
              { id: "recorded", name: "Aircraft departure", time: instant(middle) },
            ],
          },
        },
        { id: "end", title: "Arrival", time: instant(finish), attributes: {} },
        {
          id: "notice",
          title: "Report from the airport",
          time: instant(duringWait),
          attributes: {},
        },
      ].map((item) => ({
        ...item,
        participantContexts: [{ entityId: "traveller" }],
        relationshipIds: [],
        sourceIds: [],
        confidence: null,
      })),
      places: [
        {
          id: "route",
          name: "Route reference",
          geometry: {
            type: "LineString",
            coordinates: [
              [15, 50],
              [10, 52],
            ],
          },
          sourceIds: [],
          attributes: { route: { status: "schematic" } },
        },
      ],
      stories: [
        {
          id: "journey",
          title: "Journey fixture",
          occurrenceIds: ["end", "start", "notice"],
          placeIds: ["route"],
          attributes: {
            playbackIntervals: [
              {
                label: "Overnight wait at the airport",
                start: { occurrenceId: "start", momentId: "recorded" },
                end: { occurrenceId: "end" },
              },
            ],
          },
        },
      ],
    },
  };
  await page.addInitScript(() => localStorage.removeItem("lum:editing"));
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(() => "TimelineAgentAPI" in globalThis);
  await page.locator("#import-json").setInputFiles({
    name: "journey.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await page.getByRole("button", { name: "Got it", exact: true }).click();
  await page.locator("#story-strip").getByRole("button", { name: "Journey fixture" }).click();
  await page.getByText("Journey route", { exact: true }).click();
  await expect(page.getByText("Route reference · Airport endpoints")).toBeVisible();
  const interval = page.locator("#timeline-auto-seconds");
  await interval.fill("2");
  await interval.press("Tab");
  await page.locator("#timeline-auto-toggle").click();
  const progress = page.locator("#timeline-playback-progress");
  await expect(progress).toContainText("1 / 4");
  await expect(progress).toContainText("Scheduled departure");
  await expect(progress).toContainText("UTC · Jan 1, 2026, 07:00");
  await expect(progress).toContainText("Source · Jan 1, 2026, 08:00 UTC+01:00");
  await expect(progress).toContainText("2h 10m between timestamps");
  const playhead = page.locator("#timeline-playback-clock");
  await expect(playhead).toHaveAttribute("data-interpolating", "true");
  await expect(progress).toContainText("Scheduled departure");
  await expect(progress).toContainText("Source · Jan 1, 2026, 08:00 UTC+01:00");
  await expect(progress).toContainText("Aircraft departure");
  const wait = page.locator("#timeline-playback-interval");
  await expect(wait).toContainText("Overnight wait at the airport · 6h");
  await expect(progress).toContainText("Report from the airport");
  await expect(wait).toContainText("Overnight wait at the airport · 6h");
  await expect(progress).toContainText("UTC · Jan 1, 2026, 09:50");
  await expect(progress).toContainText("Source · Jan 1, 2026, 04:50 UTC-05:00");
  await expect(progress).not.toContainText("between timestamps");
  if (isMobile) {
    const overlayFits = await progress.evaluate((panel) => {
      const { right } = panel.getBoundingClientRect();
      return right <= window.innerWidth && panel.scrollWidth <= panel.clientWidth;
    });
    expect(overlayFits).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("overnight-playback.png") });
  }
  await expect(progress).toContainText("4 / 4");
  await expect(progress).toContainText("Arrival");
  await expect(progress).toContainText("Complete");
});
