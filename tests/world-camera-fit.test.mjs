import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vite-plus/test";

import { DeckWorldSurface } from "../site/world/deck-world-surface.ts";
import {
  COUNTRY_SCALE_MIN_FIT_ZOOM,
  densestRegionPositions,
  fitWorldCamera,
} from "../src/layout/world-camera-fit.ts";
import { WORLD_CAMERA_MIN_ZOOM } from "../src/layout/world-spatial-mode.ts";
import {
  createProjectedWorldInstance,
  createWorldProjection,
} from "../src/projection/world-projection.ts";

const CURRENT = Object.freeze({ longitude: 0, latitude: 20, zoom: 1, bearing: 10, pitch: 20 });
const VIEWPORT = Object.freeze({ width: 1000, height: 600 });

test("fit centres on content, keeps bearing/pitch, and zooms to its extent", () => {
  const camera = fitWorldCamera(
    [
      [10, 50, 0],
      [20, 60, 0],
    ],
    VIEWPORT,
    CURRENT,
  );
  assert.ok(Math.abs(camera.longitude - 15) < 1e-9);
  assert.ok(Math.abs(camera.latitude - 55) < 1e-9);
  assert.equal(camera.bearing, 10);
  assert.equal(camera.pitch, 20);
  assert.ok(camera.zoom > 2 && camera.zoom < 6, `zoom ${camera.zoom}`);
});

test("a country fit keeps the airport centred with room for its farthest border", () => {
  const airport = [-79.38, 9.07];
  const phone = { width: 393, height: 500 };
  const extent = [
    [-83.05, 8.04, 0],
    [-77.16, 9.63, 0],
  ];
  const camera = fitWorldCamera(extent, phone, CURRENT, 10, airport);
  assert.deepEqual([camera.longitude, camera.latitude], airport);
  const pixelsPerDegree = (512 / 360) * 2 ** camera.zoom;
  assert.ok((airport[0] - extent[0][0]) * pixelsPerDegree < phone.width * 0.35);
});

test("fit takes the short way around the antimeridian", () => {
  const camera = fitWorldCamera(
    [
      [170, 0, 0],
      [-170, 0, 0],
    ],
    VIEWPORT,
    CURRENT,
  );
  assert.ok(Math.abs(Math.abs(camera.longitude) - 180) < 1e-9, `longitude ${camera.longitude}`);
  assert.ok(camera.zoom > 2);
});

test("content inside one city is framed at country scale, never at city or state level", () => {
  const phone = { width: 412, height: 800 };
  const city = fitWorldCamera(
    [
      [-87.19, 14.07, 0],
      [-87.21, 14.09, 0],
    ],
    phone,
    CURRENT,
  );
  const pixelsPerDegree = (512 / 360) * 2 ** city.zoom;
  const visibleDegrees =
    Math.min(phone.width, phone.height * Math.cos((14 * Math.PI) / 180)) / pixelsPerDegree;
  assert.ok(visibleDegrees >= 7, `only ${visibleDegrees.toFixed(1)} degrees visible`);
});

test("a single point fits at a bounded regional zoom; nothing to fit returns null", () => {
  assert.equal(fitWorldCamera([[5, 5, 0]], VIEWPORT, CURRENT).zoom <= 6, true);
  assert.equal(fitWorldCamera([], VIEWPORT, CURRENT), null);
});

function runtime({ flyToInterpolator } = {}) {
  const views = [];
  const initialViewStates = [];
  const deckProps = [];
  return {
    views,
    initialViewStates,
    deckProps,
    ...(flyToInterpolator
      ? {
          createFlyToInterpolator: () => flyToInterpolator,
        }
      : {}),
    createGlobeView: (props) => ({ props }),
    createScatterplotLayer: (props) => ({ props }),
    createPathLayer: (props) => ({ props }),
    createDeck(props) {
      initialViewStates.push(props.initialViewState);
      deckProps.push(props);
      return {
        setProps(props) {
          if (props.viewState) views.push(props.viewState);
        },
        pickObject: () => null,
        getViewports: () => [],
        redraw() {},
        finalize() {},
      };
    },
  };
}

