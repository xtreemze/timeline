/** Opt-in reproducible, synthetic-only #1470 startup diagnostics. Not a CI timing gate. */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium, devices } from "@playwright/test";
import { deckGraphMarkerAlpha } from "../site/world/deck-graph-layers.ts";
import { WORLD_DARK_PALETTE, worldNodeStyle } from "../src/layout/world-graph-style.ts";
import {
  installPipelineQueryProbe,
  summarizePipelineQueries,
  validatedStartupUrl,
} from "./lib/world-startup-diagnostics.mjs";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "https://xtreemze.github.io/timeline/lum/" },
    profile: { type: "string", default: "baseline" },
    instrument: { type: "boolean", default: false },
    "cold-only": { type: "boolean", default: false },
    executable: { type: "string" },
    angle: { type: "string" },
    out: { type: "string", default: "test-results/world-startup" },
  },
});
const profiles = {
  baseline: { cpu: 1 },
  cpu4: { cpu: 4 },
  "network-fast3g": { cpu: 1, latency: 150, downloadThroughput: 200000, uploadThroughput: 93750 },
  fast3g: { cpu: 4, latency: 150, downloadThroughput: 200000, uploadThroughput: 93750 },
  "network-slow3g": { cpu: 1, latency: 400, downloadThroughput: 50000, uploadThroughput: 50000 },
  slow3g: { cpu: 6, latency: 400, downloadThroughput: 50000, uploadThroughput: 50000 },
};
const requested = validatedStartupUrl(values.url);
const profile = profiles[values.profile];
if (!profile) throw new Error(`Unknown profile: ${values.profile}`);
const outputDir = resolve(values.out);
await mkdir(outputDir, { recursive: true });
const folder = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(await readFile(join(folder, "../package.json"), "utf8"));
const report = {
  scope:
    "public Nine classic tales synthetic sample only; test-browser instrumentation is optional",
  profile: values.profile,
  settings: profile,
  instrumented: values.instrument,
  cache: "fresh browser context then same-context HTTP-cache reload; service workers blocked",
  viewport: "Pixel 5 mobile touch, 393×727, dark",
  repositoryDependencies: Object.fromEntries(
    ["@playwright/test", "@deck.gl/core", "@luma.gl/webgl"].map((key) => [
      key,
      pkg.dependencies?.[key] ?? pkg.devDependencies?.[key],
    ]),
  ),
  target: requested.href,
  observations: [],
};
if (requested.origin === "https://xtreemze.github.io") {
  const response = await fetch(new URL("../revision.txt", requested), {
    signal: AbortSignal.timeout(15000),
  });
  const revision = (await response.text()).trim();
  if (!response.ok || !/^[a-f0-9]{40}$/.test(revision))
    throw new Error("Cannot establish exact deployed revision");
  report.deployedRevision = revision;
}
const browser = await chromium.launch({
  headless: true,
  ...(values.executable ? { executablePath: values.executable } : { channel: "chromium" }),
  ...(values.angle ? { args: [`--use-angle=${values.angle}`] } : {}),
});
const maxNavigationMs = 240000;
const t = () => performance.now();
const round = (n) => Math.round(n * 10) / 10;
const stats = (array) => {
  const values = array.slice().sort((a, b) => a - b);
  return {
    count: values.length,
    p50Ms: round(values[Math.ceil(values.length * 0.5) - 1] ?? 0),
    p95Ms: round(values[Math.ceil(values.length * 0.95) - 1] ?? 0),
    maxMs: round(values.at(-1) ?? 0),
  };
};
const safeLocation = (text) => {
  try {
    const url = new URL(text);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.origin + url.pathname
      : url.protocol;
  } catch {
    return "unknown";
  }
};
const save = async () => {
  await writeFile(join(outputDir, `${values.profile}.json`), JSON.stringify(report, null, 2));
};
const paintOpportunity = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
async function publicSample(page) {
  const active = new URL(page.url());
  if (
    active.origin !== requested.origin ||
    active.pathname !== requested.pathname ||
    active.username ||
    active.password
  )
    throw new Error("Synthetic fixture navigated away from its allowlisted origin/path.");
  const synthetic = await page.evaluate(() => {
    const title = document.querySelector("#timeline-title")?.value;
    const sample = globalThis.TimelineSampleCase;
    return {
      isSynthetic:
        typeof title === "string" &&
        title === sample?.title &&
        /Nine classic tales.*fictional casebook/i.test(title),
      events: sample?.items?.length,
      entities: sample?.entities?.length,
    };
  });
  if (!synthetic.isSynthetic)
    throw new Error("Unexpected active project; refusing to inspect non-synthetic content.");
  return synthetic;
}

