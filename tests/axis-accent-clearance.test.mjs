import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

const css = await readFile(new URL("../site/timeline-view.css", import.meta.url), "utf8");

function block(selector) {
  const start = css.indexOf(`\n${selector} {`);
  assert.ok(start >= 0, `${selector} exists`);
  return css.slice(start, css.indexOf("}", start));
}

test("year and month watermarks start beside their tick instead of centring on the event dots", () => {
  assert.doesNotMatch(block(".is-landscape .timeline-month-accent"), /translateX\(-50%\)/);
  assert.match(block(".is-landscape .timeline-month-accent"), /translateX\(0\.6rem\)/);
  assert.doesNotMatch(block(".is-portrait .timeline-month-accent"), /translateY\(-50%\)/);
  assert.match(block(".is-portrait .timeline-month-accent"), /translateY\(0\.6rem\)/);
});
