import { expect, type Page, test } from "@playwright/test";

import { WORLD_CAMERA_MIN_ZOOM } from "../../src/layout/world-spatial-mode.ts";
import { PLAYBACK_DWELL_FRACTION } from "../../src/projection/timeline-playback.ts";

type FlightCameraProbe = typeof globalThis & { testFlightZooms: number[] };

test.use({ colorScheme: "dark" });

async function startJourney(page: Page) {
  const instant = (value: string) => ({
    type: "instant",
    start: { value, precision: "minute" },
    end: null,
  });
  const start = "2026-01-01T08:00+01:00";
  const middle = "2026-01-01T10:10+01:00";
  const replacement = "2026-01-01T09:10-06:00";
  const finish = "2026-01-01T10:10-06:00";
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
        {
          id: "replacement",
          title: "Replacement departure",
          time: instant(replacement),
          attributes: {},
        },
        { id: "end", title: "Arrival", time: instant(finish), attributes: {} },
        {
          id: "notice",
          title: "Report from the airport",
          placeId: "office",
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
              [12.5, 54],
              [10, 52],
            ],
          },
          sourceIds: [],
          attributes: { route: { status: "schematic" } },
        },
        {
          id: "flight",
          name: "Replacement flight",
          geometry: {
            type: "LineString",
            coordinates: [
              [10, 52],
              [-12, 55],
            ],
          },
          sourceIds: [],
          attributes: { route: { status: "schematic" } },
        },
        ...[
          { id: "origin", name: "Origin", coordinates: [15, 50] },
          { id: "airport", name: "Wait airport", coordinates: [10, 52] },
          { id: "office", name: "Sending office", coordinates: [5, 65] },
          { id: "destination", name: "Destination airport", coordinates: [-12, 55] },
        ].map(({ id, name, coordinates }) => ({
          id,
          name,
          geometry: { type: "Point", coordinates },
          sourceIds: [],
          attributes: {},
        })),
      ],
      stories: [
        {
          id: "journey",
          title: "Journey fixture",
          occurrenceIds: ["end", "start", "notice", "replacement"],
          placeIds: ["route", "flight", "origin", "airport", "destination"],
          attributes: {
            playbackLegs: [
              {
                routeId: "route",
                fromPlaceId: "origin",
                toPlaceId: "airport",
                travelMode: "road",
                start: { occurrenceId: "start", momentId: "scheduled" },
                end: { occurrenceId: "start", momentId: "recorded" },
              },
              {
                routeId: "flight",
                fromPlaceId: "airport",
                toPlaceId: "destination",
                travelMode: "flight",
                start: { occurrenceId: "replacement" },
                end: { occurrenceId: "end" },
              },
            ],
            playbackIntervals: [
              {
                label: "Overnight wait at the airport",
                placeId: "airport",
                start: { occurrenceId: "start", momentId: "recorded" },
                end: { occurrenceId: "replacement" },
              },
            ],
          },
        },
      ],
    },
  };
  await page.clock.install();
  await page.addInitScript(() => localStorage.removeItem("lum:editing"));
  await page.addInitScript(() => {
    const flightZooms: number[] = [];
    (globalThis as FlightCameraProbe).testFlightZooms = flightZooms;
    document.addEventListener("worldviewportchange", (event) => {
      const { camera } = (
        event as CustomEvent<{ camera: { longitude: number; latitude: number; zoom: number } }>
      ).detail;
      const step = document.querySelector("#timeline-playback-step > strong")?.textContent;
      const wait = document.querySelector<HTMLElement>("#timeline-playback-interval");
      const dataset = document.documentElement.dataset;
      dataset.testWorldCenter = [camera.longitude, camera.latitude].join(",");
      dataset.testWorldZoom = String(camera.zoom);
      if (wait && !wait.hidden) {
        dataset.testWaitZoom ??= String(camera.zoom);
        if (dataset.testWorldCenter !== "10,52" || dataset.testWorldZoom !== dataset.testWaitZoom) {
          dataset.testMovedDuringWait = "true";
        }
      }
      if (
        step === "Scheduled departure" &&
        camera.longitude < 15 &&
        camera.longitude > 10 &&
        camera.latitude > 52.15
      ) {
        dataset.testFollowedBend = "true";
        dataset.testRoadZoom = String(
          Math.min(Number(dataset.testRoadZoom ?? Infinity), camera.zoom),
        );
      }
      if (step === "Scheduled departure" && dataset.testWorldCenter === "15,50") {
        dataset.testOriginZoom ??= String(camera.zoom);
        if (String(camera.zoom) !== dataset.testOriginZoom) dataset.testEasedInAtOrigin = "true";
      }
      if (step === "Replacement departure" && camera.longitude < 10 && camera.longitude > -12) {
        flightZooms.push(camera.zoom);
      }
    });
  });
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
  await expect(page.locator("#timeline-title")).toBeHidden();
  const heading = page.locator(".timeline-project-heading");
  const routeDisclosure = heading.locator("#journey-routes summary");
  await expect(routeDisclosure).toHaveAccessibleName("Journey route");
  await routeDisclosure.press("Enter");
  await expect(page.getByText("Route reference · Airport endpoints")).toBeVisible();
  await page.getByRole("button", { name: "Fit route" }).click();
  await expect(page.locator("#journey-routes")).not.toHaveAttribute("open", "");
  const interval = page.locator("#timeline-auto-seconds");
  await interval.fill("2");
  await interval.press("Tab");
  // Allow the browser to process the pause request even under a busy runner.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5000));
  await page.locator("#timeline-auto-toggle").click();
  const progress = page.locator("#timeline-playback-progress");
  await expect(progress).toContainText("1 / 5");
  return {
    interval,
    progress,
    wait: page.locator("#timeline-playback-interval"),
    pageState: page.locator("html"),
  };
}

