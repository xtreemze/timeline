import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { spreadWorldPixels } from "../src/layout/world-screen-spread.ts";

// Fictional fixture: a tight pile of equal markers, most with two edges and four
// hubs with fourteen each. Measures what a viewer sees: how much of the edge
// length sits under some other marker. Evidence for the reveal threshold
// (WORLD_DENSE_REVEAL_MEMBERS) in src/layout/world-semantic-presentation.ts.
const BUDGET_PX = 250; // phone: about half of the short viewport side, 205-320px
const GAP_PX = 6;

function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function fixture(count) {
  const next = random(7);
  const nodes = Array.from({ length: count }, (_, index) => ({
    id: `n${index}`,
    x: 200 + next() * 30,
    y: 300 + next() * 30,
    radius: 22,
  }));
  const edges = [];
  for (let index = 0; index < count; index += 1) {
    for (let k = 0; k < 2; k += 1) {
      const other = Math.floor(next() * count);
      if (other !== index) edges.push([index, other]);
    }
  }
  for (let hub = 0; hub < 4; hub += 1) {
    for (let k = 0; k < 14; k += 1) {
      const other = Math.floor(next() * count);
      if (other !== hub) edges.push([hub, other]);
    }
  }
  return { nodes, edges };
}

function measure(count) {
  const { nodes, edges } = fixture(count);
  const result = spreadWorldPixels(nodes, {
    gapPx: GAP_PX,
    maxDisplacementPx: BUDGET_PX,
    maxIterations: 160,
    maxPairChecks: 150_000,
  });
  const points = nodes.map((node) => {
    const offset = result.offsets.get(node.id);
    return { ...node, x: node.x + (offset?.dx ?? 0), y: node.y + (offset?.dy ?? 0) };
  });
  let length = 0;
  let hidden = 0;
  for (const [a, b] of edges) {
    const from = points[a];
    const to = points[b];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    length += Math.hypot(dx, dy);
    let under = 0;
    points.forEach((point, index) => {
      if (index === a || index === b) return;
      const t = Math.max(
        0,
        Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy || 1)),
      );
      const distance = Math.hypot(from.x + dx * t - point.x, from.y + dy * t - point.y);
      if (distance < point.radius) under += 2 * Math.sqrt(point.radius ** 2 - distance ** 2);
    });
    hidden += Math.min(Math.hypot(dx, dy), under);
  }
  let overlaps = 0;
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const gap = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
      if (gap < points[i].radius + points[j].radius + GAP_PX - 1.5) overlaps += 1;
    }
  }
  return { result, overlaps, hiddenShare: hidden / length };
}

test("up to 40 markers with hubs settle with no overlap and edges mostly in view", () => {
  for (const count of [24, 32, 40]) {
    const { result, overlaps, hiddenShare } = measure(count);
    assert.equal(result.truncated, false, `${count} markers should settle`);
    assert.equal(overlaps, 0, `${count} markers overlap`);
    assert.ok(
      hiddenShare < 0.12,
      `${count}: ${(hiddenShare * 100).toFixed(0)}% of edge length hidden`,
    );
  }
});

test("a hundred markers cannot fit the phone budget and the solver says so", () => {
  const { result, overlaps } = measure(100);
  assert.equal(result.truncated, true, "must be reported, not hidden");
  assert.ok(overlaps > 0);
});
