import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

// Fictional project: a curated chapter makes the guide open on its own.
const project = {
  version: 4,
  title: "Guide fixture",
  categories: [{ id: "c", name: "Works", color: "#7C3AED" }],
  items: [
    { id: "a", kind: "event", start: "1998-04-02", title: "Survey", categoryId: "c" },
    {
      id: "b",
      kind: "range",
      start: "1999-09-14",
      end: "1999-10-14",
      title: "Funding vote",
      categoryId: "c",
    },
    { id: "c", kind: "event", start: "2004-11-03", title: "Lens returns", categoryId: "c" },
  ],
  stories: [
    { id: "s1", title: "Decline", itemIds: ["a", "b"], extensions: { guide: { order: 1 } } },
    { id: "s2", title: "Restoration", itemIds: ["c"], extensions: { guide: { order: 2 } } },
  ],
  entities: [
    { id: "surveyors", type: "organization", name: "Surveyors" },
    { id: "lens", type: "object", name: "Lens" },
    { id: "archive", type: "organization", name: "Archive" },
  ],
  places: [
    {
      id: "stockholm",
      name: "Stockholm",
      geometry: { type: "Point", coordinates: [18.0686, 59.3293] },
      crs: "OGC:CRS84",
    },
    {
      id: "oslo",
      name: "Oslo",
      geometry: { type: "Point", coordinates: [10.7522, 59.9139] },
      crs: "OGC:CRS84",
    },
  ],
  relationships: [
    {
      id: "r1",
      subjectId: "surveyors",
      predicate: "surveys",
      objectId: "lens",
      placeId: "stockholm",
      itemIds: ["a"],
    },
    {
      id: "r2",
      subjectId: "surveyors",
      predicate: "funds",
      objectId: "lens",
      placeId: "oslo",
      itemIds: ["b"],
    },
    {
      id: "r3",
      subjectId: "surveyors",
      predicate: "restores",
      objectId: "archive",
      placeId: "stockholm",
      itemIds: ["c"],
    },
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
          await expect
            .poll(async () =>
              page.evaluate(
                ({ longitude, latitude }) => {
                  const raw = document.documentElement.dataset.guideTestCamera;
                  const graph = document
                    .querySelector(".temporal-graph-canvas")
                    ?.getBoundingClientRect();
                  if (!raw || !graph) return null;
                  const camera = JSON.parse(raw);
                  const pixelsPerDegree = (512 / 360) * 2 ** camera.zoom;
                  const visibleDegrees =
                    Math.min(graph.width, graph.height * Math.cos((latitude * Math.PI) / 180)) /
                    pixelsPerDegree;
                  // Small/short viewports may reach the renderer's minimum zoom clamp; in
                  // that case the camera must be at the widest available view.
                  return {
                    centered:
                      Math.abs(camera.longitude - longitude) < 0.1 &&
                      Math.abs(camera.latitude - latitude) < 0.1,
                    regional: visibleDegrees >= 24 || camera.zoom <= 0.6,
                    zoom: camera.zoom,
                    height: graph.height,
                    visibleDegrees,
                  };
                },
                { longitude, latitude },
              ),
            )
            .toMatchObject({ centered: true, regional: true });
        };

        await guide.getByRole("button", { name: /Decline/ }).click();
        await expect(guide.getByText("Survey", { exact: true })).toBeVisible();
        const rail = page.locator(".timeline-guide-chapter-rail");
        await expect(rail).toHaveAttribute("aria-label", "Decline");
        await expect(page.locator(".timeline-guide-lead-tick.is-current")).toHaveAttribute(
          "aria-label",
          "Survey",
        );
        await cameraIsRegionalAt(18.0686, 59.3293);
        await guide.getByRole("button", { name: "Next step" }).click();
        await expect(guide.getByText("Funding vote")).toBeVisible();
        await expect(page.locator(".timeline-guide-lead-tick.is-current")).toHaveAttribute(
          "aria-label",
          "Funding vote",
        );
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
              focusItem: (id: string, options: { transition: boolean }) => boolean;
              focusAdjacent: (direction: number) => boolean;
              getViewport: () => { start: number; end: number };
            };
          };
          const controller = root.ensureTimelineController();
          controller.focusItem("c", { transition: false });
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
        const overlap = () =>
          page.evaluate(() => {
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
          await expect
            .poll(async () => (await page.locator("#presentation-stage").boundingBox())?.width ?? 0)
            .toBeGreaterThan(viewport.width * 0.9);
        }
        await guide.getByRole("button", { name: "Chapters" }).click();
        await expect.poll(overlap).toBe(0);
      });
    });
  }
}

