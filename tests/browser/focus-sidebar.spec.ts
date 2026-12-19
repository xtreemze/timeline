import { expect, type Page, test } from "@playwright/test";

async function ensureSample(page: Page) {
  const terminal = page
    .locator(
      "#timeline-view .timeline-event:not(.timeline-cluster) .timeline-event-terminal:visible",
    )
    .first();
  if (await terminal.count()) return terminal;
  await page.locator("#load-sample").evaluate((button: HTMLButtonElement) => button.click());
  await expect(terminal).toBeVisible();
  return terminal;
}

async function focusOccurrence(page: Page) {
  const terminal = await ensureSample(page);
  await terminal.evaluate((button: HTMLButtonElement) => button.click());
  const composer = page.locator("#occurrence-composer");
  await expect(composer).toHaveAttribute("active", "");
  await expect(composer.locator(".composer-occurrence-card")).toBeVisible();
  await expect(composer.locator(".composer-context-deck")).toBeVisible();
  await expect(page.locator(".timeline-event-detail:visible")).toHaveCount(0);
  await expect(page.locator("#timeline-focus-view:visible")).toHaveCount(0);
  await expect(page.locator("#app-shell")).toHaveClass(/is-event-card-focused/);
  return { terminal, composer };
}

async function ensureOrientation(page: Page, orientation: "landscape" | "portrait") {
  const timeline = page.locator("#timeline-view");
  if ((await timeline.getAttribute("data-orientation")) !== orientation) {
    await page.locator("#timeline-orientation-toggle").click();
  }
  await expect(timeline).toHaveAttribute("data-orientation", orientation);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/lum/");
  await expect(page.locator("#timeline-view")).toBeVisible();
});

test("calendar clearance accounts for the orientation-specific rail at the physical edge", async ({
  page,
}) => {
  // The horizontal rail has a separate tick-label row (+16px) and the calendar
  // must clear all relationship lanes in either orientation. Compact rail
  // proportions may reserve even more room; parity is the calendar contract,
  // not the old fixed 63–94px physical gutter.
  for (const orientation of ["portrait", "landscape"] as const) {
    await ensureOrientation(page, orientation);
    const surface = page.locator(".timeline-surface");
    const [surfaceBox, axisBox, metrics] = await Promise.all([
      surface.boundingBox(),
      page.locator(".timeline-axis").boundingBox(),
      surface.evaluate((element) => ({
        width: window.innerWidth,
        height: window.innerHeight,
        rootFontSize: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
        empty: element.parentElement?.dataset.empty === "true",
      })),
    ]);
    if (!surfaceBox || !axisBox) throw new Error(`${orientation} geometry unavailable.`);
    const landscape = orientation === "landscape";
    const rail = landscape ? surfaceBox.height : surfaceBox.width;
    const physicalGutter = landscape
      ? surfaceBox.y + surfaceBox.height - (axisBox.y + axisBox.height / 2)
      : surfaceBox.x + surfaceBox.width - (axisBox.x + axisBox.width / 2);
    const dateSize = Math.max(
      1.05 * metrics.rootFontSize,
      Math.min(1.65 * metrics.rootFontSize, 0.022 * metrics.width),
    );
    const calendarGutter = (landscape ? 52 + 28 : 48 + 16) + 1.05 * dateSize;
    const edgeGutter =
      metrics.width >= 700
        ? Math.max(64, Math.min(92.16, 0.0864 * metrics.height))
        : rail * (!landscape && metrics.empty ? 0.38 : 0.42);
    expect(Math.abs(physicalGutter - Math.max(calendarGutter, edgeGutter))).toBeLessThanOrEqual(2);
    expect(physicalGutter).toBeLessThan(rail);
  }
});

