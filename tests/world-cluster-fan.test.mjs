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

test("two split spots close together share one ring instead of running into each other", () => {
  const spot = (name, x, count) =>
    Array.from({ length: count }, (_, index) => ({
      id: `${name}${index}`,
      x,
      y: 300,
      radius: 38,
      weight: 10 - index,
    }));
  const markers = [...spot("a", 150, 5), ...spot("b", 230, 3), ...spot("lone", 200, 0)];
  markers.push({ id: "alone", x: 190, y: 420, radius: 38, weight: 4 });
  const moved = fanSharedMarkers(markers, 8, { hubPx: 60 });
  const placed = markers.map((marker) => ({ ...marker, ...(moved.get(marker.id) ?? marker) }));
  for (let i = 0; i < placed.length; i += 1) {
    for (let j = i + 1; j < placed.length; j += 1) {
      const gap = Math.hypot(placed[i].x - placed[j].x, placed[i].y - placed[j].y) - 76;
      assert.ok(gap >= 0, `${placed[i].id} and ${placed[j].id} overlap by ${(-gap).toFixed(1)}px`);
    }
  }
  const apart = [...spot("a", 150, 5), ...spot("b", 900, 3)];
  const separate = fanSharedMarkers(apart, 8, { hubPx: 60 });
  assert.ok(separate.get("b0").x > 700, "spots far apart keep their own ring");
});