function placed(longitude, latitude) {
  return createWorldProjection({
    instances: [
      createProjectedWorldInstance({
        id: `e-${longitude}::o`,
        canonicalId: `e-${longitude}`,
        occurrenceId: "o",
        geographicAnchors: [{ placeId: `p-${longitude}`, longitude, latitude, influence: 1 }],
        temporalWeight: 1,
        visualWeight: 1,
        retained: false,
      }),
    ],
    edges: [],
  });
}

test("default startup begins zoomed out and flies once to readable content", () => {
  const flyToInterpolator = { kind: "fly-to" };
  const r = runtime({ flyToInterpolator });
  const surface = new DeckWorldSurface({ clientWidth: 1000, clientHeight: 600 }, r);

  assert.equal(r.initialViewStates.length, 1);
  assert.equal(
    r.initialViewStates[0].zoom,
    WORLD_CAMERA_MIN_ZOOM,
    "the default world camera starts at the minimum zoom before content is available",
  );

  surface.setProjection(placed(30, 40));
  assert.equal(surface.getCamera().longitude, 30);
  assert.equal(surface.getCamera().latitude, 40);
  assert.ok(
    surface.getCamera().zoom < 6,
    "startup frames a country-sized area instead of zooming in on the one place",
  );

  const startupFlight = r.views.at(-1);
  assert.equal(startupFlight.transitionInterpolator, flyToInterpolator);
  assert.equal(startupFlight.transitionDuration, "auto");

  const viewStateCount = r.views.length;
  r.deckProps[0].onViewStateChange({
    viewState: { longitude: 15, latitude: 30, zoom: 2, bearing: 0, pitch: 20 },
    interactionState: { inTransition: true },
  });
  assert.equal(
    r.views.length,
    viewStateCount,
    "controlled camera handoff must not overwrite deck's in-flight startup transition",
  );
  r.deckProps[0].onInteractionStateChange({ inTransition: false });
  assert.equal(
    r.views.length,
    viewStateCount,
    "transition settlement must wait for deck's final view-state frame instead of echoing control",
  );

  surface.setProjection(placed(-60, -10));
  assert.equal(
    r.views.length,
    viewStateCount,
    "later projection updates never replay startup flight",
  );
});

test("reduced motion skips the startup flight while keeping the readable fit", () => {
  const originalMatchMedia = globalThis.matchMedia;
  globalThis.matchMedia = (query) => ({ matches: query === "(prefers-reduced-motion: reduce)" });
  onTestFinished(() => {
    globalThis.matchMedia = originalMatchMedia;
  });

  const flyToInterpolator = { kind: "fly-to" };
  const r = runtime({ flyToInterpolator });
  const surface = new DeckWorldSurface({ clientWidth: 1000, clientHeight: 600 }, r);
  surface.setProjection(placed(30, 40));

  assert.ok(surface.getCamera().zoom < 6, "country-scale opening frame");
  assert.equal(r.views.at(-1).transitionInterpolator, undefined);
  assert.equal(r.views.at(-1).transitionDuration, undefined);
});

test("without a caller camera startup zooms to readable content exactly once", () => {
  const r = runtime();
  const surface = new DeckWorldSurface({ clientWidth: 1000, clientHeight: 600 }, r);
  surface.setProjection(createWorldProjection({ instances: [], edges: [] }));
  assert.equal(r.views.length, 0, "empty content does not move the camera");

  surface.setProjection(placed(30, 40));
  assert.equal(surface.getCamera().longitude, 30);
  assert.equal(surface.getCamera().latitude, 40);
  assert.ok(
    surface.getCamera().zoom < 6 && surface.getCamera().zoom > 2,
    "startup uses the country-scale content fit instead of the whole-globe overview",
  );

  surface.setProjection(placed(-60, -10));
  assert.equal(surface.getCamera().longitude, 30, "later updates never yank the camera");
});

