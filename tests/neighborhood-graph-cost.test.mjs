import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { TimelineGraph } from "../site/timeline-graph.ts";

function project(count) {
  return {
    entities: Array.from({ length: count }, (_, i) => ({ id: `e${i}`, type: "person", name: `E${i}` })),
    relationships: Array.from({ length: count }, (_, i) => ({
      id: `r${i}`,
      subjectId: `e${i}`,
      objectId: `e${(i + 1) % count}`,
      predicate: "meets",
      itemIds: [`i${i}`],
      attributes: { note: `n${i}` },
    })),
    items: Array.from({ length: count }, (_, i) => ({ id: `i${i}`, relationChanges: [] })),
  };
}

test("a focused neighbourhood only deep-copies the edges it returns", () => {
  globalThis.TimelineTemporal = {
    sortKey: Number,
    extentBounds: () => ({ locatable: false, start: 0, end: 0 }),
    normalizeExtent: (value) => value,
  };
  const input = project(200);
  const stringify = JSON.stringify;
  const run = (cache) => {
    let calls = 0;
    JSON.stringify = (...args) => {
      calls += 1;
      return stringify(...args);
    };
    let graph;
    try {
      for (let i = 0; i < 50; i += 1) {
        graph = TimelineGraph.neighborhoodGraph(input, `i${i}`, null, {
          depth: 1,
          limit: 28,
          ...(cache ? { cache } : {}),
        });
      }
    } finally {
      JSON.stringify = stringify;
    }
    return { calls, graph };
  };
  const cache = new Map();
  const plain = run(null).calls;
  const { calls, graph } = run(cache);
  assert.ok(graph.edges.some((edge) => edge.id === "i49" || edge.id === "r49"));
  assert.ok(calls < plain / 2, `${calls} deep copies with a shared cache vs ${plain} without`);

  const edge = graph.edges.find((candidate) => candidate.id === "r49");
  edge.properties.attributes.note = "mutated";
  graph.nodes[0].name = "mutated";
  const again = TimelineGraph.neighborhoodGraph(input, "i49", null, { depth: 1, limit: 28, cache });
  assert.notEqual(again.nodes[0].name, "mutated");
  assert.equal(again.edges.find((candidate) => candidate.id === "r49").properties.attributes.note, "n49");
});