test("guide coexists with distinct Stories and Structures display modes", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  const mixed = {
    ...project,
    entities: [
      { id: "parent", type: "organization", name: "Parent" },
      { id: "child", type: "organization", name: "Child" },
    ],
    relationships: [
      {
        id: "ownership",
        subjectId: "parent",
        predicate: "owns",
        objectId: "child",
        itemIds: ["a"],
      },
    ],
    stories: [
      ...project.stories,
      {
        id: "structure",
        title: "Ownership",
        itemIds: ["a"],
        extensions: {
          graph: { layout: "generations", entityIds: ["parent", "child"], descent: ["owns"] },
        },
      },
    ],
  };
  await page.locator("#import-json").setInputFiles({
    name: "mixed-guide.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(mixed)),
  });
  await expect(page.locator("#guide-panel")).toBeVisible();
  await expect(page.getByRole("group", { name: "Stories", exact: true })).toBeVisible();
  await page
    .getByRole("group", { name: "Structures", exact: true })
    .getByRole("button", { name: "Ownership" })
    .click();
  await expect(page.locator("#presentation-stage")).toHaveAttribute(
    "data-display-mode",
    "structures",
  );
  await expect(page.locator("#guide-panel")).toBeHidden();
  await page.locator("#story-exit").click();
  await expect(page.getByRole("button", { name: "Guide", exact: true })).toBeVisible();
});

test("guide ticks preview the matching event and activate another waypoint", async ({
  page,
}, info) => {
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
  await guide.getByRole("button", { name: /Decline/ }).click();
  const surveyTick = page
    .locator(".timeline-guide-lead-tick")
    .and(page.getByRole("button", { name: "Survey", exact: true }));
  await expect(surveyTick).toHaveAttribute("aria-current", "step");
  await page.locator("#temporal-graph-view").evaluate((root) => {
    root.dispatchEvent(
      new CustomEvent("worldemphasischange", {
        bubbles: true,
        cancelable: true,
        detail: { selection: { kind: "relationship", id: "r1" } },
      }),
    );
  });
  await expect(surveyTick).toHaveClass(/is-emphasized/);

  // Keep both leads in view to select the second one straight from the rail.
  await page.locator("#timeline-view").evaluate((root) => {
    const controller = (
      root as HTMLElement & {
        ensureTimelineController(): {
          viewport: { start: number; end: number };
          commitInteraction(): void;
        };
      }
    ).ensureTimelineController();
    controller.viewport = { start: Date.UTC(1998, 0), end: Date.UTC(2000, 0) };
    controller.commitInteraction();
  });
  const fundingTick = page
    .locator(".timeline-guide-lead-tick")
    .and(page.getByRole("button", { name: "Funding vote", exact: true }));
  await expect(fundingTick).toBeVisible();
  if (info.project.use.hasTouch) await fundingTick.tap();
  else await fundingTick.click();
  await expect(fundingTick).toHaveAttribute("aria-current", "step");
  await expect(guide.getByText("Funding vote")).toBeVisible();
});

