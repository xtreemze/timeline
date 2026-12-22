import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { fanSharedMarkers, sharedSpots } from "../src/layout/world-cluster-fan.ts";

// Made-up group markers: seven sub-groups of one place stacked on one spot, one elsewhere.
const STACK = [
  ...[26, 22, 8, 6, 6, 5, 5].map((weight, index) => ({
    id: `g${index}`,
    x: 200,
    y: 300,
    radius: 30 + weight,
    weight,
  })),
  { id: "far", x: 20, y: 40, radius: 30, weight: 9 },
];

test("groups stacked on one spot are laid out as separate markers that do not touch", () => {
  const moved = fanSharedMarkers(STACK, 8);
  const placed = STACK.map((marker) => ({ ...marker, ...(moved.get(marker.id) ?? marker) }));
  for (let i = 0; i < placed.length; i += 1) {
    for (let j = i + 1; j < placed.length; j += 1) {
      const a = placed[i];
      const b = placed[j];
      assert.ok(
        Math.hypot(a.x - b.x, a.y - b.y) >= a.radius + b.radius + 8 - 1e-6,
        `${a.id} and ${b.id} touch`,
      );
    }
  }
});

test("the largest group keeps the spot, and a lone group is not moved", () => {
  const moved = fanSharedMarkers(STACK, 8);
  assert.equal(moved.has("g0"), false);
  assert.equal(moved.has("far"), false);
  assert.equal(moved.size, 6);
});

test("the layout is deterministic and independent of input order", () => {
  const a = fanSharedMarkers(STACK, 8);
  const b = fanSharedMarkers([...STACK].reverse(), 8);
  assert.deepEqual(
    [...a].sort(([x], [y]) => (x < y ? -1 : 1)),
    [...b].sort(([x], [y]) => (x < y ? -1 : 1)),
  );
});

test("stacked groups form one spot, heaviest first; a lone group is no spot", () => {
  const spots = sharedSpots(STACK, 8);
  assert.equal(spots.length, 1);
  assert.deepEqual(
    spots[0].map((marker) => marker.id),
    ["g0", "g1", "g2", "g3", "g4", "g5", "g6"],
  );
  assert.ok(!spots[0].some((marker) => marker.id === "far"));
});

test("with a hub, every group leaves the spot and a clear circle stays in the middle", () => {
  const hub = 50;
  const moved = fanSharedMarkers(STACK, 8, { hubPx: hub });
  const stacked = STACK.filter((marker) => marker.id !== "far");
  for (const marker of stacked) {
    const at = moved.get(marker.id);
    assert.ok(at, `${marker.id} moves`);
    const fromSpot = Math.hypot(at.x - 200, at.y - 300);
    assert.ok(fromSpot >= hub + marker.radius, `${marker.id} is ${fromSpot.toFixed(1)}px out`);
  }
  assert.equal(moved.has("far"), false);
});