test("zoom to content progressively drills deeper without resetting to the same fit", () => {
  const r = runtime();
  const surface = new DeckWorldSurface({ clientWidth: 1000, clientHeight: 600 }, r);
  surface.setProjection(placed(30, 40));

  const fittedZoom = surface.getCamera().zoom;
  surface.zoomToContent();
  const firstZoom = surface.getCamera().zoom;
  surface.zoomToContent();
  const secondZoom = surface.getCamera().zoom;

  assert.ok(firstZoom > fittedZoom, "first zoom-to-content step advances beyond the readable fit");
  assert.ok(secondZoom > firstZoom, "repeated zoom-to-content must continue drilling in");
  assert.ok(Math.abs(firstZoom - (fittedZoom + 0.85)) < 1e-9);
  assert.ok(Math.abs(secondZoom - (firstZoom + 0.85)) < 1e-9);
});

test("a caller-chosen or explicitly set camera is never overridden by fitting", () => {
  const r = runtime();
  const surface = new DeckWorldSurface({}, r, CURRENT);
  surface.setProjection(placed(30, 40));
  assert.equal(surface.getCamera().longitude, 0);

  const r2 = runtime();
  const later = new DeckWorldSurface({}, r2);
  later.setCamera({ ...CURRENT, longitude: 5 });
  later.setProjection(placed(30, 40));
  assert.equal(later.getCamera().longitude, 5);
});

test("fit keeps each axis inside its own viewport side at high latitude", () => {
  // GlobeView matches Web Mercator at the camera latitude: one degree of
  // longitude spans 512/360·2^zoom px, one of latitude that over cos(lat).
  const positions = [
    [4, 47, 0],
    [14, 56, 0],
  ];
  for (const viewport of [
    { width: 390, height: 340 },
    { width: 1440, height: 555 },
  ]) {
    const camera = fitWorldCamera(positions, viewport, CURRENT);
    if (!camera) throw new Error("expected a fitted camera");
    const perDegree = (512 / 360) * 2 ** camera.zoom;
    const cos = Math.cos((camera.latitude * Math.PI) / 180);
    const width = 10 * perDegree;
    const height = (9 * perDegree) / cos;
    assert.ok(width <= viewport.width * 0.7 + 1e-6, `width ${width} in ${viewport.width}`);
    assert.ok(height <= viewport.height * 0.7 + 1e-6, `height ${height} in ${viewport.height}`);
    assert.ok(
      Math.max(width / viewport.width, height / viewport.height) > 0.69,
      "the limiting axis fills the fit share",
    );
  }
});

test("globe overview faces the content and stays valid on tiny viewports", async () => {
  const { globeOverviewCamera } = await import("../src/layout/world-camera-fit.ts");
  const content = [
    [8, 49, 0],
    [11, 52, 0],
  ];
  const overview = globeOverviewCamera(content, { width: 1280, height: 430 }, CURRENT);
  assert.ok(Math.abs(overview.longitude - 9.5) < 1e-9);
  assert.ok(overview.zoom > 0 && overview.zoom < 3, `zoom ${overview.zoom}`);
  const tiny = globeOverviewCamera(content, { width: 320, height: 90 }, CURRENT);
  assert.ok(tiny.zoom >= 0, `zoom ${tiny.zoom}`);
});

function placedAt(points) {
  return createWorldProjection({
    instances: points.map(([longitude, latitude]) =>
      createProjectedWorldInstance({
        id: `e-${longitude}::o`,
        canonicalId: `e-${longitude}`,
        occurrenceId: "o",
        geographicAnchors: [{ placeId: `p-${longitude}`, longitude, latitude, influence: 1 }],
        temporalWeight: 1,
        visualWeight: 1,
        retained: false,
      }),
    ),
    edges: [],
  });
}

