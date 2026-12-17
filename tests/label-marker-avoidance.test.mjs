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

test("labels near the viewport boundary pick a slot on the visible side of the marker", () => {
  const entity = { ...label("West participant", [365, 100, 0]), kind: "entity-label" };
  const placed = placeWorldLabelDatums([entity], 6, () => 22.5, [], new Set(), {
    width: 390,
    height: 240,
    project: (position) => position,
  });
  assert.equal(placed.length, 1);
  assert.ok(placed[0].pixelOffset[0] < -22.5, "the label goes inward from the right edge");
});

test("a crowded edge can slide a vertical label slot sideways and keep it near its marker", () => {
  const entity = { ...label("Participant by the edge", [367, 120, 0]), kind: "entity-label" };
  const placed = placeWorldLabelDatums(
    [entity],
    6,
    () => 22.5,
    [{ path: [[150, 120, 0], [340, 120, 0]] }],
    new Set(),
    { width: 390, height: 240, project: (position) => position },
  );
  assert.equal(placed.length, 1);
  const [x, y] = placed[0].pixelOffset;
  assert.ok(x < -22.5 && x > -90, "the label only moves sideways as far as the viewport requires");
  assert.ok(Math.abs(y) > 22.5, "the shifted slot still clears its own marker");
});

test("label slots clear an unlabeled marker and a relationship in projected pixels", () => {
  const entity = {
    ...label("Participant", [0, 0, 0]),
    kind: "entity-label",
  };
  const placed = placeWorldLabelDatums(
    [entity],
    6,
    () => 22.5,
    [
      {
        path: [
          [-90, -15, 0],
          [-32, 15, 0],
        ],
      },
    ],
    new Set(),
    {
      width: 390,
      height: 240,
      project: ([x, y]) => [195 + x, 120 + y],
      markers: [{ key: "unlabeled", position: [55, 0, 0], radius: 22.5 }],
    },
  );
  assert.equal(placed.length, 1);
  assert.equal(placed[0].pixelOffset[0], 0);
  assert.ok(placed[0].pixelOffset[1] < -22.5, "both horizontally aligned slots are obstructed");
});
