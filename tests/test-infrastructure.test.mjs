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

function assertFatalGate(workflow, lane, commands) {
  const start = workflow.indexOf(`\n  ${lane}:\n`);
  assert.ok(start >= 0, `missing CI gate: ${lane}`);
  const block = workflow.slice(start + lane.length + 5).split(/\n {2}[a-z][a-z0-9-]*:/)[0];
  assert.doesNotMatch(block, /continue-on-error:\s*true/, `${lane} must fail on errors`);
  for (const command of commands) assert.ok(block.includes(command), `${lane} missing ${command}`);
  return block;
}

function assertAuthoritativeGates(workflow) {
  assert.match(
    workflow,
    /\n  pull_request:\s*\n  push:/,
    "required PR checks must not be skipped by path filters",
  );
  for (const [lane, commands] of Object.entries({
    syntax: ["pnpm check:quality"],
    "test-accompaniment": ["pnpm check:tdd"],
    types: ["pnpm types:migrated"],
    "architecture-types": ["pnpm types:architecture"],
    unit: ["run: pnpm test\n"],
    "architecture-unit": ["pnpm test:architecture"],
    build: ["pnpm build", "test -s dist/index.html"],
    "runtime-contracts": ["pnpm test:runtime-contracts"],
    "reference-world-force": ["pnpm test:reference-world-force-simulation"],
    "world-force-performance": ["pnpm benchmark:world-force"],
    "world-dag-performance": ["pnpm benchmark:world-dag -- --check"],
    "dense-world-force-performance": ["pnpm benchmark:world-force:dense"],
    "production-d3-performance": ["pnpm benchmark:world-force:d3 -- --check"],
    "world-surface-certification-browser": [
      "world-app-visibility.spec.ts",
      "world-renderer-health.spec.ts",
      "world-interaction-coverage.spec.ts",
      "world-performance-certification.spec.ts",
    ],
    "pages-runtime-browser": ["playwright.pages.config.ts"],
    "contextual-authoring-browser": ["pnpm test:contextual-authoring-browser"],
    "project-import-review-browser": ["pnpm test:project-import-review-browser"],
    "graph-touch-browser": ["pnpm test:graph-touch-browser"],
    "timeline-continuity-browser": ["pnpm test:timeline-continuity-browser"],
    "structural-composition-browser": ["pnpm test:structural-composition-browser"],
    "application-shell-browser": ["tests/playwright/mobile-screen.spec.ts"],
    "interaction-browser": ["tests/playwright/interaction.spec.ts"],
    "retained-performance-browser": ["pnpm test:retained-performance-browser"],
    "project-persistence-browser": ["pnpm test:project-persistence-browser"],
    "reusable-components-browser": ["pnpm test:reusable-components-browser"],
  })) {
    assertFatalGate(workflow, lane, commands);
  }
}

test("authoritative CI lanes run independently and fail on errors", async () => {
  const workflow = await readFile(path.join(root, ".github/workflows/timeline-view.yml"), "utf8");
  assertAuthoritativeGates(workflow);
  const productionWorld = assertFatalGate(workflow, "world-surface-certification-browser", []);
  assert.doesNotMatch(
    productionWorld,
    /world-webgpu\.spec\.ts/,
    "experimental WebGPU must not block production world interaction certification",
  );
  assert.doesNotMatch(
    workflow,
    /\n  world-webgpu-certification-browser:/,
    "experimental certification must be outside mandatory PR CI",
  );
});

test("experimental WebGPU remains a separately runnable, fatal certification", async () => {
  const experimental = await readFile(
    path.join(root, ".github/workflows/experimental-webgpu.yml"),
    "utf8",
  );
  assert.match(experimental, /\n  workflow_dispatch:/);
  assert.match(experimental, /\n  schedule:/);
  assert.doesNotMatch(experimental, /\n  pull_request:/);
  const nativeWorld = assertFatalGate(experimental, "world-webgpu-certification-browser", [
    "world-webgpu.spec.ts",
    "world-webgpu-certification-evidence",
    "if: always()",
  ]);
  assert.doesNotMatch(nativeWorld, /--grep-invert|--pass-with-no-tests/);
});
