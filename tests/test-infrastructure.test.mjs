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

test("the authoritative test command is Vitest via Vite+ and covers every .test.mjs file", async () => {
  const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  assert.equal(packageJson.scripts?.test, "vp test run --config vitest.config.ts");

  const config = await readFile(path.join(root, "vitest.config.ts"), "utf8");
  assert.match(config, /include:\s*\["tests\/\*\*\/\*\.test\.mjs"\]/);
  const excluded = [...config.matchAll(/"(tests\/[^"*]+)\/\*\*"/g)].map((match) => match[1]);

  const files = (await independentlyDiscover(path.join(root, "tests")))
    .map((file) => path.relative(root, file).split(path.sep).join("/"))
    .sort((a, b) => a.localeCompare(b));
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.ok(
      !excluded.some((directory) => file.startsWith(`${directory}/`)),
      `${file} is excluded from the Vitest run`,
    );
  }
  for (const formerlyOmitted of [
    "tests/evidence-extraction.test.mjs",
    "tests/footer-controls.test.mjs",
    "tests/graph-inference.test.mjs",
    "tests/timeline-ambient-context.test.mjs",
  ]) {
    assert.ok(files.includes(formerlyOmitted), `discovery must include ${formerlyOmitted}`);
  }
});

test("authoritative Node test discovery remains independent of CI lane policy", async () => {
  const workflow = await readFile(path.join(root, ".github/workflows/timeline-view.yml"), "utf8");
  assert.match(workflow, /run: pnpm test/);
  assert.match(workflow, /continue-on-error: true/);
  assert.match(workflow, /run: pnpm check:tdd/);
});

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
