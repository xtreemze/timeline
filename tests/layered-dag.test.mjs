import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { layoutLayeredDag } from "../src/layout/layered-dag.ts";
import { layoutWorldDagExpert } from "../src/layout/world-dag-expert.ts";

function link(source, target) {
  return { source, target, data: `${source}>${target}` };
}

const unit = () => [10, 4];

function options(extra = {}) {
  return { gap: [2, 3], nodeSize: unit, decross: "two-layer", ...extra };
}

/** Deterministic pseudo-random DAGs so the comparison needs no fixtures. */
function randomDag(seed, size, density) {
  let state = seed;
  const next = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  const links = [["root", "n0"]];
  for (let node = 1; node < size; node += 1) {
    links.push(["root", `n${node}`]);
  }
  for (let source = 0; source < size; source += 1) {
    for (let target = source + 1; target < size; target += 1) {
      if (next() < density) links.push([`n${source}`, `n${target}`]);
    }
  }
  return links.map(([source, target]) => link(source, target));
}

test("layers follow the longest path and long links get one point per crossed layer", () => {
  const result = layoutLayeredDag([link("a", "b"), link("b", "c"), link("a", "c")], options());
  const y = (id) => result.positions.get(id).y;
  assert.ok(y("a") < y("b") && y("b") < y("c"));
  const long = result.links.find((entry) => entry.data === "a>c");
  assert.equal(long.points.length, 3, "source, one dummy layer, target");
  assert.deepEqual(long.points[0], [result.positions.get("a").x, y("a")]);
  assert.deepEqual(long.points[2], [result.positions.get("c").x, y("c")]);
});

test("nodes on a layer keep their box width plus the gap apart", () => {
  const result = layoutLayeredDag([link("r", "a"), link("r", "b"), link("r", "c")], options());
  const xs = ["a", "b", "c"].map((id) => result.positions.get(id).x).sort((l, r) => l - r);
  for (let index = 1; index < xs.length; index += 1) {
    assert.ok(xs[index] - xs[index - 1] >= 10 + 2 - 1e-9);
  }
  assert.ok(result.width >= 3 * 10 + 2 * 2 - 1e-9);
});

test("a cycle is rejected so callers break it first", () => {
  assert.throws(() => layoutLayeredDag([link("a", "b"), link("b", "a")], options()));
});

test("an empty graph has no size", () => {
  const result = layoutLayeredDag([], options());
  assert.equal(result.width, 0);
  assert.equal(result.height, 0);
});

test("the exact search never crosses more than the two-layer heuristic", () => {
  const crossings = segmentCrossings;
  for (let seed = 1; seed <= 12; seed += 1) {
    const links = randomDag(seed, 4, 0.5);
    const exact = layoutLayeredDag(links, options({ decross: "exact" }));
    const heuristic = layoutLayeredDag(links, options());
    assert.ok(crossings(exact) <= crossings(heuristic), `seed ${seed}`);
  }
});

test("the exact search declines large layers so callers can fall back", () => {
  const wide = [];
  for (let index = 0; index < 8; index += 1) wide.push(link("root", `w${index}`));
  assert.throws(() => layoutLayeredDag(wide, options({ decross: "exact" })));
});

function segmentCrossings(result) {
  const segments = [];
  for (const entry of result.links) {
    for (let index = 0; index + 1 < entry.points.length; index += 1) {
      segments.push([entry.points[index], entry.points[index + 1], entry.source, entry.target]);
    }
  }
  let count = 0;
  for (let left = 0; left < segments.length; left += 1) {
    for (let right = left + 1; right < segments.length; right += 1) {
      const [a0, a1, aSource, aTarget] = segments[left];
      const [b0, b1, bSource, bTarget] = segments[right];
      if (a0[1] !== b0[1] || aSource === bSource || aTarget === bTarget) continue;
      if ((a0[0] - b0[0]) * (a1[0] - b1[0]) < 0) count += 1;
    }
  }
  return count;
}

test("the default path keeps the layers and crossing quality of the d3-dag operators it replaces", () => {
  let ours = 0;
  let reference = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    const size = 3 + (seed % 14);
    const links = randomDag(seed, size, 0.18 + (seed % 5) * 0.06);
    const mine = layoutLayeredDag(links, options());
    const expected = layoutWorldDagExpert(links, {
      gap: [2, 3],
      nodeSize: unit,
      algorithm: "sugiyama",
      layering: "longest",
      decross: "two-layer",
      coordinate: "greedy",
    });
    assert.ok(Math.abs(mine.height - expected.height) < 1e-9, `height seed ${seed}`);
    for (const [id, position] of expected.positions) {
      assert.ok(
        Math.abs(mine.positions.get(id).y - position.y) < 1e-9,
        `${id} layer, seed ${seed}`,
      );
    }
    const mineCrossings = segmentCrossings(mine);
    const expectedCrossings = segmentCrossings(expected);
    assert.ok(mineCrossings <= expectedCrossings * 1.15 + 2, `crossings seed ${seed}`);
    ours += mineCrossings;
    reference += expectedCrossings;
  }
  assert.ok(ours <= reference * 1.05, `total crossings ${ours} vs ${reference}`);
});
