import assert from "node:assert/strict";
import { glob, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { test } from "vite-plus/test";

const root = fileURLToPath(new URL("../", import.meta.url));

// Standalone surfaces that ship without Lūm's tokens or have their own scale (print, marketing,
// sign-in, third-party embeds). Everything else uses the type and chip scales.
const OWN_SCALE = new Set([
  "site/design/tokens.css",
  "site/print.css",
  "site/presentation.css",
  "site/project-site.css",
  "site/hosted/workspace.css",
  "site/components/reusable/embed-theme.ts",
  "site/components/reusable/embed-timeline.ts",
  "site/components/reusable/embed-graph.ts",
  "site/components/reusable/media-viewer.ts",
]);

async function read(pattern) {
  const sources = [];
  for await (const entry of glob(pattern, { cwd: root })) {
    const path = entry.replaceAll("\\", "/");
    if (OWN_SCALE.has(path)) continue;
    sources.push({ path, text: await readFile(`${root}${path}`, "utf8") });
  }
  return sources;
}

function litStyles(text) {
  return [...text.matchAll(/\bcss`([^`]*)`/g)].map((match) => match[1]).join("\n");
}

const stylesheets = await read("site/**/*.css");
const scripts = (await read("site/**/*.ts")).map(({ path, text }) => ({
  path,
  text: litStyles(text),
}));
const styles = [...stylesheets, ...scripts];

// A literal size: `font-size: 0.78rem`, `font: 700 0.72rem / 1 …`. Fluid clamp() display sizes,
// em (relative to the parent) and var() are not one-off steps.
const RAW_FONT_SIZE = /font-size:\s*[\d.]+(?:rem|px)\b/g;
const RAW_FONT_SHORTHAND = /\bfont:\s*(?:(?:italic|normal|bold|\d{3})\s+)*[\d.]+(?:rem|px)\b/g;
const RAW_CHIP_SIZE = /--chip-size:\s*[\d.]+(?:rem|px)\b/g;

function offenders(pattern) {
  const found = [];
  for (const { path, text } of styles) {
    for (const match of text.matchAll(pattern)) found.push(`${path}: ${match[0]}`);
  }
  return found;
}

test("type sizes come from the --text-* scale (11, 12, 14, 16, 20, 24)", () => {
  const found = [...offenders(RAW_FONT_SIZE), ...offenders(RAW_FONT_SHORTHAND)];
  assert.deepEqual(
    found,
    [],
    `Use var(--text-2xs | xs | sm | md | lg | xl) from site/design/tokens.json instead of a one-off size:\n${found.join("\n")}`,
  );
});

test("chips are one of three sizes: --size-chip-s, -m or -l", () => {
  const found = offenders(RAW_CHIP_SIZE);
  assert.deepEqual(
    found,
    [],
    `Use var(--size-chip-s | m | l) for --chip-size:\n${found.join("\n")}`,
  );
});
