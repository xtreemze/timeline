import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";
import { worldGraphLabelSize } from "../site/world/deck-world-surface.ts";

const css = await readFile(new URL("../site/timeline-view.css", import.meta.url), "utf8");

function sizeOf(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`(?:^|\\n)${escaped} \\{[^}]*?font-size: ([0-9.]+)rem`));
  assert.ok(match, `${selector} declares a rem font size`);
  return Number(match[1]);
}

test("map labels step down two sizes and stay at 10px or larger", () => {
  assert.equal(worldGraphLabelSize({ kind: "place-label", emphasized: false }), 12);
  assert.equal(worldGraphLabelSize({ kind: "cluster-label", emphasized: false }), 12);
  assert.equal(worldGraphLabelSize({ kind: "entity-label", emphasized: false }), 11);
  assert.equal(worldGraphLabelSize({ kind: "relationship-label", emphasized: false }), 10);
});

test("timeline card text steps down two sizes and stays legible", () => {
  assert.equal(sizeOf(".timeline-event-copy strong"), 0.8);
  assert.equal(sizeOf(".timeline-event-copy span"), 0.62);
  assert.equal(sizeOf(".timeline-cluster-count"), 0.7);
  for (const selector of [".timeline-event-copy strong", ".timeline-event-copy span", ".timeline-cluster-count"]) {
    assert.ok(sizeOf(selector) * 16 >= 9.9, `${selector} stays near 10px or larger`);
  }
});
