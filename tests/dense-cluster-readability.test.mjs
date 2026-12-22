import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { spreadWorldPixels, worldSpreadBudgetPx } from "../src/layout/world-screen-spread.ts";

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

// Each marker has a hidden "true" grid cell; it links to a few markers in nearby
// cells (what a force layout would place close together), and four hubs link to
// fourteen. The pile itself starts shuffled, so the solver must discover which
// markers belong together from the links alone.
function fixture(count) {
  const next = random(7);
  const side = Math.ceil(Math.sqrt(count));
  const cells = Array.from({ length: count }, (_, index) => [
    index % side,
    Math.floor(index / side),
  ]);
  const nodes = Array.from({ length: count }, (_, index) => ({
    id: `n${index}`,
    x: 200 + next() * 30,
    y: 300 + next() * 30,
    radius: 22,
  }));
  const near = (index, reach) =>
    cells
      .map((cell, other) => ({
        other,
        d: Math.hypot(cell[0] - cells[index][0], cell[1] - cells[index][1]),
      }))
      .filter(({ other, d }) => other !== index && d <= reach)
      .map(({ other }) => other);
  const edges = [];
  for (let index = 0; index < count; index += 1) {
    const candidates = near(index, 1.5).filter((other) => other > index);
    for (const other of candidates) if (next() < 0.7) edges.push([index, other]);
  }
  for (let hub = 0; hub < 4; hub += 1) {
    const centre = Math.floor(((hub + 0.5) * count) / 4);
    const candidates = near(centre, 3).slice(0, 14);
    for (const other of candidates) edges.push([centre, other]);
  }
  return { nodes, edges };
}