test("selected occurrence context is owned by the composer without mutating footer controls", async ({
  page,
}) => {
  const beforeChildren = await page.locator(".app-footer-bar").evaluate((element) =>
    Array.from(element.children)
      .filter((child) => !(child instanceof HTMLElement) || child.id !== "occurrence-composer")
      .map((child) => child.id || child.className),
  );

  const { composer } = await focusOccurrence(page);
  await expect(composer.locator('input[role="combobox"]')).toBeVisible();
  await expect(page.locator(".app-footer-bar #timeline-focus-prev")).toHaveCount(0);
  await expect(page.locator(".app-footer-bar #timeline-related-zoom")).toHaveCount(0);
  await expect(page.locator("#timeline-focus-edit")).toHaveCount(0);
  await expect(page.locator("#editor-toggle")).toHaveAttribute("aria-label", "Edit timeline");
  await expect(page.locator("#editor-toggle")).toHaveAttribute("aria-pressed", "false");

  const afterChildren = await page.locator(".app-footer-bar").evaluate((element) =>
    Array.from(element.children)
      .filter((child) => !(child instanceof HTMLElement) || child.id !== "occurrence-composer")
      .map((child) => child.id || child.className),
  );
  expect(afterChildren).toEqual(beforeChildren);
});

test("Edit hydrates the selected item's category and tag hues and round-trips changes", async ({
  page,
}) => {
  await page.locator("#load-sample").evaluate((button: HTMLButtonElement) => button.click());
  await page.evaluate(() => {
    const api = (
      globalThis as typeof globalThis & {
        TimelineAgentAPI?: {
          getProject?: () => { items?: Array<{ id: string; categoryIds?: string[] }> };
          replaceProject?: (project: unknown) => unknown;
        };
      }
    ).TimelineAgentAPI;
    const project = api?.getProject?.();
    const item = project?.items?.find((candidate) => candidate.id === "pigs-brick-build");
    if (!api?.replaceProject || !project || !item) throw new Error("Sample project unavailable.");
    item.categoryIds = ["creation", "conflict"];
    api.replaceProject(project);
  });

  const selectBrickOccurrence = async () => {
    await page.locator("#temporal-graph-view").evaluate((root) => {
      root.dispatchEvent(
        new CustomEvent("worldselectionchange", {
          bubbles: true,
          detail: {
            selection: {
              kind: "relationship",
              id: "rel-event-pigs-brick-build-action",
            },
          },
        }),
      );
    });
  };

  await selectBrickOccurrence();
  await page.locator("#editor-toggle").click();

  await expect(page.locator("#control-panel")).toBeVisible();
  await expect(page.locator("#item-id")).toHaveValue("pigs-brick-build");
  await expect(page.locator("#item-category")).toHaveValue("creation");
  await expect(page.locator("#item-category-hue")).toHaveValue("22");
  await expect(page.locator("#item-category-hue-number")).toHaveValue("22");
  const secondaryCategory = page.locator(
    '#item-secondary-category-hues [data-category-hue-id="conflict"]',
  );
  await expect(secondaryCategory).toBeVisible();
  await expect(secondaryCategory.locator('input[type="range"]')).toHaveValue("4");
  await expect(secondaryCategory.locator('input[type="number"]')).toHaveValue("4");
  await expect(page.locator("#item-tags-details")).toHaveAttribute("open", "");
  await expect(page.locator("#item-tag-1-label")).toHaveValue("Brick-house construction");
  await expect(page.locator("#item-tag-1-icon")).toHaveValue("bricks");
  await expect(page.locator("#item-tag-1-hue")).toHaveValue("28");
  await expect(page.locator("#item-tag-1-hue-number")).toHaveValue("28");

  await page.locator("#item-category-hue-number").fill("42");
  await expect(page.locator("#item-category-hue")).toHaveValue("42");
  await expect(page.locator("#item-category-hue-output")).toHaveText("42°");

  await page.locator("#item-tag-1-hue-number").fill("155");
  await expect(page.locator("#item-tag-1-hue")).toHaveValue("155");
  await expect(page.locator("#item-tag-1-hue-output")).toHaveText("155°");

  await secondaryCategory.locator('input[type="number"]').fill("275");
  await expect(secondaryCategory.locator('input[type="range"]')).toHaveValue("275");
  await expect(secondaryCategory.locator("output")).toHaveText("275°");

  await page.locator("#save-item").click();
  await expect(page.locator("#item-id")).toHaveValue("");

  await page.locator("#editor-toggle").click();
  await expect(page.locator("#control-panel")).toBeHidden();

  await selectBrickOccurrence();
  await page.locator("#editor-toggle").click();

  await expect(page.locator("#item-id")).toHaveValue("pigs-brick-build");
  await expect(page.locator("#item-category-hue-number")).toHaveValue("42");
  await expect(page.locator("#item-tag-1-hue-number")).toHaveValue("155");
  const hydratedSecondary = page.locator(
    '#item-secondary-category-hues [data-category-hue-id="conflict"]',
  );
  await expect(hydratedSecondary.locator('input[type="number"]')).toHaveValue("275");
});

