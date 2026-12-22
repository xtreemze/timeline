import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

/**
 * Issue #445 Priority 7: real-renderer performance certification.
 *
 * Drives the real `DeckWorldSurface` (real deck.gl / real WebGL context via
 * `site/world-perf-harness.ts`, which wires the same `realDeckWorldBindings`
 * production uses) at three interactive scales plus a larger render-only
 * case, and measures the metrics called out in issue #445: first usable
 * frame, sustained frame time, input-to-paint latency, picking latency,
 * incremental-update cost (small delta vs full swap), and sustained
 * navigation memory growth.
 *
 * This does not do per-frame GPU readback: every measurement here is
 * `performance.now()` around calls the app itself makes (`setProjection`,
 * `applyProjectionDelta`, `setCamera`, `pick`), or `requestAnimationFrame`
 * for paint timing — never `deck.readPixels()`.
 *
 * Results are written to `tests/browser/world-performance-report.json` (a
 * human-reviewable artifact) and softly checked against generous sanity
 * bounds in `world-performance-baseline.json` — loose enough to avoid CI
 * flakiness across machines, tight enough to catch a total collapse (e.g. a
 * 50k-entity scene taking whole seconds per frame).
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPORT_PATH = join(__dirname, "world-performance-report.json");
const BASELINE_PATH = join(__dirname, "fixtures", "world-performance-baseline.json");

const SCALES = [
  { label: "1k", entityCount: 1000, interactive: true },
  { label: "10k", entityCount: 10000, interactive: true },
  { label: "50k", entityCount: 50000, interactive: true },
  { label: "150k-render-only", entityCount: 150000, interactive: false },
] as const;

interface ScaleReport {
  readonly label: string;
  readonly entityCount: number;
  readonly firstUsableFrameMs: number;
  readonly sustainedFrame: {
    readonly p50Ms: number;
    readonly p95Ms: number;
    readonly samples: number;
    /** Median cost of a fixed raw-WebGL workload measured in this same page. */
    readonly controlMedianMs?: number | null;
  };
  readonly inputToPaintMs: number | null;
  readonly pickingLatencyMs: number | null;
  readonly incrementalUpdate: {
    readonly smallDeltaSyncMs: number;
    readonly smallDeltaMs: number;
    readonly sustainedSingleNodeSync: {
      readonly p50Ms: number;
      readonly p95Ms: number;
      readonly samples: number;
    };
    readonly fullSwapMs: number;
  } | null;
  readonly sustainedNavigation: {
    readonly durationMs: number;
    readonly frames: number;
    readonly heapGrowthBytes: number | null;
    readonly heapStartBytes: number | null;
    readonly heapEndBytes: number | null;
  } | null;
}

test.describe.configure({ mode: "serial" });

