import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

const root = new URL("../", import.meta.url);

test("web app manifest exposes an installable standalone Lūm app", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("site/public/manifest.webmanifest", root), "utf8"),
  );

  assert.equal(manifest.id, "./lum/");
  assert.equal(manifest.start_url, "./lum/");
  assert.equal(manifest.scope, "./lum/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.name, "Lūm");
  assert.equal(manifest.short_name, "Lūm");
  assert.equal(manifest.theme_color, "#111111");
  assert.equal(manifest.background_color, "#111111");
  assert.equal(manifest.file_handlers?.[0]?.action, "./lum/");
  assert.ok(
    (manifest.shortcuts ?? []).every((shortcut) => String(shortcut.url).startsWith("./lum/")),
  );

  const icons = manifest.icons ?? [];
  assert.ok(
    icons.some(
      (icon) => icon.sizes === "192x192" && icon.type === "image/png" && icon.purpose === "any",
    ),
  );
  assert.ok(
    icons.some(
      (icon) => icon.sizes === "512x512" && icon.type === "image/png" && icon.purpose === "any",
    ),
  );
  assert.ok(
    icons.some(
      (icon) =>
        icon.sizes === "512x512" && icon.type === "image/png" && icon.purpose === "maskable",
    ),
  );
  assert.ok(icons.some((icon) => icon.sizes === "any" && icon.type === "image/svg+xml"));
});

test("application shell links the manifest and registers the scoped service worker", async () => {
  const [html, bootstrap] = await Promise.all([
    readFile(new URL("site/lum/index.html", root), "utf8"),
    readFile(new URL("site/pwa.ts", root), "utf8"),
  ]);

  assert.doesNotMatch(html, /<base\b/i);
  assert.match(html, /rel="manifest" href="\.\.\/manifest\.webmanifest"/);
  assert.match(html, /src="\/pwa\.ts"/);
  assert.match(bootstrap, /serviceWorker/);
  assert.match(bootstrap, /register\(SERVICE_WORKER_URL/);
  assert.match(bootstrap, /SERVICE_WORKER_URL = "\.\/sw\.js"/);
  assert.match(bootstrap, /SERVICE_WORKER_SCOPE = "\.\//);
  assert.match(bootstrap, /updateViaCache:\s*"none"/);
});

test("production build generates an offline shell service worker", async () => {
  const [pkg, generator] = await Promise.all([
    readFile(new URL("package.json", root), "utf8"),
    readFile(new URL("scripts/generate-service-worker.mjs", root), "utf8"),
  ]);

  assert.match(pkg, /node scripts\/generate-service-worker\.mjs/);
  assert.match(generator, /\.vite\/manifest\.json/);
  assert.match(generator, /contentRevisions/);
  assert.match(generator, /createHash\("sha256"\)\.update\(bytes\)/);
  assert.match(generator, /cache\.addAll\(PRECACHE_URLS\)/);
  assert.match(generator, /request\.mode === "navigate"/);
  assert.match(generator, /lum\/index\.html/);
  assert.match(generator, /lum\/sw\.js/);
  assert.match(generator, /retireLegacyRootWorker/);
  assert.match(generator, /registration\.unregister/);
  assert.match(generator, /navigationPreload/);
  assert.match(generator, /url\.origin !== self\.location\.origin/);
});

test("the public worker leaves unlisted and authenticated reads to the network", async () => {
  const { buildServiceWorkerSource } = await import("../scripts/generate-service-worker.mjs");
  const { runInNewContext } = await import("node:vm");
  const listeners = new Map();
  const scope = "https://example.test/timeline/lum/";
  const writes = [];
  const shell = { ok: true, type: "basic" };
  let online = false;
  runInNewContext(
    buildServiceWorkerSource({
      cacheName: "lum-shell-new",
      precache: ["./", "../assets/app.js"],
    }),
    {
      self: {
        registration: { scope },
        location: { origin: new URL(scope).origin },
        addEventListener: (type, handler) => listeners.set(type, handler),
      },
      caches: {
        open: async () => ({
          match: async (request) => {
            const url = typeof request === "string" ? request : request.url;
            return url === scope || url === "https://example.test/timeline/assets/app.js"
              ? shell
              : undefined;
          },
          put: async (...items) => writes.push(items),
        }),
      },
      fetch: async () => {
        if (!online) throw new Error("offline");
        return { ok: true, type: "basic", clone: () => shell };
      },
      URL,
      Response,
    },
  );

  function route(path, mode = "cors", headers = {}) {
    let response;
    const url = new URL(path, scope).href;
    listeners.get("fetch")({
      request: { url, mode, headers: new Headers(headers), method: "GET" },
      respondWith: (p) => {
        response = p;
      },
    });
    response?.catch(() => undefined);
    return response;
  }

  assert.equal(route("../api/account"), undefined);
  assert.equal(route("./evidence/report.pdf"), undefined);
  assert.equal(route("../hosted/", "navigate"), undefined);
  assert.equal(route("./", "navigate", { authorization: "Bearer fixture" }), undefined);
  assert.equal(route("../assets/app.js", "cors", { range: "bytes=0-8" }), undefined);
  assert.equal(await route("../assets/app.js"), shell);
  assert.equal(await route("./?shared=1", "navigate"), shell);
  online = true;
  await route("./?view=local", "navigate");
  assert.deepEqual(writes, []);
});
