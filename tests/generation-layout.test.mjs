import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { layoutGenerations } from "../src/layout/generation-layout.ts";

const descent = (from, to) => ({ from, to, kind: "descent" });
const peer = (from, to) => ({ from, to, kind: "peer" });

function rows(layout) {
  const byRank = new Map();
  for (const [id, position] of layout) {
    byRank.set(position.rank, [...(byRank.get(position.rank) ?? []), { id, ...position }]);
  }
  return byRank;
}

test("each generation sits on its own horizontal row, parents above children", () => {
  const layout = layoutGenerations({
    nodeIds: ["gran", "mum", "kid", "kid2"],
    links: [descent("gran", "mum"), descent("mum", "kid"), descent("mum", "kid2")],
    levelGap: 200,
  });
  assert.equal(layout.size, 4);
  assert.equal(layout.get("gran").rank, 0);
  assert.equal(layout.get("mum").rank, 1);
  assert.equal(layout.get("kid").rank, 2);
  assert.equal(layout.get("kid").y, layout.get("kid2").y);
  assert.equal(layout.get("mum").y - layout.get("gran").y, 200);
  assert.equal(layout.get("kid").y - layout.get("mum").y, 200);
});

test("peers share a generation and sit side by side", () => {
  const layout = layoutGenerations({
    nodeIds: ["a", "b", "child", "partner"],
    links: [descent("a", "child"), peer("child", "partner")],
    nodeGap: 150,
  });
  assert.equal(layout.get("partner").rank, layout.get("child").rank);
  assert.equal(layout.get("partner").y, layout.get("child").y);
  assert.equal(Math.abs(layout.get("partner").x - layout.get("child").x), 150);
});

test("a peer of a deeper generation pulls the other partner down to that row", () => {
  const layout = layoutGenerations({
    nodeIds: ["root", "kid", "grandkid", "inlaw"],
    links: [descent("root", "kid"), descent("kid", "grandkid"), peer("root", "inlaw"), peer("kid", "inlaw")],
  });
  assert.equal(layout.get("inlaw").rank, layout.get("kid").rank);
});

test("nodes in one row never overlap and respect the node gap", () => {
  const layout = layoutGenerations({
    nodeIds: ["p", "a", "b", "c", "d", "e"],
    links: ["a", "b", "c", "d", "e"].map((id) => descent("p", id)),
    nodeGap: 120,
  });
  for (const row of rows(layout).values()) {
    const xs = row.map((node) => node.x).sort((a, b) => a - b);
    for (let index = 1; index < xs.length; index += 1) {
      assert.ok(xs[index] - xs[index - 1] >= 120 - 1e-9, `gap ${xs[index] - xs[index - 1]}`);
    }
  }
});

test("a parent is centred over its children", () => {
  const layout = layoutGenerations({
    nodeIds: ["p", "a", "b", "c"],
    links: [descent("p", "a"), descent("p", "b"), descent("p", "c")],
  });
  const mean = (layout.get("a").x + layout.get("b").x + layout.get("c").x) / 3;
  assert.ok(Math.abs(layout.get("p").x - mean) < 1e-9);
});

test("separate families are placed side by side without overlapping", () => {
  const layout = layoutGenerations({
    nodeIds: ["a", "a1", "a2", "b", "b1"],
    links: [descent("a", "a1"), descent("a", "a2"), descent("b", "b1")],
    nodeGap: 100,
  });
  const familyA = ["a", "a1", "a2"].map((id) => layout.get(id).x);
  const familyB = ["b", "b1"].map((id) => layout.get(id).x);
  assert.ok(Math.max(...familyA) < Math.min(...familyB) || Math.max(...familyB) < Math.min(...familyA));
});

test("a cycle in the descent links terminates and still ranks every node", () => {
  const layout = layoutGenerations({
    nodeIds: ["a", "b", "c"],
    links: [descent("a", "b"), descent("b", "c"), descent("c", "a")],
  });
  assert.equal(layout.size, 3);
  for (const position of layout.values()) assert.ok(Number.isFinite(position.x) && Number.isFinite(position.y));
});

test("links that mention unknown nodes are ignored and the result is deterministic", () => {
  const input = {
    nodeIds: ["a", "b"],
    links: [descent("a", "b"), descent("a", "ghost")],
  };
  const first = layoutGenerations(input);
  const second = layoutGenerations(input);
  assert.equal(first.size, 2);
  assert.deepEqual([...first], [...second]);
});

test("a node with no links still gets a position", () => {
  const layout = layoutGenerations({ nodeIds: ["solo"], links: [] });
  assert.deepEqual(layout.get("solo"), { x: 0, y: 0, rank: 0 });
});

test("a partner with children of their own joins the other partner's generation", () => {
  const layout = layoutGenerations({
    nodeIds: ["gran", "carlos", "reyna", "kid"],
    links: [
      descent("gran", "carlos"),
      peer("carlos", "reyna"),
      descent("carlos", "kid"),
      descent("reyna", "kid"),
    ],
  });
  assert.equal(layout.get("reyna").rank, layout.get("carlos").rank);
  assert.equal(layout.get("kid").rank, layout.get("carlos").rank + 1);
});

test("a child of several unrelated parents is centred under them", () => {
  const layout = layoutGenerations({
    nodeIds: ["a", "b", "c", "firm"],
    links: [descent("a", "firm"), descent("b", "firm"), descent("c", "firm")],
    nodeGap: 100,
  });
  const mean = (layout.get("a").x + layout.get("b").x + layout.get("c").x) / 3;
  assert.ok(Math.abs(layout.get("firm").x - mean) < 1e-9, `firm ${layout.get("firm").x} vs ${mean}`);
});

test("centring a shared child never makes a row overlap", () => {
  const layout = layoutGenerations({
    nodeIds: ["a", "b", "x", "y", "firm"],
    links: [descent("a", "firm"), descent("b", "firm"), descent("a", "x"), descent("b", "y")],
    nodeGap: 100,
  });
  const row = [...layout.values()].filter((position) => position.rank === 1).map((position) => position.x).sort((p, q) => p - q);
  for (let index = 1; index < row.length; index += 1) assert.ok(row[index] - row[index - 1] >= 100 - 1e-9);
});