test("journey playback selects timed moments, skips a gap and exposes the route", async ({
  page,
  isMobile,
}, testInfo) => {
  // This test renders every moving frame of both zoom ramps under a fake clock. It takes
  // about 14 s on an idle machine, so a CI runner twice as slow, or any loaded machine,
  // ran into the fixed 30 s limit (the progress panel was still at "4 / 5"). Triple the
  // time budget; every assertion stays as it was.
  test.slow();
  const { progress, wait, pageState } = await startJourney(page);
  await expect(page.locator("#story-focus-position")).toBeHidden();
  await expect(page.locator("#timeline-playback-meter")).toHaveCount(0);
  await expect(progress).toContainText("Scheduled departure");
  await expect(progress).toContainText("UTC · Jan 1, 2026, 07:00");
  await expect(progress).toContainText("Source · Jan 1, 2026, 08:00 UTC+01:00");
  await expect(progress).not.toContainText("between timestamps");
  const playhead = page.locator("#timeline-playback-clock");
  await page.clock.runFor(80);
  await page.clock.fastForward(1020);
  await expect(playhead).toHaveAttribute("data-interpolating", "true");
  await expect(progress).toContainText("Scheduled departure");
  await expect(progress).toContainText("Source · Jan 1, 2026, 08:00 UTC+01:00");
  await page.clock.fastForward(950);
  await expect(progress).toContainText("Aircraft departure");
  await expect(pageState).toHaveAttribute("data-test-world-center", "10,52");
  if (testInfo.project.use.reducedMotion === "reduce") {
    await expect(pageState).not.toHaveAttribute("data-test-followed-bend", "true");
    await expect(pageState).not.toHaveAttribute("data-test-eased-in-at-origin", "true");
  } else {
    await expect(pageState).toHaveAttribute("data-test-followed-bend", "true");
    await expect(pageState).toHaveAttribute("data-test-eased-in-at-origin", "true");
  }
  await expect(wait).toContainText("Overnight wait at the airport · 6h");
  await expect(progress).not.toContainText("Map · Wait airport");
  const airportZoom = Number(await pageState.getAttribute("data-test-world-zoom"));
  expect(airportZoom).toBeLessThan(5);
  await page.clock.fastForward(2000);
  await expect(progress).toContainText("Report from the airport");
  await expect(pageState).toHaveAttribute("data-test-world-center", "10,52");
  await expect(pageState).toHaveAttribute("data-test-world-zoom", String(airportZoom));
  await expect(pageState).not.toHaveAttribute("data-test-moved-during-wait", "true");
  await expect(wait).toContainText("Overnight wait at the airport · 6h");
  await expect(progress).toContainText("UTC · Jan 1, 2026, 09:50");
  await expect(progress).toContainText("Source · Jan 1, 2026, 04:50 UTC-05:00");
  await expect(progress).not.toContainText("between timestamps");
  if (isMobile) {
    const chrome = await progress.evaluate((panel) => {
      const box = panel.getBoundingClientRect();
      const heading = document.querySelector(".timeline-project-heading")?.getBoundingClientRect();
      const controls = [
        ...document.querySelectorAll(".story-focus-controls > button, #journey-routes > summary"),
      ];
      return {
        fits: box.right <= window.innerWidth && panel.scrollWidth <= panel.clientWidth,
        gap: box.top - (heading?.bottom ?? 0),
        titleHeight: heading?.height,
        targets: controls.map((element) => element.getBoundingClientRect().width),
      };
    });
    expect(chrome.fits).toBe(true);
    expect(chrome.gap).toBeGreaterThanOrEqual(0);
    expect(chrome.gap).toBeLessThanOrEqual(8);
    expect(chrome.titleHeight).toBeLessThanOrEqual(48);
    expect(chrome.targets).toHaveLength(4);
    expect(Math.min(...chrome.targets)).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: testInfo.outputPath("overnight-playback.png") });
  }
  await page.clock.fastForward(2000);
  await expect(progress).toContainText("Replacement departure");
  await expect(pageState).toHaveAttribute("data-test-world-center", "10,52");
  const departureZoom = Number(await pageState.getAttribute("data-test-world-zoom"));
  // Skip only the stationary dwell. Render every moving frame for both zoom ramps.
  const dwell = 2000 * PLAYBACK_DWELL_FRACTION;
  await page.clock.fastForward(dwell);
  await expect(pageState).toHaveAttribute("data-test-world-center", "10,52");
  await page.clock.runFor(2000 - dwell);
  await expect(progress).toContainText("5 / 5");
  await expect(progress).toContainText("Arrival");
  await expect(pageState).toHaveAttribute("data-test-world-center", "-12,55");
  const arrivalZoom = Number(await pageState.getAttribute("data-test-world-zoom"));
  expect(arrivalZoom).toBeLessThan(5);
  await expect(pageState).not.toHaveAttribute("data-test-moved-during-wait", "true");
  const flightZooms = await page.evaluate(() => (globalThis as FlightCameraProbe).testFlightZooms);
  if (testInfo.project.use.reducedMotion === "reduce") {
    expect(flightZooms).toEqual([]);
  } else {
    expect(flightZooms.length).toBeGreaterThan(0);
    const roadZoom = Number(await pageState.getAttribute("data-test-road-zoom"));
    const cruiseZoom = Math.min(...flightZooms);
    expect(roadZoom).toBeLessThan(airportZoom);
    // A short landscape map can legitimately reach the camera's zoom floor.
    expect(cruiseZoom).toBeGreaterThanOrEqual(WORLD_CAMERA_MIN_ZOOM);
    expect(cruiseZoom).toBeLessThan(roadZoom);
    expect(cruiseZoom).toBeLessThan(2);
    expect(departureZoom).toBeGreaterThan(cruiseZoom);
    expect(arrivalZoom).toBeGreaterThan(cruiseZoom);

    const outboundZooms = flightZooms.slice(0, flightZooms.indexOf(cruiseZoom));
    const inboundZooms = flightZooms.slice(flightZooms.lastIndexOf(cruiseZoom) + 1);
    expect(new Set(outboundZooms.filter((zoom) => zoom < departureZoom)).size).toBeGreaterThan(2);
    expect(new Set(inboundZooms.filter((zoom) => zoom < arrivalZoom)).size).toBeGreaterThan(2);

    let previousZoom = departureZoom;
    let maxFrameDelta = 0;
    for (const zoom of [...flightZooms, arrivalZoom]) {
      maxFrameDelta = Math.max(maxFrameDelta, Math.abs(zoom - previousZoom));
      previousZoom = zoom;
    }
    const rampSpan = Math.min(departureZoom, arrivalZoom) - cruiseZoom;
    expect(maxFrameDelta, "zoom changes gradually across animation frames").toBeLessThan(
      rampSpan / 4,
    );
  }
  await page.clock.fastForward(2000);
  await expect(progress).toContainText("Complete");
});