async function visibleMarkerPixels(page) {
  const locator = page.locator(".temporal-graph-canvas canvas").first();
  const clip = await locator.boundingBox();
  if (!clip || clip.width <= 0 || clip.height <= 0)
    throw new Error("Synthetic world canvas has no layout");
  const alpha = deckGraphMarkerAlpha(false, false) / 255;
  const colors = ["person", "story", "evidence"].map((type) => {
    const fill = worldNodeStyle({ type }, WORLD_DARK_PALETTE).fill;
    return [1, 3, 5].map((start) =>
      Math.round(
        Number.parseInt(fill.slice(start, start + 2), 16) * alpha +
          Number.parseInt(WORLD_DARK_PALETTE.paper.slice(start, start + 2), 16) * (1 - alpha),
      ),
    );
  });
  const image = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(
    async ({ image, clip, colors }) => {
      const decoded = new Image();
      decoded.src = `data:image/png;base64,${image}`;
      await decoded.decode();
      const canvas = document.createElement("canvas");
      canvas.width = decoded.width;
      canvas.height = decoded.height;
      const context = canvas.getContext("2d");
      context.drawImage(decoded, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const bins = new Map();
      let count = 0,
        minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (let i = 0; i < pixels.length; i += 4) {
        if (
          !colors.some(
            (rgb) =>
              Math.abs(pixels[i] - rgb[0]) +
                Math.abs(pixels[i + 1] - rgb[1]) +
                Math.abs(pixels[i + 2] - rgb[2]) <=
              25,
          )
        )
          continue;
        const x = (i / 4) % canvas.width,
          y = Math.floor(i / 4 / canvas.width);
        count++;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
        const cssX = clip.x + (x * clip.width) / canvas.width;
        const cssY = clip.y + (y * clip.height) / canvas.height;
        const key = `${Math.floor(cssX / 10)}:${Math.floor(cssY / 10)}`;
        const bin = bins.get(key) ?? { count: 0, x: 0, y: 0 };
        bin.count++;
        bin.x += cssX;
        bin.y += cssY;
        bins.set(key, bin);
      }
      const candidates = [...bins.values()]
        .sort((a, b) => b.count - a.count)
        .map((bin) => ({ x: bin.x / bin.count, y: bin.y / bin.count, pixels: bin.count }))
        .filter((point) =>
          document.elementFromPoint(point.x, point.y)?.closest(".temporal-graph-canvas"),
        )
        .slice(0, 4);
      return {
        count,
        spreadX: count ? (maxX - minX) / canvas.width : 0,
        spreadY: count ? (maxY - minY) / canvas.height : 0,
        candidates,
      };
    },
    { image, clip, colors },
  );
}

const worldStatus = (page) => page.locator('.temporal-graph-canvas [role="status"]').textContent();
async function probeInteractions(page, cdp, markerPixels) {
  const pick = { attempts: [], confirmed: false };
  for (const point of markerPixels.candidates) {
    const before = await worldStatus(page);
    const started = t();
    await cdp.send("Input.synthesizeTapGesture", {
      x: point.x,
      y: point.y,
      tapCount: 1,
      gestureSourceType: "touch",
    });
    await paintOpportunity(page);
    const elapsed = round(t() - started);
    const after = await worldStatus(page);
    pick.attempts.push({
      elapsedMs: elapsed,
      selected: /Selected entity/.test(after ?? "") && after !== before,
    });
    if (pick.attempts.at(-1).selected) {
      pick.confirmed = true;
      break;
    }
  }
  const close = page.locator("#occurrence-reader-close");
  if (await close.isVisible()) await close.click();
  const surface = page.locator("#timeline-surface");
  const empty = await surface.evaluate((element) => {
    const box = element.getBoundingClientRect();
    for (const fy of [0.85, 0.75, 0.65, 0.95, 0.55])
      for (const fx of [0.5, 0.3, 0.7, 0.25, 0.75]) {
        const x = box.left + box.width * fx,
          y = box.top + box.height * fy;
        const hit = document.elementFromPoint(x, y);
        if (hit && element.contains(hit) && !hit.closest(".timeline-event,button,a,input"))
          return { x, y };
      }
    return null;
  });
  const readout = () => page.locator("#timeline-window-readout").textContent();
  const pan = { before: await readout(), confirmed: false };
  if (empty) {
    const delta = empty.x > 200 ? -90 : 90;
    const samples = [];
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ ...empty, id: 0 }],
    });
    for (let i = 1; i <= 20; i++) {
      const started = t();
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: empty.x + (delta * i) / 20, y: empty.y, id: 0 }],
      });
      await paintOpportunity(page);
      samples.push(t() - started);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(500);
    pan.after = await readout();
    pan.confirmed = pan.before !== pan.after;
    pan.cdpToTwoRaf = stats(samples);
  }
  const card = page.locator(".timeline-event-terminal:visible").first();
  const box = await card.boundingBox();
  const tap = { confirmed: false };
  if (box) {
    const started = t();
    await cdp.send("Input.synthesizeTapGesture", {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
      tapCount: 1,
      gestureSourceType: "touch",
    });
    await paintOpportunity(page);
    tap.cdpToTwoRafMs = round(t() - started);
    try {
      await page
        .getByRole("complementary", { name: "Event details" })
        .waitFor({ state: "visible", timeout: 5000 });
      tap.confirmed = true;
    } catch {
      tap.confirmed = false;
    }
  }
  return { pick, pan, tap };
}