test("reactivating the selected card reopens the same composer-owned context", async ({ page }) => {
  const { terminal, composer } = await focusOccurrence(page);
  const initialValue = await composer.locator('input[role="combobox"]').inputValue();

  await composer.getByRole("button", { name: "Close occurrence composer" }).click();
  await expect(composer.locator(".compact")).toBeVisible();

  await terminal.evaluate((button: HTMLButtonElement) => button.click());
  await expect(composer).toHaveAttribute("active", "");
  await expect(composer.locator('input[role="combobox"]')).toHaveValue(initialValue);
  await expect(page.locator(".timeline-event-detail:visible")).toHaveCount(0);
});

test("composer media context remains authoritative for selected occurrence", async ({ page }) => {
  await page.locator("#load-sample").evaluate((button: HTMLButtonElement) => button.click());
  const terminal = page
    .locator("#timeline-view .timeline-event-terminal:has(.timeline-event-art):visible")
    .first();
  await expect(terminal).toBeVisible();
  await terminal.evaluate((button: HTMLButtonElement) => button.click());

  const composer = page.locator("#occurrence-composer");
  await expect(composer).toHaveAttribute("active", "");
  const deck = composer.locator("luum-occurrence-deck.composer-context-deck");
  await expect(deck).toBeVisible();
  await expect(page.locator(".timeline-event-detail:visible")).toHaveCount(0);

  const next = deck.getByRole("button", { name: "Next frame" });
  if (await next.isVisible()) {
    const value = await composer.locator('input[role="combobox"]').inputValue();
    await next.click();
    await expect(composer.locator('input[role="combobox"]')).toHaveValue(value);
  }
});

test("timeline and world geometry stay stable while composer owns occurrence detail", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  for (const orientation of ["landscape", "portrait"] as const) {
    await page.goto("/lum/");
    await ensureOrientation(page, orientation);
    const [timelineBefore, graphBefore, stageBefore] = await Promise.all([
      page.locator(".timeline-surface").boundingBox(),
      page.locator("#graph-lens").boundingBox(),
      page.locator("#presentation-stage").boundingBox(),
    ]);
    expect(timelineBefore).not.toBeNull();
    expect(graphBefore).not.toBeNull();
    expect(stageBefore).not.toBeNull();

    await focusOccurrence(page);

    const [timelineAfter, graphAfter, stageAfter] = await Promise.all([
      page.locator(".timeline-surface").boundingBox(),
      page.locator("#graph-lens").boundingBox(),
      page.locator("#presentation-stage").boundingBox(),
    ]);
    expect(timelineAfter).not.toBeNull();
    expect(graphAfter).not.toBeNull();
    expect(stageAfter).not.toBeNull();
    if (
      !timelineBefore ||
      !graphBefore ||
      !stageBefore ||
      !timelineAfter ||
      !graphAfter ||
      !stageAfter
    ) {
      throw new Error("Presentation geometry is unavailable.");
    }

    for (const [before, after] of [
      [timelineBefore, timelineAfter],
      [graphBefore, graphAfter],
      [stageBefore, stageAfter],
    ] as const) {
      expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(2);
      expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(2);
      expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(2);
    }
  }
});

