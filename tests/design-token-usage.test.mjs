import assert from "node:assert/strict";
import { glob, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { test } from "vite-plus/test";

const root = fileURLToPath(new URL("../", import.meta.url));

// Files that define a palette rather than consume one. Everything else speaks in tokens.
const PALETTE_SOURCES = new Set([
  "site/design/tokens.css",
  "site/print.css", // ink-on-paper overrides of the token roles
  "site/presentation.css", // standalone marketing page with its own palette
  "site/hosted/workspace.css", // standalone hosted sign-in page with its own palette
  "site/components/reusable/embed-theme.ts", // defaults for third-party hosts without our tokens
]);

// A colour computed from a data-driven hue (`hsl(var(--tag-hue) …)`) is not a palette choice.
const RAW_COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\((?!var\(--[\w-]*hue)/i;

async function read(pattern) {
  const sources = [];
  for await (const entry of glob(pattern, { cwd: root })) {
    const path = entry.replaceAll("\\", "/");
    sources.push({ path, text: await readFile(`${root}${path}`, "utf8") });
  }
  return sources;
}

/** Contents of each css`` template, so TypeScript private fields and ids are not mistaken for colours. */
function litStyles(text) {
  return [...text.matchAll(/\bcss`([^`]*)`/g)].map((match) => match[1]).join("\n");
}

const stylesheets = await read("site/**/*.css");
const scripts = await read("site/**/*.ts");
const components = scripts
  .filter(({ path }) => path.startsWith("site/components/"))
  .map(({ path, text }) => ({ path, text: litStyles(text) }));
const styles = [...stylesheets, ...components];

test("the audit reads both stylesheets and Lit component styles", () => {
  assert.ok(stylesheets.some(({ path }) => path === "site/styles.css"));
  const composer = components.find(({ path }) => path.endsWith("/occurrence-composer.ts"));
  assert.match(composer?.text ?? "", /var\(--ink/);
});

test("styles use design tokens instead of raw colours", () => {
  const findings = styles
    .filter(({ path }) => !PALETTE_SOURCES.has(path))
    .flatMap(({ path, text }) =>
      text
        .split("\n")
        .filter((line) => RAW_COLOUR.test(line))
        .map((line) => `${path}: ${line.trim()}`),
    );
  assert.deepEqual(findings, []);
});

test("every custom property read without a fallback is defined", () => {
  const sources = [...stylesheets, ...scripts].map(({ text }) => text).join("\n");
  const defined = new Set(
    [...sources.matchAll(/(?<!var\(\s*)(--[\w-]+)["'`]?\s*[:,\]]/g)].map((match) => match[1]),
  );
  const missing = styles.flatMap(({ path, text }) =>
    [...text.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)]
      .filter((match) => !defined.has(match[1]))
      .map((match) => `${path}: ${match[1]}`),
  );
  assert.deepEqual([...new Set(missing)], []);
});