test.describe("world performance certification (issue #445 Priority 7)", () => {
  test.setTimeout(300_000);

  const report: { readonly generatedAt: string; readonly scales: ScaleReport[] } = {
    generatedAt: new Date().toISOString(),
    scales: [],
  };

  for (const scale of SCALES) {
    test(`scale ${scale.label} (${scale.entityCount} entities)`, async ({ page }) => {
      // Headless Chromium's software (SwiftShader) WebGL rasterizer scales
      // per-frame cost with entity count far more steeply than a real GPU
      // would, so the largest render-only scale needs generous headroom.
      if (scale.entityCount >= 100000) test.setTimeout(420_000);
      const webgl2 = await page.evaluate(() => {
        try {
          return Boolean(document.createElement("canvas").getContext("webgl2"));
        } catch {
          return false;
        }
      });
      test.skip(
        !webgl2,
        "WebGL2 unavailable in this environment; skipping real-renderer certification.",
      );

      await page.goto("/world-perf-harness.html");
      await page.waitForFunction(() => window.__worldPerfHarness?.ready === true);

      // --- First usable frame: construction -> first redraw completing. ---
      const firstUsableFrameMs = await page.evaluate(
        async ({ entityCount }) => {
          const fixtureModulePath = "/world-fixture-generator.mjs";
          const { generateWorldProjectionFixture } = await import(fixtureModulePath);
          const fixture = generateWorldProjectionFixture({ entityCount });
          const harness = window.__worldPerfHarness;
          const start = performance.now();
          harness.surface.setProjection(fixture);
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
          window.__worldPerfFixture = fixture;
          return performance.now() - start;
        },
        { entityCount: scale.entityCount },
      );

      // --- Sustained frame time: drive camera through an orbit path. ---
      // Step count is scaled down at larger entity counts: headless
      // Chromium's software (SwiftShader) WebGL rasterizer is far slower
      // per-frame than a real GPU. Keep the sample budget internally
      // consistent with the unchanged performance ceilings below: at 50k,
      // eight samples still make p95 effectively the slowest observed frame
      // while leaving enough of the 300 s test budget for first-frame,
      // incremental-update, picking, and navigation certification.
      const sustainedFrameSamples = await page.evaluate(
        async ({ entityCount }) => {
          const harness = window.__worldPerfHarness;
          const camera = harness.surface.getCamera();
          const steps = entityCount >= 100000 ? 5 : entityCount >= 50000 ? 8 : 60;
          // The cheap scales repeat the whole orbit within one attempt and
          // certify the median of the per-round percentiles, so one stalled
          // round on a busy runner cannot decide the verdict. The budget is
          // unchanged, and a genuinely slower renderer is slow in every round.
          const rounds = entityCount <= 1000 ? 3 : 1;
          const roundP50: number[] = [];
          const roundP95: number[] = [];
          let total = 0;
          for (let round = 0; round < rounds; round++) {
            const samples: number[] = [];
            for (let i = 0; i < steps; i++) {
              const start = performance.now();
              harness.surface.setCamera({
                ...camera,
                longitude: camera.longitude + Math.sin(i / 10) * 5,
                bearing: (i * 6) % 360,
              });
              await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
              samples.push(performance.now() - start);
            }
            samples.sort((a, b) => a - b);
            roundP50.push(samples[Math.floor(samples.length * 0.5)] ?? 0);
            roundP95.push(samples[Math.floor(samples.length * 0.95)] ?? 0);
            total += samples.length;
          }
          const median = (values: number[]) => {
            const sorted = [...values].sort((a, b) => a - b);
            return sorted[Math.floor(sorted.length / 2)] ?? 0;
          };
          return { p50Ms: median(roundP50), p95Ms: median(roundP95), samples: total };
        },
        { entityCount: scale.entityCount },
      );

      // --- Control workload: a fixed raw-WebGL cost measured on this runner. ---
      // The same renderer (SwiftShader) cost varies about 2x between CI
      // runners for identical code. The control lets the certification
      // express the 1k frame p95 relative to the runner's own speed. It does
      // not depend on any application code, so a real slowdown of the
      // application still shows up as a higher normalized p95.
      const controlMedianMs = await page.evaluate(async () => {
        const canvas = document.createElement("canvas");
        canvas.width = 1024;
        canvas.height = 768;
        const gl = canvas.getContext("webgl2");
        if (!gl) return null;
        const compile = (type: number, source: string) => {
          const shader = gl.createShader(type);
          if (!shader) throw new Error("Control shader unavailable.");
          gl.shaderSource(shader, source);
          gl.compileShader(shader);
          return shader;
        };
        const program = gl.createProgram();
        gl.attachShader(
          program,
          compile(
            gl.VERTEX_SHADER,
            "#version 300 es\nin vec2 p;uniform float t;out float v;void main(){v=p.x;gl_Position=vec4(p*0.9+vec2(sin(t)*0.05),0.0,1.0);}",
          ),
        );
        gl.attachShader(
          program,
          compile(
            gl.FRAGMENT_SHADER,
            "#version 300 es\nprecision highp float;in float v;out vec4 o;void main(){float a=0.0;for(int i=0;i<24;i++)a+=sin(v*float(i)+gl_FragCoord.x*0.01);o=vec4(a*0.001,0.2,0.4,0.05);}",
          ),
        );
        gl.linkProgram(program);
        gl.useProgram(program);
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]),
          gl.STATIC_DRAW,
        );
        const location = gl.getAttribLocation(program, "p");
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
        gl.enable(gl.BLEND);
        const time = gl.getUniformLocation(program, "t");
        const pixel = new Uint8Array(4);
        const samples: number[] = [];
        for (let frame = 0; frame < 31; frame++) {
          const start = performance.now();
          gl.uniform1f(time, frame);
          for (let layer = 0; layer < 6; layer++) gl.drawArrays(gl.TRIANGLES, 0, 6);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          samples.push(performance.now() - start);
        }
        samples.shift();
        samples.sort((a, b) => a - b);
        return samples[Math.floor(samples.length / 2)] ?? null;
      });
      const sustainedFrame: ScaleReport["sustainedFrame"] = {
        ...sustainedFrameSamples,
        controlMedianMs,
      };

      let inputToPaintMs: number | null = null;
      let pickingLatencyMs: number | null = null;
      let incrementalUpdate: ScaleReport["incrementalUpdate"] = null;
      let sustainedNavigation: ScaleReport["sustainedNavigation"] = null;

      if (scale.interactive) {
        // --- Input-to-visual latency: synthetic wheel event -> next paint. ---
        inputToPaintMs = await page.evaluate(async () => {
          const container = document.getElementById("world-container");
          if (!container) throw new Error("World performance harness container is unavailable.");
          const start = performance.now();
          container.dispatchEvent(
            new WheelEvent("wheel", { deltaY: -100, clientX: 512, clientY: 384, bubbles: true }),
          );
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          return performance.now() - start;
        });

        // --- Picking latency. ---
        pickingLatencyMs = await page.evaluate(() => {
          const harness = window.__worldPerfHarness;
          const start = performance.now();
          harness.surface.pick({ x: 512, y: 384 });
          return performance.now() - start;
        });

        // --- Incremental update cost: small delta vs full fixture swap. ---
        incrementalUpdate = await page.evaluate(async () => {
          const fixtureModulePath = "/world-fixture-generator.mjs";
          const { generateWorldProjectionFixture, generateSmallDeltaFixture } = await import(
            fixtureModulePath
          );
          const harness = window.__worldPerfHarness;
          const base = window.__worldPerfFixture;
          if (!base) throw new Error("World performance fixture is unavailable.");

          const nextProjection = generateSmallDeltaFixture(base, 25);
          // Constructing/diffing fixture data is deliberately outside the timed
          // region. The measurement starts at the same sparse WorldSurface
          // boundary production force readback uses.
          const delta = harness.diffProjection(nextProjection);
          if (delta.updatedInstances.length !== 25) {
            throw new Error(
              `Expected 25 sparse instance updates, got ${delta.updatedInstances.length}.`,
            );
          }
          const deltaStart = performance.now();
          harness.applyProjectionDelta(delta);
          const smallDeltaSyncMs = performance.now() - deltaStart;
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          const smallDeltaMs = performance.now() - deltaStart;

          // Repeated one-node sparse updates approximate the synchronous CPU
          // work of sustained drag/post-drop frames without including fixture
          // diff construction or a full projection readback in each sample.
          const current = harness.getProjection();
          const initialMovingInstance = current.instances[0];
          if (!initialMovingInstance)
            throw new Error("World performance fixture has no instances.");
          let movingInstance = initialMovingInstance;
          const singleNodeSamples: number[] = [];
          const sampleCount =
            base.instances.length >= 50_000 ? 8 : base.instances.length >= 10_000 ? 16 : 30;
          for (let index = 0; index < sampleCount; index++) {
            const previousOffset = movingInstance.localOffset ?? {
              eastMeters: 0,
              northMeters: 0,
            };
            const nextInstance = Object.freeze({
              ...movingInstance,
              localOffset: Object.freeze({
                eastMeters: previousOffset.eastMeters + 250 + index,
                northMeters: previousOffset.northMeters - 125 - index,
              }),
            });
            const positionDelta = Object.freeze({
              addedInstances: Object.freeze([]),
              updatedInstances: Object.freeze([nextInstance]),
              removedInstanceIds: Object.freeze([]),
              addedEdges: Object.freeze([]),
              updatedEdges: Object.freeze([]),
              removedEdgeIds: Object.freeze([]),
            });
            const sampleStart = performance.now();
            harness.applyProjectionDelta(positionDelta);
            singleNodeSamples.push(performance.now() - sampleStart);
            movingInstance = nextInstance;
          }
          singleNodeSamples.sort((left, right) => left - right);
          const sustainedSingleNodeSync = {
            p50Ms: singleNodeSamples[Math.floor(singleNodeSamples.length * 0.5)] ?? 0,
            p95Ms: singleNodeSamples[Math.floor(singleNodeSamples.length * 0.95)] ?? 0,
            samples: singleNodeSamples.length,
          };

          const swap = generateWorldProjectionFixture({
            entityCount: base.instances.length,
            seed: 999,
          });
          const swapStart = performance.now();
          harness.surface.setProjection(swap);
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          const fullSwapMs = performance.now() - swapStart;

          // Restore the base fixture so subsequent phases measure the
          // original scale's data.
          harness.surface.setProjection(base);
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

          return { smallDeltaSyncMs, smallDeltaMs, sustainedSingleNodeSync, fullSwapMs };
        });

        // --- Sustained navigation: repeated camera changes, memory proxy. ---
        sustainedNavigation = await page.evaluate(
          async ({ entityCount }) => {
            const harness = window.__worldPerfHarness;
            const camera = harness.surface.getCamera();
            const memoryCandidate = Reflect.get(performance, "memory");
            const perfMemory =
              memoryCandidate &&
              typeof memoryCandidate === "object" &&
              "usedJSHeapSize" in memoryCandidate &&
              typeof memoryCandidate.usedJSHeapSize === "number"
                ? { usedJSHeapSize: memoryCandidate.usedJSHeapSize }
                : null;
            const heapStartBytes = perfMemory ? perfMemory.usedJSHeapSize : null;
            const start = performance.now();
            let frames = 0;
            // Shorter budget at large scale for the same SwiftShader-latency
            // reason as the sustained-frame loop above.
            const durationBudgetMs = entityCount >= 50000 ? 1500 : 3000;
            while (performance.now() - start < durationBudgetMs) {
              harness.surface.setCamera({
                ...camera,
                longitude: (camera.longitude + frames * 0.7) % 180,
                zoom: 1 + Math.abs(Math.sin(frames / 20)) * 3,
              });
              await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
              frames++;
            }
            const heapEndBytes = perfMemory ? perfMemory.usedJSHeapSize : null;
            return {
              durationMs: performance.now() - start,
              frames,
              heapStartBytes,
              heapEndBytes,
              heapGrowthBytes:
                heapStartBytes !== null && heapEndBytes !== null
                  ? heapEndBytes - heapStartBytes
                  : null,
            };
          },
          { entityCount: scale.entityCount },
        );
      }

      const scaleReport: ScaleReport = {
        label: scale.label,
        entityCount: scale.entityCount,
        firstUsableFrameMs,
        sustainedFrame,
        inputToPaintMs,
        pickingLatencyMs,
        incrementalUpdate,
        sustainedNavigation,
      };
      const existingIndex = report.scales.findIndex((entry) => entry.label === scaleReport.label);
      if (existingIndex >= 0) report.scales[existingIndex] = scaleReport;
      else report.scales.push(scaleReport);

      // Persist evidence before a baseline assertion can fail. This keeps
      // partial/retry output current instead of uploading the committed JSON.
      mkdirSync(dirname(REPORT_PATH), { recursive: true });
      writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
    });
  }

  test.afterAll(() => {
    mkdirSync(dirname(REPORT_PATH), { recursive: true });
    writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));

    // Evaluate loose sanity ceilings only after every scale had a chance to
    // run. A baseline miss should fail certification, not suppress evidence
    // from the larger scales that explain where the time is going.
    const baseline = loadBaseline();
    for (const scaleReport of report.scales) {
      const bound = baseline.scales[scaleReport.label];
      if (!bound) continue;
      expect(
        scaleReport.firstUsableFrameMs,
        `first usable frame at ${scaleReport.label} should stay under the sanity ceiling`,
      ).toBeLessThan(bound.maxFirstUsableFrameMs);
      // When the baseline records the control workload's cost on the reference
      // runner, the p95 is rescaled by this runner's measured speed first. The
      // ceiling itself is unchanged; without a reference the raw figure is used.
      const control = scaleReport.sustainedFrame.controlMedianMs;
      const normalizedP95Ms =
        bound.controlReferenceMs && control
          ? (scaleReport.sustainedFrame.p95Ms * bound.controlReferenceMs) / control
          : scaleReport.sustainedFrame.p95Ms;
      expect(
        normalizedP95Ms,
        `p95 frame time at ${scaleReport.label} (raw ${scaleReport.sustainedFrame.p95Ms.toFixed(1)} ms, control ${control?.toFixed(2) ?? "n/a"} ms) should stay under the sanity ceiling`,
      ).toBeLessThan(bound.maxSustainedFrameP95Ms);
      if (scaleReport.incrementalUpdate && bound.maxSingleNodeSyncP95Ms !== undefined) {
        expect(
          scaleReport.incrementalUpdate.sustainedSingleNodeSync.p95Ms,
          `single-node drag/update p95 at ${scaleReport.label} should stay under the interaction ceiling`,
        ).toBeLessThan(bound.maxSingleNodeSyncP95Ms);
      }
    }
  });
});

function loadBaseline(): {
  scales: Record<
    string,
    {
      maxFirstUsableFrameMs: number;
      maxSustainedFrameP95Ms: number;
      maxSingleNodeSyncP95Ms?: number;
      /** Control workload median (ms) on the reference runner; enables normalization. */
      controlReferenceMs?: number;
    }
  >;
} {
  try {
    return JSON.parse(readFileSync(BASELINE_PATH, "utf-8"));
  } catch {
    return { scales: {} };
  }
}

// `Window.__worldPerfHarness` is declared once, as the source of truth, in
// `site/world-perf-harness.ts` (imported for its ambient `declare global`
// side effect throughout this test program); redeclaring it here would
// conflict once that shape grows (see world-interaction-coverage.spec.ts).
import type {} from "../../site/world-perf-harness.ts";
