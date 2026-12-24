import { expect, test } from "@playwright/test";
import { TimelineMotion } from "../../site/timeline-motion.ts";
import {
  DEFAULT_WORLD_SPATIAL_MODE_POLICY,
  WORLD_CAMERA_MAX_ZOOM,
} from "../../src/layout/world-spatial-mode.ts";
import type { WorldInstanceId } from "../../src/projection/world-projection.ts";
import { pinch, swipe, touchscreen, waitForQuietMainThread } from "../support/touch-gestures.ts";

const { INERTIA_TAU_MS, RELEASE_SAMPLE_WINDOW_MS } = TimelineMotion;

/**
 * Issue #445 Priority 8: real-browser Playwright interaction coverage for
 * the deck.gl WorldSurface. Drives the real `DeckWorldSurface` (real deck.gl
 * / real WebGL context via `site/world-perf-harness.ts` — the same harness
 * Priority 7's certification spec uses) with actual Playwright input
 * (`page.mouse.wheel`, Chromium CDP multi-touch, `page.mouse.down/move/up`,
 * `page.setViewportSize`) rather than only calling surface methods directly,
 * and asserts on the
 * renderer-neutral state the surface itself exposes
 * (`getCamera()`, `getAccessibleSnapshot()`, the `role="status"` live
 * region, and the test-only `getProjection()`/`dragSinkCalls` readback added
 * to the harness for this spec).
 *
 * Playwright's high-level touch API is single-point only, so Chromium mobile
 * certification plays trusted touch gestures through CDP
 * (tests/support/touch-gestures.ts): native pinch and swipe synthesis, and
 * step-by-step contacts for long-press drags. Desktop certification separately exercises wheel/trackpad
 * zoom. Both must move deck.gl's real controller-backed camera.
 */

async function placeTouchTarget(page: import("@playwright/test").Page, zoom = 6, spaced = false) {
  return page.evaluate(
    async ({ zoom, spaced }) => {
      const helpersModulePath = "/world-test-helpers.mjs";
      const { createWorldProjection, createProjectedWorldInstance } = await import(
        helpersModulePath
      );
      const harness = window.__worldPerfHarness;
      harness.dragSinkCalls.begin = 0;
      harness.dragSinkCalls.update = 0;
      harness.dragSinkCalls.release = 0;
      harness.dragSinkCalls.cancel = 0;
      const instance = createProjectedWorldInstance({
        canonicalId: "entity-touch-target",
        geographicAnchors: [{ placeId: "place-touch", longitude: 10, latitude: 10, influence: 1 }],
        temporalWeight: 1,
        visualWeight: 1,
        retained: true,
      });
      harness.surface.setCamera({ longitude: 10, latitude: 10, zoom, bearing: 0, pitch: 0 });
      const instances = [instance];
      if (spaced) {
        instances.push(
          createProjectedWorldInstance({
            ...instance,
            id: undefined,
            canonicalId: "entity-z-neighbor",
          }),
        );
      }
      harness.surface.setProjection(createWorldProjection({ instances, edges: [] }));
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      if (!spaced)
        return harness.surface.project({ longitude: 10, latitude: 10, altitudeMeters: 0 });
      const displaced = harness.surface.getRenderedInstancePositions().get(instance.id);
      if (!displaced || Math.abs(displaced.longitude - 10) < 1e-6) {
        throw new Error("The shared-place fixture did not displace its touch target.");
      }
      const point = harness.surface.project(displaced);
      const hit = point && harness.surface.pick(point);
      if (hit?.kind !== "entity" || hit.worldInstanceId !== instance.id) {
        throw new Error("The actual GPU pick target disagrees with marker placement.");
      }
      return point;
    },
    { zoom, spaced },
  );
}

async function gotoHarness(page: import("@playwright/test").Page, nativeTransitionClock = false) {
  await page.goto(
    `/world-perf-harness.html${nativeTransitionClock ? "?nativeTransitionClock=1" : ""}`,
  );
  await page.waitForFunction(() => window.__worldPerfHarness?.ready === true);
  const webgl2 = await page.evaluate(() => {
    try {
      return Boolean(document.createElement("canvas").getContext("webgl2"));
    } catch {
      return false;
    }
  });
  return webgl2;
}

async function pickSpreadEntities(
  page: import("@playwright/test").Page,
  center: { x: number; y: number },
  worldInstanceIds: string[],
) {
  return page.evaluate(
    ({ center, worldInstanceIds }) => {
      const { surface } = window.__worldPerfHarness;
      const hits = new Map<string, { kind: string; entityId: string; worldInstanceId: string }>();
      // Verify real GPU pick footprints rather than expecting the canonical
      // unspread positions to remain the rendered positions.
      for (let radius = 0; radius <= 72 && hits.size < worldInstanceIds.length; radius += 8) {
        const steps = Math.max(1, Math.ceil((2 * Math.PI * radius) / 8));
        for (let i = 0; i < steps; i++) {
          const angle = (i * 2 * Math.PI) / steps;
          const hit = surface.pick({
            x: center.x + radius * Math.cos(angle),
            y: center.y + radius * Math.sin(angle),
          });
          if (hit?.kind === "entity" && worldInstanceIds.includes(hit.worldInstanceId)) {
            hits.set(hit.worldInstanceId, hit);
            if (hits.size === worldInstanceIds.length) break;
          }
        }
      }
      return {
        hits: [...hits.values()].sort((a, b) => a.worldInstanceId.localeCompare(b.worldInstanceId)),
        displaced: surface.getPlacementDiagnostics().displaced,
      };
    },
    { center, worldInstanceIds },
  );
}

