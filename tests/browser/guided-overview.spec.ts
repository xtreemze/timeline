import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

// Fictional project: a curated chapter makes the guide open on its own.
const project = {
  version: 4,
  title: "Guide fixture",
  categories: [{ id: "c", name: "Works", color: "#7C3AED" }],
  items: [
    { id: "a", kind: "event", start: "1998-04-02", title: "Survey", categoryId: "c" },
    { id: "b", kind: "range", start: "1999-09-14", end: "1999-10-14", title: "Funding vote", categoryId: "c" },
    { id: "c", kind: "event", start: "2004-11-03", title: "Lens returns", categoryId: "c" },
  ],
  stories: [
    { id: "s1", title: "Decline", itemIds: ["a", "b"], extensions: { guide: { order: 1 } } },
    { id: "s2", title: "Restoration", itemIds: ["c"], extensions: { guide: { order: 2 } } },
  ],
  entities: [{ id: "surveyors", type: "organization", name: "Surveyors" }, { id: "lens", type: "object", name: "Lens" }],
  places: [
    { id: "stockholm", name: "Stockholm", geometry: { type: "Point", coordinates: [18.0686, 59.3293] }, crs: "OGC:CRS84" },
    { id: "oslo", name: "Oslo", geometry: { type: "Point", coordinates: [10.7522, 59.9139] }, crs: "OGC:CRS84" },
  ],
  relationships: [
    { id: "r1", subjectId: "surveyors", predicate: "surveys", objectId: "lens", placeId: "stockholm", itemIds: ["a"] },
    { id: "r2", subjectId: "surveyors", predicate: "funds", objectId: "lens", placeId: "oslo", itemIds: ["b"] },
    { id: "r3", subjectId: "surveyors", predicate: "restores", objectId: "lens", placeId: "stockholm", itemIds: ["c"] },
  ],
};

const VIEWPORTS = {
  portrait: { width: 390, height: 800 },
  landscape: { width: 844, height: 390 },
} as const;

for (const colorScheme of ["light", "dark"] as const) {
  for (const [orientation, viewport] of Object.entries(VIEWPORTS)) {
    test.describe(`${colorScheme} scheme, phone ${orientation}`, () => {
      test.use({ colorScheme, viewport });

      test("the guide opens, steps through the path and closes", async ({ page }, testInfo) => {
        page.on("dialog", (dialog) => dialog.accept());
        await page.goto("/lum/");
        await page.waitForFunction(
          () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
        );
        await page.locator("#import-json").setInputFiles({
          name: "guide.lum.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(project)),
        });
        const guide = page.locator("#guide-panel");
        await expect(guide).toBeVisible();
        await expect(guide.getByText("3 events · 2 chapters")).toBeVisible();
        await page.evaluate(() => {
          document.addEventListener("worldviewportchange", (event) => {
            const camera = (event as CustomEvent).detail?.camera;
            if (camera) document.documentElement.dataset.guideTestCamera = JSON.stringify(camera);
          });
        });
        const cameraIsRegionalAt = async (longitude: number, latitude: number) => {
          await expect.poll(async () => page.evaluate(({ longitude, latitude }) => {
            const raw = document.documentElement.dataset.guideTestCamera;
            if (!raw) return false;
            const camera = JSON.parse(raw);
            const graph = document.querySelector(".temporal-graph-canvas")?.getBoundingClientRect();
            if (!graph) return false;
            const pixelsPerDegree = (512 / 360) * 2 ** camera.zoom;
            const visibleDegrees = Math.min(graph.width, graph.height * Math.cos(latitude * Math.PI / 180)) / pixelsPerDegree;
            // Small/short viewports may reach the renderer's minimum zoom clamp; in
            // that case the camera must be at the widest available view.
            return Math.abs(camera.longitude - longitude) < 0.1 &&
              Math.abs(camera.latitude - latitude) < 0.1 &&
              (visibleDegrees >= 24 || camera.zoom <= 0.6);
          }, { longitude, latitude })).toBe(true);
        };

        await guide.getByRole("button", { name: "Start" }).click();
        await expect(guide.getByText("Survey", { exact: true })).toBeVisible();
        await cameraIsRegionalAt(18.0686, 59.3293);
        await guide.getByRole("button", { name: "Next step" }).click();
        await expect(guide.getByText("Funding vote")).toBeVisible();
        const extent = await page.evaluate(() => {
          const root = document.querySelector("#timeline-view") as HTMLElement & {
            ensureTimelineController: () => { getViewport: () => { start: number; end: number } };
          };
          return root.ensureTimelineController().getViewport();
        });
        expect(extent.start).toBeLessThanOrEqual(Date.UTC(1999, 8, 14));
        expect(extent.end).toBeGreaterThanOrEqual(Date.UTC(1999, 9, 14));
        expect(extent.end - extent.start).toBeLessThan(45 * 86_400_000);
        await cameraIsRegionalAt(10.7522, 59.9139);
        if (colorScheme === "dark") {
          await page.screenshot({ path: testInfo.outputPath("guide-dark-phone.png") });
        }
        await guide.getByRole("button", { name: "Next step" }).click();
        await expect(guide.getByText("Restoration · 2004-11-03")).toBeVisible();
        await expect(guide.getByRole("button", { name: "Next step" })).toBeDisabled();
        await guide.getByRole("button", { name: "Close guide" }).click();
        await expect(guide).toBeHidden();
        // Ordinary previous/next navigation follows the same duration framing.
        const adjacentExtent = await page.evaluate(() => {
          const root = document.querySelector("#timeline-view") as HTMLElement & {
            ensureTimelineController: () => {
              focusAdjacent: (direction: number) => boolean;
              getViewport: () => { start: number; end: number };
            };
          };
          const controller = root.ensureTimelineController();
          controller.focusAdjacent(-1);
          return controller.getViewport();
        });
        expect(adjacentExtent.start).toBeLessThanOrEqual(Date.UTC(1999, 8, 14));
        expect(adjacentExtent.end).toBeGreaterThanOrEqual(Date.UTC(1999, 9, 14));
        expect(adjacentExtent.end - adjacentExtent.start).toBeLessThan(45 * 86_400_000);
      });

      test("the guide never covers the timeline surface", async ({ page }) => {
        page.on("dialog", (dialog) => dialog.accept());
        await page.goto("/lum/");
        await page.waitForFunction(
          () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
        );
        await page.locator("#import-json").setInputFiles({
          name: "guide.lum.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(project)),
        });
        const guide = page.locator("#guide-panel");
        const overlap = () => page.evaluate(() => {
          const sheet = document.querySelector("#guide-panel")?.getBoundingClientRect();
          const card = document.querySelector("#timeline-surface")?.getBoundingClientRect();
          if (!sheet || !card || card.width === 0 || card.height === 0) return -1;
          const w = Math.min(sheet.right, card.right) - Math.max(sheet.left, card.left);
          const h = Math.min(sheet.bottom, card.bottom) - Math.max(sheet.top, card.top);
          return Math.max(0, w) * Math.max(0, h);
        });
        await expect.poll(overlap).toBe(0);
        await guide.getByRole("button", { name: "Start" }).click();
        await expect.poll(overlap).toBe(0);
        if (orientation === "landscape") {
          await expect.poll(async () => (await page.locator("#presentation-stage").boundingBox())?.width ?? 0)
            .toBeGreaterThan(viewport.width * 0.9);
        }
        await guide.getByRole("button", { name: "Stories and structures" }).click();
        await expect.poll(overlap).toBe(0);
      });
    });
  }
}

