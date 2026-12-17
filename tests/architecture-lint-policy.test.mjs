import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vite-plus/test";

const lintScript = fileURLToPath(new URL("../scripts/lint-architecture.mjs", import.meta.url));

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), "timeline-architecture-lint-"));
  await Promise.all(
    ["config", "site", "src", "tests", "benchmarks"].map((directory) =>
      mkdir(path.join(root, directory), { recursive: true }),
    ),
  );
  await writeFile(
    path.join(root, "config", "architecture-lint-baseline.json"),
    JSON.stringify({
      typescript: {},
      css: {},
      architecture: { ambientTimelineGlobals: {}, directCanonicalMutations: {} },
    }),
  );
  await writeFile(
    path.join(root, "site", "index.html"),
    '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">',
  );
  await writeFile(path.join(root, "site", "styles.css"), "body { margin: 0; }\n");
  await writeFile(path.join(root, "site", "good.ts"), "export const good = true;\n");
  return root;
}

function run(root) {
  return spawnSync(process.execPath, [lintScript], {
    cwd: root,
    encoding: "utf8",
  });
}

test("strict architecture lint accepts mobile-first pointer-neutral fixtures", async () => {
  const root = await fixture();
  const result = run(root);
  assert.equal(result.status, 0, result.stderr);
});

test("typing debt counts explicit unsafe types rather than incidental words", async () => {
  const root = await fixture();
  const file = path.join(root, "site", "typing.ts");
  await writeFile(file, '// Any record can contain any label.\nexport const label = "as any";');
  const clean = run(root);
  assert.equal(clean.status, 0, clean.stderr);

  await writeFile(file, "export const unsafe: any = 1 as any;");
  const unsafe = run(root);
  assert.notEqual(unsafe.status, 0);
  assert.match(unsafe.stderr, /typescript-any: 2 occurrence/);
  assert.match(unsafe.stderr, /typescript-asAny: 1 occurrence/);
});

test("strict architecture lint rejects responsive repair antipatterns", async () => {
  const root = await fixture();
  await writeFile(
    path.join(root, "site", "styles.css"),
    `@container utility (max-width: 320px) {
  .app-shell {
    left: 0;
    width: 70vw;
    overflow: hidden;
  }
}
`,
  );

  const result = run(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /mobile-first-container-query/);
  assert.match(result.stderr, /prefer-logical-properties/);
  assert.match(result.stderr, /no-viewport-width-sizing/);
  assert.match(result.stderr, /no-primary-surface-overflow-masking/);
});

test("strict architecture lint rejects split mouse-touch input paths and incomplete capture", async () => {
  const root = await fixture();
  await writeFile(
    path.join(root, "site", "input.ts"),
    `const target = document.createElement("div");
target.addEventListener("mousedown", () => {});
target.setPointerCapture?.(1);
`,
  );

  const result = run(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /pointer-events-only/);
  assert.match(result.stderr, /pointer-capture-needs-cancel/);
  assert.match(result.stderr, /pointer-capture-needs-lost-capture/);
});

test("strict architecture lint accepts Lit pointer capture cleanup bindings", async () => {
  const root = await fixture();
  await mkdir(path.join(root, "site", "components"));
  await writeFile(
    path.join(root, "site", "components", "input.ts"),
    [
      'import { html } from "lit";',
      "function capture(event) { event.currentTarget.setPointerCapture(event.pointerId); }",
      "function cleanup(event) { event.currentTarget.releasePointerCapture(event.pointerId); }",
      `export const content = html\`<div @pointerdown=\${capture} @pointercancel=\${cleanup} @lostpointercapture=\${cleanup}></div>\`;`,
    ].join("\n"),
  );
  const result = run(root);
  assert.equal(result.status, 0, result.stderr);
});

test("strict architecture lint rejects viewport zoom restrictions and inline event handlers", async () => {
  const root = await fixture();
  await writeFile(
    path.join(root, "site", "index.html"),
    '<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no"><button onclick="void 0">Bad</button>',
  );

  const result = run(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /viewport-meta-no-zoom-restrictions/);
  assert.match(result.stderr, /no-inline-event-handlers/);
});

test("strict architecture lint rejects ambient Timeline globals in core layers", async () => {
  const root = await fixture();
  await mkdir(path.join(root, "src", "projection"), { recursive: true });
  await writeFile(
    path.join(root, "src", "projection", "bad.ts"),
    "export const graph = globalThis.TimelineGraph;\n",
  );

  const result = run(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /no-ambient-timeline-global-in-core/);
});