function measure(count, budget = BUDGET_PX, gapPx = GAP_PX, bounds = undefined) {
  const { nodes, edges } = fixture(count);
  const result = spreadWorldPixels(nodes, {
    gapPx,
    ...(bounds ? { bounds } : {}),
    maxDisplacementPx: budget,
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
      if (gap < points[i].radius + points[j].radius + gapPx - 1.5) overlaps += 1;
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

// Negative result, measured on this fixture: pulling linked markers together while
// spacing (an "edge-aware" solver) made things worse, 27-35% of edge length hidden
// against 5-8% for plain spacing, because the pull packs markers into a denser
// blob that more edges cross. The lever is how many markers are revealed at once.
test("given room, plain spacing keeps edges visible even for a hundred markers", () => {
  const { result, overlaps, hiddenShare } = measure(100, 500);
  assert.equal(result.truncated, false);
  assert.equal(overlaps, 0);
  assert.ok(hiddenShare < 0.12, `${(hiddenShare * 100).toFixed(1)}% hidden`);
});

test("the spacing budget grows with the number of markers, up to a ceiling", () => {
  const base = 205;
  const ceiling = 373;
  assert.equal(worldSpreadBudgetPx(10, 22, GAP_PX, base, ceiling), base);
  assert.equal(worldSpreadBudgetPx(20, 22, GAP_PX, base, ceiling), base);
  assert.ok(worldSpreadBudgetPx(50, 22, GAP_PX, base, ceiling) > base);
  assert.equal(worldSpreadBudgetPx(500, 22, GAP_PX, base, ceiling), ceiling);
  assert.equal(worldSpreadBudgetPx(Number.NaN, 22, GAP_PX, base, ceiling), base);
});

test("with that budget, fifty markers settle without overlap", () => {
  const budget = worldSpreadBudgetPx(50, 22, GAP_PX, 205, 373);
  const { result, overlaps, hiddenShare } = measure(50, budget);
  assert.equal(result.truncated, false);
  assert.equal(overlaps, 0);
  assert.ok(hiddenShare < 0.12, `${(hiddenShare * 100).toFixed(1)}% hidden`);
});

test("squares are kept further apart than circles so diagonal neighbours do not touch", async () => {
  const { worldNodeFootprintRadiusPx, worldNodeSpacingRadiusPx } = await import(
    "../src/layout/world-graph-style.ts"
  );
  const square = { type: "organization", visualWeight: 0.5 };
  const circle = { type: "person", visualWeight: 0.5 };
  assert.ok(worldNodeSpacingRadiusPx(square) > worldNodeFootprintRadiusPx(square));
  assert.equal(worldNodeSpacingRadiusPx(circle), worldNodeFootprintRadiusPx(circle));
});

test("markers that start inside the bounds stay inside them, and outside ones are left alone", async () => {
  const { spreadWorldPixels } = await import("../src/layout/world-screen-spread.ts");
  const nodes = [
    ...Array.from({ length: 12 }, (_, index) => ({
      id: `in${String(index).padStart(2, "0")}`,
      x: 200 + (index % 3) * 2,
      y: 150 + Math.floor(index / 3) * 2,
      radius: 22,
    })),
    { id: "far", x: 900, y: 900, radius: 22 },
  ];
  const bounds = { left: 16, top: 128, right: 396, bottom: 517 };
  const { offsets } = spreadWorldPixels(nodes, {
    gapPx: 8,
    maxDisplacementPx: 400,
    bounds,
  });
  for (const node of nodes.filter((candidate) => candidate.id.startsWith("in"))) {
    const moved = offsets.get(node.id) ?? { dx: 0, dy: 0 };
    const x = node.x + moved.dx;
    const y = node.y + moved.dy;
    assert.ok(x - 22 >= bounds.left - 0.01 && x + 22 <= bounds.right + 0.01, `${node.id} x ${x}`);
    assert.ok(y - 22 >= bounds.top - 0.01 && y + 22 <= bounds.bottom + 0.01, `${node.id} y ${y}`);
  }
  assert.equal(offsets.get("far"), undefined);
});

// Evidence for the phone sub-group size and the wider gap while a group is open:
// the same fictional fixture (hubs with fourteen links) packed into the visible
// area of a 412 x 533 phone, before (22 markers, 8 px gap) and after (fewer,
// with a 14 px gap).
const PHONE_AREA = { left: 16, top: 128, right: 396, bottom: 517 };

test("on a phone, fewer markers with a wider gap hide fewer edges than the earlier group size", () => {
  const before = measure(22, 400, 8, PHONE_AREA);
  const after = measure(14, 400, 14, PHONE_AREA);
  assert.equal(after.overlaps, 0);
  assert.equal(after.result.truncated, false);
  assert.ok(
    after.hiddenShare < before.hiddenShare,
    `hidden edge length ${(after.hiddenShare * 100).toFixed(1)}% should drop below ${(before.hiddenShare * 100).toFixed(1)}%`,
  );
  assert.ok(after.hiddenShare < 0.1, `${(after.hiddenShare * 100).toFixed(1)}% hidden`);
});

test("a marker anchored on the edge of the view is pulled fully inside it", async () => {
  const { spreadWorldPixels: spread } = await import("../src/layout/world-screen-spread.ts");
  const nodes = [
    { id: "a", x: 200, y: 530, radius: 22 },
    { id: "b", x: 395, y: 300, radius: 22 },
    { id: "c", x: 200, y: 20, radius: 22 },
  ];
  const { offsets } = spread(nodes, {
    gapPx: 8,
    maxDisplacementPx: 400,
    bounds: PHONE_AREA,
    boundsStart: { left: 0, top: 0, right: 412, bottom: 533 },
  });
  for (const node of nodes) {
    const moved = offsets.get(node.id) ?? { dx: 0, dy: 0 };
    const x = node.x + moved.dx;
    const y = node.y + moved.dy;
    assert.ok(
      x - 22 >= PHONE_AREA.left - 0.01 && x + 22 <= PHONE_AREA.right + 0.01,
      `${node.id} x`,
    );
    assert.ok(
      y - 22 >= PHONE_AREA.top - 0.01 && y + 22 <= PHONE_AREA.bottom + 0.01,
      `${node.id} y ${y}`,
    );
  }
});
