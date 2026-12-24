import { expect, type Locator, test } from "@playwright/test";
import { doubleTap, tap, touchscreen, waitForQuietMainThread } from "../support/touch-gestures.ts";

async function installViewportRecorder(page) {
  await page.evaluate(() => {
    const root = document.querySelector("#timeline-view");
    if (!root) throw new Error("Timeline root is missing.");
    globalThis.__timelineViewportEvents = [];
    root.addEventListener("timelineviewportchange", (event) => {
      globalThis.__timelineViewportEvents.push({
        viewport: { ...event.detail.viewport },
        committed: Boolean(event.detail.committed),
      });
    });
  });
}

async function clearViewportEvents(page) {
  await page.evaluate(() => {
    globalThis.__timelineViewportEvents = [];
  });
}

async function viewportEvents(page) {
  return page.evaluate(() => globalThis.__timelineViewportEvents ?? []);
}

async function waitForViewportEvents(page, minimum = 1) {
  await expect
    .poll(() => page.evaluate(() => globalThis.__timelineViewportEvents?.length ?? 0))
    .toBeGreaterThanOrEqual(minimum);
}

function span(event) {
  return event.viewport.end - event.viewport.start;
}

async function occurrenceCenter(page, id: string): Promise<number> {
  return page.evaluate((occurrenceId) => {
    const root = document.querySelector("#timeline-view") as
      | (HTMLElement & {
          ensureTimelineController(): {
            items: { id: string; start: number; end?: number | null }[];
          };
        })
      | null;
    const item = root
      ?.ensureTimelineController()
      .items.find((candidate) => candidate.id === occurrenceId);
    if (!item) throw new Error(`Missing occurrence ${occurrenceId}`);
    return (
      item.start +
      (typeof item.end === "number" && Number.isFinite(item.end) ? (item.end - item.start) / 2 : 0)
    );
  }, id);
}

// A point and a short period separated by enough time to stay individually
// accessible on narrow timelines; do not rely on the bundled sample's clusters.
const gestureItems = [
  {
    id: "gesture-point",
    kind: "event",
    start: "2000-01-01",
    title: "First observation",
    categoryId: "gesture",
  },
  {
    id: "gesture-range",
    kind: "range",
    start: "2000-08-01",
    end: "2000-10-01",
    title: "Observation period",
    categoryId: "gesture",
  },
];

async function importGestureFixture(page, { editable = false, relationshipPeriod = false } = {}) {
  // The typed integration seam is already used by the touch-browser suite.
  // Wait for app initialization, not the sample count rendered during startup.
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  page.on("dialog", (dialog) => dialog.accept());
  await page.locator("#import-json").setInputFiles({
    name: "gestures.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 4,
        title: "Gesture fixture",
        categories: [{ id: "gesture", name: "Observations", color: "#2563EB" }],
        items: gestureItems,
        ...(editable
          ? {
              entities: [
                { id: "observer", name: "Observer", type: "person" },
                { id: "object", name: "Observed object", type: "organization" },
              ],
              relationships: [
                {
                  id: "gesture-observation",
                  subjectId: "observer",
                  predicate: "observes",
                  objectId: "object",
                  itemIds: ["gesture-point"],
                  time: { type: "instant", start: { value: "2000-01-01", precision: "day" } },
                },
                ...(relationshipPeriod
                  ? [
                      {
                        id: "gesture-period",
                        subjectId: "observer",
                        predicate: "observes",
                        objectId: "object",
                        itemIds: ["gesture-range"],
                        time: {
                          type: "interval",
                          start: { value: "2000-08-01", precision: "day" },
                          end: { value: "2000-10-01", precision: "day" },
                        },
                      },
                    ]
                  : []),
              ],
            }
          : {}),
      }),
    ),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  const hint = page.locator("#reading-hint-dismiss");
  if (await hint.isVisible()) await hint.click();
}

async function installOccurrenceActivationRecorder(page) {
  await page.evaluate(() => {
    globalThis.__occurrenceActivations = [];
    const root = document.querySelector("#timeline-view");
    if (!root) throw new Error("Missing timeline root.");
    root.addEventListener("timelineoccurrenceeditrequest", (event) => {
      globalThis.__occurrenceActivations.push((event as CustomEvent).detail.id);
    });
  });
}

