import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { test } from "vite-plus/test";

const root = new URL("../", import.meta.url);

async function manifest() {
  return JSON.parse(await readFile(new URL("site/public/manifest.webmanifest", root), "utf8"));
}

test("desktop file handler claims every Lūm project extension", async () => {
  const [handler] = (await manifest()).file_handlers;
  const extensions = Object.values(handler.accept).flat();
  for (const extension of [".lum.json", ".lum", ".luum"]) {
    assert.ok(extensions.includes(extension), `file handler misses ${extension}`);
  }
  assert.ok(
    handler.accept["application/vnd.lum.project+json"],
    "file handler should register the Lūm media type",
  );
  assert.ok(!extensions.includes(".json"), "plain .json must stay with other apps");
});

test("Android share target receives project files by POST", async () => {
  const { share_target: target } = await manifest();
  assert.equal(target.action, "./lum/share-target");
  assert.equal(target.method, "POST");
  assert.equal(target.enctype, "multipart/form-data");
  const [files] = target.params.files;
  assert.equal(files.name, "project");
  assert.ok(files.accept.includes(".lum.json"));
  assert.ok(files.accept.includes("application/vnd.lum.project+json"));
});

test("the service worker stores shared project files and redirects into the app", async () => {
  const { buildServiceWorkerSource } = await import("../scripts/generate-service-worker.mjs");
  const source = buildServiceWorkerSource({ cacheName: "t", precache: [] });
  const stored = new Map();
  const listeners = {};
  const fakeCache = {
    put: async (key, response) => stored.set(String(key), response),
    keys: async () => [],
    match: async () => undefined,
    delete: async () => true,
  };
  const context = {
    self: {
      addEventListener: (type, fn) => {
        listeners[type] = fn;
      },
      location: { origin: "https://x.test" },
      registration: { scope: "https://x.test/lum/" },
      clients: { claim() {}, matchAll: async () => [] },
    },
    caches: { open: async () => fakeCache, keys: async () => [], delete: async () => true },
    URL,
    Response,
    Request,
    fetch: async () => new Response("net"),
  };
  vm.runInNewContext(source, context);

  const body = new FormData();
  body.append(
    "project",
    new File(['{"items":[]}'], "family.lum.json", { type: "application/json" }),
  );
  const request = new Request("https://x.test/lum/share-target", { method: "POST", body });
  let answer;
  listeners.fetch({ request, respondWith: (promise) => (answer = promise) });
  const response = await answer;

  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "https://x.test/lum/?shared=1");
  assert.equal(stored.size, 1);
  const [[key, saved]] = [...stored];
  assert.match(key, /\/lum\/shared-inbox\/0$/);
  assert.equal(saved.headers.get("x-lum-filename"), encodeURIComponent("family.lum.json"));
  assert.equal(await saved.text(), '{"items":[]}');
});

test("the app drains the shared inbox exactly once", async () => {
  const { drainSharedProjectFiles } = await import("../site/shared-file-inbox.ts");
  const entries = new Map([
    [
      "https://x.test/lum/shared-inbox/0",
      new Response("{}", { headers: { "x-lum-filename": encodeURIComponent("ä.lum.json") } }),
    ],
  ]);
  const cache = {
    keys: async () => [...entries.keys()].map((url) => new Request(url)),
    match: async (request) => entries.get(request.url ?? request),
    delete: async (request) => entries.delete(request.url ?? request),
  };
  const files = await drainSharedProjectFiles({ open: async () => cache });
  assert.deepEqual(
    files.map((file) => file.name),
    ["ä.lum.json"],
  );
  assert.equal(entries.size, 0);
  assert.deepEqual(await drainSharedProjectFiles({ open: async () => cache }), []);
});

test("the app wires launch, share and shared-inbox entry points", async () => {
  const app = await readFile(new URL("site/app.ts", root), "utf8");
  assert.match(app, /drainSharedProjectFiles/);
  assert.match(app, /searchParams\.get\("shared"\)/);
});

test("an explicit online project revalidation bypasses the app shell cache", async () => {
  const { buildServiceWorkerSource } = await import("../scripts/generate-service-worker.mjs");
  const listeners = new Map();
  vm.runInNewContext(buildServiceWorkerSource({ cacheName: "t", precache: [] }), {
    self: {
      addEventListener: (type, listener) => listeners.set(type, listener),
      location: { origin: "https://x.test" },
      registration: { scope: "https://x.test/lum/" },
    },
    URL,
    caches: { open: async () => ({ match: async () => new Response("stale cached project") }) },
  });
  let response;
  listeners.get("fetch")({
    request: new Request("https://x.test/build/project.lum.json", { cache: "no-cache" }),
    respondWith: (value) => {
      response = value;
    },
  });
  // Without respondWith, the browser checks the network using the Request cache mode.
  assert.equal(response && (await (await response).text()), undefined);
});
