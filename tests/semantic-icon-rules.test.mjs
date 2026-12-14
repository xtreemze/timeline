import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

import { iconPathData } from "../site/event-presentation.ts";
import {
  clampIconStrokeWidth,
  ICON_STROKE_WIDTH,
  PAIRED_SEMANTIC_ICONS,
  SEMANTIC_ICON_NAMES,
} from "../src/presentation/semantic-icons.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("icon stroke width is variable within a fixed range and defaults to the shared weight", () => {
  assert.equal(ICON_STROKE_WIDTH.default, 2);
  assert.equal(clampIconStrokeWidth(undefined), 2);
  assert.equal(clampIconStrokeWidth(0.2), ICON_STROKE_WIDTH.min);
  assert.equal(clampIconStrokeWidth(9), ICON_STROKE_WIDTH.max);
  assert.equal(clampIconStrokeWidth(1.5), 1.5);
});

test("every glyph is outline-only: strokes in the shared 24-unit grid, no fills", async () => {
  for (const name of SEMANTIC_ICON_NAMES) {
    for (const path of iconPathData(name)) {
      assert.match(path, /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/, `${name}: path data only`);
    }
  }
  for (const file of ["site/event-presentation.ts", "site/world/world-node-marker.ts"]) {
    const source = await read(file);
    assert.doesNotMatch(source, /glyph[^\n]*fill="(?!none)/, `${file}: glyph groups are fill="none"`);
  }
  const marker = await read("site/world/world-node-marker.ts");
  assert.match(marker, /clampIconStrokeWidth|ICON_STROKE_WIDTH/, "markers use the shared stroke weight");
  assert.doesNotMatch(marker, /stroke-width="2"/, "no hard-coded glyph stroke width");
  const presentation = await read("site/event-presentation.ts");
  assert.match(presentation, /strokeWidth\?: number/, "createIcon takes a strokeWidth option");
});

test("double icons are a short, justified list; every icon is a single outline glyph otherwise", () => {
  assert.ok(PAIRED_SEMANTIC_ICONS.length <= 6, "keep the double-icon list short");
  for (const name of PAIRED_SEMANTIC_ICONS) {
    assert.ok(SEMANTIC_ICON_NAMES.includes(name), `${name} is a registered icon`);
  }
  const rules = "docs/ICON-RULES.md";
  return read(rules).then((text) => {
    for (const heading of ["Outline only", "Stroke", "Double icons", "Checklist"]) {
      assert.ok(text.includes(heading), `${rules} covers "${heading}"`);
    }
    for (const name of PAIRED_SEMANTIC_ICONS) {
      assert.ok(text.includes(`\`${name}\``), `${rules} justifies the paired icon ${name}`);
    }
  });
});