test("completed journey restarts at the occurrence chosen by the reader", async ({ page }) => {
  const { interval, progress, wait, pageState } = await startJourney(page);
  // Advance one timer per stop. This interaction does not depend on rendering
  // the flight's animation frames or draining their queued work before clicking.
  for (let step = 2; step <= 5; step++) {
    await page.clock.fastForward(2000);
    await expect(progress).toContainText(`${step} / 5`);
  }
  await page.clock.fastForward(2000);
  await expect(progress).toContainText("Complete");
  await page.getByRole("button", { name: "Next story occurrence" }).click();
  await page.getByRole("button", { name: "Next story occurrence" }).click();
  await interval.fill("4");
  await interval.press("Tab");
  await page.getByRole("button", { name: "Play slideshow" }).click();
  await expect(progress).toContainText("Report from the airport", { timeout: 1_500 });
  await expect(wait).toContainText("Overnight wait at the airport");
  await expect(pageState).toHaveAttribute("data-test-world-center", "10,52");
});

test("a guided chapter links moment ticks and map edges through journey playback", async ({
  page,
}, info) => {
  const instant = (value: string) => ({
    type: "instant",
    start: { value, precision: "minute" },
    end: null,
  });
  const start = "2026-01-01T10:00+01:00";
  const middle = "2026-01-01T13:00+01:00";
  const finish = "2026-01-02T01:00+01:00";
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
      relationships: [
        {
          id: "departure-edge",
          placeId: "departure-place",
          time: { ...instant(start), type: "interval", end: instant(middle).start },
        },
        { id: "arrival-edge", placeId: "arrival-place", time: instant(finish) },
      ].map((edge) => ({
        ...edge,
        subjectId: "traveller",
        predicate: "met",
        objectId: "colleague",
        itemIds: [],
        sourceIds: [],
        confidence: null,
        attributes: {},
      })),
      sources: [],
      categories: [],
      entities: [
        { id: "traveller", name: "Anika" },
        { id: "colleague", name: "Sam" },
      ].map((entity) => ({
        ...entity,
        type: "person",
        alternateNames: [],
        sourceIds: [],
        attributes: {},
      })),
      occurrences: [
        {
          id: "start",
          title: "Departure episode",
          placeId: "departure-place",
          time: { ...instant(start), type: "interval", end: instant(middle).start },
          attributes: {
            moments: [
              { id: "scheduled", name: "Scheduled departure", time: instant(start) },
              { id: "recorded", name: "Aircraft departure", time: instant(middle) },
            ],
          },
        },
        {
          id: "end",
          title: "Arrival",
          time: instant(finish),
          placeId: "arrival-place",
          attributes: {},
        },
      ].map((item) => ({
        ...item,
        participantContexts: [{ entityId: "traveller" }],
        relationshipIds: [item.id === "start" ? "departure-edge" : "arrival-edge"],
        sourceIds: [],
        confidence: null,
      })),
      places: [
        ...[
          { id: "departure-place", name: "Departure airport", coordinates: [15, 41] },
          { id: "arrival-place", name: "Arrival airport", coordinates: [70, 60] },
        ].map(({ id, name, coordinates }) => ({
          id,
          name,
          geometry: { type: "Point", coordinates },
          sourceIds: [],
          attributes: {},
        })),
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
          occurrenceIds: ["end", "start"],
          placeIds: ["route"],
          attributes: { guide: { order: 1, leadIds: ["start", "end"] } },
        },
      ],
    },
  };
  if (info.project.use.hasTouch) await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => localStorage.removeItem("lum:editing"));
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(() => "TimelineAgentAPI" in globalThis);
  await page.locator("#import-json").setInputFiles({
    name: "journey.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const guide = page.locator("#guide-panel");
  await guide.getByRole("button", { name: /Journey fixture/ }).click();
  const lead = page
    .locator(".timeline-guide-lead-tick")
    .and(page.getByRole("button", { name: "Departure episode", exact: true }));
  await expect(lead).toHaveAttribute("aria-current", "step");
  await expect(lead.locator(".timeline-moment-label")).toBeHidden();

  const moment = page.locator('.timeline-moment-tick[data-moment-id="recorded"]');
  await expect(moment).toBeVisible();
  const edge = page.getByRole("navigation", { name: "World objects" }).getByRole("button", {
    name: "met: Anika → Sam",
  });
  await edge.focus();
  await expect(moment).toHaveClass(/is-emphasized/);
  await expect(lead).toHaveClass(/is-emphasized/);
  await edge.blur();
  await expect(moment).not.toHaveClass(/is-emphasized/);
  if (info.project.use.hasTouch) {
    await moment.tap();
  } else {
    await moment.hover();
    await expect(moment).toHaveAccessibleName(/Aircraft departure/);
    await moment.press("Enter");
  }
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(edge).toHaveAttribute("aria-pressed", "true");
  await expect(moment).toBeFocused();
  const interval = page.locator("#timeline-auto-seconds");
  await interval.fill("2");
  await interval.press("Tab");
  // Capture the timeline after the camera event's frame has updated both views.
  type Sample = {
    longitude: number;
    zoom: number;
    center: number;
    span: number;
    cameraAt: number;
    viewportReadAt: number;
  };
  type Toggle = { at: number; pressed: string | null };
  type PlaybackTrace = { samples: Sample[]; toggles: Toggle[] };
  await page.evaluate(() => {
    const trace: PlaybackTrace = { samples: [], toggles: [] };
    const root = document.querySelector<
      HTMLElement & {
        playbackTrace?: PlaybackTrace;
        ensureTimelineController(): { getViewport(): { start: number; end: number } };
      }
    >("#timeline-view");
    if (!root) throw new Error("Missing timeline");
    root.playbackTrace = trace;
    const toggle = document.querySelector("#timeline-auto-toggle");
    if (toggle) {
      new MutationObserver(() => {
        trace.toggles.push({ at: performance.now(), pressed: toggle.getAttribute("aria-pressed") });
      }).observe(toggle, { attributeFilter: ["aria-pressed"] });
    }
    document.addEventListener("worldviewportchange", (event) => {
      const { longitude, zoom } = (event as CustomEvent).detail.camera;
      const cameraAt = performance.now();
      queueMicrotask(() => {
        const { start, end } = root.ensureTimelineController().getViewport();
        trace.samples.push({
          longitude,
          zoom,
          center: (start + end) / 2,
          span: end - start,
          cameraAt,
          viewportReadAt: performance.now(),
        });
      });
    });
  });
  await page.clock.install();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5000));
  await page.locator("#timeline-auto-toggle").click();
  const progress = page.locator("#timeline-playback-progress");
  await expect(progress).toContainText("1 / 3");
  await expect(progress).toContainText("Scheduled departure");
  const currentMoment = page.locator('.timeline-moment-tick[aria-current="time"]');
  await expect(currentMoment).toHaveAttribute("data-moment-id", "scheduled");
  await expect(currentMoment).toHaveCSS("outline-style", "solid");
  await page.clock.fastForward(2050);
  await expect(progress).toContainText("Aircraft departure");
  await expect(currentMoment).toHaveAttribute("data-moment-id", "recorded");
  const overlayFits = await progress.evaluate((element) => {
    const stage = element.closest("#presentation-stage")?.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return (
      stage !== undefined &&
      box.left >= stage.left &&
      box.right <= stage.right &&
      element.scrollWidth <= element.clientWidth
    );
  });
  expect(overlayFits, "playback controls and timestamps stay inside the stage").toBe(true);
  if (info.project.use.hasTouch) {
    const toggle = page.locator("#timeline-auto-toggle");
    await toggle.click();
    await expect(progress).toContainText("Paused");
    await page.screenshot({ path: info.outputPath("playback-dark-phone.png") });
    await toggle.click();
    await expect(page.locator("#timeline-auto-toggle")).toHaveAttribute("aria-pressed", "true");
  }
  // Sample the travel segment at fixed virtual times, independent of host RAF cadence.
  for (let frame = 0; frame < 8; frame++) {
    await page.clock.fastForward(250);
  }
  await expect(progress).toContainText("3 / 3");
  await expect(progress).toContainText("Arrival");
  await page.clock.fastForward(2000);
  await expect(progress).toContainText("Complete");
  {
    const activeLead = page.locator(".timeline-guide-lead-tick.is-current");
    await expect(activeLead).toHaveAttribute("aria-label", "Arrival");
    // Starting from a later guide waypoint keeps the reader at that waypoint.
    await page.locator("#timeline-auto-toggle").click();
    expect(await progress.textContent()).toContain("Arrival");
    await expect(activeLead).toHaveAttribute("aria-label", "Arrival");
  }
  const { samples, toggles } = await page.locator("#timeline-view").evaluate(
    (root) =>
      (root as HTMLElement & { playbackTrace?: PlaybackTrace }).playbackTrace ?? {
        samples: [],
        toggles: [],
      },
  );
  const inFlight = samples.filter(
    ({ longitude, center }) =>
      longitude > 22 &&
      longitude < 63 &&
      center > Date.parse(middle) + 60 * 60_000 &&
      center < Date.parse(finish) - 60 * 60_000,
  );
  expect(
    samples.some(({ longitude }) => Math.abs(longitude - 70) < 0.15),
    JSON.stringify(samples.slice(-5)),
  ).toBe(true);
  if (info.project.use.reducedMotion === "reduce") {
    expect(inFlight).toHaveLength(0);
  } else {
    const diagnostics =
      inFlight.length > 2
        ? undefined
        : JSON.stringify({
            rawCount: samples.length,
            qualifyingCount: inFlight.length,
            toggles: toggles.slice(-8),
            // Include excluded readings; a qualifying-only trace hides phase skew.
            rawSamples:
              samples.length <= 24 ? samples : [...samples.slice(0, 6), ...samples.slice(-18)],
          });
    expect(inFlight.length, diagnostics).toBeGreaterThan(2);
    expect(new Set(inFlight.map(({ span }) => Math.round(span))).size).toBeGreaterThan(2);
    const first = samples.find(({ longitude }) => Math.abs(longitude - 15) < 0.15);
    const last = samples.findLast(({ longitude }) => Math.abs(longitude - 70) < 0.15);
    if (first && last && Math.abs(first.zoom - last.zoom) > 0.05) {
      expect(
        inFlight.some(
          ({ zoom }) =>
            zoom > Math.min(first.zoom, last.zoom) && zoom < Math.max(first.zoom, last.zoom),
        ),
      ).toBe(true);
    }
  }
});

