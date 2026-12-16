import { expect, type Locator, type Page, test } from "@playwright/test";
import { touchscreen } from "../support/touch-gestures.ts";

async function twoFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

async function setFixtureOrientation(page: Page, orientation: "horizontal" | "vertical") {
  await page.evaluate(async (value) => {
    const controller = Reflect.get(globalThis, "__timelineContinuityController") as
      | { setOrientation(value: string, options: { persist: boolean }): void }
      | undefined;
    if (!controller) throw new Error("Timeline continuity controller is unavailable.");
    controller.setOrientation(value, { persist: false });
    const transition = Reflect.get(document, "activeViewTransition") as ViewTransition | null;
    await transition?.finished;
  }, orientation);
}

async function installContinuityFixture(page: Page) {
  await page.evaluate(async () => {
    document.querySelector("#timeline-continuity-host")?.remove();

    const root = document.createElement("section");
    root.id = "timeline-continuity-host";
    root.className = "timeline-view";
    Object.assign(root.style, {
      position: "fixed",
      inset: "0",
      zIndex: "99999",
      background: "white",
    });

    const surface = document.createElement("div");
    surface.className = "timeline-surface";
    surface.tabIndex = 0;
    Object.assign(surface.style, {
      width: "100vw",
      height: "min(72dvh, 560px)",
      position: "relative",
    });

    const readout = document.createElement("output");
    readout.className = "timeline-window-readout";

    const focus = document.createElement("div");
    focus.className = "timeline-focus-view";
    focus.setAttribute("popover", "manual");

    root.append(surface, readout, focus);
    document.body.append(root);

    const timelineViewModulePath = "/timeline-view.ts";
    const { TimelineView } = await import(/* @vite-ignore */ timelineViewModulePath);
    const controller = TimelineView.create(root);
    if (!controller) throw new Error("Timeline continuity fixture did not initialize.");

    const origin = Date.parse("2026-01-01T00:00:00Z");
    const day = 86_400_000;
    controller.setItems([
      { id: "continuity-a", kind: "event", title: "A", start: origin, startLabel: "A" },
      {
        id: "continuity-probe",
        kind: "event",
        title: "Continuity probe",
        start: origin + day * 23,
        startLabel: "Probe",
      },
      { id: "continuity-e", kind: "event", title: "E", start: origin + day * 45, startLabel: "E" },
    ]);
    controller.fitAll();

    Reflect.set(globalThis, "__timelineContinuityController", controller);
  });
  await twoFrames(page);
}

async function sampleProbe(page: Page) {
  return page.locator('#timeline-continuity-host .timeline-event[data-id="continuity-probe"]');
}

async function dragAndSample(
  page: Page,
  surface: Locator,
  orientation: "horizontal" | "vertical",
  pointerType: "mouse" | "touch",
) {
  const box = await surface.boundingBox();
  if (!box) throw new Error("Timeline continuity surface has no bounding box.");

  const start = await surface.evaluate((element, axis) => {
    const rect = element.getBoundingClientRect();
    if (axis === "horizontal") {
      return { x: rect.left + rect.width * 0.72, y: rect.top + rect.height * 0.54 };
    }

    const y = rect.top + rect.height * 0.72;
    for (const fraction of [0.12, 0.88, 0.28, 0.72, 0.5]) {
      const x = rect.left + rect.width * fraction;
      const hit = document.elementFromPoint(x, y);
      if (
        hit &&
        element.contains(hit) &&
        !hit.closest(".timeline-event, button, a, input, select, textarea, [role=button]")
      ) {
        return { x, y };
      }
    }
    return null;
  }, orientation);
  if (!start) throw new Error("Timeline continuity surface has no open background drag point.");
  const end =
    orientation === "horizontal"
      ? { x: box.x + box.width * 0.28, y: start.y }
      : { x: start.x, y: box.y + box.height * 0.28 };

  const finger = pointerType === "touch" ? await touchscreen(page) : null;
  if (finger) {
    await finger.move([start]);
  } else {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
  }

  const samples: Array<{
    side: string | null;
    transform: string;
    primary: number;
    cross: number;
    identity: string | null;
  }> = [];

  for (let step = 1; step <= 12; step += 1) {
    const ratio = step / 12;
    const clientX = start.x + (end.x - start.x) * ratio;
    const clientY = start.y + (end.y - start.y) * ratio;
    if (finger) {
      await finger.move([{ x: clientX, y: clientY }]);
    } else {
      await page.mouse.move(clientX, clientY);
    }
    await twoFrames(page);

    const probe = await sampleProbe(page);
    const sample = await probe.evaluate((node) => {
      const terminal = node.querySelector<HTMLElement>(".timeline-event-terminal");
      const rect = (terminal ?? node).getBoundingClientRect();
      const horizontal =
        node.closest(".timeline-view")?.getAttribute("data-orientation") !== "portrait";
      return {
        side: (node as HTMLElement).dataset.side ?? null,
        transform: (node as HTMLElement).style.transform,
        primary: horizontal ? rect.x : rect.y,
        cross: horizontal ? rect.y : rect.x,
        identity: (node as HTMLElement).dataset.continuityIdentity ?? null,
      };
    });
    samples.push(sample);
  }

  if (finger) {
    await finger.end();
  } else {
    await page.mouse.up();
  }
  await twoFrames(page);
  return samples;
}

