import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

import { createDeferredSpatialViewFactory } from "../site/deferred-spatial-view.ts";

test("deferred spatial view replays state after its renderer loads", async () => {
  let resolveFactory;
  const events = [];
  const factory = createDeferredSpatialViewFactory(
    () =>
      new Promise((resolve) => {
        resolveFactory = resolve;
      }),
  );

  const view = factory.create({});
  assert.ok(view);
  view.setModel({ id: "model" });
  view.setWindow({ start: 1, end: 2 });
  view.setFocus("alice", "regional");
  view.setPresentationMode?.(true);
  view.refreshLayout?.();

  await Promise.resolve();
  resolveFactory({
    create() {
      return {
        setModel(value) {
          events.push(["model", value]);
        },
        setWindow(value) {
          events.push(["window", value]);
        },
        setFocus(value, framing) {
          events.push(["focus", value, framing]);
        },
        setPresentationMode(value) {
          events.push(["presentation", value]);
        },
        refreshLayout() {
          events.push(["refresh"]);
        },
      };
    },
  });

  await new Promise((resolve) => setTimeout(resolve, 0));
  view.setFocus("bob", "detail");
  assert.deepEqual(events, [
    ["model", { id: "model" }],
    ["window", { start: 1, end: 2 }],
    ["focus", "alice", "regional"],
    ["presentation", true],
    ["refresh"],
    ["focus", "bob", "detail"],
  ]);
});

test("deferred world view retains the latest selection and preview across renderer startup", async () => {
  const calls = [];
  const edge = { kind: "relationship", id: "edge-1" };
  const factory = createDeferredSpatialViewFactory(async () => ({
    create() {
      return {
        setModel() {},
        setWindow() {},
        setFocus() {},
        setSelection: (value) => calls.push(["selection", value]),
        setEmphasis: (value) => calls.push(["preview", value]),
        setPicked: (value) => calls.push(["picked", value]),
      };
    },
  }));
  const view = factory.create({});
  view.setSelection(edge);
  view.setEmphasis(edge);
  view.setEmphasis(null);
  view.setPicked(["linked-event"]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  view.setEmphasis(edge);
  view.setEmphasis(null);
  view.setPicked([]);
  assert.deepEqual(calls, [
    ["selection", edge],
    ["preview", null],
    ["picked", ["linked-event"]],
    ["preview", edge],
    ["preview", null],
    ["picked", []],
  ]);
});

test("deferred spatial view reports renderer state replay failures", async () => {
  const errors = [];
  const factory = createDeferredSpatialViewFactory(
    async () => ({
      create() {
        return {
          setModel() {
            throw new Error("projection replay failed");
          },
          setWindow() {},
          setFocus() {},
        };
      },
    }),
    {
      onError(error) {
        errors.push(error);
      },
    },
  );

  const view = factory.create({});
  assert.ok(view);
  view.setModel({ id: "model" });

  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(errors.length, 1);
  assert.match(String(errors[0]), /projection replay failed/);
});

test("production entrypoints keep PDF and deck/luma behind dynamic imports", async () => {
  const [app, worldShim, worldBindings] = await Promise.all([
    readFile(new URL("../site/app.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/world-view-shim.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/world/deck-world-bindings.ts", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(app, /from\s+["']\.\.\/src\/evidence-extraction-entry\.js["']/);
  assert.match(app, /import\(["']\.\.\/src\/evidence-extraction-entry\.js["']\)/);

  assert.doesNotMatch(worldShim, /from\s+["']\.\/world\/deck-world-bindings\.ts["']/);
  assert.match(worldShim, /import\(["']\.\/world\/deck-world-bindings\.ts["']\)/);
  assert.doesNotMatch(
    worldBindings,
    /import\s+\{\s*webgpuAdapter\s*\}\s+from\s+["']@luma\.gl\/webgpu["']/,
  );
  assert.match(worldBindings, /import\(["']@luma\.gl\/webgpu["']\)/);
  assert.match(app, /import\(["']\.\/temporal-graph-view\.ts["']\)/);
});

test("Vite keeps the 500 kB warning meaningful instead of raising its threshold", async () => {
  const config = await readFile(new URL("../vite.config.ts", import.meta.url), "utf8");
  assert.doesNotMatch(config, /chunkSizeWarningLimit/);
  assert.match(config, /codeSplitting/);
  assert.match(config, /maxSize:\s*400_000/);
});

test("Vite keeps deck.gl layers splittable without disabling the WebGPU build", async () => {
  const config = await readFile(new URL("../vite.config.ts", import.meta.url), "utf8");
  assert.match(config, /@deck\.gl\/layers\/src\/index\.ts/);
  assert.doesNotMatch(config, /visgl:webgl-only/);
});

test("workspace redirect keeps canonical URL build-safe", async () => {
  const workspace = await readFile(new URL("../site/workspace.html", import.meta.url), "utf8");
  assert.match(
    workspace,
    /<link rel="canonical" href="https:\/\/xtreemze\.github\.io\/timeline\/lum\/">/,
  );
  assert.doesNotMatch(workspace, /<link rel="canonical" href="\.\/lum\/">/);
});

test("deck.gl is the sole shipped graph renderer", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.devDependencies["@memgraph/orb"], undefined);
  const config = await readFile(new URL("../vite.config.ts", import.meta.url), "utf8");
  assert.doesNotMatch(config, /legacy-graph|memgraph/);
  const app = await readFile(new URL("../site/app.ts", import.meta.url), "utf8");
  assert.doesNotMatch(app, /globalThis\.TemporalGraphView/);
  const controller = await readFile(
    new URL("../site/temporal-graph-view.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(controller, /orb-graph|OrbFactory/);
  const shim = await readFile(new URL("../site/world-view-shim.ts", import.meta.url), "utf8");
  assert.doesNotMatch(shim, /legacySpatialFactory|fallback:/);
});

test("deferred spatial view applies only the latest camera after startup focus and layout", async () => {
  const calls = [];
  const view = createDeferredSpatialViewFactory(async () => ({
    create: () => ({
      setFocus: (id) => calls.push(id),
      refreshLayout: () => calls.push("layout"),
      restoreCamera: (camera) => calls.push(camera),
    }),
  })).create({});
  const camera = { longitude: 8, latitude: -9, zoom: 4 };
  view.setFocus("item");
  view.refreshLayout();
  view.restoreCamera?.({ ...camera, zoom: 3 });
  view.restoreCamera?.(camera);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls, ["item", "layout", camera]);
  view.restoreCamera?.({ ...camera, zoom: 5 });
  assert.equal(calls.at(-1).zoom, 5);
});
