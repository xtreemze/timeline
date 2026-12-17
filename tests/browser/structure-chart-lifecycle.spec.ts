import { expect, test } from "@playwright/test";

// Synthetic structures; the chart renderer must not survive its closed display session.
const project = {
  version: 4,
  title: "Structure lifecycle fixture",
  categories: [{ id: "general", name: "General", color: "#2563EB" }],
  entities: ["a", "b", "c", "d"].map((id) => ({ id, type: "organization", name: `Company ${id}` })),
  relationships: [
    { id: "ra", subjectId: "a", predicate: "owns", objectId: "b", itemIds: ["ea"] },
    { id: "rb", subjectId: "c", predicate: "owns", objectId: "d", itemIds: ["eb"] },
  ],
  items: [
    { id: "ea", kind: "event", start: "2010-01-01", title: "A formed", categoryId: "general" },
    { id: "eb", kind: "event", start: "2020-01-01", title: "B formed", categoryId: "general" },
  ],
  stories: [
    {
      id: "sa",
      title: "Structure A",
      itemIds: ["ea"],
      extensions: { graph: { layout: "generations", entityIds: ["a", "b"], descent: ["owns"] } },
    },
    {
      id: "sb",
      title: "Structure B",
      itemIds: ["eb"],
      extensions: { graph: { layout: "generations", entityIds: ["c", "d"], descent: ["owns"] } },
    },
  ],
};

test("the Structures strip compares two selectable charts and supports holding and dragging their shared node", async ({
  page,
  isMobile,
}) => {
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  page.on("dialog", (dialog) => dialog.accept());
  const left = { layout: "radial", centerId: "a", entityIds: ["a", "b"], descent: ["owns"] };
  const right = { layout: "radial", centerId: "c", entityIds: ["c", "b", "d"], descent: ["owns"] };
  const comparison = {
    ...project,
    relationships: [
      ...project.relationships,
      { id: "shared", subjectId: "c", predicate: "owns", objectId: "b", itemIds: ["eb"] },
    ],
    stories: [
      { ...project.stories[0], extensions: { graph: left } },
      { ...project.stories[1], extensions: { graph: right } },
    ],
  };
  await page.locator("#import-json").setInputFiles({
    name: "compare.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(comparison)),
  });
  const structures = page
    .locator("#story-strip")
    .getByRole("group", { name: "Structures", exact: true });
  const first = structures.getByRole("button", { name: "Structure A", exact: true });
  const second = structures.getByRole("button", { name: "Structure B", exact: true });
  const heading = page.locator(".timeline-project-heading");
  const initialHeading = await heading.boundingBox();
  if (!initialHeading) throw new Error("Missing Structures navigation");
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(second).toBeVisible();
  await expect(page.locator("#visible-count")).toHaveText("1 shown");
  await second.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(second).toHaveAttribute("aria-pressed", "true");
  const comparisonHeading = await heading.boundingBox();
  if (!comparisonHeading) throw new Error("Missing comparison navigation");
  expect(comparisonHeading.height).toBeLessThanOrEqual(initialHeading.height + 2);
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  const chart = page.locator("#story-chart");
  const surface = chart.locator(".story-chart-canvas");
  await expect(surface).toHaveAttribute("data-world-renderer", "webgl");
  await expect(surface).toHaveAttribute("data-structure-camera", /zoom/);
  await chart.evaluate((root) =>
    root.addEventListener("worldselectionchange", (event) => {
      root.setAttribute(
        "data-test-selection",
        JSON.stringify((event as CustomEvent).detail.selection),
      );
    }),
  );
  const bounds = await surface.boundingBox();
  const camera = JSON.parse((await surface.getAttribute("data-structure-camera")) ?? "null");
  if (!bounds || !camera) throw new Error("Missing comparison camera");
  const point = {
    x: bounds.x + bounds.width / 2 - camera.target[0] * 2 ** camera.zoom,
    y: bounds.y + bounds.height / 2 - camera.target[1] * 2 ** camera.zoom,
  };
  const pick = async ({ x, y }: typeof point) => {
    if (isMobile) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await expect(chart).toHaveAttribute("data-test-selection", '{"kind":"entity","id":"b"}', {
      timeout: 500,
    });
  };
  await expect(() => pick(point)).toPass();
  const cdp = isMobile ? await page.context().newCDPSession(page) : null;
  if (cdp) await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  else await page.mouse.down();
  await expect(surface).toHaveAttribute("data-world-touch-drag", "active");
  const drop = { x: point.x + 42, y: point.y - 20 };
  expect(
    await surface.evaluate(
      (element, p) => element.contains(document.elementFromPoint(p.x, p.y)),
      drop,
    ),
  ).toBe(true);
  if (cdp) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [drop] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(drop.x, drop.y, { steps: 4 });
    await page.mouse.up();
  }
  await expect(surface).not.toHaveAttribute("data-world-touch-drag", "active");
  await chart.evaluate((root) => root.removeAttribute("data-test-selection"));
  // The GPU picking frame and selection toggle can settle after pointer release.
  // Require a genuine pickup at the new location, just as at the initial point.
  await expect(() => pick(drop)).toPass();
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#visible-count")).toHaveText("1 shown");
  await second.click();
  await expect(chart).toBeHidden();
});