test.beforeEach(async ({ page }) => {
  await page.goto("/lum/");
  await installContinuityFixture(page);
});

for (const orientation of ["horizontal", "vertical"] as const) {
  test(`calc edge rail keeps ${orientation} cards and connectors attached to the rendered axis`, async ({
    page,
  }) => {
    await setFixtureOrientation(page, orientation);
    const surface = page.locator("#timeline-continuity-host .timeline-surface");
    await surface.evaluate((element) => {
      (element as HTMLElement).style.setProperty("--timeline-axis-cross", "calc(100% - 72px)");
    });
    await page.evaluate(() => {
      const controller = Reflect.get(globalThis, "__timelineContinuityController") as
        | { refreshLayout(): void }
        | undefined;
      controller?.refreshLayout();
    });
    await twoFrames(page);

    const geometry = await surface.evaluate((element, direction) => {
      const axis = element.querySelector<HTMLElement>(".timeline-axis");
      const terminal = element.querySelector<HTMLElement>(
        '.timeline-event[data-id="continuity-probe"] .timeline-event-terminal',
      );
      const connector = element.querySelector<HTMLElement>(
        '.timeline-event[data-id="continuity-probe"] .timeline-event-connector',
      );
      if (!axis || !terminal || !connector) throw new Error("Missing timeline rail geometry.");

      const axisRect = axis.getBoundingClientRect();
      const terminalRect = terminal.getBoundingClientRect();
      const connectorRect = connector.getBoundingClientRect();
      return direction === "horizontal"
        ? { connectorGap: Math.abs(connectorRect.bottom - axisRect.top), cardGap: axisRect.top - terminalRect.bottom }
        : { connectorGap: Math.abs(connectorRect.right - axisRect.left), cardGap: axisRect.left - terminalRect.right };
    }, orientation);

    expect(geometry.connectorGap).toBeLessThanOrEqual(1.5);
    expect(geometry.cardGap).toBeGreaterThanOrEqual(8);
    expect(geometry.cardGap).toBeLessThanOrEqual(24);
  });
}

for (const orientation of ["horizontal", "vertical"] as const) {
  test(`retained timeline preserves geometric continuity during ${orientation} drag`, async ({
    page,
  }, testInfo) => {
    const root = page.locator("#timeline-continuity-host");
    const surface = root.locator(".timeline-surface");
    const probe = await sampleProbe(page);

    if (orientation === "vertical") {
      await setFixtureOrientation(page, "vertical");
      await expect(root).toHaveAttribute("data-orientation", "portrait");
      await twoFrames(page);
    }

    await expect(probe.locator(".timeline-event-terminal")).toBeVisible();
    await probe.evaluate((node) => {
      (node as HTMLElement).dataset.continuityIdentity = "probe-stable-dom";
    });

    const pointerType = testInfo.project.use.hasTouch ? "touch" : "mouse";
    const samples = await dragAndSample(page, surface, orientation, pointerType);

    expect(samples.length).toBe(12);
    expect(new Set(samples.map((sample) => sample.identity))).toEqual(
      new Set(["probe-stable-dom"]),
    );
    expect(new Set(samples.map((sample) => sample.side)).size).toBe(1);
    expect(samples.every((sample) => sample.transform.startsWith("translate3d("))).toBeTruthy();

    const primary = samples.map((sample) => sample.primary);
    const cross = samples.map((sample) => sample.cross);
    expect(Math.max(...primary) - Math.min(...primary)).toBeGreaterThan(48);
    expect(Math.max(...cross) - Math.min(...cross)).toBeLessThanOrEqual(2);

    await expect(root).not.toHaveAttribute("data-scene-state", "interacting");
    await expect(probe).toHaveAttribute("data-continuity-identity", "probe-stable-dom");
  });
}