test("content fit keeps every place in frame instead of zooming into the busiest", () => {
  const r = runtime();
  const surface = new DeckWorldSurface({ clientWidth: 1000, clientHeight: 600 }, r);
  surface.setProjection(
    placedAt([
      [-87.2, 14.1],
      [18.1, 59.3],
    ]),
  );
  const camera = surface.getCamera();
  assert.ok(
    camera.zoom <= 3,
    `two places ~9,000 km apart need a continental frame, got zoom ${camera.zoom}`,
  );
  assert.ok(
    camera.longitude > -87.2 && camera.longitude < 18.1,
    "the frame is centred between the places",
  );
});

test("a committed projection re-frames an automatic camera but never one the user moved", () => {
  const r = runtime();
  const surface = new DeckWorldSurface({ clientWidth: 1000, clientHeight: 600 }, r);
  surface.setProjection(placed(30, 40));
  surface.setProjection(placed(-60, -10));
  surface.refitCommittedProjection();
  assert.equal(
    surface.getCamera().longitude,
    -60,
    "an untouched automatic frame follows the new window",
  );

  surface.setCamera({ longitude: 5, latitude: 5, zoom: 4, bearing: 0, pitch: 20 });
  surface.setProjection(placed(100, 20));
  surface.refitCommittedProjection();
  assert.equal(surface.getCamera().longitude, 5, "a camera the user placed stays put");
});

test("regional story focus frames a country and its neighbors without changing detail focus", () => {
  for (const [longitude, latitude] of [
    [18.0686, 59.3293],
    [-87.19, 14.07],
  ]) {
    const r = runtime();
    const viewport = { clientWidth: 412, clientHeight: 600 };
    const surface = new DeckWorldSurface(viewport, r);
    surface.setProjection(placed(longitude, latitude));
    surface.setCamera({ ...CURRENT, longitude, latitude, zoom: 12 });
    surface.focusEntity(`e-${longitude}`, "regional");
    const regional = surface.getCamera();
    const pixelsPerDegree = (512 / 360) * 2 ** regional.zoom;
    const visibleDegrees =
      Math.min(viewport.clientWidth, viewport.clientHeight * Math.cos((latitude * Math.PI) / 180)) /
      pixelsPerDegree;
    assert.ok(visibleDegrees >= 24, `only ${visibleDegrees} degrees visible`);
    assert.ok(Math.abs(regional.longitude - longitude) < 1e-9);
    assert.equal(regional.latitude, latitude);
    surface.focusEntity(`e-${longitude}`);
    assert.ok(surface.getCamera().zoom > regional.zoom, "explicit detail focus remains available");
    surface.destroy();
  }
});

test("regional focus measures a resized stage before ResizeObserver delivery", () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const viewport = { clientWidth: 570, clientHeight: 338 };
  const surface = new DeckWorldSurface(viewport, runtime(), CURRENT);
  onTestFinished(() => {
    surface.destroy();
    vi.unstubAllGlobals();
  });
  const longitude = 18.0686;
  const latitude = 59.3293;
  surface.setProjection(placed(longitude, latitude));
  surface.focusEntity(`e-${longitude}`, "regional");

  // Collapsing the chapter dock changes both stage dimensions in one layout update.
  viewport.clientWidth = 844;
  viewport.clientHeight = 260;
  surface.focusEntity(`e-${longitude}`, "regional");

  const expected = fitWorldCamera(
    [[longitude, latitude, 0]],
    { width: viewport.clientWidth, height: viewport.clientHeight },
    CURRENT,
    18,
  );
  assert.equal(surface.getCamera().zoom, expected.zoom);
});

