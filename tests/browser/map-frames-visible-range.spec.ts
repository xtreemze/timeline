import { expect, type Page, test } from "@playwright/test";

// Places far apart: what the timeline shows must all be framed on the map.
const TEGUCIGALPA = [-87.2068, 14.0723] as const;
const STOCKHOLM = [18.0686, 59.3293] as const;

function fact(id: string, start: string, subjectId: string, objectId: string, placeId: string) {
  return {
    item: { id, kind: "event", start, title: `Event ${id}`, categoryId: "general" },
    relationship: { id: `${id}-r`, subjectId, objectId, predicate: "meets", placeId, itemIds: [id] },
  };
}

const facts = [
  fact("h1", "2010-01-10", "a", "b", "teg"),
  fact("h2", "2010-02-10", "b", "c", "teg"),
  fact("h3", "2010-03-10", "a", "c", "teg"),
  fact("s1", "2024-05-10", "a", "d", "sto"),
  fact("s2", "2024-06-10", "d", "b", "sto"),
];

const project = {
  version: 4,
  title: "Map framing fixture",
  categories: [{ id: "general", name: "General", color: "#2563EB" }],
  items: facts.map((entry) => entry.item),
  stories: [{ id: "s", title: "Fixture", itemIds: facts.map((entry) => entry.item.id) }],
  entities: ["a", "b", "c", "d"].map((id) => ({ id, type: "person", name: `Person ${id.toUpperCase()}` })),
  places: [
    { id: "teg", name: "Tegucigalpa", geometry: { type: "Point", coordinates: [...TEGUCIGALPA] }, crs: "OGC:CRS84" },
    { id: "sto", name: "Stockholm", geometry: { type: "Point", coordinates: [...STOCKHOLM] }, crs: "OGC:CRS84" },
  ],
  relationships: facts.map((entry) => entry.relationship),
};

type Camera = { longitude: number; latitude: number; zoom: number };

function angularDistanceDegrees(camera: Camera, [longitude, latitude]: readonly [number, number]) {
  const toRad = Math.PI / 180;
  const cos =
    Math.sin(camera.latitude * toRad) * Math.sin(latitude * toRad) +
    Math.cos(camera.latitude * toRad) * Math.cos(latitude * toRad) * Math.cos((camera.longitude - longitude) * toRad);
  return Math.acos(Math.min(1, Math.max(-1, cos))) / toRad;
}