test.describe("returning to the project overview", () => {
  test.beforeEach(async ({ page }) => {
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("/lum/");
    await page.waitForFunction(() => document.querySelector(".world-accessible-outline"));
    await page.locator("#import-json").setInputFiles({
      name: "guide.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(project)),
    });
    await expect(page.locator("#guide-panel")).toBeVisible();
  });

  test("closing a bookmarked chapter keeps the Guide closed across history cleanup and reload", async ({
    page,
  }) => {
    const guide = page.locator("#guide-panel");
    await expect(page).toHaveURL(/#\/view\/1\//);
    const overview = page.url();
    await guide.getByRole("button", { name: /Decline/ }).click();
    await expect(page.locator("#timeline-view")).toHaveAttribute("data-scene-state", "focused");
    await expect(page).not.toHaveURL(overview);
    await page.evaluate(() => {
      window.addEventListener("popstate", () => (document.body.dataset.popped = "yes"), {
        once: true,
      });
    });
    await guide.getByRole("button", { name: "Close guide" }).click();
    await expect(page.locator("body")).toHaveAttribute("data-popped", "yes");
    await expect(page).not.toHaveURL(overview);
    await expect(guide).toBeHidden();
    await page.reload();
    await expect(page.locator("#guide-toggle")).toHaveAttribute("aria-expanded", "false");
    await expect(guide).toBeHidden();
  });

  test("closing a guide from inside a chapter restores the full timeline and World", async ({
    page,
  }) => {
    const guide = page.locator("#guide-panel");
    await guide.getByRole("button", { name: /Decline/ }).click();
    await expect(page.locator("#timeline-view")).toHaveAttribute("data-scene-state", "focused");
    const world = page.locator(".world-accessible-outline");
    await expect(world.getByRole("button", { name: /^Lens(?: ·|$)/ })).toHaveCount(1);
    await expect(world.getByRole("button", { name: /^Archive(?: ·|$)/ })).toHaveCount(0);

    await guide.getByRole("button", { name: "Close guide" }).click();
    await expect(page.locator("#timeline-view")).toHaveAttribute("data-scene-state", "populated");
    await expect(world.getByRole("button", { name: /^Archive(?: ·|$)/ })).toHaveCount(1);
    await expect(world.getByRole("button", { name: /^Lens(?: ·|$)/ })).toHaveCount(1);

    await page.getByRole("button", { name: "Guide", exact: true }).click();
    await expect(guide.getByRole("button", { name: /Decline/ })).toBeVisible();
  });

  test("an event with a recorded place keeps the pin when its participants have no edges", async ({
    page,
  }) => {
    const placeOnly = {
      ...project,
      items: project.items.map((item) =>
        item.id === "b"
          ? {
              ...item,
              extensions: { lumProject: { placeId: "oslo", participantEntityIds: ["archive"] } },
            }
          : item,
      ),
      relationships: project.relationships.filter((relationship) => relationship.id !== "r2"),
    };
    await page.locator("#import-json").setInputFiles({
      name: "place-only.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(placeOnly)),
    });
    const guide = page.locator("#guide-panel");
    await guide.getByRole("button", { name: /Decline/ }).click();
    await guide.getByRole("button", { name: "Next step" }).click();
    await expect(guide.getByText("Funding vote")).toBeVisible();

    const world = page.locator(".world-accessible-outline");
    await expect(world.getByRole("button", { name: "Oslo", exact: true })).toHaveCount(1);
    await expect(world.getByRole("heading", { name: "Entities (0)", exact: true })).toHaveCount(1);
    await expect(
      world.getByRole("heading", { name: "Relationships (0)", exact: true }),
    ).toHaveCount(1);
  });

  test("exiting a story clears its focused event and restores other World relationships", async ({
    page,
  }) => {
    await page.locator("#guide-panel").getByRole("button", { name: "Close guide" }).click();
    await page
      .getByRole("group", { name: "Stories", exact: true })
      .getByRole("button", { name: "Decline" })
      .click();
    await page.locator("#story-next").click();
    await expect(page.locator("#timeline-view")).toHaveAttribute("data-scene-state", "focused");
    const world = page.locator(".world-accessible-outline");
    await expect(world.getByRole("button", { name: /^Lens(?: ·|$)/ })).toHaveCount(1);
    await expect(world.getByRole("button", { name: /^Archive(?: ·|$)/ })).toHaveCount(0);

    await page.getByRole("button", { name: "Exit story", exact: true }).click();
    await expect(page.locator("#timeline-view")).toHaveAttribute("data-scene-state", "populated");
    await expect(world.getByRole("button", { name: /^Archive(?: ·|$)/ })).toHaveCount(1);
    await expect(world.getByRole("button", { name: /^Lens(?: ·|$)/ })).toHaveCount(1);
  });

  test("zooming to whole context returns the World to viewport activation", async ({ page }) => {
    const guide = page.locator("#guide-panel");
    await guide.getByRole("button", { name: "Close guide" }).click();
    await page.locator("#timeline-view").evaluate((root) => {
      const timeline = root as HTMLElement & {
        ensureTimelineController(): {
          focusItem(id: string, options: { transition: boolean }): void;
        };
      };
      timeline.ensureTimelineController().focusItem("a", { transition: false });
    });
    const world = page.locator(".world-accessible-outline");
    await expect(world.getByRole("button", { name: /^Lens(?: ·|$)/ })).toHaveCount(1);
    await expect(world.getByRole("button", { name: /^Archive(?: ·|$)/ })).toHaveCount(0);
    await page.getByRole("slider", { name: "Timeline zoom level" }).press("Home");
    await expect(world.getByRole("button", { name: /^Archive(?: ·|$)/ })).toHaveCount(1);
    await expect(world.getByRole("button", { name: /^Lens(?: ·|$)/ })).toHaveCount(1);
  });
  test("manual zoom out releases event focus when the full chronology fits", async ({ page }) => {
    await page.locator("#guide-panel").getByRole("button", { name: "Close guide" }).click();
    await page.locator("#timeline-view").evaluate((root) => {
      const timeline = root as HTMLElement & {
        ensureTimelineController(): {
          focusItem(
            id: string,
            options: { transition: boolean; extent: { start: number; end: number } },
          ): void;
        };
      };
      const first = Date.UTC(1998, 3, 2);
      const last = Date.UTC(2004, 10, 3);
      const padding = (last - first) * 0.145;
      timeline.ensureTimelineController().focusItem("a", {
        transition: false,
        extent: { start: first + padding, end: last - padding },
      });
    });
    const world = page.locator(".world-accessible-outline");
    await expect(world.getByRole("button", { name: /^Archive(?: ·|$)/ })).toHaveCount(0);

    const surface = page.locator("#timeline-surface");
    await surface.press("-");
    await expect(page.locator("#timeline-view")).toHaveAttribute("data-scene-state", "focused");
    await surface.press("-");

    await expect(page.locator("#timeline-view")).toHaveAttribute("data-scene-state", "populated");
    await expect(world.getByRole("button", { name: /^Archive(?: ·|$)/ })).toHaveCount(1);
  });
});

test("walkthrough comparisons retain the stop when exploring and restoring records", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 800 });
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  const walkthrough = {
    ...project,
    stories: [
      {
        id: "opening",
        title: "Compare two records",
        itemIds: ["a", "b"],
        extensions: {
          guide: {
            order: 1,
            leadIds: ["a"],
            summary: "Follow the survey and the vote together.",
            walkthrough: {
              compareIds: ["a", "b"],
              records: [
                { eventId: "a", label: "Survey record" },
                { eventId: "b", label: "Vote record" },
              ],
              explore: [{ label: "Survey structure", storyIds: ["structure"] }],
            },
          },
        },
      },
      {
        id: "conclusion",
        title: "Return",
        itemIds: ["c"],
        extensions: {
          guide: { order: 2, leadIds: ["c"], walkthrough: {} },
        },
      },
      {
        id: "structure",
        title: "Survey structure",
        itemIds: ["a", "b"],
        extensions: {
          graph: { layout: "generations", entityIds: ["surveyors", "lens"], descent: ["surveys"] },
        },
      },
    ],
  };
  await page.locator("#import-json").setInputFiles({
    name: "walkthrough.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(walkthrough)),
  });
  const guide = page.locator("#guide-panel");
  await page.evaluate(() => {
    document.addEventListener("timelinepickchange", (event) => {
      document.documentElement.dataset.guidePicks = JSON.stringify(
        (event as CustomEvent).detail.ids,
      );
    });
  });
  await guide.getByRole("button", { name: "Start" }).click();
  await expect(guide).toHaveAttribute("current-index", "0");
  const focus = () =>
    page.evaluate(() => {
      const controller = (
        document.querySelector("#timeline-view") as HTMLElement & {
          ensureTimelineController: () => {
            focusedItemId: () => string;
            getViewport: () => { start: number; end: number };
          };
        }
      ).ensureTimelineController();
      return { eventId: controller.focusedItemId(), ...controller.getViewport() };
    });
  await expect.poll(focus).toMatchObject({ eventId: "a" });
  await expect(page.locator("html")).toHaveAttribute("data-guide-picks", '["a","b"]');
  const opening = await focus();
  expect(opening.start).toBeLessThanOrEqual(Date.UTC(1998, 3, 2));
  expect(opening.end).toBeGreaterThanOrEqual(Date.UTC(1999, 9, 14));
  await guide.getByText("Records", { exact: true }).click();
  await guide.getByRole("button", { name: "Vote record" }).click();
  await expect.poll(focus).toMatchObject({ eventId: "b" });
  await expect(guide.locator(".step-text")).toContainText("Vote record · 1999-09-14");
  await expect(
    page.locator("[aria-live]").filter({ hasText: "Vote record · 1999-09-14" }),
  ).toHaveCount(1);
  await expect(guide).toHaveAttribute("current-index", "0");
  await expect(guide.getByRole("button", { name: "Vote record" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.screenshot({ path: testInfo.outputPath("walkthrough-dark-phone.png") });
  await guide.getByRole("button", { name: "Back to Guide" }).click();
  await expect.poll(focus).toMatchObject(opening);
  // Deck's public selection event is also emitted by its accessible action picker.
  await page.locator("#temporal-graph-view").evaluate((root) => {
    root.dispatchEvent(
      new CustomEvent("worldselectionchange", {
        bubbles: true,
        detail: { selection: { kind: "relationship", id: "r2" } },
      }),
    );
  });
  await expect.poll(focus).toMatchObject({ eventId: "b" });
  await expect(page.locator("html")).toHaveAttribute("data-guide-picks", '["a","b"]');
  await guide.getByRole("button", { name: "Survey structure" }).click();
  await expect(page.locator("#presentation-stage")).toHaveAttribute(
    "data-display-mode",
    "structures",
  );
  await page.locator("#story-exit").click();
  await expect(guide).toHaveAttribute("current-index", "0");
  await expect.poll(focus).toMatchObject(opening);
  await guide.getByRole("button", { name: "Next step" }).click();
  await expect.poll(focus).toMatchObject({ eventId: "c" });
});

test("a hub-focused guide step uses structure, permits map override, and restores geography on the next step", async ({
  page,
  isMobile,
}, testInfo) => {
  const members = Array.from({ length: 15 }, (_, i) => ({
    id: `member-${i}`,
    type: "person",
    name: `Royal official ${i + 1}`,
  }));
  const hubProject = {
    ...project,
    entities: [
      ...project.entities,
      { id: "scribe", type: "person", name: "Royal Scribe" },
      { id: "keeper", type: "person", name: "Royal Keeper" },
      ...members,
    ],
    relationships: [
      ...project.relationships,
      {
        id: "summons",
        subjectId: "surveyors",
        predicate: "summons",
        objectId: "scribe",
        placeId: "stockholm",
        itemIds: ["a"],
      },
      {
        id: "petitions",
        subjectId: "keeper",
        predicate: "petitions",
        objectId: "surveyors",
        placeId: "stockholm",
        itemIds: ["a"],
      },
      ...members.map(({ id }) => ({
        id: `petition-${id}`,
        subjectId: id,
        predicate: "petitions",
        objectId: "surveyors",
        placeId: "stockholm",
        itemIds: ["a"],
      })),
    ],
  };
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  page.on("dialog", (dialog) => dialog.accept());
  await page.locator("#import-json").setInputFiles({
    name: "hub-guide.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(hubProject)),
  });
  const guide = page.locator("#guide-panel");
  await guide.getByRole("button", { name: /Decline/ }).click();
  const chart = page.locator("#story-chart");
  const toggle = page.locator("#context-projection-toggle");
  await expect(chart).toBeVisible();
  await expect(chart.locator("#story-chart-hub")).toHaveText("Surveyors");
  if ((page.viewportSize()?.width ?? 1000) < 900) {
    await expect(chart.locator("#story-chart-hub")).toBeVisible();
  }
  const headingBox = await page.locator(".timeline-project-heading").boundingBox();
  expect(headingBox).not.toBeNull();
  if (headingBox) {
    const center = {
      x: headingBox.x + headingBox.width / 2,
      y: headingBox.y + headingBox.height / 2,
    };
    expect(
      await page.evaluate(
        (p) => Boolean(document.elementFromPoint(p.x, p.y)?.closest(".timeline-project-heading")),
        center,
      ),
    ).toBe(true);
  }

  await expect(chart.locator(".story-chart-canvas")).toHaveAttribute(
    "data-world-renderer",
    "webgl",
  );
  await expect(guide).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-label", "Show map view");
  await expect(page.locator("#timeline-view")).toHaveAttribute("data-scene-state", "focused");
  const canvas = chart.locator(".story-chart-canvas");
  await chart.evaluate((root) =>
    root.addEventListener("worldselectionchange", (event) =>
      root.setAttribute(
        "data-test-selection",
        JSON.stringify((event as CustomEvent).detail.selection),
      ),
    ),
  );
  await expect(canvas).toHaveAttribute("data-structure-camera", /zoom/);
  const center = await canvas.evaluate((root) => {
    const rect = root.getBoundingClientRect();
    const camera = JSON.parse((root as HTMLElement).dataset.structureCamera ?? "null");
    return {
      x: rect.x + rect.width / 2 - camera.target[0] * 2 ** camera.zoom,
      y: rect.y + rect.height / 2 - camera.target[1] * 2 ** camera.zoom,
    };
  });
  expect(
    await page.evaluate(
      (p) => Boolean(document.elementFromPoint(p.x, p.y)?.closest(".story-chart-canvas")),
      center,
    ),
  ).toBe(true);
  if (isMobile) await page.touchscreen.tap(center.x, center.y);
  else await page.mouse.click(center.x, center.y);
  await expect(chart).toHaveAttribute("data-test-selection", '{"kind":"entity","id":"surveyors"}');
  await toggle.click();
  await expect(chart).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-label", "Show structure view");
  await toggle.click();
  await expect(chart.locator("canvas").first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("contextual-radial-guide.png") });
  await guide.getByRole("button", { name: "Next step" }).click();
  await expect(guide.getByText("Funding vote")).toBeVisible();
  await expect(chart).toBeHidden();
  await expect(toggle).toBeHidden();
});

