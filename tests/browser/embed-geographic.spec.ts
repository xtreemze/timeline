import { expect, test } from "@playwright/test";
import type { LuumEmbedTimelineElement } from "../../site/components/reusable/embed-timeline.ts";

test("linked timeline selection is immediate, deduplicated and never overwrites newer host cursor", async ({
  page,
}) => {
  await page.route("/embed-replay-fixture.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><luum-embed-timeline></luum-embed-timeline><script type="module" src="/embed-entry.ts"></script>',
    }),
  );
  await page.goto("/embed-replay-fixture.html");
  const timeline = page.locator("luum-embed-timeline");
  const result = await timeline.evaluate(async (element: LuumEmbedTimelineElement) => {
    await customElements.whenDefined("luum-embed-timeline");
    element.items = [
      { id: "receipt-a", label: "First receipt", timeLabel: "10:00" },
      { id: "receipt-b", label: "Second receipt", timeLabel: "10:01" },
    ];
    await element.updateComplete;
    const buttons = element.shadowRoot?.querySelectorAll<HTMLButtonElement>('[part="item"]');
    const first = buttons?.[0],
      second = buttons?.[1];
    if (!first || !second) throw new Error("Missing timeline buttons");
    const events: string[] = [];
    element.addEventListener("luum-embed-select", (event) =>
      events.push((event as CustomEvent).detail.id),
    );
    first.click();
    first.click();
    second.click();
    const immediate = element.selectedId;
    element.selectedId = "host-newer";
    element.items = element.items.slice(1);
    first.click();
    await element.updateComplete;
    return { immediate, final: element.selectedId, events };
  });
  expect(result).toEqual({
    immediate: "receipt-b",
    final: "host-newer",
    events: ["receipt-a", "receipt-b"],
  });
});

import type { LuumEmbedGeographicElement } from "../../site/components/reusable/embed-geographic.ts";
import type { GeographicReplayModel } from "../../src/projection/geographic-replay.ts";
import { geographicReplayTimeline } from "../../src/projection/geographic-replay.ts";

const model = {
  layers: [
    { id: "routes", label: "Routes" },
    { id: "moving", label: "Moving" },
    { id: "stations", label: "Stations" },
  ],
  features: [
    {
      id: "r1",
      layerId: "routes",
      label: "Synthetic route",
      geometry: {
        type: "LineString",
        coordinates: [
          [0, 0],
          [1, 1],
        ],
      },
    },
    {
      id: "v1",
      layerId: "moving",
      label: "Synthetic subject",
      kind: "bus",
      geometry: null,
      observationKind: "position",
      maxAgeMs: 300,
    },
    {
      id: "s1",
      layerId: "stations",
      label: "Synthetic station",
      kind: "bike-station",
      geometry: { type: "Point", coordinates: [0.5, 0.2] },
      observationKind: "count",
      maxAgeMs: 500,
    },
    {
      id: "rail",
      layerId: "routes",
      label: "Synthetic rail",
      kind: "rail-station",
      extent: "regional",
      geometry: { type: "Point", coordinates: [2, 2] },
    },
    {
      id: "airport",
      layerId: "routes",
      label: "Synthetic airport",
      kind: "airport",
      extent: "regional",
      geometry: { type: "Point", coordinates: [3, 3] },
    },
  ],
  observations: [
    {
      id: "obs-a",
      featureId: "v1",
      kind: "position",
      observedAt: 1000,
      receivedAt: 1100,
      position: [0, 0],
    },
    {
      id: "obs-b",
      featureId: "v1",
      kind: "position",
      observedAt: 1200,
      receivedAt: 1250,
      position: [1, 1],
    },
    {
      id: "late",
      featureId: "v1",
      kind: "position",
      observedAt: 1100,
      receivedAt: 1300,
      position: [0.5, 0.5],
    },
    { id: "count-a", featureId: "s1", kind: "count", observedAt: 1000, receivedAt: 1000, count: 0 },
    {
      id: "count-missing",
      featureId: "s1",
      kind: "count",
      observedAt: 1250,
      receivedAt: 1260,
      count: null,
    },
  ],
  events: [
    { id: "plan", featureId: "v1", kind: "scheduled", at: 1150, label: "Planned event" },
    {
      id: "predict",
      featureId: "v1",
      kind: "predicted",
      at: 1350,
      receivedAt: 1250,
      label: "Predicted event",
    },
  ],
} as const satisfies GeographicReplayModel;