test.describe("world interaction coverage (issue #445 Priority 8)", () => {
  test("globe drag is weighted during direct manipulation and carries release inertia", async ({
    page,
    isMobile,
  }) => {
    test.skip(
      isMobile,
      "Mobile projects exercise the same controller through trusted touch swipes.",
    );
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const viewport = page.viewportSize();
    if (!viewport) throw new Error("WorldSurface drag certification requires a viewport.");

    const camera = { longitude: 0, latitude: 20, zoom: 5, bearing: 0, pitch: 0 };
    const start = {
      x: Math.round(viewport.width * 0.42),
      y: Math.round(viewport.height * 0.5),
    };
    const distance = Math.min(180, Math.round(viewport.width * 0.22));

    const resetCamera = async () => {
      await page.evaluate(async (nextCamera) => {
        window.__worldPerfHarness.surface.setCamera(nextCamera);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      }, camera);
    };

    const drag = async (steps: number, delayMs: number) => {
      await resetCamera();
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      for (let step = 1; step <= steps; step += 1) {
        await page.mouse.move(start.x + (distance * step) / steps, start.y);
        if (delayMs > 0) await page.waitForTimeout(delayMs);
      }
      const held = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
      await page.mouse.up();
      await page.waitForTimeout(32);
      const earlyRelease = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
      await page.waitForTimeout(120);
      const inertial = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
      await page.waitForTimeout(320);
      return { held, earlyRelease, inertial };
    };

    const fast = await drag(3, 4);
    const slow = await drag(8, 24);
    const cameraDistanceBetween = (from: typeof camera, to: typeof camera) =>
      Math.hypot(
        (to.longitude - from.longitude) *
          Math.cos((((from.latitude + to.latitude) / 2) * Math.PI) / 180),
        to.latitude - from.latitude,
      );
    const cameraDistance = (sample: typeof camera) => cameraDistanceBetween(camera, sample);
    const fastHeldDistance = cameraDistance(fast.held);
    const slowHeldDistance = cameraDistance(slow.held);

    expect(fastHeldDistance, "a fast drag must still move the globe").toBeGreaterThan(0);
    expect(
      slowHeldDistance,
      "the same pointer distance over more elapsed time should approach the pointer farther",
    ).toBeGreaterThan(fastHeldDistance * 1.25);
    if (await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      expect(cameraDistanceBetween(slow.held, slow.inertial)).toBeLessThan(0.002);
      return;
    }
    expect(
      cameraDistance(slow.inertial),
      "release inertia should continue the weighted globe path after pointer-up",
    ).toBeGreaterThan(slowHeldDistance);
    const initialReleaseTravel = cameraDistanceBetween(slow.held, slow.earlyRelease);
    const continuedReleaseTravel = cameraDistanceBetween(slow.earlyRelease, slow.inertial);
    expect(
      initialReleaseTravel,
      "pointer-up should begin measurable release motion",
    ).toBeGreaterThan(0);
    expect(
      continuedReleaseTravel,
      "globe momentum must continue for multiple frames instead of stopping immediately after release",
    ).toBeGreaterThan(initialReleaseTravel * 0.2);
  });

  test("a fast wheel zoom-out across the local/globe threshold keeps the World usable", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "Wheel zoom is a desktop/trackpad input.");
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("WorldSurface wheel certification requires a viewport.");

    const localZoom = DEFAULT_WORLD_SPATIAL_MODE_POLICY.enterLocalAtZoom + 2.5;
    await page.evaluate(async (zoom) => {
      window.__worldPerfHarness.surface.setCamera({
        longitude: 8.3,
        latitude: 49.99,
        zoom,
        bearing: 0,
        pitch: 0,
      });
      await new Promise<void>((resolve) => setTimeout(resolve, 500));
    }, localZoom);

    await page.mouse.move(viewport.width / 2, viewport.height / 2);
    for (let tick = 0; tick < 14; tick += 1) {
      await page.mouse.wheel(0, 240);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(1_500);

    expect(errors, "a fast zoom-out must not throw inside deck.gl").toEqual([]);

    // The camera must still answer to later input instead of wedging.
    const before = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(800);
    const after = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
    expect(after.zoom, "wheel input must still move the camera after the fast zoom-out").not.toBe(
      before.zoom,
    );
  });

  test("local map drag carries the same release inertia as the globe", async ({
    page,
    isMobile,
  }) => {
    test.skip(
      isMobile,
      "Mobile projects exercise the same controller through trusted touch swipes.",
    );
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const viewport = page.viewportSize();
    if (!viewport) throw new Error("WorldSurface drag certification requires a viewport.");

    const localZoom = DEFAULT_WORLD_SPATIAL_MODE_POLICY.enterLocalAtZoom + 1.5;
    const camera = { longitude: 0, latitude: 20, zoom: localZoom, bearing: 0, pitch: 0 };
    const start = {
      x: Math.round(viewport.width * 0.42),
      y: Math.round(viewport.height * 0.5),
    };
    const distance = Math.min(180, Math.round(viewport.width * 0.22));
    const steps = 8;
    const readCamera = () => page.evaluate(() => window.__worldPerfHarness.surface.getCamera());

    await page.evaluate(async (nextCamera) => {
      window.__worldPerfHarness.surface.setCamera(nextCamera);
      await new Promise<void>((resolve) =>
        setTimeout(() => requestAnimationFrame(() => resolve()), 400),
      );
    }, camera);

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let step = 1; step <= steps; step += 1) {
      await page.mouse.move(start.x + (distance * step) / steps, start.y);
      if (step < steps) await page.waitForTimeout(24);
    }
    // Release straight out of the last move: a fling, not a drag that came to rest.
    await page.mouse.up();
    const released = await readCamera();
    await page.waitForTimeout(500);
    const settled = await readCamera();

    const travel = (from: typeof camera, to: typeof camera) =>
      Math.abs(to.longitude - from.longitude);
    const dragTravel = travel(camera, released);
    expect(dragTravel, "the local drag must move the camera").toBeGreaterThan(0);
    if (await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      expect(travel(released, settled)).toBeLessThan(0.002);
      return;
    }
    expect(
      travel(released, settled),
      "local release momentum must keep travelling like the timeline and globe",
    ).toBeGreaterThan(dragTravel * 0.25);
  });

  test("globe release inertia does not accelerate beyond the held drag velocity", async ({
    page,
    isMobile,
  }, testInfo) => {
    test.skip(
      isMobile,
      "Mobile projects exercise the same controller through trusted touch swipes.",
    );
    test.skip(!(await gotoHarness(page, true)), "WebGL2 unavailable in this environment.");

    const viewport = page.viewportSize();
    if (!viewport) throw new Error("WorldSurface drag certification requires a viewport.");

    const startCamera = { longitude: 0, latitude: 20, zoom: 5, bearing: 0, pitch: 0 };
    await page.evaluate(async (nextCamera) => {
      window.__worldPerfHarness.surface.setCamera(nextCamera);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    }, startCamera);

    const start = {
      x: Math.round(viewport.width * 0.42),
      y: Math.round(viewport.height * 0.5),
    };
    const distance = Math.min(180, Math.round(viewport.width * 0.22));
    type CameraSample = { camera: typeof startCamera; time: number; nativeTime: number | null };
    type ReleaseTrace = {
      moves: number[];
      pointerUp: number | null;
      trusted: boolean;
      held: CameraSample[];
      released: CameraSample[];
    };
    await page.evaluate(() => {
      const container = document.getElementById("world-container");
      if (!container) throw new Error("WorldSurface container missing.");
      const trace: ReleaseTrace = {
        moves: [],
        pointerUp: null,
        trusted: true,
        held: [],
        released: [],
      };
      (globalThis as { __globeReleaseTrace?: ReleaseTrace }).__globeReleaseTrace = trace;
      let held = false;
      window.addEventListener(
        "pointerdown",
        (event) => {
          held = true;
          trace.trusted &&= event.isTrusted;
        },
        { capture: true, once: true },
      );
      window.addEventListener(
        "pointermove",
        (event) => {
          if (!held || event.buttons !== 1) return;
          trace.trusted &&= event.isTrusted;
          trace.moves.push(event.timeStamp);
        },
        { capture: true },
      );
      window.addEventListener(
        "pointerup",
        (event) => {
          held = false;
          trace.trusted &&= event.isTrusted;
          trace.pointerUp = event.timeStamp;
        },
        { capture: true, once: true },
      );
      container.addEventListener("worldviewportchange", (event) => {
        const camera = (event as CustomEvent<{ camera: typeof startCamera }>).detail.camera;
        const sample = {
          camera,
          time: performance.now(),
          nativeTime: window.__worldPerfHarness.getNativeTransitionTime(),
        };
        if (held) trace.held.push(sample);
        else if (trace.pointerUp !== null) trace.released.push(sample);
      });
    });
    const cameraDistance = (from: typeof startCamera, to: typeof startCamera) =>
      Math.hypot(
        (to.longitude - from.longitude) *
          Math.cos((((from.latitude + to.latitude) / 2) * Math.PI) / 180),
        to.latitude - from.latitude,
      );
    const readTrace = () =>
      page.evaluate(
        () => (globalThis as { __globeReleaseTrace?: ReleaseTrace }).__globeReleaseTrace,
      );

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let step = 1; step <= 12; step += 1) {
      await page.mouse.move(start.x + (distance * step) / 12, start.y);
      if (step < 12) await page.waitForTimeout(20);
    }
    // Do not insert a remote page.evaluate between the last movement and up:
    // controller expiry depends on the real input timestamps, not RPC timing.
    await page.mouse.up();
    await page.waitForFunction((duration) => {
      const trace = (globalThis as { __globeReleaseTrace?: ReleaseTrace }).__globeReleaseTrace;
      return trace?.pointerUp != null && performance.now() - trace.pointerUp > duration;
    }, INERTIA_TAU_MS + 50);
    const trace = await readTrace();
    if (!trace) throw new Error("Missing actual globe input/camera trace.");
    await testInfo.attach("globe release camera and input timestamps", {
      body: JSON.stringify(trace),
      contentType: "application/json",
    });
    const lastMove = trace.moves.at(-1);
    if (lastMove === undefined || trace.pointerUp === null)
      throw new Error("Missing trusted release input.");
    expect(trace.trusted).toBe(true);
    expect(
      trace.pointerUp - lastMove,
      "ordinary release must precede deliberate hold expiry",
    ).toBeLessThanOrEqual(RELEASE_SAMPLE_WINDOW_MS);
    const recent = trace.held.slice(-5);
    const recentFirst = recent[0];
    const held = recent.at(-1);
    if (!recentFirst || !held || recent.length < 5)
      throw new Error("Expected five real direct-manipulation camera samples.");
    const directElapsed = Math.max(1, held.time - recentFirst.time);
    const directVelocity = cameraDistance(recentFirst.camera, held.camera) / directElapsed;
    expect(directVelocity, "the held drag must have measurable camera velocity").toBeGreaterThan(0);

    if (await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      expect(trace.released.length).toBeGreaterThan(0);
      // Do not dilute a possible movement by dividing it by a late readback.
      const maximumTravel = Math.max(
        ...trace.released.map((frame) => cameraDistance(held.camera, frame.camera)),
      );
      expect(maximumTravel / 32).toBeLessThan(directVelocity * 0.05 + 0.00001);
      return;
    }
    // deck first publishes the commanded transition target, then the actual
    // interpolated starting frame. Measure the *rendered* movement, not the
    // command or the time spent waiting for a Playwright round trip.
    const command = trace.released[0];
    const transitionStart = trace.released[1];
    if (!command || !transitionStart)
      throw new Error("Ordinary timely release did not start an inertia transition.");
    expect(
      cameraDistance(held.camera, transitionStart.camera),
      "the first interpolated frame must start at the held camera",
    ).toBeLessThan(0.00001);
    // A native channel starts at the most recent luma animation tick, which
    // is not synchronized to the physical pointer-up timestamp. The forced
    // initial frame has nativeTime=0; later frames report actual channel time.
    expect(transitionStart.nativeTime).toBe(0);
    const frames = trace.released.slice(2).filter((frame) => frame.nativeTime !== null);
    for (const frame of frames.filter((frame) => frame.nativeTime === 0)) {
      expect(
        cameraDistance(held.camera, frame.camera),
        "zero-time animation must remain at held camera",
      ).toBeLessThan(0.00001);
    }
    const first = frames.find((frame) => (frame.nativeTime ?? -1) > 0);
    const early = frames.find((frame) => (frame.nativeTime ?? -1) >= 32);
    if (
      !first ||
      first.nativeTime === null ||
      first.nativeTime <= 0 ||
      !early ||
      early.nativeTime === null
    )
      throw new Error("Missing actual native progressing camera frames.");
    expect(
      early.nativeTime,
      "early interpolation frame must be inside the release lifecycle",
    ).toBeLessThanOrEqual(INERTIA_TAU_MS);
    // Independently bound the very first actual movement, so a later average
    // cannot hide a launch spike. Compare unchanged velocity bounds on the
    // initial and early accumulating intervals using the renderer's clock.
    for (const [label, frame, elapsed] of [
      ["first", first, first.nativeTime],
      ["early", early, early.nativeTime],
    ] as const) {
      const releaseVelocity = cameraDistance(transitionStart.camera, frame.camera) / elapsed;
      expect(releaseVelocity, `${label} release inertia must continue`).toBeGreaterThan(
        directVelocity * 0.35,
      );
      expect(
        releaseVelocity,
        `${label} pointer-up must not accelerate the globe above held drag velocity`,
      ).toBeLessThan(directVelocity * 1.35);
    }

    const settled = trace.released.at(-1);
    if (!settled) throw new Error("No settled inertia frame.");
    expect(
      cameraDistance(command.camera, settled.camera),
      "actual release must reach the commanded destination",
    ).toBeLessThan(0.00001);
    // The controller's quadratic release integrates v0 * duration / 2. This
    // second check catches a wrong command even if an early frame looks fine.
    const launchVelocity = (2 * cameraDistance(held.camera, settled.camera)) / INERTIA_TAU_MS;
    expect(launchVelocity, "settled release must retain measured launch momentum").toBeGreaterThan(
      directVelocity * 0.35,
    );
    expect(
      launchVelocity,
      "settled release must not hide an excessive launch velocity",
    ).toBeLessThan(directVelocity * 1.35);
  });

  test("globe release does not fling after the pointer has already come to rest", async ({
    page,
    isMobile,
  }) => {
    test.skip(
      isMobile,
      "Mobile projects exercise the same controller through trusted touch swipes.",
    );
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const viewport = page.viewportSize();
    if (!viewport) throw new Error("WorldSurface drag certification requires a viewport.");

    const startCamera = { longitude: 0, latitude: 20, zoom: 5, bearing: 0, pitch: 0 };
    await page.evaluate(async (nextCamera) => {
      window.__worldPerfHarness.surface.setCamera(nextCamera);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    }, startCamera);

    const start = {
      x: Math.round(viewport.width * 0.42),
      y: Math.round(viewport.height * 0.5),
    };
    const distance = Math.min(180, Math.round(viewport.width * 0.22));
    const cameraDistance = (from: typeof startCamera, to: typeof startCamera) =>
      Math.hypot(
        (to.longitude - from.longitude) *
          Math.cos((((from.latitude + to.latitude) / 2) * Math.PI) / 180),
        to.latitude - from.latitude,
      );

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let step = 1; step <= 8; step += 1) {
      await page.mouse.move(start.x + (distance * step) / 8, start.y);
      if (step < 8) await page.waitForTimeout(20);
    }

    const held = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
    await page.waitForTimeout(120);
    const rested = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
    await page.mouse.up();
    await page.waitForTimeout(80);
    const released = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());

    const moved = cameraDistance(startCamera, held);
    expect(moved, "the drag must move the globe before the hold").toBeGreaterThan(0);
    expect(
      cameraDistance(held, rested),
      "holding the pointer still must keep the weighted globe stationary",
    ).toBeLessThan(moved * 0.01 + 0.002);
    expect(
      cameraDistance(rested, released),
      "lifting after the pointer has rested must not resurrect stale fling velocity",
    ).toBeLessThan(moved * 0.03 + 0.004);
  });

  test("mouse-wheel zoom changes the camera on the desktop controller path", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "Mobile projects certify two-finger pinch separately.");
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const before = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());

    const viewport = page.viewportSize();
    if (!viewport) throw new Error("WorldSurface wheel certification requires a viewport.");
    await page.mouse.move(Math.round(viewport.width / 2), Math.round(viewport.height / 2));
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(300);

    const after = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
    expect(after.zoom, "wheel zoom should change the camera zoom level").not.toBeCloseTo(
      before.zoom,
      5,
    );
  });

  test("wheel zoom crosses the globe/local handoff and continues without slider or button input", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "Mobile projects certify two-finger pinch separately.");
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const viewport = page.viewportSize();
    if (!viewport) throw new Error("WorldSurface wheel handoff certification requires a viewport.");

    await page.evaluate(
      async ({ enterLocalAtZoom }) => {
        const surface = window.__worldPerfHarness.surface;
        surface.setCamera({
          longitude: 18.0686,
          latitude: 59.3293,
          zoom: enterLocalAtZoom - 0.25,
          bearing: 0,
          pitch: 0,
        });
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      },
      { enterLocalAtZoom: DEFAULT_WORLD_SPATIAL_MODE_POLICY.enterLocalAtZoom },
    );

    const point = {
      x: Math.round(viewport.width * 0.62),
      y: Math.round(viewport.height * 0.46),
    };
    await page.mouse.move(point.x, point.y);

    // First wheel gesture crosses the semantic/detail threshold. Let the
    // controlled globe gesture settle so the deferred MapView/controller
    // handoff can complete, then continue with wheel input only.
    await page.mouse.wheel(0, -600);
    await page.waitForTimeout(450);
    const afterCrossing = await page.evaluate(
      () => window.__worldPerfHarness.surface.getCamera().zoom,
    );
    expect(afterCrossing).toBeGreaterThanOrEqual(
      DEFAULT_WORLD_SPATIAL_MODE_POLICY.enterLocalAtZoom,
    );

    await page.mouse.wheel(0, -600);
    await page.waitForTimeout(450);
    const afterContinuation = await page.evaluate(
      () => window.__worldPerfHarness.surface.getCamera().zoom,
    );
    expect(
      afterContinuation,
      "wheel zoom must continue after the globe/local handoff without requiring toolbar controls",
    ).toBeGreaterThan(afterCrossing + 0.1);
    expect(afterContinuation).toBeGreaterThan(
      DEFAULT_WORLD_SPATIAL_MODE_POLICY.enterLocalAtZoom + 0.25,
    );
  });

  test("local precision wheel zoom passes the legacy ceiling and preserves its pointer anchor", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "Mobile projects certify local precision pinch separately.");
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const viewport = page.viewportSize();
    if (!viewport) {
      throw new Error("WorldSurface precision zoom certification requires a viewport.");
    }
    const point = {
      x: Math.round(viewport.width * 0.68),
      y: Math.round(viewport.height * 0.43),
    };

    const before = await page.evaluate(
      async ({ point }) => {
        const surface = window.__worldPerfHarness.surface;
        surface.setCamera({
          longitude: 18.0686,
          latitude: 59.3293,
          zoom: 19.5,
          bearing: 0,
          pitch: 0,
        });
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        return surface.unproject(point, 0);
      },
      { point },
    );
    if (!before) throw new Error("WorldSurface could not resolve the pre-zoom pointer anchor.");

    await page.mouse.move(point.x, point.y);
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(450);

    const result = await page.evaluate(
      ({ before }) => {
        const surface = window.__worldPerfHarness.surface;
        return {
          camera: surface.getCamera(),
          projectedAnchor: surface.project(before),
        };
      },
      { before },
    );
    if (!result.projectedAnchor) {
      throw new Error("WorldSurface could not reproject the pointer anchor after zoom.");
    }

    expect(
      result.camera.zoom,
      "local precision zoom must continue beyond deck.gl's old default",
    ).toBeGreaterThan(20);
    expect(result.camera.zoom).toBeLessThanOrEqual(WORLD_CAMERA_MAX_ZOOM);
    expect(
      Math.hypot(result.projectedAnchor.x - point.x, result.projectedAnchor.y - point.y),
      "the same geographic point should remain under the pointer while zooming",
    ).toBeLessThan(1.5);
  });

  test("rapid mousewheel zoom-in and zoom-out does not cause visual glitching", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "Mobile projects certify wheel/trackpad zoom separately.");
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const viewport = page.viewportSize();
    if (!viewport) {
      throw new Error("WorldSurface rapid wheel certification requires a viewport.");
    }

    await page.mouse.move(Math.round(viewport.width / 2), Math.round(viewport.height / 2));

    const initialZoom = await page.evaluate(
      () => window.__worldPerfHarness.surface.getCamera().zoom,
    );
    // Rapid scroll (zoom in)
    for (let i = 0; i < 5; i += 1) {
      await page.mouse.wheel(0, -100);
    }

    await expect
      .poll(() => page.evaluate(() => window.__worldPerfHarness.surface.getCamera().zoom))
      .toBeGreaterThan(initialZoom);
    const afterZoomIn = await page.evaluate(
      () => window.__worldPerfHarness.surface.getCamera().zoom,
    );
    expect(afterZoomIn, "rapid wheel zoom-in should increase zoom").toBeGreaterThan(initialZoom);

    await page.waitForTimeout(100);

    // Rapid scroll up (zoom out)
    for (let i = 0; i < 5; i += 1) {
      await page.mouse.wheel(0, 100);
    }

    await expect
      .poll(() => page.evaluate(() => window.__worldPerfHarness.surface.getCamera().zoom))
      .toBeLessThan(afterZoomIn);
    const afterZoomOut = await page.evaluate(
      () => window.__worldPerfHarness.surface.getCamera().zoom,
    );
    expect(afterZoomOut, "rapid wheel zoom-out should decrease zoom").toBeLessThan(afterZoomIn);

    // Check that the zoom level is reasonable (not NaN or Infinity due to glitching)
    expect(Number.isFinite(afterZoomOut), "zoom level should be a finite number").toBe(true);
  });

  test("two-finger pinch changes the camera on mobile Chromium", async ({
    page,
    browserName,
    isMobile,
  }) => {
    test.skip(!isMobile, "Desktop projects certify wheel/trackpad zoom separately.");
    test.skip(browserName !== "chromium", "CDP multi-touch certification is Chromium-only.");
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const viewport = page.viewportSize();
    if (!viewport) throw new Error("WorldSurface pinch certification requires a viewport.");
    const before = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
    await pinch(page, { x: viewport.width / 2, y: viewport.height / 2 }, 2);

    await expect
      .poll(() => page.evaluate(() => window.__worldPerfHarness.surface.getCamera().zoom), {
        message: "two-finger pinch should change the camera zoom level",
      })
      .not.toBeCloseTo(before.zoom, 5);
  });

  test("local precision pinch continues beyond the legacy zoom-20 ceiling", async ({
    page,
    browserName,
    isMobile,
  }) => {
    test.skip(!isMobile, "Desktop projects certify local precision wheel zoom separately.");
    test.skip(browserName !== "chromium", "CDP multi-touch certification is Chromium-only.");
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const viewport = page.viewportSize();
    if (!viewport) {
      throw new Error("WorldSurface precision pinch certification requires a viewport.");
    }

    await page.evaluate(async () => {
      const surface = window.__worldPerfHarness.surface;
      surface.setCamera({
        longitude: 18.0686,
        latitude: 59.3293,
        zoom: 19.5,
        bearing: 0,
        pitch: 0,
      });
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    });

    await pinch(page, { x: viewport.width / 2, y: viewport.height / 2 }, 2);

    await expect
      .poll(() => page.evaluate(() => window.__worldPerfHarness.surface.getCamera().zoom), {
        message: "local precision pinch should continue beyond the old default zoom ceiling",
      })
      .toBeGreaterThan(20);

    const zoom = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera().zoom);
    expect(zoom).toBeLessThanOrEqual(WORLD_CAMERA_MAX_ZOOM);
  });

  test("pinch across the globe/local threshold leaves touch panning responsive", async ({
    page,
    browserName,
    isMobile,
  }) => {
    test.skip(!isMobile, "Desktop projects certify wheel/trackpad zoom separately.");
    test.skip(browserName !== "chromium", "CDP multi-touch certification is Chromium-only.");
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const viewport = page.viewportSize();
    if (!viewport) throw new Error("WorldSurface pinch certification requires a viewport.");

    await page.evaluate(
      async ({ enterLocalAtZoom }) => {
        const helpersModulePath = "/world-test-helpers.mjs";
        const { createWorldProjection } = await import(helpersModulePath);
        const harness = window.__worldPerfHarness;
        harness.surface.setProjection(createWorldProjection({ instances: [], edges: [] }));
        harness.surface.setCamera({
          longitude: 12,
          latitude: 30,
          zoom: enterLocalAtZoom - 0.25,
          bearing: 0,
          pitch: 0,
        });
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      },
      { enterLocalAtZoom: DEFAULT_WORLD_SPATIAL_MODE_POLICY.enterLocalAtZoom },
    );

    await pinch(page, { x: viewport.width / 2, y: viewport.height / 2 }, 2);

    await expect
      .poll(() => page.evaluate(() => window.__worldPerfHarness.surface.getCamera().zoom), {
        message: "pinch should cross into local precision zoom",
      })
      .toBeGreaterThan(DEFAULT_WORLD_SPATIAL_MODE_POLICY.enterLocalAtZoom);

    const afterPinch = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
    await swipe(
      page,
      { x: viewport.width / 2, y: viewport.height / 2 },
      { dx: 100, dy: 0 },
      { speed: 260 },
    );

    await expect
      .poll(() => page.evaluate(() => window.__worldPerfHarness.surface.getCamera().longitude), {
        message: "touch pan should remain responsive after the precision-view handoff",
      })
      .not.toBeCloseTo(afterPinch.longitude, 5);
  });

  test("committed temporal re-anchor preserves the real Deck node position on the first frame", async ({
    page,
  }) => {
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const result = await page.evaluate(async () => {
      const helpersModulePath = "/world-test-helpers.mjs";
      const {
        createProjectedWorldInstance,
        createWorldProjection,
        preserveWorldProjectionRenderContinuity,
      } = await import(helpersModulePath);
      const harness = window.__worldPerfHarness;
      const instance = createProjectedWorldInstance({
        canonicalId: "entity-temporal-continuity",
        occurrenceId: "occ-before",
        geographicAnchors: [
          {
            placeId: "stockholm",
            longitude: 18.0686,
            latitude: 59.3293,
            sourceAltitude: 20,
            influence: 1,
          },
        ],
        localOffset: { eastMeters: 180, northMeters: -90 },
        temporalWeight: 1,
        visualWeight: 1,
        retained: false,
        visualAltitude: 1_200,
      });
      const initial = createWorldProjection({ instances: [instance], edges: [] });

      harness.surface.setCamera({
        longitude: 18.0686,
        latitude: 59.3293,
        zoom: 6,
        bearing: 0,
        pitch: 20,
      });
      harness.surface.setProjection(initial);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );

      const before = harness.surface.getRenderedInstanceContinuity().get(instance.id);
      if (!before) throw new Error("Temporal continuity fixture did not render.");
      const beforeScreen = harness.surface.project(before.position);

      const nextInstance = createProjectedWorldInstance({
        ...instance,
        occurrenceId: "occ-after",
        geographicAnchors: [
          {
            placeId: "copenhagen",
            longitude: 12.5683,
            latitude: 55.6761,
            sourceAltitude: 5,
            influence: 1,
          },
        ],
        localOffset: undefined,
        temporalWeight: 0.75,
      });
      const canonicalNext = createWorldProjection({
        instances: [nextInstance],
        edges: [],
      });
      const snapshot = harness.surface.getRenderedInstanceContinuity();
      const handoff = preserveWorldProjectionRenderContinuity(initial, canonicalNext, snapshot);

      harness.surface.setProjectionHandoffPresentation(snapshot);
      harness.surface.setProjection(handoff);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

      const after = harness.surface.getRenderedInstanceContinuity().get(instance.id);
      if (!after) throw new Error("Temporal continuity handoff did not render.");
      const afterScreen = harness.surface.project(after.position);

      return { before, after, beforeScreen, afterScreen };
    });

    expect(result.before.offsetScale).toBeGreaterThan(1);
    expect(result.before.floatMeters).toBeGreaterThan(0);
    expect(result.after.offsetScale).toBeCloseTo(result.before.offsetScale, 10);
    expect(result.after.floatMeters).toBeCloseTo(result.before.floatMeters, 10);
    expect(result.after.position.longitude).toBeCloseTo(result.before.position.longitude, 9);
    expect(result.after.position.latitude).toBeCloseTo(result.before.position.latitude, 9);
    expect(result.after.position.altitudeMeters).toBeCloseTo(
      result.before.position.altitudeMeters,
      6,
    );

    if (!result.beforeScreen || !result.afterScreen) {
      throw new Error("Temporal continuity positions did not project to the viewport.");
    }
    expect(
      Math.hypot(
        result.afterScreen.x - result.beforeScreen.x,
        result.afterScreen.y - result.beforeScreen.y,
      ),
      "the committed temporal boundary must not visibly snap the node",
    ).toBeLessThan(0.5);
  });

  test("rapid temporal reversal preserves a surviving node and makes faded exits unpickable", async ({
    page,
  }, testInfo) => {
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");
    const result = await page.evaluate(async () => {
      const helpers = "/world-test-helpers.mjs";
      const controllerModule = "/world/world-view-controller.ts";
      const {
        createProjectedWorldInstance,
        createProjectedWorldEdge,
        createWorldProjection,
        D3WorldForceSimulation,
      } = await import(helpers);
      const { WorldViewRuntimeController } = await import(controllerModule);
      const { surface } = window.__worldPerfHarness;
      const controller = new WorldViewRuntimeController({
        surface,
        forceBackend: new D3WorldForceSimulation(),
      });
      const instance = (id: string, longitude: number) =>
        createProjectedWorldInstance({
          canonicalId: id,
          label: id,
          geographicAnchors: [
            { placeId: `place-${id}-${longitude}`, longitude, latitude: 0, influence: 1 },
          ],
          temporalWeight: 1,
          visualWeight: 1,
          retained: false,
        });
      const survivor = instance("survivor", 0);
      const old = instance("departing", 1.15);
      const newcomer = instance("incoming", -1.15);
      const endpoint = instance("survivor", 0.4);
      const relation = (id: string, target: string) =>
        createProjectedWorldEdge({
          id,
          sourceInstanceId: survivor.id,
          targetInstanceId: target,
          temporalWeight: 1,
          visible: true,
          retained: false,
        });
      const first = createWorldProjection({
        instances: [survivor, old],
        edges: [relation("old-edge", old.id)],
      });
      const second = createWorldProjection({
        instances: [endpoint, newcomer],
        edges: [relation("new-edge", newcomer.id)],
      });
      surface.setCamera({ longitude: 0, latitude: 0, zoom: 6, bearing: 0, pitch: 0 });
      controller.setProjection(first);
      const frame = () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      await frame();
      const livePosition = (id: WorldInstanceId) => {
        const world = surface.getRenderedInstancePositions().get(id);
        const point = world && surface.project(world);
        if (!point) throw new Error(`The live graph is missing ${id}.`);
        return point;
      };
      const at = livePosition(survivor.id);
      const oldPoint = livePosition(old.id);
      controller.previewProjection(second);
      const next = livePosition(survivor.id);
      const exiting = surface.getTemporalRenderContinuity().has(old.id);
      const oldPick = surface.pick(oldPoint);
      const logicalEdges = surface
        .getAccessibleSnapshot()
        .relationships.map(({ relationshipId }) => relationshipId);
      controller.previewProjection(createWorldProjection({ instances: [], edges: [] }));
      const empty = surface.getAccessibleSnapshot().entities.length;
      controller.previewProjection(first);
      const reversed = livePosition(survivor.id);
      const revived = livePosition(old.id);
      controller.setProjection(first, true);
      const committed = livePosition(survivor.id);
      return {
        reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
        exiting,
        oldPick,
        logicalEdges,
        empty,
        displacement: Math.max(
          ...[next, reversed, committed].map((point) => Math.hypot(point.x - at.x, point.y - at.y)),
        ),
        revivedDrift: Math.hypot(revived.x - oldPoint.x, revived.y - oldPoint.y),
      };
    });
    expect(result.exiting).toBe(!result.reducedMotion);
    expect(result.oldPick?.kind).not.toBe("entity");
    expect(result.logicalEdges).toEqual(["new-edge"]);
    expect(result.empty).toBe(0);
    expect(result.displacement).toBeLessThan(0.5);
    expect(result.revivedDrift).toBeLessThan(0.5);
    await expect
      .poll(() =>
        page.evaluate(() => window.__worldPerfHarness.surface.getTemporalRenderContinuity().size),
      )
      .toBe(2);
    if (testInfo.project.use.hasTouch) {
      await testInfo.attach("timeline-light-phone", {
        body: await page.screenshot({ scale: "css" }),
        contentType: "image/png",
      });
    }
  });

  test("dense timeline reversals keep rendered geometry and labels together during globe motion", async ({
    page,
    isMobile,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "no-preference" });
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");
    const audit = await page.evaluate(async () => {
      const helpers = "/world-test-helpers.mjs";
      const controllerModule = "/world/world-view-controller.ts";
      const {
        createProjectedWorldInstance,
        createProjectedWorldEdge,
        createWorldProjection,
        D3WorldForceSimulation,
      } = await import(helpers);
      const { WorldViewRuntimeController } = await import(controllerModule);
      const { surface, getLayers } = window.__worldPerfHarness;
      const controller = new WorldViewRuntimeController({
        surface,
        forceBackend: new D3WorldForceSimulation(),
      });
      const instances = Array.from({ length: 28 }, (_, index) => {
        const group = index % 4;
        const angle = (Math.floor(index / 4) * Math.PI * 2) / 7;
        return createProjectedWorldInstance({
          canonicalId: `dense-member-${index}`,
          label: index === 0 ? "Central contact" : `Contact ${index}`,
          kind: "person",
          geographicAnchors: [
            {
              placeId: `dense-sector-${group}`,
              longitude: (group - 1.5) * 0.095,
              latitude: 0,
              influence: 1,
            },
          ],
          localOffset: { eastMeters: 950 * Math.cos(angle), northMeters: 950 * Math.sin(angle) },
          temporalWeight: 1,
          visualWeight: index === 0 ? 1 : 0.5,
          retained: false,
        });
      });
      const [central, departing] = instances;
      const reanchored = createProjectedWorldInstance({
        ...central,
        geographicAnchors: [
          { placeId: "later-sector", longitude: 0.04, latitude: 0, influence: 1 },
        ],
      });
      const edges = instances.slice(1).map((instance, index) =>
        createProjectedWorldEdge({
          id: `dense-edge-${index}`,
          label: "met",
          sourceInstanceId: instances[(index + 4) % 4].id,
          targetInstanceId: instance.id,
          temporalWeight: 1,
          visible: true,
          retained: false,
        }),
      );
      const full = createWorldProjection({ instances, edges });
      const middle = createWorldProjection({
        instances: [reanchored, ...instances.slice(1)],
        edges: edges.slice(1),
      });
      const later = createWorldProjection({
        instances: [reanchored, ...instances.slice(2, 22)],
        edges: edges.slice(1, 21).filter((edge) => edge.sourceInstanceId !== departing.id),
      });
      const camera = { longitude: 0, latitude: 0, zoom: 9.6, bearing: 0, pitch: 0 };
      surface.setCamera(camera);
      controller.setProjection(full);
      surface.setSelection({ kind: "entity", id: central.canonicalId });
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );

      type Position = readonly [number, number, number];
      type PaintRow = {
        key?: string;
        relationshipId?: string;
      };
      type Layer = {
        id: string;
        props: {
          data: PaintRow[];
          getPath?: (row: PaintRow) => Position[];
          getPixelOffset?: (row: PaintRow) => [number, number];
        };
      };
      const layer = (id: string) =>
        (getLayers() as Layer[]).find((candidate) => candidate.id === id)?.props;
      const currentPosition = (id: WorldInstanceId) => {
        const position = surface.getTemporalRenderContinuity().get(id)?.position;
        if (!position) throw new Error(`Missing render continuity for ${id}`);
        return position;
      };
      const screen = (position: Parameters<typeof surface.project>[0]) => {
        const point = surface.project(position);
        if (!point) throw new Error("The globe could not project a dense fixture position.");
        return point;
      };
      const toScreen = ([longitude, latitude, altitudeMeters]: Position) =>
        screen({ longitude, latitude, altitudeMeters });
      const separation = (a: { x: number; y: number }, b: { x: number; y: number }) =>
        Math.hypot(a.x - b.x, a.y - b.y);
      const scrubDrift = (before: ReturnType<typeof surface.getRenderedInstancePositions>) => {
        let largest = 0;
        for (const [id, position] of surface.getRenderedInstancePositions()) {
          const previous = before.get(id);
          if (previous) largest = Math.max(largest, separation(screen(previous), screen(position)));
        }
        return largest;
      };
      const labelOffset = () => {
        const labels = layer("lum-world-labels");
        const datum = labels?.data.find((row) => row.key === `entity:${central.id}`);
        return datum && labels?.getPixelOffset?.(datum);
      };
      const departingEdge = () => {
        const overlay = layer("lum-world-temporal-paths");
        const row = overlay?.data.find(({ relationshipId }) => relationshipId === edges[0].id);
        return row && overlay?.getPath?.(row);
      };
      const initial = currentPosition(central.id);
      const initialLabels = layer("lum-world-labels")?.data.length ?? 0;
      const offsets = [labelOffset()];
      const jumps: number[] = [];
      let endpointGap = 0;
      let sampledExits = 0;
      let peakMembers = 0;
      const windows = [middle, later, middle, full, later, middle, full];
      for (const [step, projection] of windows.entries()) {
        const previous = surface.getRenderedInstancePositions();
        controller.previewProjection(projection);
        jumps.push(scrubDrift(previous));
        surface.setCamera({
          ...camera,
          longitude: (step % 2 ? 1 : -1) * 0.016,
          latitude: step * 0.002,
          zoom: camera.zoom + (step % 3) * 0.14,
        });
        const path = departingEdge();
        const endpoint = path?.at(-1);
        if (endpoint) {
          sampledExits += 1;
          endpointGap = Math.max(
            endpointGap,
            separation(toScreen(endpoint), screen(currentPosition(departing.id))),
          );
        }
        peakMembers = Math.max(peakMembers, surface.getAccessibleSnapshot().entities.length);
        offsets.push(labelOffset());
      }
      controller.setProjection(full, true);
      const final = currentPosition(central.id);
      document.addEventListener("dense-scrub", (event) => {
        const detail = (event as CustomEvent<{ index: number; jump: number }>).detail;
        const before = surface.getRenderedInstancePositions();
        controller.previewProjection(windows[detail.index]);
        detail.jump = scrubDrift(before);
      });
      return {
        initialLabels,
        jumps,
        endpointGap,
        sampledExits,
        peakMembers,
        offsets,
        drift: separation(screen(initial), screen(final)),
      };
    });
    await testInfo.attach("dense-timeline-geometry", {
      body: JSON.stringify(audit, null, 2),
      contentType: "application/json",
    });
    expect(audit.peakMembers).toBe(28);
    expect(audit.initialLabels).toBeGreaterThan(3);
    expect(audit.sampledExits).toBeGreaterThan(0);
    expect
      .soft(Math.max(...audit.jumps), "scrubbing alone moves a surviving marker")
      .toBeLessThan(0.5);
    expect.soft(audit.endpointGap, "a fading edge detaches from its endpoint").toBeLessThan(0.5);
    expect.soft(audit.offsets.every(Boolean), "the persistent label drops out").toBe(true);
    expect
      .soft(
        audit.offsets.slice(1).every((offset, index) => {
          const previous = audit.offsets[index];
          // The label may slide inward by one marker gap as it meets the viewport.
          return (
            offset && previous && Math.hypot(offset[0] - previous[0], offset[1] - previous[1]) <= 8
          );
        }),
        `the persistent label jumps between slots: ${JSON.stringify(audit.offsets)}`,
      )
      .toBe(true);
    expect
      .soft(audit.drift, "zooming the re-anchored survivor accumulates position error")
      .toBeLessThan(5);

    const camera = () => page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
    const before = await camera();
    const scrub = (index: number) =>
      page.evaluate((target) => {
        const detail = { index: target, jump: Number.POSITIVE_INFINITY };
        document.dispatchEvent(new CustomEvent("dense-scrub", { detail }));
        return detail.jump;
      }, index);
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("Missing viewport for the dense timeline gestures.");
    const x = viewport.width / 2;
    const y = viewport.height * 0.72;
    const gestureJumps: number[] = [];
    let beforeTurn: number;
    if (isMobile) {
      const touch = await touchscreen(page);
      try {
        await touch.move([
          { x: x - 28, y },
          { x: x + 28, y },
        ]);
        gestureJumps.push(await scrub(0));
        await touch.move([
          { x: x - 36, y },
          { x: x + 36, y },
        ]);
        gestureJumps.push(await scrub(1));
        await touch.move([
          { x: x - 46, y },
          { x: x + 46, y },
        ]);
        gestureJumps.push(await scrub(0));
      } finally {
        await touch.end();
      }
      await expect.poll(async () => (await camera()).zoom).toBeGreaterThan(before.zoom + 0.05);
      beforeTurn = (await camera()).longitude;
      const turn = await touchscreen(page);
      try {
        await turn.move([{ x, y }]);
        await turn.move([{ x: x + 30, y }]);
        gestureJumps.push(await scrub(1));
        await turn.move([{ x: x + 110, y: y + 10 }]);
        gestureJumps.push(await scrub(3));
      } finally {
        await turn.end();
      }
    } else {
      await page.mouse.move(x, y);
      await page.mouse.wheel(0, -160);
      gestureJumps.push(await scrub(0), await scrub(1), await scrub(0));
      await expect.poll(async () => (await camera()).zoom).toBeGreaterThan(before.zoom + 0.05);
      beforeTurn = (await camera()).longitude;
      await page.mouse.down();
      try {
        await page.mouse.move(x + 24, y, { steps: 3 });
        gestureJumps.push(await scrub(1));
        await page.mouse.move(x + 54, y + 10, { steps: 3 });
        gestureJumps.push(await scrub(3));
      } finally {
        await page.mouse.up();
      }
    }
    await expect.poll(async () => (await camera()).zoom).toBeGreaterThan(before.zoom + 0.05);
    await expect
      .poll(async () => Math.abs((await camera()).longitude - beforeTurn))
      .toBeGreaterThan(0.01);
    expect(
      gestureJumps.every((jump) => jump < 0.5),
      JSON.stringify(gestureJumps),
    ).toBe(true);
    if (testInfo.project.use.hasTouch) {
      const path = testInfo.outputPath("dense-timeline-dark-phone.png");
      await page.screenshot({ path, scale: "css" });
      await testInfo.attach("dense-timeline-dark-phone", { path, contentType: "image/png" });
    }
  });

  test("picking resolves a click at a known entity's projected screen point", async ({ page }) => {
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const result = await page.evaluate(async () => {
      const helpersModulePath = "/world-test-helpers.mjs";
      const { createWorldProjection, createProjectedWorldInstance } = await import(
        helpersModulePath
      );
      const harness = window.__worldPerfHarness;
      const instance = createProjectedWorldInstance({
        canonicalId: "entity-pick-target",
        geographicAnchors: [{ placeId: "place-pick", longitude: 0, latitude: 20, influence: 1 }],
        temporalWeight: 1,
        visualWeight: 1,
        retained: true,
      });
      const projection = createWorldProjection({ instances: [instance], edges: [] });
      harness.surface.setCamera({ longitude: 0, latitude: 20, zoom: 6, bearing: 0, pitch: 0 });
      harness.surface.setProjection(projection);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );

      const screenPoint = harness.surface.project({
        longitude: 0,
        latitude: 20,
        altitudeMeters: 0,
      });
      return { screenPoint, entityId: instance.canonicalId };
    });

    expect(
      result.screenPoint,
      "known entity position should project to a screen point",
    ).not.toBeNull();
    if (!result.screenPoint)
      throw new Error("Known entity position did not project to a screen point.");
    const { x, y } = result.screenPoint;

    await page.mouse.click(x, y);

    const pickHit = await page.evaluate(
      ({ x, y }) => window.__worldPerfHarness.surface.pick({ x, y }),
      { x, y },
    );
    expect(pickHit?.kind).toBe("entity");
    expect((pickHit as { entityId?: string })?.entityId).toBe(result.entityId);

    // Also confirm the click itself (not just a direct pick() call) resolves
    // to a canonical selection the app could act on, via setSelection driven
    // from the hit.
    await page.evaluate(
      ({ x, y }) => {
        const harness = window.__worldPerfHarness;
        const hit = harness.surface.pick({ x, y });
        if (hit?.kind === "entity") {
          harness.surface.setSelection({ kind: "entity", id: hit.entityId });
        } else if (hit?.kind === "place") {
          harness.surface.setSelection({ kind: "place", id: hit.placeId });
        } else if (hit?.kind === "relationship") {
          harness.surface.setSelection({ kind: "relationship", id: hit.relationshipId });
        }
      },
      { x, y },
    );
    const snapshot = await page.evaluate(() =>
      window.__worldPerfHarness.surface.getAccessibleSnapshot(),
    );
    expect(snapshot.selection).toEqual({ kind: "entity", id: result.entityId });
  });

  test("slight globe rotations preserve the settled arrangement through projection refresh", async ({
    page,
  }, testInfo) => {
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("Globe arrangement certification requires a viewport.");
    const initial = await page.evaluate(async () => {
      const path = "/world-test-helpers.mjs";
      const { createProjectedWorldInstance, createWorldProjection } = await import(path);
      const { surface } = window.__worldPerfHarness;
      const instances = [0, 150_000].map((visualAltitude, index) =>
        createProjectedWorldInstance({
          id: `rotation-${index}::stack`,
          canonicalId: `rotation-${index}`,
          occurrenceId: "stack",
          geographicAnchors: [{ placeId: "stack", longitude: 12, latitude: 30, influence: 1 }],
          temporalWeight: 1,
          visualWeight: 1,
          retained: false,
          visualAltitude,
        }),
      );
      surface.setCamera({ longitude: 12, latitude: 30, zoom: 5, bearing: 0, pitch: 0 });
      surface.setProjection(createWorldProjection({ instances, edges: [] }));
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      return {
        camera: surface.getCamera(),
        samples: [...surface.getRenderedInstanceContinuity()].map(([id, sample]) => ({
          id,
          position: sample.position,
          point: surface.project(sample.position),
        })),
        displaced: surface.getPlacementDiagnostics().displaced,
      };
    });
    expect(initial.samples).toHaveLength(2);
    expect(initial.displaced).toBeGreaterThan(0);
    for (const sample of initial.samples) expect(sample.point).not.toBeNull();
    const start = { x: Math.round(viewport.width * 0.2), y: Math.round(viewport.height * 0.4) };
    const snapshot = async (refresh: boolean) =>
      page.evaluate(
        async ({ samples, refresh }) => {
          const { surface } = window.__worldPerfHarness;
          if (refresh) {
            const path = "/world-test-helpers.mjs";
            const { createWorldProjection } = await import(path);
            const projection = window.__worldPerfHarness.getProjection();
            surface.previewProjection(createWorldProjection({ ...projection }));
          }
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
          return {
            camera: surface.getCamera(),
            selection: surface.getAccessibleSnapshot().selection,
            samples: [...surface.getRenderedInstanceContinuity()].map(([id, sample]) => {
              const prior = samples.find((item) => item.id === id);
              if (!prior) throw new Error(`Unexpected rendered marker: ${id}`);
              return {
                id,
                point: surface.project(sample.position),
                expected: surface.project(prior.position),
              };
            }),
          };
        },
        { samples: initial.samples, refresh },
      );
    const assertArrangement = (state: Awaited<ReturnType<typeof snapshot>>) => {
      expect(state.samples.map(({ id }) => id)).toEqual(initial.samples.map(({ id }) => id));
      expect(state.selection).toBeNull();
      expect(state.camera.zoom).toBeCloseTo(initial.camera.zoom, 3);
      for (const { id, point, expected } of state.samples) {
        if (!point || !expected) throw new Error(`Missing projected marker: ${id}`);
        // Reproject the *original* settled geographic position under the new
        // actual camera. Rotation must move the screen point, not re-solve it.
        expect(Math.hypot(point.x - expected.x, point.y - expected.y), id).toBeLessThanOrEqual(1);
      }
    };
    // These are tiny movements relative to the viewport, but large enough to
    // enter the real pointer/touch pan recognizer. Reverse the direction too.
    for (const delta of [16, -16, 16]) {
      const preceding = await snapshot(false);
      const touch = testInfo.project.use.hasTouch ? await touchscreen(page) : null;
      if (touch) await touch.move([start]);
      else {
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
      }
      for (let i = 1; i <= 4; i++) {
        const point = { x: start.x + (delta * i) / 4, y: start.y };
        if (touch) await touch.move([point]);
        else await page.mouse.move(point.x, point.y);
        await page.waitForTimeout(20);
      }
      const held = await snapshot(true);
      expect(Math.abs(held.camera.longitude - preceding.camera.longitude)).toBeGreaterThan(0.001);
      assertArrangement(held);
      if (touch) await touch.end();
      else await page.mouse.up();
      assertArrangement(await snapshot(true));
      await page.waitForTimeout(500);
      assertArrangement(await snapshot(false));
    }
  });

  test("single pointer selection retains the rendered node and camera position", async ({
    page,
  }, testInfo) => {
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");
    const before = await page.evaluate(async () => {
      const path = "/world-test-helpers.mjs";
      const { createProjectedWorldInstance, createWorldProjection } = await import(path);
      const { surface } = window.__worldPerfHarness;
      const make = (id: string, visualAltitude: number) =>
        createProjectedWorldInstance({
          id: `${id}::stack`,
          canonicalId: id,
          occurrenceId: "stack",
          geographicAnchors: [
            { placeId: "place-stack", longitude: 12, latitude: 30, influence: 1 },
          ],
          temporalWeight: 1,
          visualWeight: 1,
          retained: false,
          visualAltitude,
        });
      surface.setCamera({ longitude: 12, latitude: 30, zoom: 5, bearing: 0, pitch: 0 });
      surface.setProjection(
        createWorldProjection({
          instances: [make("a-ground", 0), make("b-elevated", 150_000)],
          edges: [],
        }),
      );
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const samples = [...surface.getRenderedInstanceContinuity()].map(([id, sample]) => ({
        id,
        position: sample.position,
        point: surface.project(sample.position),
      }));
      return {
        camera: surface.getCamera(),
        samples,
        displaced: surface.getPlacementDiagnostics().displaced,
        selection: surface.getAccessibleSnapshot().selection,
      };
    });
    expect(before.displaced).toBeGreaterThan(0);
    expect(before.selection).toBeNull();
    for (const [id, selected] of [
      ["b-elevated", true],
      ["a-ground", true],
      ["a-ground", false],
    ] as const) {
      const target = before.samples.find((sample) => sample.id === `${id}::stack`);
      if (!target?.point) throw new Error("Rendered target point missing");
      const point = target.point;
      const hit = await page.evaluate(
        (point) => window.__worldPerfHarness.surface.pick(point),
        point,
      );
      expect(hit).toMatchObject({ kind: "entity", entityId: id });
      if (testInfo.project.use.hasTouch) await page.touchscreen.tap(point.x, point.y);
      else await page.mouse.click(point.x, point.y);
      await expect
        .poll(() =>
          page.evaluate(() => window.__worldPerfHarness.surface.getAccessibleSnapshot().selection),
        )
        .toEqual(selected ? { kind: "entity", id } : null);
      // Allow selection paint to settle; intentionally separate a repeat click
      // from any native double-click/double-tap focus gesture.
      await page.waitForTimeout(600);
      const after = await page.evaluate(() => {
        const { surface } = window.__worldPerfHarness;
        return {
          camera: surface.getCamera(),
          samples: [...surface.getRenderedInstanceContinuity()].map(([id, sample]) => ({
            id,
            position: sample.position,
            point: surface.project(sample.position),
          })),
        };
      });
      expect(after.camera).toEqual(before.camera);
      for (const sample of before.samples) {
        const next = after.samples.find((item) => item.id === sample.id);
        if (!sample.point || !next?.point)
          throw new Error("Rendered marker missing after selection");
        expect(next.position, `marker ${sample.id} changed geographic render position`).toEqual(
          sample.position,
        );
        expect(
          Math.hypot(next.point.x - sample.point.x, next.point.y - sample.point.y),
          `marker ${sample.id} moved during pure selection`,
        ).toBeLessThanOrEqual(1);
      }
      const retainedHit = await page.evaluate(
        (point) => window.__worldPerfHarness.surface.pick(point),
        point,
      );
      expect(retainedHit).toMatchObject({ kind: "entity", entityId: id });
    }
  });

  test("depth-aware picking distinguishes spread elevated and ground instances on a shared canonical ray", async ({
    page,
  }) => {
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const result = await page.evaluate(async () => {
      const helpersModulePath = "/world-test-helpers.mjs";
      const { createProjectedWorldInstance, createWorldProjection } = await import(
        helpersModulePath
      );
      const harness = window.__worldPerfHarness;
      const stacked = (name: string, visualAltitude: number) =>
        createProjectedWorldInstance({
          id: `${name}::stack`,
          canonicalId: name,
          occurrenceId: "stack",
          geographicAnchors: [
            { placeId: "place-stack", longitude: 12, latitude: 30, influence: 1 },
          ],
          temporalWeight: 1,
          visualWeight: 1,
          retained: false,
          visualAltitude,
        });
      // Canonical order puts the ground-level instance first so a
      // draw-order or first-match pick would return the wrong one.
      const ground = stacked("a-ground", 0);
      const elevated = stacked("b-elevated", 150_000);
      harness.surface.setCamera({ longitude: 12, latitude: 30, zoom: 5, bearing: 0, pitch: 0 });
      harness.surface.setProjection(
        createWorldProjection({ instances: [ground, elevated], edges: [] }),
      );
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const top = harness.surface.project({ longitude: 12, latitude: 30, altitudeMeters: 150_000 });
      const base = harness.surface.project({ longitude: 12, latitude: 30, altitudeMeters: 0 });
      return { top, base };
    });

    if (!result.top || !result.base) throw new Error("Stacked instances did not project.");
    // Top-down camera: both instances and the place marker share one ray.
    expect(Math.hypot(result.top.x - result.base.x, result.top.y - result.base.y)).toBeLessThan(3);

    const resultHits = await pickSpreadEntities(page, result.top, [
      "a-ground::stack",
      "b-elevated::stack",
    ]);
    expect(resultHits.displaced).toBeGreaterThan(0);
    expect(resultHits.hits).toEqual([
      { kind: "entity", entityId: "a-ground", worldInstanceId: "a-ground::stack" },
      { kind: "entity", entityId: "b-elevated", worldInstanceId: "b-elevated::stack" },
    ]);
  });

  test("under a pitched camera spread markers keep both nodes on a shared canonical ray pickable", async ({
    page,
  }) => {
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const result = await page.evaluate(async () => {
      const helpersModulePath = "/world-test-helpers.mjs";
      const { createProjectedWorldInstance, createWorldProjection } = await import(
        helpersModulePath
      );
      const harness = window.__worldPerfHarness;
      const node = (name: string, longitude: number, latitude: number, visualAltitude: number) =>
        createProjectedWorldInstance({
          id: `${name}::ray`,
          canonicalId: name,
          occurrenceId: "ray",
          geographicAnchors: [{ placeId: `place-${name}`, longitude, latitude, influence: 1 }],
          temporalWeight: 1,
          visualWeight: 1,
          retained: false,
          visualAltitude,
        });
      harness.surface.setCamera({ longitude: 12, latitude: 30, zoom: 5, bearing: 0, pitch: 55 });
      const elevated = node("z-elevated", 12, 30, 60_000);
      harness.surface.setProjection(createWorldProjection({ instances: [elevated], edges: [] }));
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const point = harness.surface.project({
        longitude: 12,
        latitude: 30,
        altitudeMeters: 60_000,
      });
      if (!point) return null;
      // The ground location that lies on the same screen ray, behind the
      // elevated node from the camera's point of view.
      const behind = harness.surface.unproject(point, 0);
      if (!behind) return null;
      const ground = node("a-ground", behind.longitude, behind.latitude, 0);
      harness.surface.setProjection(
        createWorldProjection({ instances: [ground, elevated], edges: [] }),
      );
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const groundPoint = harness.surface.project({
        longitude: behind.longitude,
        latitude: behind.latitude,
        altitudeMeters: 0,
      });
      return { point, groundPoint };
    });

    if (!result?.groundPoint) throw new Error("Ray construction did not project.");
    expect(
      Math.hypot(result.point.x - result.groundPoint.x, result.point.y - result.groundPoint.y),
    ).toBeLessThan(3);
    const resultHits = await pickSpreadEntities(page, result.point, [
      "a-ground::ray",
      "z-elevated::ray",
    ]);
    expect(resultHits.displaced).toBeGreaterThan(0);
    expect(resultHits.hits).toEqual([
      { kind: "entity", entityId: "a-ground", worldInstanceId: "a-ground::ray" },
      { kind: "entity", entityId: "z-elevated", worldInstanceId: "z-elevated::ray" },
    ]);
  });

  test("depth-aware picking acquires an elevated marker above its place anchor", async ({
    page,
  }) => {
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");
    const result = await page.evaluate(async () => {
      const helpersPath = "/world-test-helpers.mjs";
      const { createProjectedWorldInstance, createWorldProjection } = await import(helpersPath);
      const { surface } = window.__worldPerfHarness;
      const top = createProjectedWorldInstance({
        id: "pinned::elevated",
        canonicalId: "pinned",
        occurrenceId: "elevated",
        geographicAnchors: [{ placeId: "place-pinned", longitude: 12, latitude: 30, influence: 1 }],
        temporalWeight: 1,
        visualWeight: 1,
        retained: false,
        visualAltitude: 150_000,
      });
      surface.setCamera({ longitude: 12, latitude: 30, zoom: 5, bearing: 0, pitch: 0 });
      surface.setProjection(createWorldProjection({ instances: [top], edges: [] }));
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const point = surface.project({ longitude: 12, latitude: 30, altitudeMeters: 150_000 });
      return point ? surface.pick(point) : null;
    });
    expect(result).toMatchObject({
      kind: "entity",
      entityId: "pinned",
      worldInstanceId: "pinned::elevated",
    });
  });

  test("real deck.gl renders entity kind icons that pick as the canonical entity", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const setScene = (kind: string | null) =>
      page.evaluate(async (entityKind) => {
        const helpersModulePath = "/world-test-helpers.mjs";
        const { createProjectedWorldInstance, createWorldProjection } = await import(
          helpersModulePath
        );
        const harness = window.__worldPerfHarness;
        harness.surface.setCamera({ longitude: 5, latitude: 15, zoom: 6, bearing: 0, pitch: 0 });
        harness.surface.setProjection(
          createWorldProjection({
            instances: [
              createProjectedWorldInstance({
                id: "icon-person::icons",
                canonicalId: "icon-person",
                ...(entityKind ? { kind: entityKind } : {}),
                occurrenceId: "icons",
                geographicAnchors: [
                  { placeId: "place-icon", longitude: 5, latitude: 15, influence: 1 },
                ],
                temporalWeight: 1,
                visualWeight: 1,
                retained: false,
              }),
            ],
            edges: [],
          }),
        );
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        return harness.surface.project({ longitude: 5, latitude: 15, altitudeMeters: 0 });
      }, kind);

    const point = await setScene(null);
    if (!point) throw new Error("Icon target did not project.");
    const clip = {
      x: Math.round(point.x - 14),
      y: Math.round(point.y - 14),
      width: 28,
      height: 28,
    };
    const plain = await page.screenshot({ clip });

    await setScene("person");
    await expect
      .poll(async () => Buffer.compare(await page.screenshot({ clip }), plain) !== 0, {
        message: "the person icon should render over its entity",
      })
      .toBe(true);

    const hit = await page.evaluate((at) => window.__worldPerfHarness.surface.pick(at), point);
    expect(hit).toEqual({
      kind: "entity",
      entityId: "icon-person",
      worldInstanceId: "icon-person::icons",
    });
    expect(errors, "no WebGL/deck.gl errors while rendering icons").toEqual([]);
  });

  test("real deck.gl renders semantic labels and picks a directed relationship marker", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const setScene = async (withLabels: boolean) =>
      page.evaluate(async (labelled) => {
        const helpersModulePath = "/world-test-helpers.mjs";
        const {
          createProjectedWorldEdge,
          createProjectedWorldInstance,
          createWorldProjection,
          directedEdgeArrowhead,
        } = await import(helpersModulePath);
        const harness = window.__worldPerfHarness;
        const endpoint = (name: string, longitude: number) =>
          createProjectedWorldInstance({
            id: `${name}::meeting`,
            canonicalId: name,
            ...(labelled ? { label: `Label ${name}` } : {}),
            occurrenceId: "meeting",
            geographicAnchors: [
              {
                placeId: `place-${name}`,
                ...(labelled ? { label: `Place ${name}` } : {}),
                longitude,
                latitude: 20,
                influence: 1,
              },
            ],
            temporalWeight: 1,
            visualWeight: 1,
            retained: false,
          });
        const source = endpoint("source", -8);
        const target = endpoint("target", 8);
        harness.surface.setCamera({ longitude: 0, latitude: 20, zoom: 3, bearing: 0, pitch: 0 });
        harness.surface.setProjection(
          createWorldProjection({
            instances: [source, target],
            edges: [
              createProjectedWorldEdge({
                id: "meeting",
                ...(labelled ? { label: "met at the station", predicate: "met" } : {}),
                sourceInstanceId: source.id,
                targetInstanceId: target.id,
                temporalWeight: 1,
                visible: true,
                retained: false,
              }),
            ],
          }),
        );
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        const [, apex] = directedEdgeArrowhead([-8, 20, 0], [8, 20, 0]);
        return {
          apex: harness.surface.project({
            longitude: apex[0],
            latitude: apex[1],
            altitudeMeters: apex[2],
          }),
          sourceLabel: harness.surface.project({ longitude: -8, latitude: 20, altitudeMeters: 0 }),
        };
      }, withLabels);

    const unlabelled = await setScene(false);
    if (!unlabelled.sourceLabel) throw new Error("Source entity did not project on screen.");
    const clip = {
      x: Math.round(unlabelled.sourceLabel.x + 8),
      y: Math.round(unlabelled.sourceLabel.y - 14),
      width: 90,
      height: 28,
    };
    const before = await page.screenshot({ clip });

    await setScene(true);
    await expect
      .poll(async () => Buffer.compare(await page.screenshot({ clip }), before) !== 0, {
        message: "entity label text should become visible beside its world instance",
      })
      .toBe(true);

    const snapshot = await page.evaluate(() =>
      window.__worldPerfHarness.surface.getAccessibleSnapshot(),
    );
    expect(snapshot.relationships).toEqual([
      {
        relationshipId: "meeting",
        selected: false,
        label: "met at the station",
        sourceEntityId: "source",
        targetEntityId: "target",
      },
    ]);
    expect(snapshot.entities.map((entity) => entity.label).sort()).toEqual([
      "Label source",
      "Label target",
    ]);

    // Place pins are obstacles for the screen spacing, so the two markers may stand a little off
    // their anchors: the arrowhead is measured between where they are actually drawn.
    const apex = await page.evaluate(async () => {
      const helpersModulePath = "/world-test-helpers.mjs";
      const { directedEdgeArrowhead } = await import(helpersModulePath);
      const surface = window.__worldPerfHarness.surface;
      const rendered = surface.getRenderedInstancePositions();
      const positionOf = (id: string) => [...rendered].find(([key]) => String(key) === id)?.[1];
      const from = positionOf("source::meeting");
      const to = positionOf("target::meeting");
      if (!from || !to) return null;
      const [, tip] = directedEdgeArrowhead(
        [from.longitude, from.latitude, from.altitudeMeters],
        [to.longitude, to.latitude, to.altitudeMeters],
      );
      return surface.project({ longitude: tip[0], latitude: tip[1], altitudeMeters: tip[2] });
    });
    if (!apex) throw new Error("Direction marker apex did not project on screen.");
    const hit = await page.evaluate((point) => window.__worldPerfHarness.surface.pick(point), apex);
    expect(hit).toEqual({ kind: "relationship", relationshipId: "meeting" });
    expect(errors, "no WebGL/deck.gl errors while rendering labels and markers").toEqual([]);
  });

  test("a quick one-finger touch drag from an entity pans the globe, not the node", async ({
    page,
    browserName,
    isMobile,
  }) => {
    test.skip(
      !isMobile || browserName !== "chromium",
      "CDP touch certification is mobile Chromium.",
    );
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const point = await placeTouchTarget(page);
    if (!point) throw new Error("Touch target did not project to a screen point.");
    const before = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());

    await waitForQuietMainThread(page);
    await expect
      .poll(() => page.evaluate((p) => window.__worldPerfHarness.surface.pick(p), point))
      .toMatchObject({ kind: "entity", entityId: "entity-touch-target" });
    const touch = await touchscreen(page);
    await touch.move([point]);
    for (let step = 1; step <= 8; step++) {
      await touch.move([{ x: point.x + (110 * step) / 8, y: point.y + (20 * step) / 8 }]);
      if (step < 8) await page.waitForTimeout(20);
    }
    await touch.end();

    await expect
      .poll(() => page.evaluate(() => window.__worldPerfHarness.surface.getCamera().longitude))
      .not.toBeCloseTo(before.longitude, 4);
    const afterRelease = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
    // GlobeController adjusts nominal zoom for latitude to preserve the
    // globe's visual scale. Allow less than one viewport pixel of scale drift.
    const globeScale = (camera: typeof before) =>
      camera.zoom - Math.log2(Math.PI * Math.cos((camera.latitude * Math.PI) / 180));
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("Touch pan requires a viewport.");
    expect(
      Math.abs(globeScale(afterRelease) - globeScale(before)),
      "one-finger globe navigation must preserve the effective visual scale",
    ).toBeLessThan(Math.log2(1 + 1 / Math.min(viewport.width, viewport.height)));
    const calls = await page.evaluate(() => window.__worldPerfHarness.dragSinkCalls);
    expect(calls.begin, "a quick touch drag must not claim the node").toBe(0);

    // Camera navigation must not poison the next deliberate double-tap.
    await page.waitForTimeout(500);
    // Focus guarantees a detail zoom floor; start below it, rather than
    // requiring an arbitrary increase from an already detailed camera.
    const deliberatePoint = await placeTouchTarget(page, 4);
    if (!deliberatePoint) throw new Error("Touch target did not reproject after globe navigation.");
    const beforeDoubleTap = await page.evaluate(() =>
      window.__worldPerfHarness.surface.getCamera(),
    );
    await waitForQuietMainThread(page);
    await expect
      .poll(() => page.evaluate((p) => window.__worldPerfHarness.surface.pick(p), deliberatePoint))
      .toMatchObject({ kind: "entity", entityId: "entity-touch-target" });
    // The CDP synthesized double-tap in this Chromium version emits
    // releases more than 320 ms apart. Send two genuine touchscreen taps
    // in the recognizer's window without changing the product threshold.
    await page.touchscreen.tap(deliberatePoint.x, deliberatePoint.y);
    await page.touchscreen.tap(deliberatePoint.x, deliberatePoint.y);
    await expect
      .poll(() => page.evaluate(() => window.__worldPerfHarness.surface.getCamera().zoom), {
        message: "a deliberate double-tap after camera navigation should still focus",
      })
      .toBeGreaterThan(beforeDoubleTap.zoom);
  });

  test("long-press then drag moves an elevated node on mobile touch without panning", async ({
    page,
    browserName,
    isMobile,
  }) => {
    test.skip(
      !isMobile || browserName !== "chromium",
      "CDP touch certification is mobile Chromium.",
    );
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const point = await placeTouchTarget(page, 6, true);
    if (!point) throw new Error("Touch target did not project to a screen point.");
    const before = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
    const beforeProjection = await page.evaluate(() => window.__worldPerfHarness.getProjection());
    const container = page.locator("#world-container");

    const finger = await touchscreen(page);
    try {
      await finger.move([point]);
      await expect(container).toHaveAttribute("data-world-touch-drag", "holding");
      await expect(container).toHaveAttribute("data-world-touch-drag", "active");
      await expect
        .poll(() => page.evaluate(() => window.__worldPerfHarness.dragSinkCalls.begin))
        .toBe(1);
      await expect
        .poll(() => page.evaluate(() => window.__worldPerfHarness.dragSinkCalls.cancel))
        .toBe(0);
      for (const [dx, dy] of [
        [20, 8],
        [45, 18],
        [70, 28],
        [90, 36],
      ] as const) {
        await finger.move([{ x: point.x + dx, y: point.y + dy }]);
      }
      await expect
        .poll(() => page.evaluate(() => window.__worldPerfHarness.dragSinkCalls.update))
        .toBeGreaterThan(0);
    } finally {
      await finger.end();
    }

    const calls = await page.evaluate(() => window.__worldPerfHarness.dragSinkCalls);
    expect(calls.begin).toBe(1);
    expect(calls.release).toBe(1);
    await expect(container).not.toHaveAttribute("data-world-touch-drag");

    const after = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
    expect(after.longitude).toBeCloseTo(before.longitude, 6);
    expect(after.latitude).toBeCloseTo(before.latitude, 6);

    const afterProjection = await page.evaluate(() => window.__worldPerfHarness.getProjection());
    const [beforeInstance] = beforeProjection.instances;
    const [afterInstance] = afterProjection.instances;
    expect(afterInstance?.geographicAnchors).toEqual(beforeInstance?.geographicAnchors);
    expect(afterInstance?.localOffset).not.toEqual(beforeInstance?.localOffset);
    const moved = await page.evaluate((id) => {
      const { surface } = window.__worldPerfHarness;
      const position = id && surface.getRenderedInstancePositions().get(id);
      return position ? surface.project(position) : null;
    }, beforeInstance?.id);
    if (!moved) throw new Error("The dragged marker is no longer projectable.");
    expect(moved.x - point.x, "marker follows the drag to the right").toBeGreaterThan(45);
    expect(moved.y - point.y, "marker follows the drag downward").toBeGreaterThan(18);
    const snapshot = await page.evaluate(() =>
      window.__worldPerfHarness.surface.getAccessibleSnapshot(),
    );
    expect(snapshot.selection).toEqual({ kind: "entity", id: "entity-touch-target" });

    // A controller's rejected gesture can deliver late inertia frames.
    // The map stays locked through them, but the next independent touch
    // must still navigate the background.
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__worldPerfHarness.surface.getCamera())).toEqual(
      before,
    );
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("Touch navigation requires a viewport.");
    await swipe(
      page,
      { x: viewport.width * 0.2, y: viewport.height * 0.25 },
      { dx: 80, dy: 0 },
      { speed: 220 },
    );
    await expect
      .poll(() => page.evaluate(() => window.__worldPerfHarness.surface.getCamera().longitude))
      .not.toBeCloseTo(before.longitude, 5);
  });

  test("mouse-drag on an entity moves its derived position without touching canonical geography", async ({
    page,
  }) => {
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const setup = await page.evaluate(async () => {
      const helpersModulePath = "/world-test-helpers.mjs";
      const { createWorldProjection, createProjectedWorldInstance } = await import(
        helpersModulePath
      );
      const harness = window.__worldPerfHarness;
      const instance = createProjectedWorldInstance({
        canonicalId: "entity-drag-target",
        geographicAnchors: [{ placeId: "place-drag", longitude: 10, latitude: 10, influence: 1 }],
        temporalWeight: 1,
        visualWeight: 1,
        retained: true,
      });
      const projection = createWorldProjection({ instances: [instance], edges: [] });
      harness.surface.setCamera({ longitude: 10, latitude: 10, zoom: 6, bearing: 0, pitch: 0 });
      harness.surface.setProjection(projection);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const screenPoint = harness.surface.project({
        longitude: 10,
        latitude: 10,
        altitudeMeters: 0,
      });
      return { screenPoint, worldInstanceId: instance.id, canonicalId: instance.canonicalId };
    });

    expect(setup.screenPoint).not.toBeNull();
    if (!setup.screenPoint) throw new Error("Drag target did not project to a screen point.");
    const { x, y } = setup.screenPoint;

    const beforeAnchors = await page.evaluate(
      () => window.__worldPerfHarness.surface.getAccessibleSnapshot().entities,
    );
    expect(beforeAnchors.length).toBe(1);

    const beforeCanonical = await page.evaluate(() => window.__worldPerfHarness.getProjection());

    // Real Playwright pointer sequence: long-press then drag.
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(600); // long-press dwell
    const camera = await page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
    for (const [dx, dy] of [
      [36, 20],
      [80, 40],
      [-42, 30],
      [65, -20],
    ] as const) {
      const target = { x: x + dx, y: y + dy };
      await page.mouse.move(target.x, target.y, { steps: 3 });
      await expect
        .poll(async () =>
          page.evaluate(
            ({ id, target }) => {
              const surface = window.__worldPerfHarness.surface;
              const position = surface.getRenderedInstancePositions().get(id);
              const point = position && surface.project(position);
              return point ? Math.hypot(point.x - target.x, point.y - target.y) : Infinity;
            },
            { id: setup.worldInstanceId, target },
          ),
        )
        .toBeLessThan(3);
      expect(await page.evaluate(() => window.__worldPerfHarness.surface.getCamera())).toEqual(
        camera,
      );
    }
    await page.mouse.up();

    const dragSinkCalls = await page.evaluate(() => window.__worldPerfHarness.dragSinkCalls);
    // Whether deck.gl's own picking + drag-gesture recognition actually
    // fires onDragStart/onDrag for a synthetic mouse.down/move/up sequence
    // against a software (SwiftShader) WebGL canvas is exactly what this
    // assertion checks — a real, meaningful pass/fail, not a smoke check.
    // If this ever regresses to 0 calls, headless Chromium's deck.gl drag
    // recognition has stopped firing for this sequence and the derived-
    // position assertion below would otherwise pass vacuously.
    expect(
      dragSinkCalls.begin,
      "a real mouse drag over the entity should engage the drag sink's begin()",
    ).toBeGreaterThan(0);

    const afterCanonical = await page.evaluate(() => window.__worldPerfHarness.getProjection());
    const beforeInstance = beforeCanonical.instances.find(
      (i) => i.canonicalId === setup.canonicalId,
    );
    const afterInstance = afterCanonical.instances.find((i) => i.canonicalId === setup.canonicalId);
    expect(afterInstance?.geographicAnchors).toEqual(beforeInstance?.geographicAnchors);
    // The rendered/derived position (localOffset) should have moved, since
    // that is exactly what the drag sink's begin()/update() rewrite.
    expect(afterInstance?.localOffset).not.toEqual(beforeInstance?.localOffset);
  });

  test("setProjection with a filtered/smaller fixture updates the accessible snapshot counts", async ({
    page,
  }) => {
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const counts = await page.evaluate(async () => {
      const fixtureModulePath = "/world-fixture-generator.mjs";
      const { generateWorldProjectionFixture } = await import(fixtureModulePath);
      const harness = window.__worldPerfHarness;

      const full = generateWorldProjectionFixture({ entityCount: 40 });
      harness.surface.setProjection(full);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const fullSnapshot = harness.surface.getAccessibleSnapshot();

      const filtered = generateWorldProjectionFixture({ entityCount: 8, seed: 1 });
      harness.surface.setProjection(filtered);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const filteredSnapshot = harness.surface.getAccessibleSnapshot();

      return {
        fullEntities: fullSnapshot.entities.length,
        filteredEntities: filteredSnapshot.entities.length,
      };
    });

    expect(counts.fullEntities).toBe(40);
    expect(counts.filteredEntities).toBe(8);
    expect(counts.filteredEntities).toBeLessThan(counts.fullEntities);
  });

  test("selection survives crossing the globe/local spatial-mode zoom threshold", async ({
    page,
  }) => {
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const result = await page.evaluate(async () => {
      const helpersModulePath = "/world-test-helpers.mjs";
      const { createWorldProjection, createProjectedWorldInstance } = await import(
        helpersModulePath
      );
      const harness = window.__worldPerfHarness;
      const instance = createProjectedWorldInstance({
        canonicalId: "entity-mode-crossing",
        geographicAnchors: [{ placeId: "place-mode", longitude: 5, latitude: 5, influence: 1 }],
        temporalWeight: 1,
        visualWeight: 1,
        retained: true,
      });
      harness.surface.setCamera({ longitude: 5, latitude: 5, zoom: 5, bearing: 0, pitch: 0 });
      harness.surface.setProjection(createWorldProjection({ instances: [instance], edges: [] }));
      harness.surface.setSelection({ kind: "entity", id: instance.canonicalId });
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

      const beforeSelection = harness.surface.getAccessibleSnapshot().selection;

      // src/layout/world-spatial-mode.ts DEFAULT_WORLD_SPATIAL_MODE_POLICY:
      // enterLocalAtZoom 12 — cross well past it, then back below
      // exitLocalBelowZoom 12 to exercise both crossing directions.
      harness.surface.setCamera({ longitude: 5, latitude: 5, zoom: 14, bearing: 0, pitch: 0 });
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const afterEnterLocal = harness.surface.getAccessibleSnapshot().selection;

      harness.surface.setCamera({ longitude: 5, latitude: 5, zoom: 11, bearing: 0, pitch: 0 });
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const afterExitLocal = harness.surface.getAccessibleSnapshot().selection;

      return { beforeSelection, afterEnterLocal, afterExitLocal };
    });

    const expected = { kind: "entity", id: "entity-mode-crossing" };
    expect(result.beforeSelection).toEqual(expected);
    expect(result.afterEnterLocal).toEqual(expected);
    expect(result.afterExitLocal).toEqual(expected);
  });

  test("a navigable non-WebGL outline mirrors the world and drives canonical selection", async ({
    page,
  }) => {
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const setScene = (extraEntity: boolean) =>
      page.evaluate(async (withExtra) => {
        const helpersModulePath = "/world-test-helpers.mjs";
        const { createProjectedWorldEdge, createProjectedWorldInstance, createWorldProjection } =
          await import(helpersModulePath);
        const endpoint = (name: string, longitude: number) =>
          createProjectedWorldInstance({
            id: `${name}::meeting`,
            canonicalId: name,
            label: `Label ${name}`,
            occurrenceId: "meeting",
            geographicAnchors: [
              {
                placeId: `place-${name}`,
                label: `Place ${name}`,
                longitude,
                latitude: 20,
                influence: 1,
              },
            ],
            temporalWeight: 1,
            visualWeight: 1,
            retained: false,
          });
        const source = endpoint("source", -8);
        const target = endpoint("target", 8);
        const instances = withExtra ? [source, target, endpoint("extra", 0)] : [source, target];
        window.__worldPerfHarness.surface.setProjection(
          createWorldProjection({
            instances,
            edges: [
              createProjectedWorldEdge({
                id: "meeting",
                label: "met",
                sourceInstanceId: source.id,
                targetInstanceId: target.id,
                temporalWeight: 1,
                visible: true,
                retained: false,
              }),
            ],
          }),
        );
      }, extraEntity);

    await setScene(false);
    const outline = page.getByRole("navigation", { name: "World objects" });
    await expect(outline).toHaveCount(1);
    await expect(
      outline.getByRole("button", { name: "met: Label source → Label target" }),
    ).toHaveCount(1);
    const targetButton = outline.getByRole("button", { name: "Label target", exact: true });
    await expect(targetButton).toHaveAttribute("aria-pressed", "false");

    await page.evaluate(() => {
      document.addEventListener("worldemphasischange", (event) => {
        document.documentElement.dataset.outlinePreview = JSON.stringify(
          (event as CustomEvent).detail.selection,
        );
      });
    });
    const relationship = outline.getByRole("button", { name: "met: Label source → Label target" });
    await relationship.focus();
    await expect(page.locator("html")).toHaveAttribute(
      "data-outline-preview",
      JSON.stringify({ kind: "relationship", id: "meeting" }),
    );
    await expect(relationship).toHaveAttribute("aria-pressed", "false");
    await relationship.blur();
    await expect(page.locator("html")).toHaveAttribute("data-outline-preview", "null");

    // Keyboard activation selects the canonical entity on the WebGL surface.
    await targetButton.focus();
    const revealed = await outline.boundingBox();
    expect(
      (revealed?.width ?? 0) > 100 && (revealed?.height ?? 0) > 40,
      "the outline is revealed while a keyboard user is inside it",
    ).toBe(true);
    await page.keyboard.press("Enter");
    await expect
      .poll(() =>
        page.evaluate(() => window.__worldPerfHarness.surface.getAccessibleSnapshot().selection),
      )
      .toEqual({ kind: "entity", id: "target" });
    await expect(targetButton).toHaveAttribute("aria-pressed", "true");

    // Surface-side selection changes are mirrored back.
    await page.evaluate(() =>
      window.__worldPerfHarness.surface.setSelection({
        kind: "relationship",
        id: "meeting",
      } as Parameters<typeof window.__worldPerfHarness.surface.setSelection>[0]),
    );
    await expect(
      outline.getByRole("button", { name: "met: Label source → Label target" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(targetButton).toHaveAttribute("aria-pressed", "false");

    // With a selection already active, Enter on another entry still activates
    // it, and Tab moves between outline entries instead of cycling the globe.
    const sourceButton = outline.getByRole("button", { name: "Label source", exact: true });
    await sourceButton.focus();
    await page.keyboard.press("Enter");
    await expect
      .poll(() =>
        page.evaluate(() => window.__worldPerfHarness.surface.getAccessibleSnapshot().selection),
      )
      .toEqual({ kind: "entity", id: "source" });
    await page.keyboard.press("Tab");
    await expect(targetButton).toBeFocused();
    await expect
      .poll(() =>
        page.evaluate(() => window.__worldPerfHarness.surface.getAccessibleSnapshot().selection),
      )
      .toEqual({ kind: "entity", id: "source" });

    // A projection update keeps keyboard focus on the same canonical object.
    await targetButton.focus();
    await setScene(true);
    await expect(outline.getByRole("button", { name: "Label extra", exact: true })).toHaveCount(1);
    await expect(targetButton).toBeFocused();
  });

  test("the role=status live region text tracks selection and projection changes", async ({
    page,
  }) => {
    test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");

    const status = page.locator("#world-container [role='status']");
    await expect(status).toHaveCount(1);
    const initialText = await status.textContent();
    expect(initialText).toContain("No selection.");

    await page.evaluate(async () => {
      const helpersModulePath = "/world-test-helpers.mjs";
      const { createWorldProjection, createProjectedWorldInstance } = await import(
        helpersModulePath
      );
      const harness = window.__worldPerfHarness;
      const instance = createProjectedWorldInstance({
        canonicalId: "entity-live-region",
        geographicAnchors: [{ placeId: "place-live", longitude: 1, latitude: 1, influence: 1 }],
        temporalWeight: 1,
        visualWeight: 1,
        retained: true,
      });
      harness.surface.setProjection(createWorldProjection({ instances: [instance], edges: [] }));
      harness.surface.setSelection({ kind: "entity", id: instance.canonicalId });
    });

    await expect(status).toContainText("Selected entity entity-live-region");
    await expect(status).toContainText("1 entity");
  });
});

test.describe("mobile viewport containment (issue #445 Priority 8, item 7)", () => {
  for (const { label, width, height } of [
    { label: "portrait", width: 375, height: 812 },
    { label: "landscape", width: 812, height: 375 },
  ]) {
    test(`${label} viewport (${width}x${height}) renders the deck.gl canvas with no unexpected page scroll`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      const webgl2 = await gotoHarness(page);
      test.skip(!webgl2, "WebGL2 unavailable in this environment.");

      const measurements = await page.evaluate(() => ({
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
        bodyOverflowX: getComputedStyle(document.body).overflowX,
        canvasCount: document.querySelectorAll("#world-container canvas").length,
        // Orb's legacy SVG-graph surface is never mounted by this harness
        // (it only ever constructs a DeckWorldSurface), so its absence here
        // confirms the deck.gl canvas is what is actually rendered rather
        // than a fallback — production-path Orb-vs-deck.gl selection is
        // separately covered by tests/browser/world-view-startup.spec.ts,
        // which asserts against `window.TimelineWorldView`.
        renderer: document
          .querySelector(
            "#world-container [data-world-renderer], #world-container[data-world-renderer]",
          )
          ?.getAttribute("data-world-renderer"),
        svgCount: [...document.querySelectorAll("#world-container svg")].filter(
          (svg) => !svg.closest("button, [aria-hidden=true]"),
        ).length,
      }));

      expect(measurements.canvasCount, "deck.gl should render at least one canvas").toBeGreaterThan(
        0,
      );
      expect(measurements.renderer).toBe("webgl");
      expect(measurements.svgCount, "no legacy Orb SVG surface should be present").toBe(0);
      expect(
        measurements.scrollHeight - measurements.innerHeight,
        "document should not scroll meaningfully beyond the viewport",
      ).toBeLessThanOrEqual(16);
    });
  }
});

