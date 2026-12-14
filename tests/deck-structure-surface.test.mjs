import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { fitStructureCamera } from "../site/world/deck-structure-surface.ts";
import {
  planarEdgeArrowhead,
  WORLD_EDGE_ARROW_LENGTH_PX,
} from "../src/layout/world-semantic-presentation.ts";

test("short landscape structure fits reserve most of the canvas for generation rows", () => {
  const camera = fitStructureCamera([{ x: 0, y: 0 }, { x: 0, y: 170 }], 800, 110);
  const separation = 170 * 2 ** camera.zoom;
  assert.deepEqual(camera.target, [0, 85, 0]);
  assert.ok(separation >= 60, `generation separation: ${separation}px`);
  assert.ok(separation <= 110);
});

test("Cartesian hierarchy directions use the same fixed pixel head size across zooms", () => {
  for (const zoom of [-1, 0, 2]) {
    const path = planarEdgeArrowhead([0, 0, 0], [0, 200, 0], zoom, 20);
    assert.ok(path);
    const [wingA, apex, wingB] = path;
    assert.ok(apex[1] > wingA[1]);
    assert.equal(wingA[1], wingB[1]);
    assert.ok(Math.abs((apex[1] - wingA[1]) * 2 ** zoom - WORLD_EDGE_ARROW_LENGTH_PX) < 1e-8);
    assert.ok((200 - apex[1]) * 2 ** zoom >= 20);
  }
  assert.equal(planarEdgeArrowhead([0, 0, 0], [0, 0, 0], 0, 20), null);
});
