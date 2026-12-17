import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import * as layout from "../src/layout/story-graph-layout.ts";

const action = (
  id,
  subjectId,
  objectId,
  itemIds = ["hearing"],
  predicate = "summons",
  placeId = "hall",
) => ({
  id,
  subjectId,
  objectId,
  itemIds,
  predicate,
  placeId,
});
const actions = [
  action("a", "council", "sage"),
  action("b", "knight", "council", ["hearing"], "petitions"),
  action("c", "council", "merchant"),
];
const infer = (relationships, options = {}) =>
  layout.inferFocusedRadialGraph?.({
    occurrenceIds: ["hearing"],
    relationships,
    ...options,
  }) ?? null;

test("a fictional council hearing derives a radial center from distinct neighbours, independent of direction and input order", () => {
  const graph = infer(actions);
  assert.equal(graph?.layout, "radial");
  assert.equal(graph.centerId, "council");
  assert.deepEqual(graph.entityIds, ["council", "knight", "merchant", "sage"]);
  assert.deepEqual(graph.relationshipIds, ["a", "b", "c"]);
  assert.deepEqual(infer([...actions].reverse()), graph);
  assert.deepEqual(
    layout
      .storyGraphPositions(graph, {
        nodes: graph.entityIds.map((id) => ({ id })),
        edges: [],
      })
      .get("council"),
    { x: 0, y: 0, rank: 0 },
  );
});

test("comparison scopes allow a dominant connected hub but preserve non-hub and parallel actions", () => {
  const graph = infer(
    [
      ...actions,
      action("d", "council", "scribe", ["review"]),
      action("e", "sage", "knight", ["review"]),
    ],
    {
      occurrenceIds: ["hearing", "review"],
    },
  );
  assert.equal(graph?.centerId, "council");
  assert.deepEqual(graph.relationshipIds, ["a", "b", "c", "d", "e"]);
  assert.equal(
    infer([...actions, action("parallel", "council", "sage")])?.relationshipIds.length,
    4,
  );
});

test("journeys, multiple places, weak hubs, disconnected actions and parallel-only ties stay geographic", () => {
  assert.equal(infer(actions, { geographicPriority: true }), null);
  assert.equal(
    infer([...actions, action("d", "council", "scribe", ["hearing"], "summons", "tower")]),
    null,
  );
  assert.equal(infer(actions, { placeIds: ["hall", "road"] }), null);
  assert.equal(infer([actions[0], action("other", "council", "sage")]), null);
  assert.equal(
    infer([...actions, action("d", "council", "scribe"), action("e", "bard", "guard")]),
    null,
  );
  assert.equal(
    infer([
      action("a", "a", "b"),
      action("b", "b", "c"),
      action("c", "c", "d"),
      action("d", "d", "a"),
    ]),
    null,
  );
});

test("radial event scope excludes unrelated same-predicate edges, retaining canonical direction and temporal filtering", () => {
  const graph = infer([...actions, action("extra", "council", "sage", ["other"])]);
  assert.ok(graph);
  const edges = [...actions, action("extra", "council", "sage", ["other"])].map((r) => ({
    id: r.id,
    start: r.subjectId,
    end: r.objectId,
    label: r.predicate,
    temporalState: r.id === "c" ? "inactive" : "active",
  }));
  const scoped = layout.scopeToStoryGraph(graph, {
    nodes: graph.entityIds.map((id) => ({ id })),
    edges,
  });
  assert.deepEqual(
    scoped.edges.map((e) => e.id),
    ["a", "b"],
  );
  assert.equal(scoped.edges[1].start, "knight");
  assert.equal(scoped.edges[1].end, "council");
  const inactive = layout.scopeToStoryGraph(graph, {
    nodes: graph.entityIds.map((id) => ({ id })),
    edges: edges.map((edge) => ({ ...edge, temporalState: "inactive" })),
  });
  assert.deepEqual(inactive.nodes, []);
  assert.deepEqual(inactive.edges, []);
});

test("the public-domain fantasy sample exercises radial and geographic defaults without special cases", async () => {
  const { TimelineSampleCase } = await import("../site/sample-case.ts");
  const { items, relationships } = TimelineSampleCase;
  const graph = layout.inferFocusedRadialGraph({
    occurrenceIds: ["cinderella-coach-created"],
    relationships,
  });
  assert.equal(graph?.layout, "radial");
  assert.match(
    TimelineSampleCase.entities.find((entity) => entity.id === graph.centerId)?.name ?? "",
    /Fairy Godmother/i,
  );
  assert.equal(
    layout.inferFocusedRadialGraph({
      occurrenceIds: items.map((item) => item.id),
      relationships,
    }),
    null,
  );
});
