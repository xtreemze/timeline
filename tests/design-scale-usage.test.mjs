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

// A fluid size may still stretch with the viewport, but its smallest end is a scale step, so a
// phone always sits on the scale. Its largest end may be a display ceiling above the biggest step
// (1.5rem); anything that stays below that is bounded by --text-* steps at both ends. Headlines
// above 1.7rem and the marketing hero copy keep their own range.
const FLUID_FONT_SIZE =
  /(?:font-size|font|--timeline-date-size):[^;{}]*?clamp\(([^;{}]*?)\)\s*(?:\/|;|$)/gm;
const FLUID_DISPLAY_ALLOWED = new Set(["site/styles.css: clamp(1rem, 1.35vw, 1.18rem)"]);

test("fluid type sizes are bounded by --text-* steps", () => {
  const found = [];
  for (const { path, text } of styles) {
    for (const match of text.matchAll(FLUID_FONT_SIZE)) {
      const bounds = [...match[1].matchAll(/([\d.]+)rem\b/g)].map((part) => Number(part[1]));
      if (bounds.length === 0 || Math.max(...bounds) > 1.7) continue;
      const largest = Math.max(...bounds);
      const smallestIsLiteral = /^\s*[\d.]+rem\b/.test(match[1]);
      if (largest > 1.5 && !smallestIsLiteral) continue;
      if (FLUID_DISPLAY_ALLOWED.has(`${path}: clamp(${match[1].trim()})`)) continue;
      found.push(`${path}: clamp(${match[1].trim()})`);
    }
  }
  assert.deepEqual(found, [], `Bound the clamp() with var(--text-*) steps:\n${found.join("\n")}`);
});