test("long range cards yield the temporal midpoint to exact-date events without moving the range", async ({
  page,
}) => {
  await setFixtureOrientation(page, "horizontal");
  await page.evaluate(() => {
    const controller = Reflect.get(globalThis, "__timelineContinuityController") as
      | {
          setItems(items: unknown[]): void;
          fitAll(): void;
        }
      | undefined;
    if (!controller) throw new Error("Timeline continuity controller is unavailable.");

    const origin = Date.parse("2026-01-01T00:00:00Z");
    const day = 86_400_000;
    controller.setItems([
      {
        id: "declutter-range",
        kind: "range",
        title: "Long investigation period",
        start: origin,
        end: origin + day * 100,
        startLabel: "Jan 1",
        endLabel: "Apr 11",
      },
      {
        id: "declutter-instant",
        kind: "event",
        title: "Exact midpoint event",
        start: origin + day * 50,
        startLabel: "Feb 20",
      },
    ]);
    controller.fitAll();
  });
  await twoFrames(page);

  const rangeEvent = page.locator(
    '#timeline-continuity-host .timeline-event[data-id="declutter-range"]',
  );
  const instantEvent = page.locator(
    '#timeline-continuity-host .timeline-event[data-id="declutter-instant"]',
  );
  const rangeSegment = page.locator(
    '#timeline-continuity-host .timeline-range-segment[data-id="declutter-range"]',
  );
  await expect(rangeEvent.locator(".timeline-event-terminal")).toBeVisible();
  await expect(instantEvent.locator(".timeline-event-terminal")).toBeVisible();
  await expect(rangeSegment).toBeVisible();

  const geometry = await page.evaluate(() => {
    const primaryTranslate = (selector: string) => {
      const node = document.querySelector<HTMLElement>(selector);
      if (!node) throw new Error(`Missing timeline node: ${selector}`);
      const match = /translate3d\((-?[\d.]+)px,/.exec(node.style.transform);
      if (!match) throw new Error(`Missing horizontal transform: ${node.style.transform}`);
      return Number(match[1]);
    };

    const range = document.querySelector<HTMLElement>(
      '#timeline-continuity-host .timeline-range-segment[data-id="declutter-range"]',
    );
    const track = range?.parentElement;
    if (!track) throw new Error("Missing declutter range track.");
    const segmentStart = new DOMMatrixReadOnly(track.style.transform).m41;
    const segmentWidth = Number.parseFloat(track.style.width);
    const controller = Reflect.get(globalThis, "__timelineContinuityController") as
      | { committedLayout?: { anchorRatios?: Record<string, number> } }
      | undefined;

    return {
      rangePrimary: primaryTranslate(
        '#timeline-continuity-host .timeline-event[data-id="declutter-range"]',
      ),
      instantPrimary: primaryTranslate(
        '#timeline-continuity-host .timeline-event[data-id="declutter-instant"]',
      ),
      rangeMidpoint: segmentStart + segmentWidth / 2,
      anchorRatio: controller?.committedLayout?.anchorRatios?.["declutter-range"] ?? null,
    };
  });

  expect(Math.abs(geometry.instantPrimary - geometry.rangeMidpoint)).toBeLessThanOrEqual(2);
  expect(Math.abs(geometry.rangePrimary - geometry.rangeMidpoint)).toBeGreaterThan(32);
  expect([0.24, 0.76]).toContain(geometry.anchorRatio);
});

test("cluster aggregates reclaim the nearest timeline lane when their primary spans do not collide", async ({
  page,
}) => {
  await setFixtureOrientation(page, "vertical");
  await page.evaluate(() => {
    const controller = Reflect.get(globalThis, "__timelineContinuityController") as
      | {
          setItems(items: unknown[]): void;
          fitAll(): void;
        }
      | undefined;
    if (!controller) throw new Error("Timeline continuity controller is unavailable.");

    const origin = Date.parse("2026-01-01T00:00:00Z");
    const day = 86_400_000;
    const items: Array<{
      id: string;
      kind: "event";
      group: string;
      title: string;
      start: number;
      startLabel: string;
    }> = [];
    for (let group = 0; group < 3; group += 1) {
      const base = group * 30;
      // Lexicographic first member is deliberately the third temporal item.
      // A member-derived cluster lane therefore used to inherit an outer lane.
      items.push(
        {
          id: `group-${group}-a`,
          kind: "event",
          group: `group-${group}`,
          title: `Group ${group} third`,
          start: origin + day * (base + 2),
          startLabel: "Third",
        },
        {
          id: `group-${group}-b`,
          kind: "event",
          group: `group-${group}`,
          title: `Group ${group} first`,
          start: origin + day * base,
          startLabel: "First",
        },
        {
          id: `group-${group}-c`,
          kind: "event",
          group: `group-${group}`,
          title: `Group ${group} second`,
          start: origin + day * (base + 1),
          startLabel: "Second",
        },
        {
          id: `group-${group}-d`,
          kind: "event",
          group: `group-${group}`,
          title: `Group ${group} fourth`,
          start: origin + day * (base + 3),
          startLabel: "Fourth",
        },
      );
    }

    controller.setItems(items);
    controller.fitAll();
  });

  await twoFrames(page);
  const clusters = page.locator("#timeline-continuity-host .timeline-cluster-terminal:visible");
  await expect.poll(() => clusters.count()).toBe(3);
  await twoFrames(page);

  const geometry = await page.evaluate(() => {
    const axis = document.querySelector<HTMLElement>("#timeline-continuity-host .timeline-axis");
    if (!axis) throw new Error("Missing timeline axis.");
    const axisLeft = axis.getBoundingClientRect().left;

    return [
      ...document.querySelectorAll<HTMLElement>("#timeline-continuity-host .timeline-cluster"),
    ]
      .filter((node) => !node.hidden)
      .map((node) => {
        const match = /translate3d\((-?[\d.]+)px,\s*(-?[\d.]+)px/.exec(node.style.transform);
        if (!match) throw new Error(`Missing cluster transform: ${node.style.transform}`);
        const terminal = node.querySelector<HTMLElement>(".timeline-cluster-terminal");
        const rect = terminal?.getBoundingClientRect();
        return {
          gap: axisLeft - (rect?.right ?? 0),
          top: rect?.top ?? 0,
          bottom: rect?.bottom ?? 0,
          width: rect?.width ?? 0,
          height: rect?.height ?? 0,
        };
      });
  });

  expect(geometry).toHaveLength(3);
  for (const cluster of geometry) {
    expect(cluster.gap).toBeGreaterThanOrEqual(8);
    expect(cluster.gap).toBeLessThanOrEqual(24);
    expect(cluster.width).toBeGreaterThan(0);
    expect(cluster.height).toBeGreaterThan(0);
  }

  const ordered = geometry.sort((left, right) => left.top - right.top);
  for (const [index, cluster] of ordered.entries()) {
    const next = ordered[index + 1];
    if (next) expect(next.top - cluster.bottom).toBeGreaterThanOrEqual(8);
  }
});

test("portrait card depth follows the nearby blocker instead of a distant wide card", async ({ page }) => {
  await setFixtureOrientation(page, "vertical");
  await page.evaluate(() => {
    const controller = Reflect.get(globalThis, "__timelineContinuityController") as {
      setItems(items: unknown[]): void;
      fitAll(): void;
    };
    const time = Date.parse("2026-01-01T00:00:00Z");
    controller.setItems([
      { id: "wide", kind: "event", title: "An unusually wide label elsewhere on the chronology", start: time },
      { id: "near", kind: "event", title: "In", start: time + 864_000_000 },
      { id: "outer", kind: "event", title: "Out", start: time + 864_000_000 },
    ]);
    controller.fitAll();
  });
  const fixtures = page.locator("#timeline-continuity-host");
  const inner = fixtures.locator('.timeline-event-terminal[data-id="near"]');
  const outer = fixtures.locator('.timeline-event-terminal[data-id="outer"]');
  await expect(inner).toBeVisible();
  await expect(outer).toBeVisible();
  await expect.poll(() => fixtures.evaluate((root) => {
    const nearCard = root.querySelector('.timeline-event-terminal[data-id="near"]');
    const outerCard = root.querySelector('.timeline-event-terminal[data-id="outer"]');
    if (!nearCard || !outerCard) throw new Error("Missing portrait cards");
    const gap = nearCard.getBoundingClientRect().left - outerCard.getBoundingClientRect().right;
    return gap >= 6 && gap <= 12;
  })).toBe(true);
});