test("closing and switching structural charts releases the old interactive canvas", async ({
  page,
}) => {
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  page.on("dialog", (dialog) => dialog.accept());
  await page.locator("#import-json").setInputFiles({
    name: "structures.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  const chart = page.locator("#story-chart");
  for (const name of ["Structure A", "Structure B", "Structure A"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(chart).toBeVisible();
    await expect(chart.locator("canvas").first()).toBeVisible();
    await expect(chart.locator(".story-chart-canvas")).toHaveAttribute(
      "data-world-spatial-mode",
      "structure",
    );
    await expect(chart.locator(".story-chart-canvas")).toHaveAttribute(
      "data-world-renderer",
      "webgl",
    );
    await expect(page.locator("#timeline-surface")).toBeVisible();
    await page.locator("#story-exit").click();
    await expect(chart).toBeHidden();
    await expect(chart.locator("canvas")).toHaveCount(0);
  }
});

test("structures are distinct from narrative stories and keep the interactive timeline", async ({
  page,
}) => {
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  page.on("dialog", (dialog) => dialog.accept());
  const mixed = {
    ...project,
    items: [
      ...project.items,
      {
        id: "ec",
        kind: "event",
        start: "2030-01-01",
        title: "A restructured",
        categoryId: "general",
      },
    ],
    relationships: project.relationships.map((relationship) =>
      relationship.id === "ra" ? { ...relationship, itemIds: ["ea", "ec"] } : relationship,
    ),
    stories: [
      ...project.stories,
      { id: "narrative", title: "Narrative journey", itemIds: ["ea", "eb"] },
    ],
  };
  await page.locator("#import-json").setInputFiles({
    name: "mixed.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(mixed)),
  });
  await expect(page.locator("#visible-count")).toHaveText("3 shown");
  const stage = page.locator("#presentation-stage");
  await expect(stage).toHaveAttribute("data-display-mode", "explore");
  await page
    .getByRole("group", { name: "Structures", exact: true })
    .getByRole("button", { name: "Structure A" })
    .click();
  await expect(stage).toHaveAttribute("data-display-mode", "structures");
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  await expect(page.locator("#story-prev")).toBeHidden();
  await expect(page.locator("#story-next")).toBeHidden();
  await expect(page.locator("#story-chart canvas").first()).toBeVisible();
  await expect(page.locator("#timeline-surface")).toBeVisible();
  await page.locator("#story-exit").click();
  await expect(stage).toHaveAttribute("data-display-mode", "explore");
  await page
    .getByRole("group", { name: "Stories", exact: true })
    .getByRole("button", { name: "Narrative journey" })
    .click();
  await expect(stage).toHaveAttribute("data-display-mode", "stories");
  await expect(page.locator("#story-chart")).toBeHidden();
  await expect(page.locator("#story-next")).toBeVisible();
  await expect(page.locator("#timeline-surface")).toBeVisible();
});

test("deck structure picks and drags nodes after switching, then returns camera ownership", async ({
  page,
  isMobile,
}, testInfo) => {
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  page.on("dialog", (dialog) => dialog.accept());
  await page.locator("#import-json").setInputFiles({
    name: "structures.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  await page.getByRole("button", { name: "Structure A", exact: true }).click();
  await expect(page.locator("#story-chart .story-chart-canvas")).toHaveAttribute(
    "data-world-renderer",
    "webgl",
  );
  await page.locator("#story-exit").click();
  await page.getByRole("button", { name: "Structure B", exact: true }).click();
  const chart = page.locator("#story-chart");
  const surface = chart.locator(".story-chart-canvas");
  await expect(surface).toHaveAttribute("data-world-renderer", "webgl");
  await expect(chart.locator("canvas").first()).toBeVisible();
  await chart.evaluate((root) =>
    root.addEventListener("worldselectionchange", (event) => {
      root.setAttribute(
        "data-test-selection",
        JSON.stringify((event as CustomEvent).detail.selection),
      );
    }),
  );
  // Two nodes in the fixture share x=0, with y=0 and y=160. Use the actual
  // Cartesian viewport and canvas bounds, never a renderer-specific test hook.
  const point = async (x: number, y: number) => {
    const bounds = await surface.boundingBox();
    const serialized = await surface.getAttribute("data-structure-camera");
    if (!bounds || !serialized) throw new Error("Missing structure surface or camera");
    const camera = JSON.parse(serialized);
    return {
      x: bounds.x + bounds.width / 2 + (x - camera.target[0]) * 2 ** camera.zoom,
      y: bounds.y + bounds.height / 2 + (y - camera.target[1]) * 2 ** camera.zoom,
    };
  };
  // Wait for the asynchronously uploaded marker texture to appear; picking an
  // actual drawn node must publish its canonical entity selection.
  const root = await point(0, 0);
  await expect(async () => {
    if (isMobile) await page.touchscreen.tap(root.x, root.y);
    else await page.mouse.click(root.x, root.y);
    await expect(chart).toHaveAttribute(
      "data-test-selection",
      JSON.stringify({ kind: "entity", id: "c" }),
      { timeout: 500 },
    );
  }).toPass();
  const before = await surface.getAttribute("data-structure-camera");
  if (!before) throw new Error("Missing structure camera");
  const cdp = isMobile ? await page.context().newCDPSession(page) : null;
  if (cdp)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: root.x, y: root.y }],
    });
  else {
    await page.mouse.move(root.x, root.y);
    await page.mouse.down();
  }
  await expect(surface).toHaveAttribute("data-world-touch-drag", "active");
  const destination = { x: root.x + 48, y: root.y + 10 };
  if (cdp) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [destination] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(destination.x, destination.y, { steps: 4 });
    await page.mouse.up();
  }
  await expect(surface).not.toHaveAttribute("data-world-touch-drag", "active");
  await expect(surface).toHaveAttribute("data-structure-camera", before);
  // Hit where the node was moved, rather than its original generation slot.
  await chart.evaluate((root) => root.removeAttribute("data-test-selection"));
  if (isMobile) await page.touchscreen.tap(destination.x, destination.y);
  else await page.mouse.click(destination.x, destination.y);
  await expect(chart).toHaveAttribute(
    "data-test-selection",
    JSON.stringify({ kind: "entity", id: "c" }),
  );
  // The actual relationship path follows the dragged endpoint. Pick its middle.
  const child = await point(0, 160);
  const middle = { x: (destination.x + child.x) / 2, y: (destination.y + child.y) / 2 };
  if (isMobile) await page.touchscreen.tap(middle.x, middle.y);
  else await page.mouse.click(middle.x, middle.y);
  await expect(chart).toHaveAttribute(
    "data-test-selection",
    JSON.stringify({ kind: "relationship", id: "rb" }),
  );
  // A fresh empty-space gesture must restore the native orthographic controller.
  const background = { x: root.x + 95, y: root.y };
  const panEnd = { x: background.x + 50, y: background.y };
  // Selecting a relationship opens the occurrence composer. Use unobscured
  // canvas space, and verify that the gesture actually targets the graph.
  for (const p of [background, panEnd]) {
    expect(
      await surface.evaluate(
        (element, p) => element.contains(document.elementFromPoint(p.x, p.y)),
        p,
      ),
    ).toBe(true);
  }
  if (cdp) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [background] });
    for (let step = 1; step <= 5; step++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          {
            x: background.x + ((panEnd.x - background.x) * step) / 5,
            y: background.y,
          },
        ],
      });
      await page.waitForTimeout(30);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
  } else {
    await page.mouse.move(background.x, background.y);
    await page.mouse.down();
    await page.mouse.move(panEnd.x, panEnd.y, { steps: 5 });
    await page.mouse.up();
  }
  await expect(surface).not.toHaveAttribute("data-structure-camera", before);
  await page.screenshot({ path: testInfo.outputPath("structure-interaction.png") });
  await page.locator("#story-exit").click();
  await expect(chart.locator("canvas")).toHaveCount(0);
});