test("a moment never borrows the parent date or another moment's label", async ({ page }) => {
  await page.goto("/lum/");
  const guide = page.locator("#guide-panel");
  await guide.evaluate(async (host) => {
    await customElements.whenDefined(host.localName);
    Object.assign(host, {
      hidden: false,
      chaptersOpen: false,
      plan: {
        path: [{ chapterId: "one", eventId: "a" }],
        chapters: [
          {
            id: "one",
            axis: { start: 0, end: 1 },
            from: 0,
            to: 1,
            title: "Inquiry",
            walkthrough: {
              records: [
                { eventId: "a", momentId: "first", label: "Dispatch" },
                { eventId: "a", momentId: "second", label: "Response" },
              ],
              explore: [],
            },
          },
        ],
      },
      currentIndex: 0,
      labels: { a: { title: "Letter", when: "2001-01-01" } },
      activeRecord: { eventId: "a", momentId: "second" },
    });
  });
  await expect(guide.locator(".step-text span")).toHaveText("Response");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(guide.getByText("Summary and records", { exact: true })).toBeVisible();
});

test("the address restores the guide waypoint and map coordinates", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    document.addEventListener("worldviewportchange", (event) => {
      const c = (event as CustomEvent).detail.camera;
      if (c)
        document.documentElement.dataset.savedCamera = JSON.stringify([
          c.longitude,
          c.latitude,
          c.zoom,
        ]);
    });
  });
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(() => "TimelineAgentAPI" in window);
  await page.locator("#import-json").setInputFiles({
    name: "regional.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const guide = page.locator("#guide-panel");
  await guide.getByRole("button", { name: /Decline/ }).click();
  const camera = () => page.locator("html").getAttribute("data-saved-camera");
  await expect
    .poll(async () => Math.abs(JSON.parse((await camera()) || "[0]")[0] - 18.0686))
    .toBeLessThan(1);
  await page.locator("#project-menu-toggle").click();
  await page.locator("#copy-view-link").click();
  await expect(page).toHaveURL(/#\/view\/1\//);
  const saved = await camera();
  await page.reload();
  await expect(guide).toHaveAttribute("current-index", "0");
  await expect.poll(camera).toBe(saved);
});

test("Guide visibility preserves the existing World bounds and clears the heading", async ({
  page,
}) => {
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
  const heading = page.locator(".timeline-project-heading");
  const world = page.locator(".temporal-graph-canvas canvas");
  await expect(guide).toBeVisible();
  await expect(world).toBeVisible();
  const geometry = () =>
    world.evaluate((canvas: HTMLCanvasElement) => {
      const { x, y, width, height } = canvas.getBoundingClientRect();
      return { x, y, width, height, bufferWidth: canvas.width, bufferHeight: canvas.height };
    });
  await expect.poll(async () => (await geometry()).bufferWidth).toBeGreaterThan(0);
  const opened = await geometry();
  // The essential navigation controls must already fit, before a click can auto-scroll the Guide.
  const guideBox = await guide.boundingBox();
  expect(guideBox).not.toBeNull();
  if (!guideBox) throw new Error("Guide geometry unavailable");
  for (const name of ["Start", "Close guide"]) {
    const button = guide.getByRole("button", { name, exact: true });
    const control = await button.boundingBox();
    expect(control).not.toBeNull();
    if (!control) throw new Error(`${name} geometry unavailable`);
    expect(control.height).toBeGreaterThanOrEqual(44);
    expect(control.width).toBeGreaterThanOrEqual(44);
    expect(control.y).toBeGreaterThanOrEqual(guideBox.y);
    expect(control.y + control.height).toBeLessThanOrEqual(guideBox.y + guideBox.height);
    expect(control.x).toBeGreaterThanOrEqual(guideBox.x);
    expect(control.x + control.width).toBeLessThanOrEqual(guideBox.x + guideBox.width);
    expect(
      await button.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const x = rect.x + rect.width / 2;
        const y = rect.y + rect.height / 2;
        const shadow = element.getRootNode() as ShadowRoot;
        const hit = shadow.elementFromPoint(x, y);
        return (
          x >= 0 &&
          x < window.innerWidth &&
          y >= 0 &&
          y < window.innerHeight &&
          hit !== null &&
          element.contains(hit) &&
          document.elementFromPoint(x, y) === shadow.host
        );
      }),
    ).toBe(true);
  }

  await guide.getByRole("button", { name: "Close guide" }).click();
  await expect(guide).toBeHidden();
  await expect.poll(geometry).toEqual(opened);

  await page.locator("#guide-toggle").click();
  await expect(guide).toBeVisible();
  await expect.poll(geometry).toEqual(opened);
  const title = await heading.boundingBox();
  const stage = await page.locator("#presentation-stage").boundingBox();
  expect(title).not.toBeNull();
  expect(stage).not.toBeNull();
  if (!title || !stage) throw new Error("Presentation geometry unavailable");
  // The overlay clears the heading without reducing the independent World area.
  expect(guideBox.y).toBeGreaterThanOrEqual(title.y + title.height);
  expect(Math.abs(opened.y - stage.y)).toBeLessThanOrEqual(3);
});

