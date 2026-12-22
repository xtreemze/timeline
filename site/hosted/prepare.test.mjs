import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), "lum-hosted-prepare-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = fileURLToPath(new URL("./prepare.mjs", import.meta.url));
  const prepare = (target, dist = "") =>
    promisify(execFile)(process.execPath, [script, "--out", target], {
      env: {
        ...process.env,
        LUM_INTERACTIVE_DIST: dist,
        LUM_OIDC_ISSUER: "https://identity.synthetic.test/realms/lum",
        LUM_APP_ORIGIN: "https://app.synthetic.test",
      },
    });
  return { root, prepare };
}

test("initial build accepts the empty runtime web directory precreated by provisioning", async (t) => {
  const { root, prepare } = await setup(t);
  const target = join(root, "web");
  await mkdir(target, { mode: 0o700 });
  await prepare(target);
  const config = JSON.parse(await readFile(join(target, "config.json"), "utf8"));
  assert.equal(config.interactive, undefined);
  assert.equal(config.appOrigin, "https://app.synthetic.test");
  const manifest = JSON.parse(await readFile(join(target, "manifest.webmanifest"), "utf8"));
  assert.equal(manifest.start_url, "/hosted/");
  assert.equal(manifest.scope, "/hosted/");
  assert.equal(manifest.display, "standalone");
  assert.doesNotMatch(JSON.stringify(manifest), /token|case|\.json\?/i);
  for (const icon of manifest.icons)
    assert.ok((await readFile(join(target, icon.src))).byteLength > 0);
  assert.ok(!(await readdir(target)).includes("sw.js"));
  assert.ok((await readdir(target)).includes("index.html"));
  assert.ok((await readdir(join(target, "vendor"))).some((name) => name.endsWith(".js")));
  assert.deepEqual(await readdir(root), ["web"]);
});

test("nonempty directory and symlink are never overwritten", async (t) => {
  const { root, prepare } = await setup(t);
  const target = join(root, "web");
  const other = join(root, "other");
  await mkdir(target);
  await mkdir(other);
  await writeFile(join(target, "sentinel"), "leave untouched");
  await assert.rejects(prepare(target), /Output directory already exists/);
  assert.equal(await readFile(join(target, "sentinel"), "utf8"), "leave untouched");
  const link = join(root, "linked");
  await symlink(other, link);
  await assert.rejects(prepare(link), /Output directory already exists/);
  assert.deepEqual(await readdir(other), []);
});

async function renderer(root) {
  const dist = join(root, "dist");
  for (const dir of ["lum", "assets", ".vite"]) await mkdir(join(dist, dir), { recursive: true });
  await writeFile(
    join(dist, "lum/index.html"),
    '<link rel="manifest" href="../manifest.webmanifest"><script type="module" src="../assets/app.js"></script>',
  );
  await writeFile(join(dist, "sw.js"), "");
  await writeFile(join(dist, "assets/example.lum.json"), "{}");
  await writeFile(join(dist, "assets/other.js"), "unused");
  for (const asset of ["app.js", "shared.js", "lazy.js", "app.css", "icon.svg"])
    await writeFile(join(dist, "assets", asset), asset);
  const manifest = {
    "lum/index.html": {
      isEntry: true,
      file: "assets/app.js",
      imports: ["shared"],
      dynamicImports: ["lazy"],
    },
    shared: { file: "assets/shared.js", css: ["assets/app.css"] },
    lazy: { file: "assets/lazy.js", assets: ["assets/icon.svg"] },
    other: { file: "assets/other.js" },
  };
  await writeFile(join(dist, ".vite/manifest.json"), JSON.stringify(manifest));
  return dist;
}

test("interactive deployment includes only the renderer dependency graph", async (t) => {
  const { root, prepare } = await setup(t);
  const dist = await renderer(root);
  const target = join(root, "web");
  await prepare(target, dist);
  const config = JSON.parse(await readFile(join(target, "config.json"), "utf8"));
  assert.equal(config.interactive, true);
  const out = join(target, "interactive");
  assert.deepEqual((await readdir(out)).sort(), ["assets", "lum"]);
  assert.deepEqual((await readdir(join(out, "assets"))).sort(), [
    "app.css",
    "app.js",
    "icon.svg",
    "lazy.js",
    "shared.js",
  ]);
  const html = await readFile(join(out, "lum/index.html"), "utf8");
  assert.doesNotMatch(html, /webmanifest/);
  assert.match(html, /assets\/app.js/);
});

test("interactive deployment rejects linked assets and forbidden paths before publishing", async (t) => {
  const { root, prepare } = await setup(t);
  const dist = await renderer(root);
  const out = join(root, "web");
  await rm(join(dist, "assets/app.js"));
  await symlink(join(dist, "assets/other.js"), join(dist, "assets/app.js"));
  await assert.rejects(prepare(out, dist), /renderer/i);
  for (const file of ["assets/example.lum.json", "assets/../sw.js", "../app.js"]) {
    await writeFile(
      join(dist, ".vite/manifest.json"),
      JSON.stringify({ "lum/index.html": { isEntry: true, file } }),
    );
    await assert.rejects(prepare(out, dist), /renderer/i);
  }
  assert.deepEqual(await readdir(root), ["dist"]);
});

test("only interactive renderer routes permit same-origin framing", async () => {
  const caddy = await readFile(new URL("../../infra/local/Caddyfile", import.meta.url), "utf8");
  assert.match(caddy, /@renderer path \/hosted\/interactive\/\*/);
  assert.match(caddy, /@outsideRenderer not path \/hosted\/interactive\/\*/);
  assert.match(caddy, /header @outsideRenderer Content-Security-Policy "frame-ancestors 'none'"/);
  assert.match(
    caddy,
    /header @renderer Content-Security-Policy "frame-ancestors 'self'; default-src 'none'; connect-src 'self';/,
  );
});