test("canonical relationship preview crosses surfaces without changing selection", async ({
  page,
}) => {
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  page.on("dialog", (dialog) => dialog.accept());
  await page.locator("#import-json").setInputFiles({
    name: "emphasis.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  const timeline = page.locator("#timeline-view");
  const world = page.locator("#temporal-graph-view");
  const eventA = timeline.locator(".timeline-event[data-id='ea']");
  const eventB = timeline.locator(".timeline-event[data-id='eb']");
  await expect(eventA).toBeAttached();
  await expect(eventB).toBeAttached();
  const intent = { kind: "relationship", id: "ra" };
  await world.evaluate(
    (root, selection) =>
      root.dispatchEvent(
        new CustomEvent("worldemphasischange", {
          bubbles: true,
          cancelable: true,
          detail: { selection },
        }),
      ),
    intent,
  );
  await expect(eventA).toHaveClass(/is-emphasized/);
  await expect(eventB).not.toHaveClass(/is-emphasized/);
  await expect(eventA).not.toHaveClass(/is-selected/);

  await world.evaluate((root) =>
    root.dispatchEvent(
      new CustomEvent("worldemphasischange", {
        bubbles: true,
        cancelable: true,
        detail: { selection: null },
      }),
    ),
  );
  await expect(eventA).not.toHaveClass(/is-emphasized/);
  await expect(eventA).not.toHaveClass(/is-selected/);

  // Observe the actual lazy-loaded renderer, leaving its presentation methods in place.
  await page.evaluate(async () => {
    const moduleUrl = "/world/deck-world-surface.ts";
    const { DeckWorldSurface } = await import(moduleUrl);
    const prototype = DeckWorldSurface.prototype;
    const setEmphasis = prototype.setEmphasis;
    const setSelection = prototype.setSelection;
    prototype.setEmphasis = function (value: unknown) {
      setEmphasis.call(this, value);
      document.documentElement.dataset.testMapEmphasis = JSON.stringify(value);
    };
    prototype.setSelection = function (value: unknown) {
      setSelection.call(this, value);
      document.documentElement.dataset.testMapSelection = JSON.stringify(value);
    };
  });
  const html = page.locator("html");
  const semanticA = timeline.locator(".timeline-semantic-occurrence[data-id='ea']");
  await semanticA.evaluate((button) => button.dispatchEvent(new FocusEvent("focus")));
  await expect(eventA).toHaveClass(/is-emphasized/);
  await expect(html).toHaveAttribute("data-test-map-emphasis", JSON.stringify(intent));
  await semanticA.evaluate((button) => button.dispatchEvent(new FocusEvent("blur")));
  await expect(eventA).not.toHaveClass(/is-emphasized/);
  await expect(html).toHaveAttribute("data-test-map-emphasis", "null");

  await semanticA.evaluate((button) => {
    if (button instanceof HTMLButtonElement) button.click();
  });
  await expect(html).toHaveAttribute("data-test-map-selection", JSON.stringify(intent));
  await expect(eventA).toHaveClass(/is-selected/);
});

test("standing intervals stay in their structure, not the collapsed master timeline", async ({
  page,
}) => {
  const mixed = {
    ...project,
    relationships: [
      ...project.relationships,
      {
        id: "standing-ownership",
        subjectId: "a",
        predicate: "owns",
        objectId: "b",
        itemIds: [],
        time: {
          type: "interval",
          start: { value: "2010-01-01", precision: "day" },
          end: { value: "2015-01-01", precision: "day" },
        },
      },
      {
        id: "linked-ownership",
        subjectId: "a",
        predicate: "owns",
        objectId: "b",
        itemIds: ["ea"],
        time: {
          type: "interval",
          start: { value: "2010-01-01", precision: "day" },
          end: { value: "2012-01-01", precision: "day" },
        },
      },
      {
        id: "standing-other",
        subjectId: "c",
        predicate: "owns",
        objectId: "d",
        itemIds: [],
        time: {
          type: "interval",
          start: { value: "2020-01-01", precision: "day" },
          end: null,
          openEnd: true,
        },
      },
      {
        id: "context-period",
        subjectId: "a",
        predicate: "advises",
        objectId: "c",
        itemIds: [],
        time: {
          type: "interval",
          start: { value: "2010-02-01", precision: "day" },
          end: { value: "2013-01-01", precision: "day" },
        },
      },
    ],
  };
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  page.on("dialog", (dialog) => dialog.accept());
  await page.locator("#import-json").setInputFiles({
    name: "standing.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(mixed)),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  const card = (id: string) =>
    page.locator(`.timeline-event[data-id="${id}"], .timeline-range-segment[data-id="${id}"]`);
  const band = (id: string) =>
    page.locator(`.timeline-relation-segment[data-relationship-id="${id}"]`);
  await expect(card("standing-ownership")).toHaveCount(0);
  await expect(band("standing-ownership")).toHaveCount(0);
  await expect(band("linked-ownership")).toHaveCount(0);
  await expect(card("ea")).toHaveCount(1);
  await expect(card("standing-other")).toHaveCount(0);
  await expect(card("context-period")).toHaveCount(0);
  await page.locator("#toggle-periods").evaluate((el) => (el as HTMLElement).click());
  await expect(card("standing-ownership")).toHaveCount(0);
  await expect(band("linked-ownership")).toHaveCount(0);
  await expect(card("context-period")).not.toHaveCount(0);
  await page.getByRole("button", { name: "Structure A", exact: true }).click();
  await expect(card("standing-ownership")).not.toHaveCount(0);
  await expect(band("linked-ownership")).toHaveAttribute("aria-hidden", "false");
  await page.locator("#story-chart").evaluate((root) => {
    root.dispatchEvent(
      new CustomEvent("worldemphasischange", {
        bubbles: true,
        cancelable: true,
        detail: { selection: { kind: "relationship", id: "linked-ownership" } },
      }),
    );
  });
  await expect(band("linked-ownership")).toHaveClass(/is-emphasized/);
  await expect(band("linked-ownership")).toHaveAttribute("aria-pressed", "false");

  await expect(card("standing-other")).toHaveCount(0);
  await expect(card("context-period")).toHaveCount(0);
  await page.locator("#story-exit").click();
  await expect(card("standing-ownership")).toHaveCount(0);
  await expect(band("linked-ownership")).toHaveCount(0);
});

test("dense structure rail exposes overflow members without adding hidden periods to master", async ({
  page,
}, testInfo) => {
  const dense = {
    ...project,
    // Five distinct chart-owned standing facts, not contextual actions or duplicates.
    entities: [
      ...project.entities,
      ...Array.from({ length: 5 }, (_, index) => ({
        id: `rail-target-${index}`,
        type: "organization",
        name: `Rail company ${index}`,
      })),
    ],
    stories: project.stories.map((story) =>
      story.id === "sa"
        ? {
            ...story,
            extensions: {
              graph: {
                ...story.extensions.graph,
                entityIds: [
                  ...story.extensions.graph.entityIds,
                  ...Array.from({ length: 5 }, (_, index) => `rail-target-${index}`),
                ],
              },
            },
          }
        : story,
    ),
    relationships: [
      ...project.relationships,
      ...Array.from({ length: 5 }, (_, index) => ({
        id: `rail-${index}`,
        subjectId: "a",
        predicate: "owns",
        objectId: `rail-target-${index}`,
        itemIds: [],
        time: {
          type: "interval",
          start: { value: "2010-01-01", precision: "day" },
          end: { value: "2010-02-01", precision: "day" },
        },
      })),
    ],
  };
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  page.on("dialog", (dialog) => dialog.accept());
  await page.locator("#import-json").setInputFiles({
    name: "rail.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(dense)),
  });
  const timeline = page.locator("#timeline-view");
  await expect(timeline.locator("[data-relationship-overflow]")).toHaveCount(0);
  if ((page.viewportSize()?.width ?? 0) >= 1000) {
    // At desktop widths the project name and the view navigation should share
    // the same line, rather than a second overlapping strip.
    const header = await timeline.evaluate((root) => {
      const titleElement = root.querySelector(".timeline-project-title");
      const stripElement = root.querySelector(".story-strip");
      if (!titleElement || !stripElement) throw new Error("Missing desktop navigation");
      const title = titleElement.getBoundingClientRect();
      const strip = stripElement.getBoundingClientRect();
      return {
        titleRight: title.right,
        stripLeft: strip.left,
        titleTop: title.top,
        stripBottom: strip.bottom,
        titleBottom: title.bottom,
        stripTop: strip.top,
      };
    });
    expect.soft(header.titleRight).toBeLessThanOrEqual(header.stripLeft);
    expect.soft(header.titleTop).toBeLessThan(header.stripBottom);
    expect.soft(header.titleBottom).toBeGreaterThan(header.stripTop);
  }
  await page.getByRole("button", { name: "Structure A", exact: true }).click();
  const overflow = timeline.locator("[data-relationship-overflow]").first();
  await expect(overflow).toBeVisible();
  // A group covering a long time range is a chooser, not a duration bar.
  // Zoom until the underlying overlapping interval occupies most of the axis.
  await timeline.evaluate((root) => {
    const controller = (
      root as HTMLElement & {
        ensureTimelineController(): {
          viewport: { start: number; end: number };
          commitInteraction(): void;
        };
      }
    ).ensureTimelineController();
    controller.viewport = {
      start: Date.UTC(2009, 11, 26),
      end: Date.UTC(2010, 1, 7),
    };
    controller.commitInteraction();
  });
  const chip = await overflow.boundingBox();
  if (!chip) throw new Error("Missing overflow chip");
  const landscape = (await timeline.getAttribute("data-orientation")) === "landscape";
  expect(landscape ? chip.width : chip.height).toBeLessThanOrEqual(45);
  // Calendar endpoints and the relationship rail occupy separate cross-axis lanes,
  // even when an overflow group occurs at the first or last visible date.
  const geometry = await timeline.evaluate((root) => {
    const railElement = root.querySelector(".timeline-relation-zone");
    if (!railElement) throw new Error("Missing relationship rail");
    const rail = railElement.getBoundingClientRect();
    const anchors = [...root.querySelectorAll(".timeline-viewport-date-anchor")];
    const horizontal = root.getAttribute("data-orientation") === "landscape";
    return anchors.map((anchor) => {
      const r = anchor.getBoundingClientRect();
      return horizontal ? r.top - rail.bottom : r.left - rail.right;
    });
  });
  expect.soft(geometry.every((gap) => gap >= 2)).toBe(true);
  if (landscape) {
    const ticks = await timeline.evaluate((root) => {
      const rail = root.querySelector(".timeline-relation-zone")?.getBoundingClientRect();
      if (!rail) throw new Error("Missing rail");
      return [...root.querySelectorAll(".timeline-tick-label")]
        .filter(
          (label) =>
            label.getClientRects().length > 0 && getComputedStyle(label).visibility !== "hidden",
        )
        .map((label) => rail.top - label.getBoundingClientRect().bottom);
    });
    expect(ticks.length).toBeGreaterThan(0);
    expect(Math.min(...ticks)).toBeGreaterThanOrEqual(2);
  }
  const access = page.getByRole("button", { name: "Relationships in view", exact: true });
  await expect(access).toBeVisible();
  // The compact marker opens the actual members. Where desktop space permits,
  // the chooser belongs above the occurrence cards, not on top of them.
  await overflow.click();
  const groupedMembers = page.locator(".timeline-cluster-members [data-relationship-member-id]");
  await expect(groupedMembers).toHaveCount(Number((await overflow.textContent())?.slice(1)));
  const viewportSize = page.viewportSize();
  if (viewportSize && viewportSize.width >= 1000 && viewportSize.height >= 650 && landscape) {
    const cardOverlaps = await page.evaluate(() => {
      const tray = document.querySelector(".timeline-cluster-members")?.getBoundingClientRect();
      if (!tray) throw new Error("Missing overflow chooser");
      return [
        ...document.querySelectorAll(".timeline-event:not([hidden]) .timeline-event-terminal"),
      ]
        .map((card) => card.getBoundingClientRect())
        .filter(
          (card) =>
            card.width > 0 &&
            card.height > 0 &&
            card.left < tray.right &&
            card.right > tray.left &&
            card.top < tray.bottom &&
            card.bottom > tray.top,
        ).length;
    });
    expect(cardOverlaps).toBe(0);
  }
  await page.keyboard.press("Escape");
  await expect(overflow).toBeFocused();
  await access.click();
  const trayBounds = await page.locator(".timeline-cluster-members").boundingBox();
  const railBounds = await timeline.locator(".timeline-relation-zone").boundingBox();
  expect(trayBounds).not.toBeNull();
  expect(railBounds).not.toBeNull();
  if (
    trayBounds &&
    railBounds &&
    (await timeline.getAttribute("data-orientation")) === "landscape"
  ) {
    expect.soft(trayBounds.y + trayBounds.height).toBeLessThanOrEqual(railBounds.y - 2);
  }
  const allMembers = page.locator(".timeline-cluster-members [data-relationship-member-id]");
  for (let index = 0; index < 5; index += 1) {
    await expect(
      allMembers.and(page.locator(`[data-relationship-member-id="rail-${index}"]`)),
    ).toHaveCount(1);
  }
  // Titles and date notation have distinct typographic roles; preserve the
  // complete accessible label and a comfortable pointer/touch target.
  const first = allMembers.and(page.locator('[data-relationship-member-id="rail-0"]'));
  const name = first.locator(".timeline-member-title");
  const metadata = first.locator(".timeline-member-meta");
  await expect(name).toHaveText("Company a owns Rail company 0");
  await expect(metadata).toContainText("2010-01-01/2010-02-01");
  const typography = await first.evaluate((row) => {
    const title = row.querySelector(".timeline-member-title");
    const date = row.querySelector(".timeline-member-meta");
    if (!title || !date) throw new Error("Missing relationship member typography");
    return {
      title: parseFloat(getComputedStyle(title).fontSize),
      date: parseFloat(getComputedStyle(date).fontSize),
      root: parseFloat(getComputedStyle(document.documentElement).fontSize),
    };
  });
  expect(typography.title).toBeLessThan(typography.root);
  expect(typography.date).toBeLessThan(typography.title);
  const firstBounds = await allMembers.first().boundingBox();
  expect(firstBounds?.height).toBeGreaterThanOrEqual(44);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(allMembers.first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("relationship-access-dark.png") });
  await page.emulateMedia({ colorScheme: "light" });
  await page.keyboard.press("Escape");
  await expect(access).toBeFocused();
  await expect(access).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#presentation-stage")).toHaveAttribute(
    "data-display-mode",
    "structures",
  );
  await overflow.click();
  const tray = page.locator(".timeline-cluster-members");
  await expect(tray.locator("[data-relationship-member-id]")).toHaveCount(2);
  await tray.locator("[data-relationship-member-id]").first().click();
  await expect(tray).toHaveCount(0);
});

test("a failed structure surface is disposed and the next structure can recover", async ({
  page,
}) => {
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  page.on("dialog", (dialog) => dialog.accept());
  await page.locator("#import-json").setInputFiles({
    name: "structures.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    document.documentElement.dataset.testBlockGraphics = "true";
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value(this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        if (
          document.documentElement.dataset.testBlockGraphics &&
          /^(?:experimental-)?webgl2?$/.test(type)
        )
          return null;
        return Reflect.apply(original, this, [type, ...args]);
      },
    });
  });
  const chart = page.locator("#story-chart");
  await page.getByRole("button", { name: "Structure A", exact: true }).click();
  await expect(chart.locator(".story-chart-canvas")).toHaveAttribute(
    "data-world-renderer-state",
    "failed",
  );
  await expect(chart.getByRole("alert")).toContainText("Graphics unavailable");
  await expect(page.locator("#timeline-surface")).toBeVisible();
  await page.locator("#story-exit").click();
  await expect(chart.locator(".world-renderer-notice")).toHaveCount(0);
  await page.evaluate(() => delete document.documentElement.dataset.testBlockGraphics);
  await page.getByRole("button", { name: "Structure B", exact: true }).click();
  await expect(chart.locator(".story-chart-canvas")).toHaveAttribute(
    "data-world-renderer-state",
    "ready",
  );
  await expect(chart.locator(".world-renderer-notice")).toHaveCount(0);
  await expect(page.locator("#timeline-surface")).toBeVisible();
});