test("dismissing the Guide before choosing a step preserves the reader's world zoom", async ({
  page,
}) => {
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
  const zoom = page.getByRole("slider", { name: "World zoom level" });
  const readerZoom = "8";
  await zoom.fill(readerZoom);
  await expect(zoom).toHaveValue(readerZoom);
  await guide.getByRole("button", { name: "Close guide" }).click();
  await expect(guide).toBeHidden();
  await expect(zoom).toHaveValue(readerZoom);
  await page.locator("#guide-toggle").click();
  await expect(guide).toBeVisible();
  await expect(zoom).toHaveValue(readerZoom);
});

test("Guide controls leave guided playback progress visible", async ({ page }) => {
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
  await guide.getByRole("button", { name: "Start" }).click();
  await page.locator("#timeline-auto-toggle").click();
  const progress = page.locator("#timeline-playback-progress");
  await expect(progress).toBeVisible();
  const guideBox = await guide.boundingBox();
  const playbackBox = await progress.boundingBox();
  expect(guideBox).not.toBeNull();
  expect(playbackBox).not.toBeNull();
  if (guideBox && playbackBox) {
    const overlaps =
      guideBox.x < playbackBox.x + playbackBox.width &&
      playbackBox.x < guideBox.x + guideBox.width &&
      guideBox.y < playbackBox.y + playbackBox.height &&
      playbackBox.y < guideBox.y + guideBox.height;
    expect(overlaps, "Guide controls must not cover playback progress").toBe(false);
  }
});