async function openFixture(page: Page) {
  page.on("dialog", (dialog) => dialog.accept());
  await page.addInitScript(() => {
    document.addEventListener("worldviewportchange", (event) => {
      (globalThis as { __lastWorldCamera?: unknown }).__lastWorldCamera = (event as CustomEvent).detail?.camera;
    });
  });
  await page.goto("/lum/");
  await page.waitForFunction(() => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object");
  // Opening a file replaces a project the map has already framed, as it does
  // for anyone who opens Lūm and then loads their own file.
  await page.waitForFunction(() => Boolean((globalThis as { __lastWorldCamera?: unknown }).__lastWorldCamera));
  await page.locator("#import-json").setInputFiles({
    name: "fixture.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("5 shown");
}

const camera = (page: Page) =>
  page.evaluate(() => (globalThis as { __lastWorldCamera?: Camera }).__lastWorldCamera ?? null);

test("zooming the timeline out to every event frames all their places on the map", async ({ page }) => {
  await openFixture(page);
  const status = page.locator('.temporal-graph-canvas [role="status"]');
  const zoomOut = page.getByRole("button", { name: "Zoom timeline out" });
  for (let step = 0; step < 10; step += 1) await zoomOut.click();
  await expect(status).toContainText(/World view: 2 places/);

  await expect
    .poll(
      async () => {
        const current = await camera(page);
        if (!current) return null;
        const farthest = Math.max(
          angularDistanceDegrees(current, TEGUCIGALPA),
          angularDistanceDegrees(current, STOCKHOLM),
        );
        // A frame holding places ~9,000 km apart is a continental view: the
        // globe must face both and must not be zoomed into one region.
        return farthest < 80 && current.zoom <= 3;
      },
      { message: "both places must be framed on the map", timeout: 10_000 },
    )
    .toBe(true);
});

test("a dense timeline publishes forward and reverse scrubs during wheel zoom and globe rotation", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The World interaction suite covers the corresponding held touch gestures.");
  const cohorts = ["2001-01-15", "2001-02-15", "2001-03-15"].map((date, month) =>
    Array.from({ length: 24 }, (_, index) =>
      fact(
        `month-${month}-event-${index}`,
        date,
        `contact-${index % 8}`,
        `contact-${8 + index + month * 24}`,
        `district-${index % 4}`,
      ),
    ),
  );
  const all = cohorts.flat();
  const dense = {
    version: 4,
    title: "Dense temporal globe fixture",
    categories: project.categories,
    items: all.map(({ item }) => item),
    entities: Array.from({ length: 80 }, (_, index) => ({
      id: `contact-${index}`,
      name: `Contact ${index}`,
      type: "person",
    })),
    places: Array.from({ length: 4 }, (_, index) => ({
      id: `district-${index}`,
      name: `District ${index}`,
      geometry: { type: "Point", coordinates: [17.5 + index * 0.4, 59 + (index % 2) * 0.2] },
      crs: "OGC:CRS84",
    })),
    relationships: all.map(({ relationship }) => relationship),
    stories: [],
  };
  await page.addInitScript(() => {
    localStorage.removeItem("lum:editing");
    document.addEventListener("worldviewportchange", (event) => {
      (globalThis as { __lastWorldCamera?: Camera }).__lastWorldCamera = (
        event as CustomEvent
      ).detail.camera;
    });
  });
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(() => "TimelineAgentAPI" in globalThis);
  await page.waitForFunction(() => Boolean((globalThis as { __lastWorldCamera?: Camera }).__lastWorldCamera));
  await page.locator("#import-json").setInputFiles({
    name: "dense-temporal.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(dense)),
  });
  const outline = page.locator('nav[aria-label="World objects"]');
  const edgeTo = (contact: number) =>
    outline.locator("button").filter({
      hasText: new RegExp(`^meets:\\s*Contact 0\\s*→\\s*Contact ${contact}$`),
    });
  const scrub = (month: number, committed = false) =>
    page.evaluate(
      ({ target, committed }) => {
        const root = document.querySelector("#timeline-view") as HTMLElement & {
          ensureTimelineController(): {
            viewport: { start: number; end: number };
            beginInteraction(): void;
            scheduleInteractionRender(): void;
            commitInteraction(): void;
          };
        };
        const timeline = root.ensureTimelineController();
        timeline.beginInteraction();
        timeline.viewport = { start: Date.UTC(2001, target, 11), end: Date.UTC(2001, target, 19) };
        if (committed) timeline.commitInteraction();
        else timeline.scheduleInteractionRender();
      },
      { target: month, committed },
    );
  await expect(page.locator("#project-menu-title")).toHaveText(dense.title);
  await scrub(0, true);
  await expect(edgeTo(8)).toHaveCount(1);
  const canvas = await page.locator(".temporal-graph-canvas canvas").first().boundingBox();
  if (!canvas) throw new Error("Missing World canvas for dense timeline navigation.");
  const at = { x: canvas.x + canvas.width * 0.23, y: canvas.y + canvas.height * 0.33 };
  expect(
    await page.evaluate(
      ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest(".temporal-graph-canvas")),
      at,
    ),
  ).toBe(true);
  const before = await camera(page);
  if (!before) throw new Error("World did not publish an initial camera.");
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -180);
  await scrub(1);
  await expect(edgeTo(32)).toHaveCount(1);
  await scrub(0);
  await expect(edgeTo(8)).toHaveCount(1);
  await expect.poll(async () => (await camera(page))?.zoom).toBeGreaterThan(before.zoom + 0.05);

  await page.mouse.down();
  try {
    await page.mouse.move(at.x + 28, at.y, { steps: 3 });
    await scrub(2);
    await expect(edgeTo(56)).toHaveCount(1);
    await page.mouse.move(at.x + 56, at.y - 5, { steps: 3 });
    await scrub(1, true);
    await expect(edgeTo(32)).toHaveCount(1);
  } finally {
    await page.mouse.up();
  }
  await expect
    .poll(async () =>
      Math.abs(((await camera(page))?.longitude ?? before.longitude) - before.longitude),
    )
    .toBeGreaterThan(0.01);
  await expect(edgeTo(56)).toHaveCount(0);

  const rail = await page.locator("#timeline-surface").boundingBox();
  if (!rail) throw new Error("Missing timeline surface for wheel scrubbing.");
  const temporalStart = () => page.evaluate(() => {
    const root = document.querySelector("#timeline-view") as HTMLElement & {
      ensureTimelineController(): { getViewport(): { start: number } };
    };
    return root.ensureTimelineController().getViewport().start;
  });
  await page.mouse.move(rail.x + rail.width * 0.24, rail.y + rail.height * 0.75);
  const start = await temporalStart();
  await page.mouse.wheel(120, 0);
  await expect.poll(temporalStart).toBeGreaterThan(start);
  const advanced = await temporalStart();
  await page.mouse.wheel(-120, 0);
  await expect.poll(temporalStart).toBeLessThan(advanced);
});
