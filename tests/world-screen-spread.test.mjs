import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  DEFAULT_WORLD_SPREAD_MAX_PAIR_CHECKS,
  spreadWorldPixels as solve,
} from "../src/layout/world-screen-spread.ts";

const spreadWorldPixels = (nodes, options) => solve(nodes, options).offsets;

const gap = 4;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function pile(count, radius = 20) {
  // Fictional: a tight pile of equal markers inside a 6px square.
  return Array.from({ length: count }, (_, i) => ({
    id: `n${String(i).padStart(3, "0")}`,
    x: 100 + (i % 3) * 2,
    y: 100 + (Math.floor(i / 3) % 3) * 2,
    radius,
  }));
}

function placed(nodes, spread) {
  return nodes.map((n) => ({
    id: n.id,
    radius: n.radius,
    x: n.x + (spread.get(n.id)?.dx ?? 0),
    y: n.y + (spread.get(n.id)?.dy ?? 0),
  }));
}

test("a pile of markers is spread so no two overlap", () => {
  const nodes = pile(30);
  const out = placed(nodes, spreadWorldPixels(nodes, { gapPx: gap, maxDisplacementPx: 400 }));
  for (let i = 0; i < out.length; i += 1) {
    for (let j = i + 1; j < out.length; j += 1) {
      assert.ok(
        dist(out[i], out[j]) >= out[i].radius + out[j].radius + gap - 0.5,
        `${out[i].id} overlaps ${out[j].id}`,
      );
    }
  }
});

test("markers that already have room are not moved", () => {
  const nodes = [
    { id: "a", x: 0, y: 0, radius: 10 },
    { id: "b", x: 200, y: 0, radius: 10 },
  ];
  assert.equal(spreadWorldPixels(nodes, { gapPx: gap, maxDisplacementPx: 100 }).size, 0);
});

test("colliding markers already inside the viewport are pushed inward at each edge", () => {
  const viewport = { width: 390, height: 390 };
  const atEdge = [
    [
      [23, 195],
      [25, 195],
    ],
    [
      [367, 195],
      [365, 195],
    ],
    [
      [195, 23],
      [195, 25],
    ],
    [
      [195, 367],
      [195, 365],
    ],
  ];
  for (const pair of atEdge) {
    const nodes = pair.map(([x, y], i) => ({ id: String(i), x, y, radius: 22.5 }));
    const result = solve(nodes, { gapPx: 6, maxDisplacementPx: 80, viewport });
    const out = placed(nodes, result.offsets);
    for (const { x, y, radius } of out) {
      assert.ok(x >= radius && x <= viewport.width - radius, `x=${x} clips a marker`);
      assert.ok(y >= radius && y <= viewport.height - radius, `y=${y} clips a marker`);
    }
    assert.ok(dist(...out) >= 50.75, "both visible markers still have a clear gap");
    assert.equal(result.truncated, false);
  }
});

test("a marker backed against a viewport edge can slide around a pinned neighbor", () => {
  const nodes = [
    { id: "moving", x: 23, y: 120, radius: 22.5 },
    { id: "pinned", x: 25, y: 120, radius: 22.5 },
  ];
  const result = solve(nodes, {
    gapPx: 6,
    maxDisplacementPx: 80,
    viewport: { width: 390, height: 240 },
    pinned: new Set(["pinned"]),
  });
  const [moving, pinned] = placed(nodes, result.offsets);
  assert.deepEqual(pinned, nodes[1]);
  assert.ok(moving.x >= 22.5);
  assert.ok(dist(moving, pinned) >= 50.75, "the free marker can separate along the edge");
});

test("the viewport does not pull already off-screen markers back into view", () => {
  const nodes = [
    { id: "outside", x: -40, y: 120, radius: 22.5 },
    { id: "inside", x: 100, y: 120, radius: 22.5 },
  ];
  assert.equal(
    solve(nodes, {
      gapPx: 6,
      maxDisplacementPx: 80,
      viewport: { width: 390, height: 240 },
    }).offsets.size,
    0,
  );
});

test("linked markers leave room for their arrow without spreading unrelated markers", () => {
  const nodes = [
    { id: "a", x: 100, y: 120, radius: 22.5 },
    { id: "b", x: 155, y: 120, radius: 22.5 },
    { id: "c", x: 215, y: 120, radius: 22.5 },
  ];
  const result = solve(nodes, {
    gapPx: 6,
    maxDisplacementPx: 80,
    links: { gapPx: 14, has: (a, b) => a === "a" && b === "b" },
  });
  const [a, b, c] = placed(nodes, result.offsets);
  assert.ok(dist(a, b) >= 58.75);
  assert.deepEqual(c, nodes[2]);
});

test("displacement stays within the leader-line budget", () => {
  const nodes = pile(40);
  const spread = spreadWorldPixels(nodes, { gapPx: gap, maxDisplacementPx: 90 });
  for (const { dx, dy } of spread.values()) assert.ok(Math.hypot(dx, dy) <= 90 + 1e-6);
});

test("pinned markers keep their place and others move around them", () => {
  const nodes = pile(8);
  const spread = spreadWorldPixels(nodes, {
    gapPx: gap,
    maxDisplacementPx: 300,
    pinned: new Set(["n000"]),
  });
  assert.equal(spread.get("n000"), undefined);
  assert.ok(spread.size >= 7);
});

test("result is deterministic and independent of input order", () => {
  const nodes = pile(25);
  const a = spreadWorldPixels(nodes, { gapPx: gap, maxDisplacementPx: 300 });
  const b = spreadWorldPixels([...nodes].reverse(), { gapPx: gap, maxDisplacementPx: 300 });
  for (const [id, v] of a) {
    assert.ok(Math.abs(v.dx - b.get(id).dx) < 1e-9 && Math.abs(v.dy - b.get(id).dy) < 1e-9);
  }
});

test("a dense same-anchor pile stays inside the work budget and reports truncation", () => {
  for (const count of [1_000, 10_000, 50_000]) {
    const nodes = Array.from({ length: count }, (_, i) => ({
      id: `n${String(i).padStart(6, "0")}`,
      x: 500,
      y: 500,
      radius: 12,
    }));
    const started = performance.now();
    const result = solve(nodes, { gapPx: gap, maxDisplacementPx: 200 });
    const elapsed = performance.now() - started;
    assert.ok(result.pairChecks <= DEFAULT_WORLD_SPREAD_MAX_PAIR_CHECKS);
    assert.equal(result.truncated, true, `${count} coincident markers cannot settle in budget`);
    for (const { dx, dy } of result.offsets.values()) assert.ok(Math.hypot(dx, dy) <= 200 + 1e-6);
    assert.ok(elapsed < 4_000, `${count} markers took ${elapsed.toFixed(0)}ms`);
  }
});

test("a modest pile settles within budget without truncation", () => {
  const result = solve(pile(30), { gapPx: gap, maxDisplacementPx: 400 });
  assert.equal(result.truncated, false);
  assert.ok(result.iterations > 0);
});


test("pair-check budget is a strict upper bound even within a dense bucket", () => {
  const result = solve(pile(100), { gapPx: gap, maxDisplacementPx: 200, maxPairChecks: 7 });
  assert.equal(result.pairChecks, 7);
  assert.equal(result.truncated, true);
});