test("radial structure imports and selects its center", async ({ page, isMobile }, testInfo) => {
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  page.on("dialog", (dialog) => dialog.accept());
  const radial = {
    ...project,
    relationships: [
      ...project.relationships,
      { id: "shared-role", subjectId: "a", predicate: "manages", objectId: "b", itemIds: ["ea"] },
      { id: "second-spoke", subjectId: "a", predicate: "owns", objectId: "c", itemIds: ["ea"] },
      { id: "third-spoke", subjectId: "a", predicate: "owns", objectId: "d", itemIds: ["ea"] },
    ],
    stories: [
      ...project.stories,
      {
        id: "radial",
        title: "Office structure",
        itemIds: ["ea"],
        extensions: {
          graph: {
            layout: "radial",
            centerId: "a",
            entityIds: ["a", "b", "c", "d"],
            descent: ["owns", "manages"],
          },
        },
      },
    ],
  };
  await page.locator("#import-json").setInputFiles({
    name: "radial.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(radial)),
  });
  await page
    .getByRole("group", { name: "Structures", exact: true })
    .getByRole("button", { name: "Office structure", exact: true })
    .click();
  const chart = page.locator("#story-chart");
  const surface = chart.locator(".story-chart-canvas");
  await expect(surface).toHaveAttribute("data-world-renderer", "webgl");
  await expect(page.locator("#timeline-surface")).toBeVisible();
  await chart.evaluate((root) =>
    root.addEventListener("worldselectionchange", (event) => {
      root.setAttribute(
        "data-test-selection",
        JSON.stringify((event as CustomEvent).detail.selection),
      );
    }),
  );
  const bounds = await surface.boundingBox();
  const cameraData = await surface.getAttribute("data-structure-camera");
  if (!bounds || !cameraData) throw new Error("Missing radial chart surface");
  const camera = JSON.parse(cameraData);
  const x = bounds.x + bounds.width / 2 - camera.target[0] * 2 ** camera.zoom;
  const y = bounds.y + bounds.height / 2 - camera.target[1] * 2 ** camera.zoom;
  await expect(async () => {
    if (isMobile) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await expect(chart).toHaveAttribute(
      "data-test-selection",
      JSON.stringify({ kind: "entity", id: "a" }),
      { timeout: 500 },
    );
  }).toPass();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(chart.locator("canvas").first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("radial-structure-dark.png") });
});
