import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { placeWorldLabelDatums } from "../site/world/deck-world-surface.ts";

const label = (key, position) => ({
  kind: "place-label",
  key,
  placeId: key,
  text: key,
  position,
  emphasized: false,
});

test("a label is dropped rather than drawn over another node's icon", () => {
  const big = label("big", [0.02, 0]);
  const small = label("small", [0, 0]);
  const radius = (datum) => (datum.key === "big" ? 200 : 4);
  const placed = placeWorldLabelDatums([big, small], 5, radius);
  const keys = placed.map((datum) => datum.key);
  assert.ok(keys.includes("big"), "the large node keeps its label, outside its own icon");
  assert.ok(!keys.includes("small"), "the label that would sit on the large icon is hidden");
});

test("a node's own icon never blocks its own label", () => {
  const only = label("only", [0, 0]);
  const placed = placeWorldLabelDatums([only], 5, () => 30);
  assert.deepEqual(
    placed.map((datum) => datum.key),
    ["only"],
  );
});

test("distant icons leave labels in place", () => {
  const a = label("a", [0, 0]);
  const b = label("b", [20, 0]);
  const placed = placeWorldLabelDatums([a, b], 5, () => 12);
  assert.equal(placed.length, 2);
});
