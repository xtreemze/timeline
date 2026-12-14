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
