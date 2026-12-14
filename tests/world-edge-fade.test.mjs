import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// Edges that enter the viewport fade in on the GPU (leaving edges already ease out through
// the releasing-relationships layer). Only colour and width
// transition, never geometry, so dragging and zooming stay direct and cheap.
test("temporal relationship edges fade in with a short GPU colour/width transition", async () => {
  const source = await readFile(new URL("../site/world/deck-world-surface.ts", import.meta.url), "utf8");
  const layer = /id: DECK_WORLD_LAYER_IDS\.relationships,[\s\S]*?parameters: \{ cullMode: "none" \}/.exec(
    source,
  )?.[0];
  assert.ok(layer, "temporal relationship layer must exist");
  assert.match(layer, /transitions:\s*EDGE_FADE_TRANSITIONS/);
  assert.match(source, /enter:/);
  const transitions = /const EDGE_FADE_TRANSITIONS = Object\.freeze\(\{([\s\S]*?)\}\);/.exec(source)?.[1] ?? "";
  assert.match(transitions, /getColor:/);
  assert.match(transitions, /getWidth:/);
  assert.doesNotMatch(transitions, /getPath|getPosition|getRadius/);
  const duration = Number(/const EDGE_FADE_MS = (\d+)/.exec(source)?.[1]);
  assert.ok(duration > 0 && duration <= 200, `fade is ${duration}ms; it must stay short`);
});