test("recorded journey reveals a segmented trail from the existing playhead", async ({
  page,
}, testInfo) => {
  const utc = (minute: string) => `2026-01-01T10:${minute}Z`;
  const instant = (minute: string) => ({
    type: "instant",
    start: { value: utc(minute), precision: "minute" },
    end: null,
  });
  const point = (id: string, coordinates: number[]) => ({
    id,
    name: id,
    geometry: { type: "Point", coordinates },
    sourceIds: [],
    attributes: {},
  });
  const project = {
    $schema: "https://xtreemze.github.io/timeline/schemas/lum-project-v1.schema.json",
    format: "lum-project",
    interchangeVersion: 1,
    schemaVersion: 3,
    projectKey: "recorded-journey-fixture",
    revision: 1,
    savedAt: "2026-01-01T00:00:00.000Z",
    project: {
      schemaVersion: 3,
      entities: [
        {
          id: "rider",
          name: "Rider",
          type: "person",
          alternateNames: [],
          sourceIds: [],
          attributes: {},
        },
      ],
      relationships: [],
      sources: [],
      categories: [],
      occurrences: [
        { id: "departure", title: "Departure", time: instant("00") },
        { id: "arrival", title: "Arrival", time: instant("50") },
      ].map((item) => ({
        ...item,
        attributes: {},
        participantContexts: [{ entityId: "rider" }],
        relationshipIds: [],
        sourceIds: [],
        confidence: null,
      })),
      places: [
        point("origin", [2, 45]),
        point("destination", [12, 45]),
        {
          id: "track",
          name: "Recorded ride",
          sourceIds: [],
          geometry: {
            type: "MultiLineString",
            coordinates: [
              [
                [2, 45],
                [5, 48],
              ],
              [
                [10, 48],
                [12, 45],
              ],
            ],
          },
          attributes: {
            route: {
              status: "observed",
              waypointTimes: [
                [utc("00"), utc("04")],
                [utc("40"), utc("50")],
              ],
            },
          },
        },
      ],
      stories: [
        {
          id: "ride",
          title: "Recorded-ride fixture",
          occurrenceIds: ["departure", "arrival"],
          placeIds: ["origin", "destination", "track"],
          attributes: {
            playbackLegs: [
              {
                routeId: "track",
                fromPlaceId: "origin",
                toPlaceId: "destination",
                travelMode: "road",
                start: { occurrenceId: "departure" },
                end: { occurrenceId: "arrival" },
              },
            ],
          },
        },
      ],
    },
  };
  await page.clock.install();
  await page.addInitScript(() => localStorage.removeItem("lum:editing"));
  await page.addInitScript(() => {
    document.addEventListener("worldviewportchange", (event) => {
      const { camera } = (event as CustomEvent<{ camera: { longitude: number; latitude: number } }>)
        .detail;
      document.documentElement.dataset.journeyCenter = [camera.longitude, camera.latitude].join(
        ",",
      );
    });
  });
  await page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(() => "TimelineAgentAPI" in globalThis);
  await page.locator("#import-json").setInputFiles({
    name: "recorded-journey.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await page.getByRole("button", { name: "Got it", exact: true }).click();
  await page.locator("#story-strip").getByRole("button", { name: "Recorded-ride fixture" }).click();
  const interval = page.locator("#timeline-auto-seconds");
  await interval.fill("2");
  await interval.press("Tab");
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5000));
  await page.locator("#timeline-auto-toggle").click();
  await expect(page.locator("#timeline-playback-step")).toContainText("Departure");
  await page.clock.runFor(80);
  await page.clock.fastForward(1100);
  const status = page.locator("#timeline-playback-map");
  if (testInfo.project.use.reducedMotion === "reduce") {
    await expect(status).toBeHidden();
    await expect(page.locator("html")).toHaveAttribute("data-journey-center", "2,45");
  } else {
    await expect(status).toHaveText("Track coverage gap");
    await expect(page.locator("html")).toHaveAttribute("data-journey-center", "5,48");
  }
  await page.clock.fastForward(1000);
  await expect(page.locator("#timeline-playback-step")).toContainText("Arrival");
  await expect(status).toHaveText("Recorded track so far");
  await expect(page.locator("html")).toHaveAttribute("data-journey-center", "12,45");
});
