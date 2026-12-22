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

// Contract: markers end within 1px of the requested gap, so nothing visibly overlaps.
test("a pile of markers is spread so no two overlap", () => {
  const nodes = pile(30);
  const out = placed(nodes, spreadWorldPixels(nodes, { gapPx: gap, maxDisplacementPx: 400 }));
  for (let i = 0; i < out.length; i += 1) {
    for (let j = i + 1; j < out.length; j += 1) {
      assert.ok(
        dist(out[i], out[j]) >= out[i].radius + out[j].radius + gap - 1.5,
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

test("a warm start from a previous solution settles in far fewer iterations", () => {
  const nodes = pile(60);
  const cold = solve(nodes, { gapPx: gap, maxDisplacementPx: 400 });
  const initial = new Map(cold.offsets);
  const warm = solve(nodes, { gapPx: gap, maxDisplacementPx: 400, initial });
  assert.ok(warm.iterations <= 2, `warm start took ${warm.iterations} iterations`);
  assert.ok(cold.iterations > warm.iterations);
  assert.equal(warm.truncated, false);
  // Unchanged markers keep their previous offsets (stability across re-solves).
  for (const [id, v] of cold.offsets) {
    const w = warm.offsets.get(id);
    assert.ok(Math.hypot(w.dx - v.dx, w.dy - v.dy) < 2);
  }
});

test("a warm start is clamped to the displacement budget", () => {
  const nodes = pile(4);
  const initial = new Map([["n000", { dx: 900, dy: 0 }]]);
  const out = solve(nodes, { gapPx: gap, maxDisplacementPx: 50, initial }).offsets;
  assert.ok(Math.hypot(out.get("n000").dx, out.get("n000").dy) <= 50 + 1e-6);
});
