import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  DECK_GRAPH_OPENED_EDGE_WIDTH_PX,
  deckGraphEdgeAlpha,
} from "../site/world/deck-graph-layers.ts";

test("ambient edges keep their quiet default", () => {
  assert.equal(deckGraphEdgeAlpha(false, false), 72);
  assert.equal(deckGraphEdgeAlpha(false, true), 106);
  assert.equal(deckGraphEdgeAlpha(true, false), 255);
});

test("edges inside an opened group are drawn strongly enough to follow", () => {
  const opened = deckGraphEdgeAlpha(false, false, true);
  assert.ok(opened >= 140, `opened ambient edge alpha ${opened}`);
  assert.ok(opened < deckGraphEdgeAlpha(true, false), "selection still outranks it");
  assert.equal(deckGraphEdgeAlpha(true, false, true), 255);
  assert.ok(deckGraphEdgeAlpha(false, true, true) >= 106);
});

test("edges inside an opened group have a minimum stroke width that is clearly visible", () => {
  assert.ok(DECK_GRAPH_OPENED_EDGE_WIDTH_PX >= 2);
});