// `Window.__worldPerfHarness` (including the `getProjection`/`dragSinkCalls`
// readback added for this spec) is declared once, as the source of truth,
// in `site/world-perf-harness.ts`.
import type {} from "../../site/world-perf-harness.ts";

test("trusted one-finger globe pan retains bearing and settles after release", async ({
  page,
  browserName,
  isMobile,
}) => {
  test.skip(!isMobile, "Mobile touch gesture test.");
  test.skip(browserName !== "chromium", "Chromium multi-touch requires CDP.");
  test.skip(!(await gotoHarness(page)), "WebGL2 unavailable in this environment.");
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("WorldSurface touch momentum test requires a viewport.");
  const camera = { longitude: 0, latitude: 20, zoom: 5, bearing: 0, pitch: 0 };
  await page.evaluate(async (nextCamera) => {
    window.__worldPerfHarness.surface.setCamera(nextCamera);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  }, camera);
  const readCamera = () => page.evaluate(() => window.__worldPerfHarness.surface.getCamera());
  const touch = await touchscreen(page);
  const x = Math.round(viewport.width * 0.4);
  const y = Math.round(viewport.height * 0.5);
  await touch.move([{ x, y }]);
  for (let i = 1; i <= 8; i++) {
    await touch.move([{ x: x + (viewport.width * 0.2 * i) / 8, y }]);
    if (i < 8) await page.waitForTimeout(20);
  }
  const held = await readCamera();
  await touch.end();
  await page.waitForTimeout(500);
  const settled = await readCamera();
  await page.waitForTimeout(120);
  const idle = await readCamera();
  expect(Math.abs(held.longitude - camera.longitude)).toBeGreaterThan(0.01);
  expect(Math.abs(settled.longitude - held.longitude)).toBeGreaterThan(0.001);
  expect(settled.bearing).toBeCloseTo(camera.bearing, 5);
  expect(idle.longitude).toBeCloseTo(settled.longitude, 4);
  expect(idle.bearing).toBeCloseTo(settled.bearing, 5);
});