test("one guide contains complete stories and distinct structure views", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  const mixed = {
    ...project,
    entities: [{ id: "parent", type: "organization", name: "Parent" }, { id: "child", type: "organization", name: "Child" }],
    relationships: [{ id: "ownership", subjectId: "parent", predicate: "owns", objectId: "child", itemIds: ["a"] }],
    stories: [...project.stories, { id: "extra", title: "Complete uncurated story", itemIds: ["b", "a"], extensions: { guide: { skip: true } } }, { id: "structure", title: "Ownership", itemIds: ["a"], extensions: { graph: { layout: "generations", entityIds: ["parent", "child"], descent: ["owns"] } } }],
  };
  await page.locator("#import-json").setInputFiles({
    name: "mixed-guide.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(mixed)),
  });
  const guide = page.locator("#guide-panel");
  await expect(guide).toBeVisible();
  await expect(page.locator("#story-strip")).toBeHidden();
  await expect(guide.getByRole("group", { name: "Stories", exact: true })).toBeVisible();
  await guide.getByRole("button", { name: "Complete uncurated story" }).click();
  await expect(page.locator("#presentation-stage")).toHaveAttribute("data-display-mode", "stories");
  await expect(guide.locator("#story-focus-title")).toHaveText("Complete uncurated story");
  await expect(guide.locator("#story-focus-position")).toHaveText("1 / 2");
  await expect(guide.getByText("Funding vote", { exact: false })).toBeVisible();
  await guide.getByRole("button", { name: "Next step" }).click();
  await expect(guide.locator("#story-focus-position")).toHaveText("2 / 2");
  await expect(guide.getByRole("button", { name: "Next step" })).toBeDisabled();
  await expect(guide.getByText("Survey", { exact: false })).toBeVisible();
  await guide.getByRole("button", { name: "Stories and structures" }).click();
  await guide.getByRole("group", { name: "Structures", exact: true }).getByRole("button", { name: "Ownership" }).click();
  await expect(page.locator("#presentation-stage")).toHaveAttribute("data-display-mode", "structures");
  await expect(guide).toBeVisible();
  await expect(guide.locator("#story-next")).toBeHidden();
  await expect(guide.locator("#story-focus-title")).toHaveText("Ownership");
  await guide.getByRole("button", { name: "Stories and structures" }).click();
  await guide.getByRole("button", { name: "Project overview" }).click();
  await expect(page.locator("#presentation-stage")).toHaveAttribute("data-display-mode", "explore");
  await expect(guide.getByRole("button", { name: "Start" })).toBeVisible();
  await guide.getByRole("button", { name: "Close guide" }).click();
  await expect(guide).toBeHidden();
  await expect(page.getByRole("button", { name: "Guide", exact: true })).toBeVisible();
  // No parallel navigation survives in the light DOM.
  expect(await page.evaluate(() => document.querySelectorAll(".story-focus-header").length)).toBe(0);
});
