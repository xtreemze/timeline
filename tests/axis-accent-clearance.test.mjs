import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

const css = await readFile(new URL("../site/timeline-view.css", import.meta.url), "utf8");

function block(selector) {
  const start = css.indexOf(`\n${selector} {`);
  assert.ok(start >= 0, `${selector} exists`);
  return css.slice(start, css.indexOf("}", start));
}

test("calendar watermarks are anchored to the viewport rather than moving with timeline events", () => {
  assert.match(block(".is-landscape .timeline-viewport-date-anchor"), /inset-block-end: 8px/);
  assert.match(block(".is-portrait .timeline-viewport-date-anchor"), /inset-block-start: 8px/);
  assert.match(
    block('.timeline-viewport-date-anchor[data-date-edge="left"]'),
    /inset-inline-start: 8px/,
  );
  assert.match(
    block('.timeline-viewport-date-anchor[data-date-edge="right"]'),
    /inset-inline-end: 8px/,
  );
  assert.doesNotMatch(block(".timeline-viewport-date-anchor"), /transform|translate/);
});
