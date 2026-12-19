import { expect, test } from "@playwright/test";
import { longPress, waitForQuietMainThread } from "../support/touch-gestures.ts";

const PHONE_PORTRAIT = { width: 390, height: 844 };
const PHONE_LANDSCAPE = { width: 844, height: 390 };
const TABLET_LANDSCAPE = { width: 1024, height: 768 };
const DESKTOP_LANDSCAPE = { width: 1440, height: 900 };

async function expectInsideViewport(locator, viewport, tolerance = 2) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  if (!box) throw new Error("Visible element has no bounding box.");
  expect(box.x).toBeGreaterThanOrEqual(-tolerance);
  expect(box.y).toBeGreaterThanOrEqual(-tolerance);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + tolerance);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + tolerance);
  return box;
}

async function expectVisibleChronology(page, viewport) {
  const surface = page.locator(".timeline-surface");
  const surfaceBox = await surface.boundingBox();
  expect(surfaceBox).not.toBeNull();
  if (!surfaceBox) throw new Error("Timeline surface has no live bounds.");

  const intersectsViewport = (box) => {
    if (!box || box.width <= 0 || box.height <= 0) return false;
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    return centerX >= 0 && centerX <= viewport.width && centerY >= 0 && centerY <= viewport.height;
  };
  const intersectsLiveSurface = (box) => {
    if (!intersectsViewport(box)) return false;
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    return (
      centerX >= surfaceBox.x &&
      centerX <= surfaceBox.x + surfaceBox.width &&
      centerY >= surfaceBox.y &&
      centerY <= surfaceBox.y + surfaceBox.height
    );
  };

  const terminals = page.locator(
    ".timeline-event:not(.timeline-cluster):not(.is-buffered) .timeline-event-terminal:visible",
  );
  const terminalCount = await terminals.count();
  expect(terminalCount).toBeGreaterThan(0);

  let readableOccurrenceFound = false;
  for (let index = 0; index < terminalCount; index += 1) {
    const copy = terminals.nth(index).locator(".timeline-event-copy");
    const titleNode = copy.locator("strong");
    const title = (await titleNode.textContent())?.trim() ?? "";
    if (!title || !(await copy.isVisible())) continue;
    if (intersectsViewport(await titleNode.boundingBox())) {
      readableOccurrenceFound = true;
      break;
    }
  }
  expect(readableOccurrenceFound).toBeTruthy();

  // Retained temporal context may keep overscan labels alive outside the live
  // camera. Certification requires at least one label intersecting the current
  // surface, not that every retained DOM label be in the viewport.
  const temporalContext = page.locator(
    ".timeline-tick-label:visible, .timeline-viewport-date-current:visible",
  );
  const contextCount = await temporalContext.count();
  expect(contextCount).toBeGreaterThan(0);
  let readableContextFound = false;
  for (let index = 0; index < contextCount; index += 1) {
    if (intersectsLiveSurface(await temporalContext.nth(index).boundingBox())) {
      readableContextFound = true;
      break;
    }
  }
  expect(readableContextFound).toBeTruthy();
}

async function expectNoPrimaryDocumentScroll(page, viewport) {
  const dimensions = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(viewport.width + 2);
  expect(dimensions.scrollHeight).toBeLessThanOrEqual(viewport.height + 2);
}

async function toggleTimelineOrientation(page) {
  const orientationToggle = page.locator("#timeline-orientation-toggle");
  await expect(orientationToggle).toBeVisible();
  await orientationToggle.click();
}

async function ensureTimelineOrientation(page, orientation) {
  const root = page.locator("#timeline-view");
  const current = await root.getAttribute("data-orientation");
  if (current !== orientation) await toggleTimelineOrientation(page);
  await expect(root).toHaveAttribute("data-orientation", orientation);

  const dock = page.locator(".app-tool-dock");
  const surface = page.locator(".timeline-surface");
  await expect
    .poll(async () => {
      const [dockBox, surfaceBox] = await Promise.all([dock.boundingBox(), surface.boundingBox()]);
      if (!dockBox || !surfaceBox) return false;
      return surfaceBox.y + surfaceBox.height <= dockBox.y + 3;
    })
    .toBe(true);
}