test("Browse and persistent View controls retain selected occurrence context", async ({ page }) => {
  const { composer } = await focusOccurrence(page);
  const selectedValue = await composer.locator('input[role="combobox"]').inputValue();

  await page.locator("#timeline-browser-toggle").click();
  await expect(page.locator("#app-shell")).toHaveAttribute("data-browser-open", "true");
  await expect(page.locator("#app-shell")).toHaveClass(/is-event-card-focused/);
  await expect(composer).not.toHaveAttribute("active", "");
  await page.locator("#timeline-browser-close").click();

  await expect(page.locator("#timeline-view-controls")).toBeVisible();
  await expect(page.locator("#app-shell")).toHaveClass(/is-event-card-focused/);
  await expect(composer.locator('input[role="combobox"]')).toHaveValue(selectedValue);
  await expect(page.locator(".timeline-event-detail:visible")).toHaveCount(0);
});

test("reader Edit event hydrates the exact multi-relationship occurrence", async ({ page }) => {
  // Unlike the legacy authoring tests, exercise the default reading-mode entry point.
  await page.evaluate(() => {
    localStorage.removeItem("lum:editing");
    localStorage.setItem("lum:reading-hint", "dismissed");
  });
  await page.reload();
  await expect(page.locator("#app-shell")).toHaveAttribute("data-reading", "true");
  await ensureSample(page);

  const terminal = page
    .locator("#timeline-view .timeline-event-terminal:visible")
    .and(page.getByRole("button", { name: /The pigs leave home/ }))
    .first();
  await expect(terminal).toBeVisible();
  const id = await terminal.evaluate((button) =>
    button.closest(".timeline-event")?.getAttribute("data-id"),
  );
  expect(id).toBeTruthy();
  await terminal.click();
  const reader = page.locator("#occurrence-reader");
  await expect(reader).toBeVisible();
  await expect(reader.getByRole("heading", { name: "The pigs leave home" })).toBeVisible();
  await expect(page.locator("#occurrence-composer")).not.toHaveAttribute("active", "");
  await reader.getByRole("button", { name: "Edit event", exact: true }).click();

  await expect(page.locator("#control-panel")).toBeVisible();
  await expect(page.locator("#item-id")).toHaveValue(id ?? "");
  await expect(page.locator("#item-title")).toHaveValue("The pigs leave home");
  await expect(page.locator("#item-start-date")).not.toHaveValue("");
  await expect(page.locator("#save-item")).toHaveText("Save changes");
});

test("mobile composer close control stays inside the visible viewport", async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("Mobile Chrome"), "Phone layout contract");
  await ensureSample(page);
  const composer = page.locator("#occurrence-composer");
  await composer.getByRole("button", { name: "Open occurrence composer" }).click();
  const close = composer.getByRole("button", { name: "Close occurrence composer" });
  await expect(close).toBeVisible();
  await expect
    .poll(async () =>
      close.evaluate((button) => {
        const rect = button.getBoundingClientRect();
        const viewport = window.visualViewport;
        const left = viewport?.offsetLeft ?? 0;
        const top = viewport?.offsetTop ?? 0;
        const right = left + (viewport?.width ?? window.innerWidth);
        const bottom = top + (viewport?.height ?? window.innerHeight);
        return (
          rect.width >= 44 &&
          rect.height >= 44 &&
          rect.left >= left - 1 &&
          rect.top >= top - 1 &&
          rect.right <= right + 1 &&
          rect.bottom <= bottom + 1
        );
      }),
    )
    .toBe(true);
  await close.click();
  await expect(composer).not.toHaveAttribute("active", "");
});

test("mobile composer limits visible suggestions to three while keeping more navigable", async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("Mobile Chrome"), "Phone layout contract");
  await ensureSample(page);
  const composer = page.locator("#occurrence-composer");
  await composer.getByRole("button", { name: "Open occurrence composer" }).click();
  const list = composer.getByRole("listbox");
  await expect(list).toBeVisible();
  await expect.poll(() => list.getByRole("option").count()).toBeGreaterThan(3);
  const visibleRows = () =>
    list.evaluate((element) => {
      const clip = element.getBoundingClientRect();
      return Array.from(element.querySelectorAll('[role="option"]')).filter((option) => {
        const rect = option.getBoundingClientRect();
        return Math.min(clip.bottom, rect.bottom) - Math.max(clip.top, rect.top) > 2;
      }).length;
    });
  await expect.poll(visibleRows).toBeLessThanOrEqual(3);
  expect(await visibleRows()).toBeGreaterThan(0);
  expect(await list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
});
