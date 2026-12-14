import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "vite-plus/test";

const root = path.resolve(new URL("..", import.meta.url).pathname);

async function independentlyDiscover(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await independentlyDiscover(absolute)));
    else if (entry.isFile() && entry.name.endsWith(".test.mjs")) files.push(absolute);
  }
  return files;
}

test("tests import from vite-plus/test, never node:test", async () => {
  const files = await independentlyDiscover(path.join(root, "tests"));
  const offenders = [];
  for (const file of files) {
    if (file.endsWith("tdd-policy.test.mjs")) continue; // fixtures embed sample source text
    const source = await readFile(file, "utf8");
    if (/^import\s[^;]*from\s+["']node:test["']/m.test(source)) {
      offenders.push(path.relative(root, file));
    }
  }
  assert.deepEqual(offenders, []);
});
