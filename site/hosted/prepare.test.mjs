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
  const prepare = (target) =>
    promisify(execFile)(process.execPath, [script, "--out", target], {
      env: {
        ...process.env,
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
  assert.equal(config.appOrigin, "https://app.synthetic.test");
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