async function fitGestureTimeline(page) {
  await page.locator(".timeline-surface").focus();
  await clearViewportEvents(page);
  await page.keyboard.press("Home");
  await waitForViewportEvents(page);
  await settleTimeline(page);
  const baseline = (await viewportEvents(page)).at(-1);
  if (!baseline) throw new Error("Timeline has no baseline viewport event.");
  return baseline;
}

async function assertReaderSelection(page, id: string, title: string) {
  await expect(page.locator("#occurrence-reader")).toBeVisible();
  await expect(page.locator("#occurrence-reader-title")).toHaveText(title);
  await expect(page.locator(`.timeline-event-terminal[data-id="${id}"]`)).toHaveAttribute(
    "data-focus-anchor",
    "",
  );
  expect(await page.evaluate(() => globalThis.__occurrenceActivations)).toEqual([id]);
}

async function settleTimeline(page) {
  await expect
    .poll(() => page.locator("#timeline-view").getAttribute("data-scene-state"))
    .not.toBe("interacting");
}

async function ensureTimelineOrientation(page, orientation: "landscape" | "portrait") {
  const root = page.locator("#timeline-view");
  if ((await root.getAttribute("data-orientation")) !== orientation) {
    await page.locator("#timeline-orientation-toggle").click();
  }
  await expect(root).toHaveAttribute("data-orientation", orientation);
  await settleTimeline(page);
}

/**
 * Real input is hit-tested with Chromium's touch adjustment, which snaps a
 * fingertip to nearby controls inside its contact area. These helpers find a
 * row with finger-sized open background when a test specifically needs the
 * background camera path. Card-originated pan arbitration is covered
 * separately below.
 */
async function openSurfaceRow<const Fractions extends readonly number[]>(
  surface: Locator,
  xFractions: Fractions,
  { clearStart = true }: { clearStart?: boolean } = {},
): Promise<{ xs: { readonly [Index in keyof Fractions]: number }; y: number }> {
  const row = await surface.evaluate(
    (element, { fractions, clear }) => {
      const FINGER_RADIUS_PX = 28;
      const rect = element.getBoundingClientRect();
      const onSurface = (x: number, y: number) => {
        const hit = document.elementFromPoint(x, y);
        return hit !== null && element.contains(hit);
      };
      const open = (x: number, y: number) => {
        if (x < rect.left || x > rect.right) return false;
        for (let dx = -FINGER_RADIUS_PX; dx <= FINGER_RADIUS_PX; dx += 7) {
          for (let dy = -FINGER_RADIUS_PX; dy <= FINGER_RADIUS_PX; dy += 7) {
            if (dx * dx + dy * dy > FINGER_RADIUS_PX ** 2) continue;
            const hit = document.elementFromPoint(x + dx, y + dy);
            if (!hit || !element.contains(hit)) return false;
            if (hit.closest("button, a, input, select, textarea")) return false;
          }
        }
        return true;
      };
      const outwards = (limit: number, step: number) =>
        Array.from({ length: Math.floor(limit / step) * 2 + 1 }, (_, index) => {
          const distance = Math.ceil(index / 2) * step;
          return index % 2 ? distance : -distance;
        });
      for (const dy of outwards(0.45, 0.03)) {
        const y = rect.top + rect.height * (0.5 + dy);
        for (const shift of outwards(0.2, 0.02)) {
          const shifted = fractions.map((fraction) => fraction + shift);
          if (shifted.some((fraction) => fraction < 0.03 || fraction > 0.97)) continue;
          const xs = shifted.map((fraction) => rect.left + rect.width * fraction);
          if (!clear) {
            if (xs.every((x) => onSurface(x, y))) return { xs, y };
            continue;
          }
          const [first] = xs;
          if (first !== undefined && open(first, y)) return { xs, y };
        }
      }
      return null;
    },
    { fractions: xFractions, clear: clearStart },
  );
  if (!row) throw new Error("Timeline surface has no open background row for the gesture.");
  return row as { xs: { readonly [Index in keyof Fractions]: number }; y: number };
}

async function performPan(surface, testInfo) {
  const {
    xs: [startX, middleX, endX],
    y,
  } = await openSurfaceRow(surface, [0.72, 0.52, 0.32]);

  if (testInfo.project.use.hasTouch) {
    const finger = await touchscreen(surface.page());
    for (const x of [startX, middleX, endX]) await finger.move([{ x, y }]);
    return () => finger.end();
  }

  const mouse = surface.page().mouse;
  await mouse.move(startX, y);
  await mouse.down();
  for (const x of [middleX, endX]) await mouse.move(x, y);
  return () => mouse.up();
}

