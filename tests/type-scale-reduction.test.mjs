import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";
import { worldGraphLabelSize } from "../site/world/deck-world-surface.ts";

const css = await readFile(new URL("../site/timeline-view.css", import.meta.url), "utf8");

const SCALE = { "2xs": 11, xs: 12, sm: 14, md: 16, lg: 20, xl: 24 };

/** Pixel size of a selector's font-size, read through the --text-* scale tokens. */
function sizeOf(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(
    new RegExp(`(?:^|\\n)${escaped} \\{[^}]*?font-size: var\\(--text-([a-z0-9]+)\\)`),
  );
  assert.ok(match, `${selector} declares a --text-* font size`);
  return SCALE[match[1]];
}

test("map labels use the type scale: 12px for places and clusters, 11px for the rest", () => {
  assert.equal(worldGraphLabelSize({ kind: "place-label", emphasized: false }), 12);
  assert.equal(worldGraphLabelSize({ kind: "cluster-label", emphasized: false }), 12);
  assert.equal(worldGraphLabelSize({ kind: "entity-label", emphasized: false }), 11);
  assert.equal(worldGraphLabelSize({ kind: "relationship-label", emphasized: false }), 11);
});

test("timeline card text sits on the type scale and stays legible", () => {
  assert.equal(sizeOf(".timeline-event-copy strong"), 12);
  assert.equal(sizeOf(".timeline-event-copy span"), 11);
  assert.equal(sizeOf(".timeline-cluster-count"), 11);
  for (const selector of [
    ".timeline-event-copy strong",
    ".timeline-event-copy span",
    ".timeline-cluster-count",
  ]) {
    assert.ok(sizeOf(selector) >= 11, `${selector} stays at 11px or larger`);
  }
});