test("passive deck startup feedback cannot steal the first content fit", () => {
  const r = runtime();
  const surface = new DeckWorldSurface({ clientWidth: 390, clientHeight: 600 }, r);
  r.deckProps[0].onViewStateChange({ viewState: r.initialViewStates[0], interactionState: {} });
  surface.setProjection(placed(30, 40));
  assert.equal(surface.getCamera().longitude, 30);
  assert.equal(surface.getCamera().latitude, 40);
  assert.ok(surface.getCamera().zoom > 2);
});

test("initial anchored content delivered as a committed delta is framed", () => {
  const r = runtime();
  const surface = new DeckWorldSurface({ clientWidth: 390, clientHeight: 600 }, r);
  surface.setProjection(createWorldProjection({ instances: [], edges: [] }));
  surface.applyProjectionDelta({
    addedInstances: placed(30, 40).instances,
    removedInstanceIds: [],
    updatedInstances: [],
    addedEdges: [],
    removedEdgeIds: [],
    updatedEdges: [],
  });
  surface.refitCommittedProjection();
  assert.equal(surface.getCamera().longitude, 30);
  assert.equal(surface.getCamera().latitude, 40);
  assert.ok(surface.getCamera().zoom > 2);
});

test.each([false, true])(
  "late passive startup feedback cannot replace a content fit (flight: %s)",
  (flight) => {
    const r = runtime(flight ? { flyToInterpolator: { kind: "fly-to" } } : {});
    const surface = new DeckWorldSurface({ clientWidth: 390, clientHeight: 600 }, r);
    surface.setProjection(placed(30, 40));
    const fitted = surface.getCamera();
    r.deckProps[0].onViewStateChange({ viewState: r.initialViewStates[0], interactionState: {} });
    assert.deepEqual(
      surface.getCamera(),
      fitted,
      "the default viewport cannot replace the fitted content",
    );
    r.deckProps[0].onViewStateChange({ viewState: fitted, interactionState: {} });
    assert.deepEqual(surface.getCamera(), fitted);
    r.deckProps[0].onViewStateChange({
      viewState: { ...fitted, longitude: 34 },
      interactionState: { isPanning: true },
    });
    assert.equal(surface.getCamera().longitude, 34, "a real gesture can interrupt startup framing");
  },
);

// Fictional places on two continents: many on one, few on the other.
const FAR_APART = [
  ...Array.from({ length: 12 }, (_, index) => [
    -87 + (index % 4) * 0.8,
    14.5 + (index % 3) * 0.7,
    0,
  ]),
  [18, 59.3, 0],
  [18.4, 59.1, 0],
  [11.9, 57.7, 0],
];

test("content spanning several countries opens on the one with the most content", () => {
  const whole = fitWorldCamera(FAR_APART, VIEWPORT, CURRENT);
  assert.ok(whole.zoom < COUNTRY_SCALE_MIN_FIT_ZOOM, "the whole set needs a globe-scale frame");
  const region = densestRegionPositions(FAR_APART);
  assert.equal(region.length, 12, "only the busiest country is framed");
  const camera = fitWorldCamera(region, VIEWPORT, CURRENT);
  assert.ok(camera.zoom >= COUNTRY_SCALE_MIN_FIT_ZOOM, `zoom ${camera.zoom}`);
  assert.ok(camera.longitude < -80 && camera.longitude > -90);
});

test("content inside one region is framed whole, and the choice is deterministic", () => {
  const near = FAR_APART.slice(0, 12);
  assert.equal(densestRegionPositions(near).length, 12);
  const key = (list) => list.map((position) => position.join(",")).sort();
  assert.deepEqual(
    key(densestRegionPositions(FAR_APART)),
    key(densestRegionPositions([...FAR_APART].reverse())),
  );
  assert.equal(
    densestRegionPositions([
      [-87, 14, 0],
      [18, 59, 0],
    ]).length,
    2,
    "no clear leader keeps everything in frame",
  );
  assert.deepEqual(densestRegionPositions([]), []);
});