test("geographic and timeline surfaces share exact host cursor; no invented position or network", async ({
  page,
}, testInfo) => {
  const outbound: string[] = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "localhost") {
      outbound.push(url.hostname);
      return route.abort();
    }
    if (url.pathname === "/geo-replay-fixture.html")
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <style>body{margin:8px;font:1rem system-ui; color-scheme:light dark}main{max-width:900px;margin:auto}
      @media(prefers-color-scheme:dark){main{--luum-embed-paper:#202124;--luum-embed-panel:#36383b;--luum-embed-ink:#f3f5f7;--luum-embed-muted:#c4c7cc;--luum-embed-line:#a7aab0;--luum-embed-accent:#7eeec4;--luum-embed-focus:#7eeec4;--luum-embed-shadow:none}}</style>
      <main><luum-embed-geographic></luum-embed-geographic><luum-embed-timeline></luum-embed-timeline><output hidden>[]</output></main>
      <script type="module" src="/embed-entry.ts"></script><script type="module" src="/embed-geographic-entry.ts"></script>`,
      });
    return route.continue();
  });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/geo-replay-fixture.html");
  const moments = geographicReplayTimeline(model, { start: 900, end: 1600 });
  await page.evaluate(
    async ({ data, moments }) => {
      await customElements.whenDefined("luum-embed-geographic");
      await customElements.whenDefined("luum-embed-timeline");
      const geo = document.querySelector<LuumEmbedGeographicElement>("luum-embed-geographic");
      const timeline = document.querySelector<LuumEmbedTimelineElement>("luum-embed-timeline");
      const main = document.querySelector("main"),
        output = document.querySelector("output");
      if (!geo || !timeline || !main || !output) throw new Error("Missing linked surfaces");
      geo.model = data;
      geo.view = {
        mode: "history",
        at: 1090,
        range: { start: 900, end: 1600 },
        visibleLayerIds: ["routes", "moving", "stations"],
      };
      timeline.items = moments.map((moment) => ({
        id: moment.id,
        label: moment.id,
        timeLabel: String(moment.at),
        detail: moment.kind,
      }));
      const events: unknown[] = [];
      main.addEventListener("luum-embed-select", (event) => {
        const detail = (event as CustomEvent).detail;
        events.push(detail);
        output.textContent = JSON.stringify(events);
        if (detail.kind === "timeline") {
          const moment = moments.find((m) => m.id === detail.id);
          if (moment) {
            geo.view = { ...geo.view, mode: "history", at: moment.at };
            geo.selectedId = moment.featureId;
          }
        } else {
          const moment = moments.find((m) => m.featureId === detail.id && m.at === geo.view.at);
          if (moment) timeline.selectedId = moment.id;
        }
      });
      geo.addEventListener("luum-embed-geographic-cursor", (event) => {
        const d = (event as CustomEvent).detail;
        geo.view = { ...geo.view, ...d };
        timeline.selectedId = moments.find((m) => m.at === d.at)?.id ?? "";
      });
      await geo.updateComplete;
      await timeline.updateComplete;
    },
    { data: model, moments },
  );
  const geo = page.locator("luum-embed-geographic");
  const timeline = page.locator("luum-embed-timeline");
  const marker = geo.locator('[data-feature-id="v1"]');
  const subject = geo.locator('[part="feature"][value="v1"]');
  const station = geo.locator('[part="feature"][value="s1"]');
  await expect(subject).toContainText("Position unknown");
  await expect(geo.locator('[data-marker-kind="rail-station"]')).toHaveCount(0);
  await geo.getByRole("button", { name: "Regional", exact: true }).click();
  await expect(geo.locator('[data-marker-kind="rail-station"] svg')).toHaveCount(1);
  await expect(geo.locator('[data-marker-kind="airport"] svg')).toHaveCount(1);
  await geo.getByRole("button", { name: "Nearby", exact: true }).click();
  await expect(geo.locator('[data-marker-kind="airport"]')).toHaveCount(0);
  await expect(marker).toHaveCount(0);
  await expect(station).toContainText("Count: 0");
  if (testInfo.project.use.hasTouch)
    await timeline.getByRole("button", { name: "1100 obs-a position" }).tap();
  else await timeline.getByRole("button", { name: "1100 obs-a position" }).press("Enter");
  await expect(marker).toHaveCount(1);
  await expect(subject).toHaveAttribute("aria-pressed", "true");
  await expect(subject).toContainText("Observed position");
  const markerElement = await marker.elementHandle();
  const firstPosition = await marker.getAttribute("style");
  if (firstPosition === null) throw new Error("Missing first marker position");
  await timeline.getByRole("button", { name: "1150 plan scheduled" }).click();
  await expect(marker).toHaveAttribute("style", firstPosition);
  await timeline.getByRole("button", { name: "1250 obs-b position" }).click();
  await expect(marker).not.toHaveAttribute("style", firstPosition);
  expect(await marker.evaluate((element, previous) => element === previous, markerElement)).toBe(
    true,
  );
  const latestPosition = await marker.getAttribute("style");
  if (latestPosition === null) throw new Error("Missing latest marker position");
  await timeline.getByRole("button", { name: "1300 late position" }).click();
  await expect(marker).toHaveAttribute("style", latestPosition);
  await expect(station).toContainText("Count unknown");
  await expect(geo.locator('[part="map"] img.leaflet-tile')).toHaveCount(0);
  await geo.getByRole("button", { name: "Moving", exact: true }).click();
  await expect(marker).toHaveCount(0);
  await timeline.getByRole("button", { name: "1350 predict predicted" }).click();
  await expect(subject).toHaveCount(0);
  await geo.getByRole("button", { name: "Moving", exact: true }).click();
  await expect(marker).toHaveCount(1);
  await geo.getByRole("button", { name: "Live", exact: true }).click();
  await expect(subject).toContainText("Position stale");
  await expect(marker).toHaveCount(0);
  await expect(geo.locator('[part="map"]')).toBeVisible();
  expect(await geo.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
    true,
  );
  const hit = await station.boundingBox();
  expect(hit?.height).toBeGreaterThanOrEqual(44);
  await station.focus();
  await station.press("Space");
  await station.press("Enter");
  await expect(station).toHaveAttribute("aria-pressed", "true");
  const log = await page.locator("output").textContent();
  expect(
    JSON.parse(log ?? "[]").filter(
      (e: { kind: string; id: string }) => e.kind === "geographic" && e.id === "s1",
    ),
  ).toHaveLength(1);
  await page.screenshot({ path: testInfo.outputPath("geographic-dark.png"), fullPage: true });
  // Disconnect disposes Leaflet listeners/observer; reconnect same element safely.
  await geo.evaluate(async (element: LuumEmbedGeographicElement) => {
    const parent = element.parentElement;
    if (!parent) throw new Error("Missing embed parent");
    element.remove();
    parent.prepend(element);
    await element.updateComplete;
  });
  await expect(geo.locator(".leaflet-map-pane")).toHaveCount(1);
  await expect(station).toHaveAttribute("aria-pressed", "true");
  const priorLog = await page.locator("output").textContent();
  await geo.evaluate(async (element: LuumEmbedGeographicElement) => {
    const stale = element.shadowRoot?.querySelector<HTMLButtonElement>(
      '[part="feature"][value="s1"]',
    );
    if (!stale) throw new Error("Missing retained station");
    element.model = {
      ...element.model,
      features: element.model.features.filter((f) => f.id !== "s1"),
    };
    element.selectedId = "host-latest";
    stale.click();
    await element.updateComplete;
    if (element.selectedId !== "host-latest") throw new Error("Stale selection changed host state");
  });
  await expect(station).toHaveCount(0);
  await expect(page.locator("output")).toHaveText(priorLog ?? "");
  expect(outbound).toEqual([]);
});

test("host basemap context remains decorative through updates and extent changes", async ({
  page,
}) => {
  const outbound: string[] = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "localhost") {
      outbound.push(url.hostname);
      return route.abort();
    }
    if (url.pathname === "/geo-decorative-fixture.html")
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><luum-embed-geographic></luum-embed-geographic><script type="module" src="/embed-geographic-entry.ts"></script>',
      });
    return route.continue();
  });
  await page.goto("/geo-decorative-fixture.html");
  const geo = page.locator("luum-embed-geographic");
  await geo.evaluate(async (element: LuumEmbedGeographicElement) => {
    await customElements.whenDefined("luum-embed-geographic");
    element.model = {
      layers: [{ id: "places", label: "Places" }],
      features: [
        {
          id: "fixed",
          layerId: "places",
          label: "Fixed place",
          geometry: { type: "Point", coordinates: [0, 0] },
        },
      ],
      observations: [],
    };
    element.view = {
      mode: "history",
      at: 0,
      range: { start: 0, end: 1 },
      visibleLayerIds: ["places"],
    };
    await element.updateComplete;
  });
  const marker = geo.locator('[data-feature-id="fixed"]');
  await expect(marker).toHaveCount(1);
  const original = await marker.getAttribute("style");
  if (!original) throw new Error("Missing marker position");
  const pane = geo.locator(".leaflet-luum-basemap-pane");
  await geo.evaluate(async (element: LuumEmbedGeographicElement) => {
    element.basemapAttribution = "Synthetic data credit";
    element.basemap = [
      {
        extents: ["nearby"],
        kind: "road",
        geometry: {
          type: "LineString",
          coordinates: [
            [-0.002, 0],
            [0.002, 0],
          ],
        },
      },
      {
        extents: ["regional"],
        kind: "land",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [-0.001, -0.001],
              [0.001, -0.001],
              [0.001, 0.001],
              [-0.001, -0.001],
            ],
          ],
        },
      },
      {
        extents: ["nearby", "regional"],
        kind: "boundary",
        geometry: {
          type: "LineString",
          coordinates: [
            [-160, -80],
            [160, 80],
          ],
        },
      },
      {
        extents: ["nearby"],
        kind: "road",
        geometry: {
          type: "LineString",
          coordinates: [
            [181, 0],
            [0, 0],
          ],
        },
      },
    ];
    await element.updateComplete;
  });
  await expect(pane).toHaveAttribute("aria-hidden", "true");
  await expect(pane.locator("path")).toHaveCount(2);
  await expect(pane.locator(".leaflet-interactive")).toHaveCount(0);
  await expect(pane).toHaveCSS("pointer-events", "none");
  await expect(marker).toHaveAttribute("style", original);
  await expect(geo.locator('[part="feature"]')).toHaveCount(1);
  await expect(geo.getByText("Synthetic data credit", { exact: false })).toBeVisible();
  const result = await geo.evaluate(async (element: LuumEmbedGeographicElement) => {
    const events: unknown[] = [];
    element.addEventListener("luum-embed-select", (e) => events.push((e as CustomEvent).detail));
    const path = element.shadowRoot?.querySelector(".leaflet-luum-basemap-pane path");
    path?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const old = path;
    element.view = { ...element.view, at: 1 };
    await element.updateComplete;
    return {
      events,
      retained: old === element.shadowRoot?.querySelector(".leaflet-luum-basemap-pane path"),
    };
  });
  expect(result).toEqual({ events: [], retained: true });
  await geo.getByRole("button", { name: "Regional", exact: true }).click();
  await expect(pane.locator("path")).toHaveCount(2);
  await expect(pane.locator('path[fill]:not([fill="none"])')).toHaveCount(1);
  await expect(marker).toHaveAttribute("style", original);
  await geo.getByRole("button", { name: "Fit map", exact: true }).click();
  await expect(marker).toHaveAttribute("style", original);
  await geo.evaluate(async (element: LuumEmbedGeographicElement) => {
    element.basemap = [];
    await element.updateComplete;
  });
  await expect(pane.locator("path")).toHaveCount(0);
  await expect(marker).toHaveCount(1);
  expect(outbound).toEqual([]);
});

test("host atomic geographic extent and visible layer changes fit once without refitting ordinary updates", async ({
  page,
}) => {
  await page.route("/geo-extent-fixture.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><luum-embed-geographic></luum-embed-geographic><script type="module" src="/embed-geographic-entry.ts"></script>',
    }),
  );
  await page.goto("/geo-extent-fixture.html");
  const geo = page.locator("luum-embed-geographic");
  await geo.evaluate(async (element: LuumEmbedGeographicElement) => {
    await customElements.whenDefined("luum-embed-geographic");
    element.model = {
      layers: [
        { id: "local", label: "Local" },
        { id: "regional", label: "Rail" },
      ],
      features: [
        {
          id: "local1",
          layerId: "local",
          label: "Local one",
          geometry: { type: "Point", coordinates: [0, 0] },
        },
        {
          id: "local2",
          layerId: "local",
          label: "Local two",
          geometry: { type: "Point", coordinates: [0.001, 0.001] },
        },
        ...[
          [2, 1],
          [3, 2],
          [4, 3],
          [5, 4],
          [6, 5],
        ].map((coordinates, index) => ({
          id: "rail" + index,
          layerId: "regional",
          label: "Regional " + index,
          kind: "rail-station" as const,
          extent: "regional" as const,
          geometry: {
            type: "Point" as const,
            coordinates: [coordinates[0] ?? 0, coordinates[1] ?? 0] as const,
          },
        })),
      ],
      observations: [],
    };
    element.view = {
      mode: "history",
      extent: "nearby",
      at: 0,
      range: { start: 0, end: 10 },
      visibleLayerIds: ["local"],
    };
    await element.updateComplete;
  });
  const markers = geo.locator(".luum-geo-marker");
  await expect(markers).toHaveCount(2);
  const visible = async () =>
    geo.evaluate((element: LuumEmbedGeographicElement) => {
      const map = element.shadowRoot?.querySelector('[part="map"]');
      if (!map) throw new Error("No map");
      const b = map.getBoundingClientRect();
      return [...map.querySelectorAll(".luum-geo-marker")].every((m) => {
        const r = m.getBoundingClientRect();
        return (
          r.left >= b.left - 1 &&
          r.top >= b.top - 1 &&
          r.right <= b.right + 1 &&
          r.bottom <= b.bottom + 1
        );
      });
    });
  await expect.poll(visible).toBe(true);
  await geo.evaluate(async (el: LuumEmbedGeographicElement) => {
    el.view = { ...el.view, extent: "regional", visibleLayerIds: ["regional"] };
    await el.updateComplete;
  });
  await expect(markers).toHaveCount(5);
  await expect.poll(visible).toBe(true);
  await geo.locator(".leaflet-control-zoom-in").click();
  const positions = await markers.evaluateAll((elements) =>
    elements.map((el) => el.getAttribute("style")),
  );
  await geo.evaluate(async (el: LuumEmbedGeographicElement) => {
    el.view = { ...el.view, at: 1 };
    await el.updateComplete;
  });
  expect(
    await markers.evaluateAll((elements) => elements.map((el) => el.getAttribute("style"))),
  ).toEqual(positions);
  await geo.evaluate(async (el: LuumEmbedGeographicElement) => {
    el.view = { ...el.view, extent: "nearby", visibleLayerIds: [] };
    await el.updateComplete;
  });
  await expect(markers).toHaveCount(0);
  await geo.evaluate(async (el: LuumEmbedGeographicElement) => {
    el.view = { ...el.view, visibleLayerIds: ["local"] };
    await el.updateComplete;
  });
  await expect(markers).toHaveCount(2);
  await expect.poll(visible).toBe(true);
  await geo.evaluate(async (el: LuumEmbedGeographicElement) => {
    el.addEventListener("luum-embed-geographic-extent", () => {
      queueMicrotask(() => {
        el.view = { ...el.view, visibleLayerIds: ["regional"] };
      });
    });
  });
  await geo.getByRole("button", { name: "Regional", exact: true }).click();
  await expect(markers).toHaveCount(5);
  await expect.poll(visible).toBe(true);
  await geo.evaluate(async (el: LuumEmbedGeographicElement) => {
    el.view = { ...el.view, extent: "nearby", visibleLayerIds: ["local"] };
    el.view = { ...el.view, extent: "regional", visibleLayerIds: ["regional"] };
    await el.updateComplete;
  });
  await expect(markers).toHaveCount(5);
  await expect.poll(visible).toBe(true);
});