test.describe("Mobile-first Timeline layout contracts", () => {
  test("phone portrait keeps the horizontal timeline on the edge and reserves one readable chronology lane", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE_PORTRAIT);
    await page.goto("/lum/");
    await ensureTimelineOrientation(page, "landscape");

    const timeline = page.locator("#timeline-view");
    const surface = page.locator(".timeline-surface");
    const world = page.locator("#presentation-stage > .graph-lens:not([hidden])");
    const dock = page.locator(".app-tool-dock");

    const timelineBox = await expectInsideViewport(timeline, PHONE_PORTRAIT);
    const surfaceBox = await expectInsideViewport(surface, PHONE_PORTRAIT);
    const worldBox = await expectInsideViewport(world, PHONE_PORTRAIT);
    const dockBox = await expectInsideViewport(dock, PHONE_PORTRAIT);

    expect(timelineBox.width).toBeGreaterThan(PHONE_PORTRAIT.width * 0.9);
    expect(timelineBox.height).toBeGreaterThan(PHONE_PORTRAIT.height * 0.8);
    expect(surfaceBox.width).toBeGreaterThan(PHONE_PORTRAIT.width * 0.9);
    // The compact rail reserves one card lane plus the calendar/relationship
    // clearance. It is still bounded to 30% of the tall portrait viewport.
    const expectedRailHeight = Math.max(132, Math.min(248, PHONE_PORTRAIT.height * 0.3));
    expect(surfaceBox.height).toBeLessThanOrEqual(PHONE_PORTRAIT.height * 0.31);
    expect(worldBox.height).toBeGreaterThan(PHONE_PORTRAIT.height * 0.6);
    expect(Math.abs(surfaceBox.height - expectedRailHeight)).toBeLessThanOrEqual(2);
    expect(Math.abs(surfaceBox.y + surfaceBox.height - dockBox.y)).toBeLessThanOrEqual(3);

    // World and chronology meet at one shared edge, and the world receives
    // the usable area that is not reserved by the compact rail.
    expect(Math.abs(worldBox.y + worldBox.height - surfaceBox.y)).toBeLessThanOrEqual(3);
    expect(Math.abs(worldBox.height + surfaceBox.height - dockBox.y)).toBeLessThanOrEqual(3);

    const axisBox = await page.locator(".timeline-axis").boundingBox();
    expect(axisBox).not.toBeNull();
    if (!axisBox) throw new Error("Landscape timeline axis has no bounds.");
    const axisRatio = (axisBox.y - surfaceBox.y) / surfaceBox.height;
    expect(axisRatio).toBeGreaterThan(0.35);
    expect(axisRatio).toBeLessThanOrEqual(0.58);

    await expectVisibleChronology(page, PHONE_PORTRAIT);
    await expectNoPrimaryDocumentScroll(page, PHONE_PORTRAIT);
  });

  test("phone landscape retains a major readable chronology surface without page scrolling", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE_LANDSCAPE);
    await page.goto("/lum/");

    const timeline = page.locator("#timeline-view");
    const surface = page.locator(".timeline-surface");
    const dock = page.locator(".app-tool-dock");

    const timelineBox = await expectInsideViewport(timeline, PHONE_LANDSCAPE);
    const surfaceBox = await expectInsideViewport(surface, PHONE_LANDSCAPE);
    const dockBox = await expectInsideViewport(dock, PHONE_LANDSCAPE);

    expect(timelineBox.width).toBeGreaterThan(PHONE_LANDSCAPE.width * 0.9);
    expect(timelineBox.height).toBeGreaterThan(PHONE_LANDSCAPE.height * 0.8);
    expect(surfaceBox.width).toBeGreaterThan(PHONE_LANDSCAPE.width * 0.9);
    // A physically short viewport keeps an even tighter bottom rail.
    expect(surfaceBox.height).toBeGreaterThanOrEqual(150);
    expect(surfaceBox.height).toBeLessThanOrEqual(190);
    expect(Math.abs(surfaceBox.y + surfaceBox.height - dockBox.y)).toBeLessThanOrEqual(3);

    await expectVisibleChronology(page, PHONE_LANDSCAPE);
    await expectNoPrimaryDocumentScroll(page, PHONE_LANDSCAPE);
  });

  test("bottom navigation is one direct, uniform toolbar in every timeline orientation", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE_PORTRAIT);
    await page.goto("/lum/");
    await expect(page.locator("#timeline-view")).toBeVisible();

    for (const { viewport, orientation } of [
      { viewport: PHONE_PORTRAIT, orientation: "portrait" },
      { viewport: PHONE_LANDSCAPE, orientation: "landscape" },
      { viewport: TABLET_LANDSCAPE, orientation: "landscape" },
      { viewport: DESKTOP_LANDSCAPE, orientation: "landscape" },
    ]) {
      await page.setViewportSize(viewport);
      await ensureTimelineOrientation(page, orientation);

      const dock = page.locator(".app-tool-dock");
      const titleBar = page.locator(".timeline-project-heading");
      const surface = page.locator(".timeline-surface");
      const actions = dock.locator(".app-footer-actions > .app-tool");
      const view = dock.locator("#timeline-view-controls");
      await expect(actions).toHaveCount(4);
      await expect(view).toBeVisible();
      await expect(dock.locator("#timeline-view-controls-toggle")).toHaveCount(0);
      await expect(dock.locator("#occurrence-composer-toggle")).toHaveCount(0);

      const dockBox = await expectInsideViewport(dock, viewport);
      const titleBox = await expectInsideViewport(titleBar, viewport);
      const surfaceBox = await expectInsideViewport(surface, viewport);

      for (const selector of [
        "#project-menu-toggle",
        "#editor-toggle",
        "#suggest-change-toggle",
        "#timeline-browser-toggle",
        "#timeline-orientation-toggle",
        "#presentation-fullscreen-toggle",
        "#timeline-auto-toggle",
      ]) {
        await expect(dock.locator(selector)).toHaveCount(1);
      }

      const visibleFooterButtons = dock.locator(
        ":scope > .app-footer-actions > button:visible, :scope > .app-footer-view button:visible",
      );
      const visibleFooterButtonCount = await visibleFooterButtons.count();
      expect(visibleFooterButtonCount).toBeGreaterThanOrEqual(8);
      for (let index = 0; index < visibleFooterButtonCount; index += 1) {
        const buttonBox = await visibleFooterButtons.nth(index).boundingBox();
        expect(buttonBox).not.toBeNull();
        if (!buttonBox) throw new Error("Visible footer button has no bounds.");
        expect(Math.abs(buttonBox.width - 44)).toBeLessThanOrEqual(1);
        expect(Math.abs(buttonBox.height - 44)).toBeLessThanOrEqual(1);
      }

      await expect(view.locator("#timeline-view-toolbar")).toBeVisible();
      await expect(view.locator(".world-camera-controls")).toBeVisible();
      await expect(view.locator(".world-layout-controls .world-layout-control")).toHaveCount(2);
      await expect(view.locator("#investigation-workspace-toggle")).toBeVisible();

      const dockMetrics = await dock.evaluate((element) => ({
        display: getComputedStyle(element).display,
        overflowX: getComputedStyle(element).overflowX,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      }));
      if (viewport.width < 700) {
        expect(dockMetrics.display).toBe("flex");
        expect(dockMetrics.overflowX).toBe("auto");
        expect(dockMetrics.scrollWidth).toBeGreaterThan(dockMetrics.clientWidth);
      }

      expect(dockBox.x).toBeLessThanOrEqual(2);
      expect(dockBox.width).toBeGreaterThanOrEqual(viewport.width - 4);
      expect(dockBox.height).toBeGreaterThanOrEqual(56);
      expect(dockBox.height).toBeLessThan(120);
      expect(dockBox.y + dockBox.height).toBeGreaterThanOrEqual(viewport.height - 2);
      expect(surfaceBox.y + surfaceBox.height).toBeLessThanOrEqual(dockBox.y + 3);
      expect(titleBox.y + titleBox.height).toBeLessThanOrEqual(dockBox.y - 4);

      await page.locator("#app-shell").evaluate((shell) => {
        shell.setAttribute("data-graph-open", "false");
      });
      await expect
        .poll(async () => {
          const [nextDockBox, nextSurfaceBox] = await Promise.all([
            dock.boundingBox(),
            surface.boundingBox(),
          ]);
          if (!nextDockBox || !nextSurfaceBox) return false;
          return nextSurfaceBox.y + nextSurfaceBox.height <= nextDockBox.y + 3;
        })
        .toBe(true);
    }
  });

  for (const { label, viewport, orientation } of [
    { label: "phone portrait", viewport: PHONE_PORTRAIT, orientation: "portrait" },
    { label: "phone landscape", viewport: PHONE_LANDSCAPE, orientation: "landscape" },
    { label: "tablet landscape", viewport: TABLET_LANDSCAPE, orientation: "landscape" },
    { label: "desktop landscape", viewport: DESKTOP_LANDSCAPE, orientation: "landscape" },
  ] as const) {
    test(`utility sheets and Project popover stay reachable in ${label}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/lum/");
      await ensureTimelineOrientation(page, orientation);

      const stage = page.locator("#presentation-stage");
      const baselineStage = await stage.boundingBox();
      expect(baselineStage).not.toBeNull();
      if (!baselineStage) throw new Error("Presentation stage has no live bounds.");

      await page.locator("#editor-toggle").click();
      const editorBox = await expectInsideViewport(page.locator("#control-panel"), viewport);
      if (viewport.width >= 760) {
        expect(editorBox.width).toBeLessThan(viewport.width * 0.6);
      } else {
        expect(editorBox.width).toBeGreaterThan(viewport.width * 0.9);
      }
      await expect(page.locator("#timeline-orientation-toggle")).toBeDisabled();
      await page.locator("#control-panel-close").click();

      await page.locator("#timeline-browser-toggle").click();
      await expectInsideViewport(page.locator("#timeline-browser-sheet"), viewport);
      await expectInsideViewport(page.locator("#timeline-browser-close"), viewport);
      const browserStage = await stage.boundingBox();
      expect(browserStage).not.toBeNull();
      if (!browserStage) throw new Error("Presentation stage disappeared under Browse.");
      expect(Math.abs(browserStage.width - baselineStage.width)).toBeLessThanOrEqual(2);
      expect(Math.abs(browserStage.height - baselineStage.height)).toBeLessThanOrEqual(2);
      await expect(page.locator("#timeline-orientation-toggle")).toBeDisabled();
      await page.locator("#timeline-browser-close").click();

      const projectButton = page.locator("#project-menu-toggle");
      await projectButton.click();
      const projectMenu = page.locator("#project-menu:popover-open");
      await expectInsideViewport(projectMenu, viewport);
      await expect(projectMenu).toHaveAttribute("data-anchor-placement", "above");
      await expect(projectButton).toHaveAttribute("aria-expanded", "true");
      await page.keyboard.press("Escape");
      await expect(projectButton).toHaveAttribute("aria-expanded", "false");

      const viewControls = page.locator("#timeline-view-controls");
      await expect(viewControls).toBeVisible();
      await expect(viewControls.locator("#timeline-view-toolbar")).toBeVisible();
      await expect(viewControls.locator(".world-camera-controls")).toBeVisible();
    });
  }

  test("World edge routing starts and resets to Straight", async ({ page }) => {
    await page.setViewportSize(DESKTOP_LANDSCAPE);
    await page.goto("/lum/");

    await ensureTimelineOrientation(page, "landscape");
    const dagButton = page.getByRole("button", { name: "Arrange relationships", exact: true });
    await expect(dagButton).toHaveAttribute("aria-controls", "world-dag-layout-inspector");
    await dagButton.focus();
    await page.keyboard.press("ArrowDown");
    const dagPanel = page.locator("#world-dag-layout-inspector:popover-open");
    const edgeRouting = dagPanel.getByLabel("Edge routing");
    await expect(edgeRouting).toHaveValue("straight");
    await edgeRouting.selectOption({ label: "D3 routed" });
    await expect(edgeRouting).toHaveValue("routed");
    await dagPanel.getByRole("button", { name: "Reset" }).click();
    await expect(edgeRouting).toHaveValue("straight");
  });

  test("D3 layout buttons disclose advanced controls by keyboard and long press", async ({
    page,
    isMobile,
  }) => {
    await page.setViewportSize(DESKTOP_LANDSCAPE);
    await page.goto("/lum/");
    await ensureTimelineOrientation(page, "landscape");

    const layoutButtons = page.locator(".world-layout-controls .world-layout-control");
    await expect(layoutButtons).toHaveCount(2);
    const dagButton = layoutButtons.nth(0);
    const forceButton = layoutButtons.nth(1);

    await dagButton.focus();
    await page.keyboard.press("ArrowDown");
    const dagPanel = page.locator("#world-dag-layout-inspector:popover-open");
    await expect(dagPanel).toBeVisible();
    await expect(dagButton).toHaveAttribute("aria-expanded", "true");
    const strategy = dagPanel.getByLabel("Sugiyama strategy");
    await expect(strategy).toBeVisible();
    await expect(
      strategy.locator("option", { hasText: "Longest path + optimal decross" }),
    ).toHaveCount(1);
    await expect(strategy.locator("option", { hasText: "Simplex + two-layer" })).toHaveCount(1);
    await expect(dagPanel).toContainText("Sugiyama · layered");
    await expect(dagPanel).toContainText("Zherebko · linear");
    await expect(dagPanel).toContainText("Grid · topological");
    await expect(dagPanel).toContainText("Quadratic");
    await expect(dagPanel).toContainText("Curved");
    await expect(dagPanel).toContainText("Orthogonal");
    await page.keyboard.press("Escape");
    await expect(dagButton).toHaveAttribute("aria-expanded", "false");

    const box = await forceButton.boundingBox();
    expect(box).not.toBeNull();
    if (!box) throw new Error("D3 force button has no live bounds.");
    const forcePanel = page.locator("#world-force-layout-inspector:popover-open");
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    if (isMobile) {
      await waitForQuietMainThread(page);
      await longPress(page, point, 600);
    } else {
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
      await page.waitForTimeout(550);
      await expect(forcePanel).toBeVisible();
      await page.mouse.up();
    }
    await expect(forcePanel).toBeVisible();
    await expect(forceButton).toHaveAttribute("aria-expanded", "true");
    await expect(forcePanel).toContainText("Center force");
    await expect(forcePanel).toContainText("Center strength");
    await expect(forcePanel).toContainText("Collide force");
    await expect(forcePanel).toContainText("Collision strength");
    await expect(forcePanel).toContainText("Connectivity clearance");
    await expect(forcePanel).toContainText("Link force");
    await expect(forcePanel).toContainText("Link strength");
    await expect(forcePanel).toContainText("Link distance ×");
    await expect(forcePanel).toContainText("Link passes");
    await expect(forcePanel).toContainText("Collision radius");
    await expect(forcePanel).toContainText("Rendered node + border · fixed");
    await page.keyboard.press("Escape");
    await expect(forceButton).toHaveAttribute("aria-expanded", "false");
  });

  test("desktop footer keeps primary and spatial controls on one toolbar", async ({ page }) => {
    await page.setViewportSize(DESKTOP_LANDSCAPE);
    await page.goto("/lum/");
    await ensureTimelineOrientation(page, "landscape");

    const dock = page.locator(".app-tool-dock.app-footer-bar");
    const actions = dock.locator(".app-footer-actions");
    const composer = dock.locator("#occurrence-composer");
    const view = dock.locator("#timeline-view-controls");
    const firstViewControl = view
      .locator("button:visible, .toolbar-compound-control:visible")
      .first();
    const [dockBox, actionsBox, composerBox, viewBox, firstViewControlBox] = await Promise.all([
      dock.boundingBox(),
      actions.boundingBox(),
      composer.boundingBox(),
      view.boundingBox(),
      firstViewControl.boundingBox(),
    ]);
    expect(dockBox).not.toBeNull();
    expect(actionsBox).not.toBeNull();
    expect(composerBox).not.toBeNull();
    expect(viewBox).not.toBeNull();
    expect(firstViewControlBox).not.toBeNull();
    if (!dockBox || !actionsBox || !composerBox || !viewBox || !firstViewControlBox) {
      throw new Error("Desktop command dock has no live bounds.");
    }

    await expect(actions.locator(":scope > .app-tool")).toHaveCount(4);
    await expect(dock.locator("#timeline-view-controls-toggle")).toHaveCount(0);
    await expect(dock.locator(".app-footer-timeline")).toHaveCount(0);
    await expect(view).toBeVisible();
    await expect(view.locator(".world-camera-controls")).toBeVisible();
    await expect(view.locator("#timeline-view-toolbar")).toBeVisible();
    expect(viewBox.y).toBeGreaterThanOrEqual(dockBox.y - 1);
    expect(viewBox.y + viewBox.height).toBeLessThanOrEqual(dockBox.y + dockBox.height + 1);

    const composerEnd = composerBox.x + composerBox.width;
    const actionsEnd = actionsBox.x + actionsBox.width;
    expect(composerBox.x - actionsEnd).toBeGreaterThanOrEqual(-1);
    expect(composerBox.x - actionsEnd).toBeLessThanOrEqual(20);
    expect(firstViewControlBox.x - composerEnd).toBeGreaterThanOrEqual(-1);
    expect(firstViewControlBox.x - composerEnd).toBeLessThanOrEqual(24);
  });

  test("orientation changes retain rendered occurrence identity and update control semantics", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE_LANDSCAPE);
    await page.goto("/lum/");

    const root = page.locator("#timeline-view");
    const terminal = page
      .locator(".timeline-event:not(.timeline-cluster) .timeline-event-terminal:visible")
      .first();
    await expect(terminal).toBeVisible();

    await terminal.evaluate((element) => {
      element
        .closest(".timeline-event")
        ?.setAttribute("data-layout-retained-identity", "occurrence");
    });

    const before = await root.getAttribute("data-orientation");
    if (before !== "portrait" && before !== "landscape") {
      throw new Error(`Unexpected timeline orientation: ${String(before)}`);
    }

    await toggleTimelineOrientation(page);
    const after = before === "portrait" ? "landscape" : "portrait";
    await expect(root).toHaveAttribute("data-orientation", after);
    await expect(root.locator('[data-layout-retained-identity="occurrence"]')).toHaveCount(1);
    await expect(page.locator("#timeline-zoom-level")).toHaveAttribute(
      "aria-orientation",
      "horizontal",
    );

    await toggleTimelineOrientation(page);
    await expect(root).toHaveAttribute("data-orientation", before);
    await expect(root.locator('[data-layout-retained-identity="occurrence"]')).toHaveCount(1);
  });

  test("tablet landscape keeps timeline and graph simultaneously usable", async ({ page }) => {
    await page.setViewportSize(TABLET_LANDSCAPE);
    await page.goto("/lum/");

    const timeline = page.locator("#timeline-view");
    const surface = page.locator(".timeline-surface");
    const graph = page.locator(".temporal-graph-canvas");

    const timelineBox = await expectInsideViewport(timeline, TABLET_LANDSCAPE);
    const surfaceBox = await expectInsideViewport(surface, TABLET_LANDSCAPE);
    const graphBox = await graph.boundingBox();
    expect(graphBox).not.toBeNull();

    expect(timelineBox.width).toBeGreaterThan(TABLET_LANDSCAPE.width * 0.6);
    expect(timelineBox.height).toBeGreaterThan(TABLET_LANDSCAPE.height * 0.5);
    // Only one card lane is reserved; later lanes may project over the graph.
    expect(surfaceBox.height).toBeGreaterThanOrEqual(154);
    expect(surfaceBox.height).toBeLessThanOrEqual(186);
    expect(graphBox?.height ?? 0).toBeGreaterThan(TABLET_LANDSCAPE.height * 0.52);
    await expectVisibleChronology(page, TABLET_LANDSCAPE);
    await expectNoPrimaryDocumentScroll(page, TABLET_LANDSCAPE);
  });
  test("Project menu exposes every project action without entering Edit mode", async ({ page }) => {
    const viewport = { width: 390, height: 844 };
    await page.setViewportSize(viewport);
    await page.goto("/lum/");

    await expect(page.locator("#app-shell")).toHaveAttribute("data-mode", "view");
    await page.locator("#project-menu-toggle").click();
    await expect(page.locator("#project-menu:popover-open")).toBeVisible();

    for (const selector of [
      "#load-sample",
      "#import-json-trigger",
      "#import-interchange-trigger",
      "#export-json",
      "#export-interchange",
      "#export-markdown",
      "#clear-timeline",
    ]) {
      await expect(page.locator(selector)).toBeEnabled();
    }
    await expect(page.locator('#project-menu a[role="menuitem"]')).toBeVisible();
    await expect(page.locator("#app-shell")).toHaveAttribute("data-mode", "view");
  });

  test("Project stays reachable while Edit is the single toolbar authoring entry", async ({
    page,
  }) => {
    const viewport = { width: 390, height: 844 };
    await page.setViewportSize(viewport);
    await page.goto("/lum/");
    await ensureTimelineOrientation(page, "portrait");

    const toolDock = page.locator(".app-tool-dock");
    const projectButton = toolDock.locator("#project-menu-toggle");
    const editorButton = toolDock.locator("#editor-toggle");
    const browseButton = toolDock.locator("#timeline-browser-toggle");
    const viewControls = toolDock.locator("#timeline-view-controls");

    await expect(toolDock.locator("#occurrence-composer-toggle")).toHaveCount(0);
    await expect(toolDock.locator("#occurrence-composer .compact")).toBeVisible();
    await editorButton.click();
    await expect(page.locator("#control-panel")).toBeVisible();
    await expect(page.locator("#app-shell")).toHaveAttribute("data-mode", "edit");
    await expect(editorButton).toHaveAttribute("aria-label", "Done editing");
    await expect(toolDock.locator("#occurrence-composer .compact")).toBeVisible();

    await expect(projectButton).toBeVisible();
    await expect(browseButton).toBeVisible();
    await expect(viewControls).toBeVisible();
    await expect(viewControls.locator("#timeline-orientation-toggle")).toBeDisabled();
    await expect(browseButton).toBeDisabled();

    await projectButton.click();
    const menu = page.locator("#project-menu:popover-open");
    await expect(menu).toBeVisible();
    await expect(page.locator("#control-panel")).toBeVisible();
    await expect(page.locator("#load-sample")).toBeEnabled();
    await expect(page.locator("#import-json-trigger")).toBeEnabled();
    await expect(page.locator("#clear-timeline")).toBeEnabled();

    const [menuBox, buttonBox] = await Promise.all([
      menu.boundingBox(),
      projectButton.boundingBox(),
    ]);
    expect(menuBox).not.toBeNull();
    expect(buttonBox).not.toBeNull();
    expect(menuBox?.x).toBeGreaterThanOrEqual(5);
    expect(menuBox?.y).toBeGreaterThanOrEqual(5);
    expect((menuBox?.x ?? 0) + (menuBox?.width ?? 0)).toBeLessThanOrEqual(viewport.width - 5);
    expect((menuBox?.y ?? 0) + (menuBox?.height ?? 0)).toBeLessThanOrEqual(
      (buttonBox?.y ?? viewport.height) - 5,
    );
    await expect(menu).toHaveAttribute("data-anchor-placement", "above");
  });

  test("Project menu stays clamped on compact portrait visual viewports", async ({ page }) => {
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/lum/");
      await ensureTimelineOrientation(page, "portrait");

      const toolDock = page.locator(".app-tool-dock");
      const projectButton = toolDock.locator("#project-menu-toggle");
      await expect(projectButton).toBeVisible();
      await projectButton.click();

      const menu = page.locator("#project-menu:popover-open");
      await expect(menu).toBeVisible();
      const [menuBox, buttonBox] = await Promise.all([
        menu.boundingBox(),
        projectButton.boundingBox(),
      ]);
      expect(menuBox).not.toBeNull();
      expect(buttonBox).not.toBeNull();
      expect(menuBox?.x).toBeGreaterThanOrEqual(5);
      expect(menuBox?.y).toBeGreaterThanOrEqual(5);
      expect((menuBox?.x ?? 0) + (menuBox?.width ?? 0)).toBeLessThanOrEqual(viewport.width - 5);
      expect((menuBox?.y ?? 0) + (menuBox?.height ?? 0)).toBeLessThanOrEqual(
        (buttonBox?.y ?? viewport.height) - 5,
      );
      await expect(menu).toHaveAttribute("data-anchor-placement", "above");

      await page.keyboard.press("Escape");
    }
  });

  test("persistent graph and timeline rail are simultaneously visible and independently hittable", async ({
    page,
  }) => {
    await page.setViewportSize(TABLET_LANDSCAPE);
    await page.goto("/lum/");

    const graph = page.locator("#graph-lens");
    const graphCanvas = page.locator("#graph-lens .temporal-graph-canvas");
    const timelineSurface = page.locator("#timeline-view > .timeline-surface");

    await expect(graph).toBeVisible();
    await expect(graphCanvas).toBeVisible();
    await expect(timelineSurface).toBeVisible();

    const [graphBox, timelineBox] = await Promise.all([
      graph.boundingBox(),
      timelineSurface.boundingBox(),
    ]);
    expect(graphBox).not.toBeNull();
    expect(timelineBox).not.toBeNull();
    if (!graphBox || !timelineBox) throw new Error("Persistent surfaces have no live bounds.");

    expect(graphBox.width).toBeGreaterThan(300);
    expect(graphBox.height).toBeGreaterThan(200);
    expect(
      Math.abs(timelineBox.height - Math.max(156, Math.min(184, TABLET_LANDSCAPE.height * 0.18))),
    ).toBeLessThanOrEqual(2);

    const graphOwnsCenter = await page.evaluate(
      ({ x, y }) => {
        const hit = document.elementFromPoint(x, y);
        return Boolean(hit?.closest("#graph-lens"));
      },
      {
        x: graphBox.x + graphBox.width / 2,
        y: graphBox.y + graphBox.height / 2,
      },
    );
    expect(graphOwnsCenter).toBe(true);

    const timelineOwnsCenter = await page.evaluate(
      ({ x, y }) => {
        const hit = document.elementFromPoint(x, y);
        return Boolean(hit?.closest("#timeline-view"));
      },
      {
        x: timelineBox.x + timelineBox.width / 2,
        y: timelineBox.y + timelineBox.height / 2,
      },
    );
    expect(timelineOwnsCenter).toBe(true);
  });
});

test.describe("Persistent footer and focus geometry", () => {
  for (const { label, viewport, orientation } of [
    { label: "portrait", viewport: PHONE_PORTRAIT, orientation: "portrait" },
    { label: "landscape", viewport: PHONE_LANDSCAPE, orientation: "landscape" },
  ] as const) {
    test(`selected events preserve timeline geometry in ${label}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/lum/");
      await ensureTimelineOrientation(page, orientation);

      const timeline = page.locator("#timeline-view");
      const surface = page.locator(".timeline-surface");
      const terminal = page
        .locator(".timeline-event:not(.timeline-cluster) .timeline-event-terminal:visible")
        .first();
      await expect(terminal).toBeVisible();

      const beforeTimeline = await timeline.boundingBox();
      const beforeSurface = await surface.boundingBox();
      expect(beforeTimeline).not.toBeNull();
      expect(beforeSurface).not.toBeNull();

      const footer = page.locator(".app-footer-bar");
      const persistentControls = [
        page.locator("#project-menu-toggle"),
        page.locator("#editor-toggle"),
        page.locator("#timeline-browser-toggle"),
        page.locator("#occurrence-composer"),
        page.locator("#timeline-orientation-toggle"),
      ];
      await expect(page.locator("#occurrence-composer .compact")).toBeVisible();
      const beforeFooter = await footer.boundingBox();
      const beforePersistentBoxes = await Promise.all(
        persistentControls.map((control) => control.boundingBox()),
      );
      const beforeScroll = await footer.evaluate((element) => element.scrollLeft);

      await terminal.evaluate((button: HTMLButtonElement) => button.click());
      await expect(page.locator("#app-shell")).toHaveClass(/is-event-card-focused/);
      await expect(page.locator("#timeline-focus-view")).toBeHidden();

      const composer = page.locator("#occurrence-composer");
      await expect(composer).toHaveAttribute("active", "");
      await expect(composer.locator(".composer-occurrence-card")).toBeVisible();
      await expect(composer.locator('input[role="combobox"]')).toBeVisible();
      await expect(page.locator(".timeline-event-detail:visible")).toHaveCount(0);
      await expect(page.locator(".app-footer-bar #timeline-focus-prev")).toHaveCount(0);
      await expect(page.locator(".app-footer-bar #timeline-related-zoom")).toHaveCount(0);
      await expect(page.locator("#timeline-focus-edit")).toHaveCount(0);
      await expect(page.locator("#editor-toggle")).toHaveAttribute("aria-label", "Edit timeline");
      await expect(page.locator("#editor-toggle")).toHaveAttribute("data-semantic-icon", "edit");
      await expect(page.locator("#editor-toggle")).toHaveAttribute("aria-pressed", "false");

      const input = composer.locator('input[role="combobox"]');
      await expect(input).toBeInViewport({ ratio: 0.75 });
      expect((await input.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(100);

      const afterFooter = await footer.boundingBox();
      const afterPersistentBoxes = await Promise.all(
        persistentControls.map((control) => control.boundingBox()),
      );
      const afterScroll = await footer.evaluate((element) => element.scrollLeft);
      expect(beforeFooter).not.toBeNull();
      expect(afterFooter).not.toBeNull();
      if (beforeFooter && afterFooter) {
        expect(Math.abs(afterFooter.x - beforeFooter.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(afterFooter.y - beforeFooter.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(afterFooter.width - beforeFooter.width)).toBeLessThanOrEqual(1);
        expect(Math.abs(afterFooter.height - beforeFooter.height)).toBeLessThanOrEqual(1);
      }
      // Opening the active composer intentionally reveals its mobile lane.
      // Compare primary controls in dock-content coordinates, not viewport
      // coordinates affected by that scroll; controls following the expanded
      // composer may move but must remain reachable.
      for (let index = 0; index < persistentControls.length; index += 1) {
        const beforeBox = beforePersistentBoxes[index];
        const afterBox = afterPersistentBoxes[index];
        expect(beforeBox).not.toBeNull();
        expect(afterBox).not.toBeNull();
        if (!beforeBox || !afterBox) continue;
        if (index < 3) {
          expect(
            Math.abs(afterBox.x + afterScroll - beforeBox.x - beforeScroll),
          ).toBeLessThanOrEqual(2);
          expect(Math.abs(afterBox.width - beforeBox.width)).toBeLessThanOrEqual(1);
          expect(Math.abs(afterBox.height - beforeBox.height)).toBeLessThanOrEqual(1);
        }
        expect(Math.abs(afterBox.y - beforeBox.y)).toBeLessThanOrEqual(4);
      }

      const afterTimeline = await timeline.boundingBox();
      const afterSurface = await surface.boundingBox();
      expect(afterTimeline).not.toBeNull();
      expect(afterSurface).not.toBeNull();
      if (!beforeTimeline || !beforeSurface || !afterTimeline || !afterSurface) {
        throw new Error("Timeline geometry disappeared while focusing an event.");
      }

      for (const [before, after] of [
        [beforeTimeline, afterTimeline] as const,
        [beforeSurface, afterSurface] as const,
      ]) {
        expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(2);
        expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(2);
        expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(2);
        expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(2);
      }
      // Scrolling the dock to its ends must still expose the persistent
      // controls after the input lane recenters.
      for (const control of persistentControls.filter((_, index) => index !== 3)) {
        await control.scrollIntoViewIfNeeded();
        await expect(control).toBeInViewport({ ratio: 0.9 });
      }
    });
  }

  for (const { label, viewport, orientation } of [
    { label: "portrait", viewport: PHONE_PORTRAIT, orientation: "portrait" },
    { label: "landscape", viewport: PHONE_LANDSCAPE, orientation: "landscape" },
  ] as const) {
    test(`edit mode preserves the footer control inventory in ${label}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/lum/");
      await ensureTimelineOrientation(page, orientation);

      const footer = page.locator(".app-footer-bar");
      const inventory = async () =>
        footer.locator("button, input, luum-occurrence-composer").evaluateAll((elements) =>
          elements.map((element) => {
            const html = element as HTMLElement;
            return html.id || `${html.tagName.toLowerCase()}.${html.className}`;
          }),
        );

      await expect(footer.locator(".world-camera-controls")).toBeVisible();
      await expect(footer.locator(".world-layout-control")).toHaveCount(2);
      const before = await inventory();
      await page.locator("#editor-toggle").click();
      await expect(page.locator("#app-shell")).toHaveAttribute("data-mode", "edit");
      await expect(page.locator("#editor-toggle")).toHaveAttribute("aria-pressed", "true");
      await expect.poll(inventory).toEqual(before);
      await expect(page.locator("#project-menu-toggle")).toHaveCount(1);
      await expect(page.locator("#editor-toggle")).toHaveCount(1);
      await expect(page.locator("#timeline-browser-toggle")).toHaveCount(1);
      await expect(page.locator("#occurrence-composer")).toHaveCount(1);
      await expect(page.locator("#timeline-zoom-out")).toHaveCount(1);
      await expect(page.locator("#timeline-zoom-in")).toHaveCount(1);
    });
  }

  test("Browse and Edit stay above the stage while the footer remains anchored and visible", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE_PORTRAIT);
    await page.goto("/lum/");

    const dock = page.locator(".app-tool-dock");
    const baseline = await dock.boundingBox();
    expect(baseline).not.toBeNull();
    if (!baseline) throw new Error("Footer has no baseline bounds.");

    await page.locator("#timeline-browser-toggle").click();
    const browser = page.locator("#timeline-browser-sheet");
    await expect(browser).toBeVisible();
    const browserBox = await browser.boundingBox();
    const browseDock = await dock.boundingBox();
    expect(browserBox).not.toBeNull();
    expect(browseDock).not.toBeNull();
    if (!browserBox || !browseDock) throw new Error("Browse/footer geometry is unavailable.");
    expect(Math.abs(browseDock.y - baseline.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(browseDock.height - baseline.height)).toBeLessThanOrEqual(2);
    expect(browserBox.y + browserBox.height).toBeLessThanOrEqual(browseDock.y + 2);
    await page.locator("#timeline-browser-close").click();

    await page.locator("#editor-toggle").click();
    await expect(page.locator("#control-panel")).toBeVisible();
    const editDock = await dock.boundingBox();
    expect(editDock).not.toBeNull();
    if (!editDock) throw new Error("Footer disappeared under Edit.");
    expect(Math.abs(editDock.y - baseline.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(editDock.height - baseline.height)).toBeLessThanOrEqual(2);
    await expect(page.locator("#timeline-view-controls")).toBeVisible();
    await expect(page.locator("#timeline-orientation-toggle")).toBeDisabled();
  });
});