test.describe("Timeline interaction contracts", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/lum/");
    await expect(page.locator("#timeline-view")).toBeVisible();
    await expect(page.locator(".timeline-surface")).toBeVisible();
    await installViewportRecorder(page);
  });

  test("pointer pan changes the logical viewport and settles to a committed state", async ({
    page,
  }, testInfo) => {
    const surface = page.locator(".timeline-surface");
    const finish = await performPan(surface, testInfo);

    await waitForViewportEvents(page, 2);
    const liveEvents = await viewportEvents(page);
    expect(liveEvents.some((event) => event.committed === false)).toBeTruthy();
    expect(new Set(liveEvents.map((event) => event.viewport.start)).size).toBeGreaterThan(1);

    await finish();
    await settleTimeline(page);
    await expect
      .poll(async () => (await viewportEvents(page)).some((event) => event.committed))
      .toBeTruthy();
  });

  test("wheel axes pan and zoom according to the rendered timeline orientation", async ({
    page,
  }) => {
    const surface = page.locator(".timeline-surface");

    for (const orientation of ["landscape", "portrait"] as const) {
      await ensureTimelineOrientation(page, orientation);
      await surface.focus();
      await page.keyboard.press("Home");
      await waitForViewportEvents(page);
      await settleTimeline(page);
      const baseline = (await viewportEvents(page)).at(-1);
      if (!baseline) throw new Error("Timeline has no baseline viewport event.");
      await clearViewportEvents(page);

      const box = await surface.boundingBox();
      if (!box) throw new Error("Timeline surface has no layout box.");
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

      const alongAxis: [number, number] = orientation === "landscape" ? [96, 0] : [0, 96];
      await page.mouse.wheel(alongAxis[0], alongAxis[1]);
      await waitForViewportEvents(page);
      await settleTimeline(page);
      const panned = (await viewportEvents(page)).at(-1);
      if (!panned) throw new Error("Along-axis wheel input emitted no viewport event.");
      expect(span(panned)).toBe(span(baseline));
      expect(panned.viewport.start).not.toBe(baseline.viewport.start);

      await surface.focus();
      await page.keyboard.press("Home");
      await waitForViewportEvents(page);
      await settleTimeline(page);
      const zoomBaseline = (await viewportEvents(page)).at(-1);
      if (!zoomBaseline) throw new Error("Timeline has no zoom baseline viewport event.");
      await clearViewportEvents(page);

      const perpendicular: [number, number] = orientation === "landscape" ? [0, 96] : [96, 0];
      await page.mouse.wheel(perpendicular[0], perpendicular[1]);
      await waitForViewportEvents(page);
      await settleTimeline(page);
      const zoomed = (await viewportEvents(page)).at(-1);
      if (!zoomed) throw new Error("Perpendicular wheel input emitted no viewport event.");
      expect(span(zoomed)).not.toBe(span(zoomBaseline));
    }
  });

  test("touch drag can begin on an occurrence card without activating it", async ({
    page,
  }, testInfo) => {
    test.skip(!testInfo.project.use.hasTouch, "Requires a touch-enabled browser project.");
    await importGestureFixture(page);
    await installOccurrenceActivationRecorder(page);

    const surface = page.locator(".timeline-surface");
    await surface.focus();
    await page.keyboard.press("Home");
    await waitForViewportEvents(page);
    await settleTimeline(page);
    await clearViewportEvents(page);

    const terminal = page.locator('.timeline-event-terminal[data-id="gesture-point"]');
    await expect(terminal).toBeVisible();
    const [box, surfaceBox] = await Promise.all([terminal.boundingBox(), surface.boundingBox()]);
    if (!box || !surfaceBox) throw new Error("Timeline card or surface has no layout box.");

    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const direction = start.x >= surfaceBox.x + surfaceBox.width / 2 ? -1 : 1;
    const finger = await touchscreen(page);
    await finger.move([start]);
    await finger.move([{ x: start.x + direction * 24, y: start.y }]);
    await finger.move([{ x: start.x + direction * 96, y: start.y }]);

    await expect
      .poll(async () => (await viewportEvents(page)).some((event) => event.committed === false))
      .toBeTruthy();

    await finger.end();
    await settleTimeline(page);
    await expect(page.locator("#timeline-focus-view")).toBeHidden();
    expect(await page.evaluate(() => globalThis.__occurrenceActivations)).toEqual([]);
  });

  for (const orientation of ["landscape", "portrait"] as const) {
    for (const kind of ["occurrence", "relationship"] as const) {
      test(`dragging a ${kind} period pans the ${orientation} timeline, then a tap selects it`, async ({
        page,
      }, testInfo) => {
        await importGestureFixture(page, { editable: true, relationshipPeriod: true });
        await installOccurrenceActivationRecorder(page);
        await page.evaluate(() => {
          globalThis.__relationshipActivations = [];
          document
            .querySelector("#timeline-view")
            ?.addEventListener("timelinerelationshipselect", (event) => {
              globalThis.__relationshipActivations.push((event as CustomEvent).detail.selection.id);
            });
        });
        await ensureTimelineOrientation(page, orientation);
        // The orientation attribute changes before the native View Transition
        // snapshot releases pointer hit-testing. Wait for that real lifecycle,
        // not an arbitrary sleep or a retry of the gesture.
        await page.evaluate(async () => {
          const transition = Reflect.get(document, "activeViewTransition") as ViewTransition | null;
          await transition?.finished;
        });
        const baseline = await fitGestureTimeline(page);
        const surface = page.locator(".timeline-surface");
        const selector =
          kind === "occurrence"
            ? '.timeline-range-segment[data-id="gesture-range"]'
            : '.timeline-relation-segment[data-relationship-id="gesture-period"]';
        const period = page.locator(selector);
        await expect(period).toBeVisible();
        // Playwright's trial verifies a stable, exposed hit target without
        // activating it. The actual input below is still a native drag.
        await period.click({ trial: true });
        const [box, bounds] = await Promise.all([period.boundingBox(), surface.boundingBox()]);
        if (!box || !bounds) throw new Error("Period geometry is missing.");
        const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const horizontal = orientation === "landscape";
        const midpoint = horizontal ? bounds.x + bounds.width / 2 : bounds.y + bounds.height / 2;
        const direction = (horizontal ? start.x : start.y) > midpoint ? -1 : 1;
        const distance = Math.min(64, (horizontal ? bounds.width : bounds.height) * 0.18);
        const spot = (fraction: number) => ({
          x: start.x + (horizontal ? direction * distance * fraction : 0),
          y: start.y + (horizontal ? 0 : direction * distance * fraction),
        });
        await page.evaluate((selector) => {
          globalThis.__periodDragStart = null;
          document.addEventListener(
            "pointerdown",
            (event) => {
              const hit = event.target instanceof Element ? event.target.closest(selector) : null;
              const actual =
                event.target instanceof Element ? event.target.closest("button") : null;
              const bounds = hit?.getBoundingClientRect();
              globalThis.__periodDragStart = {
                trusted: event.isTrusted,
                pointerType: event.pointerType,
                exactPeriod: Boolean(hit),
                insideRectangle: Boolean(
                  bounds &&
                    event.clientX >= bounds.left &&
                    event.clientX <= bounds.right &&
                    event.clientY >= bounds.top &&
                    event.clientY <= bounds.bottom,
                ),
                activeTransition: Boolean(Reflect.get(document, "activeViewTransition")),
                actualTarget:
                  actual?.getAttribute("aria-label") ??
                  (event.target instanceof Element ? event.target.tagName : null),
                client: [event.clientX, event.clientY],
              };
            },
            { capture: true, once: true },
          );
        }, selector);
        await clearViewportEvents(page);
        const finger = testInfo.project.use.hasTouch ? await touchscreen(page) : null;
        if (finger) await finger.move([start]);
        else {
          await page.mouse.move(start.x, start.y);
          await page.mouse.down();
        }
        await expect
          .poll(() => page.evaluate(() => globalThis.__periodDragStart))
          .toMatchObject({
            trusted: true,
            pointerType: finger ? "touch" : "mouse",
            exactPeriod: true,
            insideRectangle: true,
            activeTransition: false,
          });
        for (const fraction of [0.4, 0.7, 1]) {
          const point = spot(fraction);
          if (finger) await finger.move([point]);
          else await page.mouse.move(point.x, point.y);
          await expect
            .poll(
              async () =>
                (await viewportEvents(page)).filter(
                  (event) =>
                    !event.committed &&
                    (event.viewport.start - baseline.viewport.start) * direction < 0,
                ).length,
            )
            .toBeGreaterThan(0);
        }
        const live = (await viewportEvents(page)).filter((event) => !event.committed);
        expect(new Set(live.map((event) => event.viewport.start)).size).toBeGreaterThan(1);
        expect(live.every((event) => span(event) === span(baseline))).toBe(true);
        if (finger) await finger.end();
        else await page.mouse.up();
        await settleTimeline(page);
        await expect
          .poll(async () => (await viewportEvents(page)).filter((event) => event.committed).length)
          .toBeGreaterThan(0);
        const after = (await viewportEvents(page)).filter((event) => event.committed).at(-1);
        expect((after.viewport.start - baseline.viewport.start) * direction).toBeLessThan(0);
        expect(span(after)).toBe(span(baseline));
        expect(await page.evaluate(() => globalThis.__occurrenceActivations)).toEqual([]);
        expect(await page.evaluate(() => globalThis.__relationshipActivations)).toEqual([]);
        await expect(page.locator("#timeline-focus-view")).toBeHidden();
        await expect(page.locator("#occurrence-composer")).not.toHaveAttribute("active", "");
        await fitGestureTimeline(page);
        if (testInfo.project.use.hasTouch) await period.tap();
        else await period.click();
        if (kind === "relationship") {
          await expect(period).toHaveAttribute("aria-pressed", "true");
          expect(await page.evaluate(() => globalThis.__relationshipActivations)).toEqual([
            "gesture-period",
          ]);
        } else
          await expect
            .poll(() => page.evaluate(() => globalThis.__occurrenceActivations))
            .toEqual(["gesture-range"]);
      });
    }
  }

  test("event card activation exposes composer-owned occurrence detail", async ({ page }) => {
    await importGestureFixture(page, { editable: true });
    const terminal = page.locator('.timeline-event-terminal[data-id="gesture-point"]');
    await expect(terminal).toBeVisible();

    await terminal.focus();
    await page.keyboard.press("Enter");

    const composer = page.locator("#occurrence-composer");
    await expect(composer).toHaveAttribute("active", "");
    await expect(composer.locator(".composer-occurrence-card")).toBeVisible();
    await expect(composer.locator('input[role="combobox"]')).toBeVisible();
    await expect(page.locator(".timeline-event-detail:visible")).toHaveCount(0);
    await expect(page.locator("#timeline-focus-view:visible")).toHaveCount(0);
  });

  test("viewport events publish canonical occurrence IDs inside the logical window", async ({
    page,
  }) => {
    const occurrences = [
      { id: "earlier-event", start: "1990-01-01" },
      { id: "center-event", start: "2000-01-01" },
      { id: "later-event", start: "2010-01-01" },
    ];
    const project = {
      version: 4,
      title: "Viewport activation fixture",
      categories: [{ id: "general", name: "General", color: "#2563EB" }],
      entities: [
        { id: "owner", name: "Owner", type: "person" },
        { id: "company", name: "Company", type: "organization" },
      ],
      items: occurrences.map(({ id, start }) => ({
        id,
        start,
        kind: "event",
        title: id,
        categoryId: "general",
      })),
      relationships: occurrences.map(({ id, start }) => ({
        id: `relationship-${id}`,
        subjectId: "owner",
        predicate: "owns",
        objectId: "company",
        itemIds: [id],
        time: { type: "instant", start: { value: start, precision: "day" } },
      })),
    };
    page.on("dialog", (dialog) => dialog.accept());
    await page.locator("#import-json").setInputFiles({
      name: "activation.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(project)),
    });
    await expect(page.locator("#visible-count")).toHaveText("3 shown");
    const surface = page.locator(".timeline-surface");
    await surface.focus();
    await clearViewportEvents(page);
    await page.keyboard.press("Home");
    await waitForViewportEvents(page);

    for (let step = 0; step < 3; step += 1) {
      await clearViewportEvents(page);
      await page.keyboard.press("+");
      await waitForViewportEvents(page);
    }
    await settleTimeline(page);

    const latest = (await viewportEvents(page)).at(-1);
    if (!latest) throw new Error("Zoom emitted no viewport event.");
    const { start, end, activeOccurrenceIds } = latest.viewport;
    expect(Date.parse("1990-01-01")).toBeLessThan(start);
    expect(Date.parse("2010-01-01")).toBeGreaterThan(end);
    expect(start).toBeLessThan(Date.parse("2000-01-01"));
    expect(end).toBeGreaterThan(Date.parse("2000-01-01"));
    await expect(
      page.locator('.timeline-relation-segment[data-relationship-id="relationship-center-event"]'),
    ).toHaveAttribute("aria-hidden", "false");
    expect(activeOccurrenceIds).toEqual(["center-event"]);
  });

  test("keyboard pan emits committed viewport changes in opposite directions", async ({ page }) => {
    const surface = page.locator(".timeline-surface");
    await surface.focus();

    await page.keyboard.press("ArrowRight");
    await waitForViewportEvents(page);
    const afterRight = (await viewportEvents(page)).at(-1);
    expect(afterRight?.committed).toBeTruthy();

    await clearViewportEvents(page);
    await page.keyboard.press("ArrowLeft");
    await waitForViewportEvents(page);
    const afterLeft = (await viewportEvents(page)).at(-1);
    expect(afterLeft?.committed).toBeTruthy();
    expect(afterLeft?.viewport.start).toBeLessThan(afterRight?.viewport.start);
  });

  test("keyboard zoom changes temporal span rather than merely keeping the surface visible", async ({
    page,
  }) => {
    const surface = page.locator(".timeline-surface");
    await surface.focus();

    await page.keyboard.press("+");
    await waitForViewportEvents(page);
    const zoomedIn = (await viewportEvents(page)).at(-1);
    if (!zoomedIn) throw new Error("Zoom-in emitted no viewport event.");

    await clearViewportEvents(page);
    await page.keyboard.press("-");
    await waitForViewportEvents(page);
    const zoomedOut = (await viewportEvents(page)).at(-1);
    if (!zoomedOut) throw new Error("Zoom-out emitted no viewport event.");

    expect(span(zoomedOut)).toBeGreaterThan(span(zoomedIn));
  });

  test("Home fit expands a deliberately zoomed chronology back toward full context", async ({
    page,
  }) => {
    const surface = page.locator(".timeline-surface");
    await surface.focus();

    await page.keyboard.press("+");
    await waitForViewportEvents(page);
    await clearViewportEvents(page);
    await page.keyboard.press("+");
    await waitForViewportEvents(page);
    const zoomed = (await viewportEvents(page)).at(-1);
    if (!zoomed) throw new Error("Zoom preparation emitted no viewport event.");

    await clearViewportEvents(page);
    await page.keyboard.press("Home");
    await waitForViewportEvents(page);
    const fitted = (await viewportEvents(page)).at(-1);
    if (!fitted) throw new Error("Home fit emitted no viewport event.");

    expect(span(fitted)).toBeGreaterThan(span(zoomed));
    expect(fitted.committed).toBeTruthy();
  });

  test("touch double-tap zooms the retained chronology using pointer semantics", async ({
    page,
  }) => {
    // Isolate empty-time zoom from changing sample clusters and hit targets.
    await importGestureFixture(page);
    const surface = page.locator(".timeline-surface");
    await surface.focus();
    await page.keyboard.press("Home");
    await waitForViewportEvents(page);
    await settleTimeline(page);
    const baseline = (await viewportEvents(page)).at(-1);
    if (!baseline) throw new Error("Home fit emitted no viewport event.");
    await clearViewportEvents(page);

    await waitForQuietMainThread(page);
    const {
      xs: [x],
      y,
    } = await openSurfaceRow(surface, [0.5]);

    await doubleTap(page, { x, y });

    await expect
      .poll(async () => {
        const committed = (await viewportEvents(page)).filter((event) => event.committed);
        const latest = committed.at(-1);
        return latest ? span(latest) : Number.POSITIVE_INFINITY;
      })
      .toBeLessThan(span(baseline));
  });

  test.describe("individual occurrence gestures", () => {
    test.use({ storageState: { cookies: [], origins: [] } });
    test.beforeEach(async ({ page }) => {
      await importGestureFixture(page);
      await installOccurrenceActivationRecorder(page);
    });

    for (const item of gestureItems) {
      const selector =
        item.kind === "range"
          ? `.timeline-range-segment[data-id="${item.id}"]`
          : `.timeline-event-terminal[data-id="${item.id}"]`;

      test(`single activation opens ${item.kind} details without panning or zooming`, async ({
        page,
      }, testInfo) => {
        const baseline = await fitGestureTimeline(page);
        const target = page.locator(selector);
        await expect(target).toBeVisible();
        if (testInfo.project.use.hasTouch) {
          const box = await target.boundingBox();
          if (!box) throw new Error("Missing occurrence geometry.");
          await waitForQuietMainThread(page);
          await tap(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        } else {
          await target.click();
        }
        await assertReaderSelection(page, item.id, item.title);
        await settleTimeline(page);
        const latest = (await viewportEvents(page)).filter((event) => event.committed).at(-1);
        expect(latest.viewport.start).toBe(baseline.viewport.start);
        expect(latest.viewport.end).toBe(baseline.viewport.end);
      });

      test(`double activation centers ${item.kind} time and opens details only once`, async ({
        page,
      }, testInfo) => {
        const baseline = await fitGestureTimeline(page);
        const target = page.locator(selector);
        const centerTime = await occurrenceCenter(page, item.id);
        await expect(target).toBeVisible();
        if (testInfo.project.use.hasTouch) {
          const box = await target.boundingBox();
          if (!box) throw new Error("Missing occurrence geometry.");
          await waitForQuietMainThread(page);
          await doubleTap(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        } else {
          await target.dblclick();
        }
        await assertReaderSelection(page, item.id, item.title);
        await expect
          .poll(async () => {
            const latest = (await viewportEvents(page)).filter((event) => event.committed).at(-1);
            return latest ? span(latest) : Number.POSITIVE_INFINITY;
          })
          .toBeLessThan(span(baseline));
        const centered = (await viewportEvents(page)).filter((event) => event.committed).at(-1);
        expect(centered.viewport.start + span(centered) / 2).toBeCloseTo(centerTime, 0);
        await assertReaderSelection(page, item.id, item.title);
      });
    }
  });

  test("touch pinch changes temporal span and commits after both pointers release", async ({
    page,
  }) => {
    const surface = page.locator(".timeline-surface");
    await surface.focus();
    await page.keyboard.press("Home");
    await waitForViewportEvents(page);
    await settleTimeline(page);
    const baseline = (await viewportEvents(page)).at(-1);
    if (!baseline) throw new Error("Home fit emitted no viewport event.");
    await clearViewportEvents(page);

    const {
      xs: [left, right, expandedRight],
      y,
    } = await openSurfaceRow(surface, [0.4, 0.6, 0.82], { clearStart: false });

    const fingers = await touchscreen(page);
    await fingers.move([{ x: left, y }]);
    await fingers.move([
      { x: left, y },
      { x: right, y },
    ]);
    await fingers.move([
      { x: left, y },
      { x: expandedRight, y },
    ]);

    await waitForViewportEvents(page);
    const pinched = (await viewportEvents(page)).at(-1);
    if (!pinched) throw new Error("Pinch emitted no viewport event.");
    expect(span(pinched)).toBeLessThan(span(baseline));
    expect(pinched.committed).toBeFalsy();

    await fingers.end();

    await settleTimeline(page);
    await expect
      .poll(async () => (await viewportEvents(page)).some((event) => event.committed))
      .toBeTruthy();
  });

  test("pointer cancellation cannot leave the retained scene interacting", async ({ page }) => {
    const surface = page.locator(".timeline-surface");
    const {
      xs: [x],
      y,
    } = await openSurfaceRow(surface, [0.6]);

    const finger = await touchscreen(page);
    await finger.move([{ x, y }]);
    await finger.move([{ x: x - 60, y }]);
    await waitForViewportEvents(page);

    await finger.cancel();

    await settleTimeline(page);
    await expect
      .poll(async () => (await viewportEvents(page)).some((event) => event.committed))
      .toBeTruthy();
  });

  test("graph drag does not mutate the timeline viewport", async ({ page }, testInfo) => {
    const graphCanvas = page.locator(".temporal-graph-canvas");
    await expect(graphCanvas).toBeVisible();
    const box = await graphCanvas.boundingBox();
    if (!box) throw new Error("Graph canvas has no bounding box.");

    const startX = box.x + box.width * 0.7;
    const endX = box.x + box.width * 0.3;
    const y = box.y + box.height * 0.5;
    await clearViewportEvents(page);

    if (testInfo.project.use.hasTouch) {
      const finger = await touchscreen(page);
      await finger.move([{ x: startX, y }]);
      await finger.move([{ x: endX, y }]);
      await finger.end();
    } else {
      await page.mouse.move(startX, y);
      await page.mouse.down();
      await page.mouse.move(endX, y, { steps: 5 });
      await page.mouse.up();
    }

    expect(await viewportEvents(page)).toEqual([]);
  });
});