test("strict architecture lint rejects direct canonical collection mutation from UI", async () => {
  const root = await fixture();
  await writeFile(
    path.join(root, "site", "mutation.ts"),
    "export function bad(state) { state.relationships.push({}); }\n",
  );

  const result = run(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /direct-canonical-mutation/);
});

test("strict architecture lint enforces inward application dependency direction", async () => {
  const root = await fixture();
  await mkdir(path.join(root, "src", "application"), { recursive: true });
  await mkdir(path.join(root, "src", "projection"), { recursive: true });
  await writeFile(path.join(root, "src", "projection", "view.ts"), "export const view = true;\n");
  await writeFile(
    path.join(root, "src", "application", "bad.ts"),
    'import { view } from "../projection/view.ts"; export const bad = view;\n',
  );

  const result = run(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /application-dependency-direction/);
});

test("strict architecture lint keeps layout and interaction cores renderer-neutral", async () => {
  const root = await fixture();
  await mkdir(path.join(root, "src", "layout"), { recursive: true });
  await mkdir(path.join(root, "src", "interaction"), { recursive: true });
  await writeFile(
    path.join(root, "src", "layout", "bad.ts"),
    "export const width = document.documentElement.clientWidth;\n",
  );
  await writeFile(
    path.join(root, "src", "interaction", "bad.ts"),
    "export const frame = requestAnimationFrame(() => {});\n",
  );

  const result = run(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /renderer-neutral-core/);
});

test("strict architecture lint prevents projections from importing layout or interaction", async () => {
  const root = await fixture();
  await mkdir(path.join(root, "src", "projection"), { recursive: true });
  await mkdir(path.join(root, "src", "layout"), { recursive: true });
  await writeFile(path.join(root, "src", "layout", "layout.ts"), "export const layout = true;\n");
  await writeFile(
    path.join(root, "src", "projection", "bad.ts"),
    'import { layout } from "../layout/layout.ts"; export const bad = layout;\n',
  );

  const result = run(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /projection-dependency-direction/);
});

test("renderer adapter exception is restricted to the established GraphSurface seam", async () => {
  const root = await fixture();
  await mkdir(path.join(root, "src", "layout"), { recursive: true });
  await writeFile(
    path.join(root, "src", "layout", "graph-surface.ts"),
    "export interface SurfaceFactory { create(container: HTMLElement): unknown; }\n",
  );
  await writeFile(
    path.join(root, "src", "layout", "other-surface.ts"),
    "export const root = document.documentElement;\n",
  );

  const result = run(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /src\/layout\/other-surface\.ts: renderer-neutral-core/);
  assert.doesNotMatch(result.stderr, /src\/layout\/graph-surface\.ts: renderer-neutral-core/);
});

test("renderer-neutral core permits local temporal windows and document payloads", async () => {
  const root = await fixture();
  await mkdir(path.join(root, "src", "layout"), { recursive: true });
  const file = path.join(root, "src", "layout", "extent.ts");
  await writeFile(
    file,
    [
      "// The window denotes an interval, not a browser window.",
      'type Kind = "precision-window";',
      "export function plan(window: { start: number }, document: unknown) {",
      "  const result = { document, start: window.start };",
      "  return result.document;",
      "}",
    ].join("\n"),
  );
  const clean = run(root);
  assert.equal(clean.status, 0, clean.stderr);

  // The local binding above must not hide unbound globals in a sibling scope.
  await writeFile(
    file,
    [
      "function extent(window: { start: number }) { return window.start; }",
      "export const viewport = window.innerWidth;",
    ].join("\n"),
  );
  const unsafe = run(root);
  assert.notEqual(unsafe.status, 0);
  assert.match(unsafe.stderr, /renderer-neutral-core/);
});

test("renderer-neutral core rejects explicit global object access and browser types", async () => {
  const root = await fixture();
  await mkdir(path.join(root, "src", "layout"), { recursive: true });
  const file = path.join(root, "src", "layout", "unsafe.ts");
  for (const source of [
    "export const viewport = globalThis.window.innerWidth;",
    'export const doc = globalThis["document"];',
    "export const width = (node: HTMLElement) => node.clientWidth;",
    "export const { document } = globalThis;",
    "type window = { start: number }; export const width = window.innerWidth;",
    "declare const document: { title: string }; export const title = document.title;",
  ]) {
    await writeFile(file, source);
    const result = run(root);
    assert.notEqual(result.status, 0, source);
    assert.match(result.stderr, /renderer-neutral-core/, source);
  }
});
