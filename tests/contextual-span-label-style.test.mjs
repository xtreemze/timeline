import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

test("landscape span labels clear the six-pixel range track", async () => {
  const css = await readFile(new URL("../site/timeline-view.css", import.meta.url), "utf8");
  const track = css.match(/\.is-landscape \.timeline-range-track\s*\{([^}]+)\}/)?.[1];
  const label = css.match(/\.is-landscape \.timeline-span-label\s*\{([^}]+)\}/)?.[1];
  assert.ok(track && label, "landscape track and label rules exist");
  assert.match(track, /height:\s*6px\s*;/);
  // A range label ends above the top of the rail, not at its centre.
  assert.match(label, /inset-block-end:\s*calc\(50%\s*\+\s*3px\)\s*;/);
});