try {
  report.browser = browser.version();
  const system = await browser.newBrowserCDPSession();
  const { gpu } = await system.send("SystemInfo.getInfo");
  report.gpu = {
    renderer: gpu.auxAttributes?.glRenderer,
    webgl: gpu.featureStatus?.webgl,
    compositing: gpu.featureStatus?.gpu_compositing,
  };
  const ctx = await browser.newContext({
    ...devices["Pixel 5"],
    serviceWorkers: "block",
    colorScheme: "dark",
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.cpu });
  if (profile.latency)
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: profile.latency,
      downloadThroughput: profile.downloadThroughput,
      uploadThroughput: profile.uploadThroughput,
      connectionType: "cellular3g",
    });
  let rows = [];
  let active = new Map();
  let errors = { uncaught: 0, console: 0, requestsFailed: 0 };
  const networkSnapshot = () => {
    const origin = Math.min(
      ...rows.map((row) => row.start),
      ...[...active.values()].map((row) => row.start),
    );
    const normalize = (row) => ({
      ...row,
      startMs: round((row.start - origin) * 1000),
      ...(row.end ? { endMs: round((row.end - origin) * 1000) } : {}),
    });
    const byOrigin = {};
    for (const row of rows) {
      const host = new URL(row.path, requested).origin;
      byOrigin[host] = (byOrigin[host] ?? 0) + (row.bytes ?? 0);
    }
    return {
      completed: rows.map(normalize),
      pending: [...active.values()].map(normalize),
      encodedBytes: rows.reduce((sum, row) => sum + (row.bytes ?? 0), 0),
      byOrigin,
    };
  };
  page.on("pageerror", () => errors.uncaught++);
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.console++;
  });
  page.on("requestfailed", () => errors.requestsFailed++);
  cdp.on("Network.requestWillBeSent", (event) => {
    const previous = active.get(event.requestId);
    if (event.redirectResponse && previous) {
      rows.push({
        ...previous,
        redirected: true,
        end: event.timestamp,
        bytes: event.redirectResponse.encodedDataLength ?? null,
      });
    }
    active.set(event.requestId, {
      path: safeLocation(event.request.url),
      start: event.timestamp,
      type: event.type,
      initiator: event.initiator.type,
      stack: event.initiator.stack?.callFrames?.slice(0, 4).map((frame) => ({
        functionName: frame.functionName,
        path: safeLocation(frame.url),
        line: frame.lineNumber,
        column: frame.columnNumber,
      })),
    });
  });
  cdp.on("Network.requestServedFromCache", (event) => {
    const row = active.get(event.requestId);
    if (row) row.cached = true;
  });
  cdp.on("Network.responseReceived", (event) => {
    const row = active.get(event.requestId);
    if (row)
      Object.assign(row, {
        status: event.response.status,
        response: event.timestamp,
        diskCache: event.response.fromDiskCache,
        serviceWorker: event.response.fromServiceWorker,
      });
  });
  cdp.on("Network.loadingFinished", (event) => {
    const row = active.get(event.requestId);
    if (row) {
      rows.push({ ...row, end: event.timestamp, bytes: event.encodedDataLength });
      active.delete(event.requestId);
    }
  });
  cdp.on("Network.loadingFailed", (event) => {
    const row = active.get(event.requestId);
    if (row) {
      rows.push({ ...row, end: event.timestamp, failed: true });
      active.delete(event.requestId);
    }
  });
  await page.addInitScript(() => {
    const result = { longTasks: [], longAnimationFrames: [], supported: [], imageAttachments: [] };
    globalThis.__lumStartupTiming = result;
    const seenImages = new WeakMap();
    const record = (image) => {
      const src = image.currentSrc || image.src;
      if (!src || seenImages.get(image) === src || result.imageAttachments.length >= 100) return;
      seenImages.set(image, src);
      const rect = image.getBoundingClientRect();
      let path;
      try {
        const url = new URL(src);
        path = url.protocol.startsWith("http") ? url.origin + url.pathname : url.protocol;
      } catch {
        return;
      }
      result.imageAttachments.push({
        timeMs: performance.now(),
        path,
        className: String(image.className),
        loading: image.loading,
        visible:
          rect.right > 0 &&
          rect.bottom > 0 &&
          rect.left < innerWidth &&
          rect.top < innerHeight &&
          rect.width > 0 &&
          rect.height > 0,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      });
    };
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === "attributes" && r.target instanceof HTMLImageElement) record(r.target);
        for (const node of r.addedNodes) {
          if (node instanceof HTMLImageElement) record(node);
          if (node instanceof Element)
            for (const image of node.querySelectorAll("img")) record(image);
        }
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["src", "loading"],
    });
    for (const [type, key] of [
      ["longtask", "longTasks"],
      ["long-animation-frame", "longAnimationFrames"],
    ]) {
      if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
      result.supported.push(type);
      new PerformanceObserver((list) => {
        for (const e of list.getEntries())
          if (result[key].length < 2000)
            result[key].push({
              startMs: e.startTime,
              durationMs: e.duration,
              ...(type === "long-animation-frame"
                ? {
                    renderStartMs: e.renderStart,
                    blockingMs: e.blockingDuration,
                    scripts: e.scripts?.slice(0, 15).map((s) => ({
                      durationMs: s.duration,
                      sourceFunctionName: s.sourceFunctionName,
                      sourcePath: s.sourceURL?.split("?")[0]?.split("#")[0],
                      forcedStyleLayoutMs: s.forcedStyleAndLayoutDuration,
                    })),
                  }
                : {}),
            });
      }).observe({ type, buffered: true });
    }
  });
  if (values.instrument) await page.addInitScript(installPipelineQueryProbe);
  async function run(phase) {
    rows = [];
    active = new Map();
    errors = { uncaught: 0, console: 0, requestsFailed: 0 };
    const started = t();
    const remaining = () => Math.max(100, maxNavigationMs - (t() - started));
    const observation = { phase, maxNavigationMs, milestones: {} };
    let scopeVerified = false;
    report.observations.push(observation);
    try {
      const response =
        phase === "cold"
          ? await page.goto(requested.href, { waitUntil: "domcontentloaded", timeout: remaining() })
          : await page.reload({ waitUntil: "domcontentloaded", timeout: remaining() });
      const active = new URL(page.url());
      if (
        active.origin !== requested.origin ||
        active.pathname !== requested.pathname ||
        active.username ||
        active.password
      )
        throw new Error("Synthetic fixture navigated away from its allowlisted origin/path.");
      observation.httpStatus = response?.status();
      observation.milestones.domContentLoadedMs = round(t() - started);
      if (observation.httpStatus !== 200)
        throw new Error("Unexpected synthetic fixture HTTP status");
      await page.waitForFunction(() => typeof globalThis.TimelineAgentAPI === "object", null, {
        timeout: remaining(),
      });
      observation.milestones.apiAvailableMs = round(t() - started);
      observation.fixture = await publicSample(page);
      scopeVerified = true;
      await page.locator("#timeline-surface").waitFor({ state: "visible", timeout: remaining() });
      observation.milestones.timelineDomVisibleMs = round(t() - started);
      await page.waitForFunction(() => !!document.querySelector("[data-world-renderer]"), null, {
        timeout: remaining(),
      });
      observation.milestones.deviceAttributePresentMs = round(t() - started);
      await page.waitForFunction(
        () =>
          document.querySelector(".temporal-graph-canvas canvas") &&
          /entities? visible/.test(
            document.querySelector('.temporal-graph-canvas [role="status"]')?.textContent ?? "",
          ),
        null,
        { timeout: remaining() },
      );
      await paintOpportunity(page);
      observation.milestones.readyPredicatePlusTwoRafMs = round(t() - started);
      observation.startupTiming = await page.evaluate(() => globalThis.__lumStartupTiming);
      observation.initialImages = await page.evaluate(() =>
        [...document.images]
          .filter((image) => image.currentSrc || image.src)
          .map((image) => {
            const rect = image.getBoundingClientRect();
            const url = new URL(image.currentSrc || image.src);
            return {
              path: url.protocol.startsWith("http") ? url.origin + url.pathname : url.protocol,
              className: String(image.className),
              loading: image.loading,
              visible:
                rect.right > 0 &&
                rect.bottom > 0 &&
                rect.left < innerWidth &&
                rect.top < innerHeight &&
                rect.width > 0 &&
                rect.height > 0,
              rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
            };
          }),
      );
      const gpu = await page.evaluate(() => globalThis.__lumStartupGpuProbe);
      if (gpu) observation.startupGpu = { ...gpu, summary: summarizePipelineQueries(gpu.events) };
      observation.startupNetwork = networkSnapshot();
      await publicSample(page);
      const hint = page.locator("#reading-hint-dismiss");
      if (await hint.isVisible()) await hint.click();
      observation.markers = await visibleMarkerPixels(page);
      observation.milestones.pixelProbeMs = round(t() - started);
      await page.screenshot({ path: join(outputDir, `${values.profile}-${phase}.png`) });
      observation.interactions = await probeInteractions(page, cdp, observation.markers);
      const finalGpu = await page.evaluate(() => globalThis.__lumStartupGpuProbe);
      if (finalGpu)
        observation.postInteractionGpu = {
          ...finalGpu,
          summary: summarizePipelineQueries(finalGpu.events),
        };
      // Query support only after measurement, without requesting/enabling the extension.
      observation.rawShaderExtensionSupported = await page.evaluate(() => {
        const gl = document.querySelector(".temporal-graph-canvas canvas")?.getContext("webgl2");
        return gl?.getSupportedExtensions()?.includes("KHR_parallel_shader_compile") ?? null;
      });
      observation.confirmed =
        observation.markers.count > 100 &&
        Math.max(observation.markers.spreadX, observation.markers.spreadY) > 0.2 &&
        observation.interactions.pick.confirmed &&
        observation.interactions.pan.confirmed &&
        observation.interactions.tap.confirmed;
    } catch (error) {
      observation.error = String(error.message).slice(0, 300);
      observation.failureMs = round(t() - started);
      observation.confirmed = false;
    } finally {
      if (scopeVerified) observation.network = networkSnapshot();
      observation.errors = { ...errors };
      await save();
      console.log(
        JSON.stringify({
          phase,
          milestones: observation.milestones,
          confirmed: observation.confirmed,
          error: observation.error,
          errors: observation.errors,
          encodedBytes: observation.startupNetwork?.encodedBytes,
          gpu: observation.startupGpu?.summary,
        }),
      );
    }
    return observation.confirmed;
  }
  const cold = await run("cold");
  if (!values["cold-only"] && cold) await run("warm");
  if (!report.observations.every((observation) => observation.confirmed)) process.exitCode = 1;
  await ctx.close();
} finally {
  await save();
  await browser.close();
}
