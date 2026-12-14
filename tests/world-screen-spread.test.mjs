import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  lngLatToWorldPixels,
  spreadWorldPixels,
  worldPixelsToLngLat,
} from "../src/layout/world-screen-spread.ts";
import {
  worldFloatingGraphRadiusPx,
  WORLD_LOCAL_GRAPH_RADIUS_PX,
} from "../src/layout/world-semantic-presentation.ts";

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

test("pixel and geographic conversion round-trip", () => {
  for (const zoom of [2, 6, 11]) {
    const px = lngLatToWorldPixels(-86.2, 14.6, zoom);
    const [lng, lat] = worldPixelsToLngLat(px[0], px[1], zoom);
    assert.ok(Math.abs(lng + 86.2) < 1e-9 && Math.abs(lat - 14.6) < 1e-9);
  }
});

test("zooming in gives the graph a little more room, bounded", () => {
  assert.equal(worldFloatingGraphRadiusPx(0), WORLD_LOCAL_GRAPH_RADIUS_PX);
  assert.ok(worldFloatingGraphRadiusPx(8) > worldFloatingGraphRadiusPx(3));
  assert.ok(worldFloatingGraphRadiusPx(30) <= WORLD_LOCAL_GRAPH_RADIUS_PX * 2);
});
