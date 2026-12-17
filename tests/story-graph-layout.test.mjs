import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import {
  scopeToStoryGraph,
  storyGraphConfig,
  storyGraphPositions,
} from "../src/layout/story-graph-layout.ts";

const config = {
  layout: "generations",
  entityIds: ["gran", "mum", "kid", "partner"],
  descent: ["parentOf"],
  descentInverse: ["childOf"],
  peer: ["partnerOf"],
};

test("a story opts into the generation layout through its graph extension", () => {
  const parsed = storyGraphConfig({
    id: "s",
    extensions: {
      graph: {
        layout: "generations",
        entityIds: ["a", "b", "a"],
        descent: ["parentOf"],
        peer: ["partnerOf"],
      },
    },
  });
  assert.deepEqual(parsed, {
    layout: "generations",
    entityIds: ["a", "b"],
    descent: ["parentOf"],
    descentInverse: [],
    peer: ["partnerOf"],
  });
});

test("stories without a valid graph extension keep the free graph", () => {
  assert.equal(storyGraphConfig(null), null);
  assert.equal(storyGraphConfig({ id: "s" }), null);
  assert.equal(
    storyGraphConfig({ extensions: { graph: { layout: "spiral", entityIds: ["a"] } } }),
    null,
  );
  assert.equal(
    storyGraphConfig({ extensions: { graph: { layout: "generations", entityIds: [] } } }),
    null,
  );
});

test("scoping keeps only the story's entities and the edges between them", () => {
  const scoped = scopeToStoryGraph(config, {
    nodes: [{ id: "gran" }, { id: "mum" }, { id: "stranger" }],
    edges: [
      { id: "e1", start: "gran", end: "mum", label: "parentOf" },
      { id: "e2", start: "mum", end: "stranger", label: "parentOf" },
    ],
  });
  assert.deepEqual(
    scoped.nodes.map((node) => node.id),
    ["gran", "mum"],
  );
  assert.deepEqual(
    scoped.edges.map((edge) => edge.id),
    ["e1"],
  );
});

test("descent, inverse descent and peer predicates decide the generations", () => {
  const positions = storyGraphPositions(config, {
    nodes: [{ id: "gran" }, { id: "mum" }, { id: "kid" }, { id: "partner" }],
    edges: [
      { id: "e1", start: "gran", end: "mum", label: "parentOf" },
      { id: "e2", start: "kid", end: "mum", label: "childOf" },
      { id: "e3", start: "mum", end: "partner", label: "partnerOf" },
    ],
  });
  assert.equal(positions.get("gran").rank, 0);
  assert.equal(positions.get("mum").rank, 1);
  assert.equal(positions.get("partner").rank, 1);
  assert.equal(positions.get("kid").rank, 2);
});

test("an entity without a kinship edge still gets a position", () => {
  const positions = storyGraphPositions(config, {
    nodes: [{ id: "gran" }, { id: "partner" }],
    edges: [],
  });
  assert.equal(positions.size, 2);
});

test("only the declared kinship predicates are drawn between the story's entities", () => {
  const scoped = scopeToStoryGraph(config, {
    nodes: [{ id: "gran" }, { id: "mum" }],
    edges: [
      { id: "e1", start: "gran", end: "mum", label: "parentOf" },
      { id: "e2", start: "gran", end: "mum", label: "names" },
    ],
  });
  assert.deepEqual(
    scoped.edges.map((edge) => edge.id),
    ["e1"],
  );
});

test("members whose only relations are outside the time window drop out of the chart", () => {
  const scoped = scopeToStoryGraph(config, {
    nodes: [{ id: "gran" }, { id: "mum" }, { id: "kid" }],
    edges: [
      { id: "e1", start: "gran", end: "mum", label: "parentOf", temporalState: "timeless" },
      { id: "e2", start: "mum", end: "kid", label: "parentOf", temporalState: "inactive" },
    ],
  });
  assert.deepEqual(
    scoped.nodes.map((node) => node.id),
    ["gran", "mum"],
  );
  assert.deepEqual(
    scoped.edges.map((edge) => edge.id),
    ["e1"],
  );
});

test("the same relation recorded twice is drawn once, keeping the one that holds in the window", () => {
  const scoped = scopeToStoryGraph(config, {
    nodes: [{ id: "gran" }, { id: "mum" }],
    edges: [
      { id: "event-edge", start: "gran", end: "mum", label: "parentOf", temporalState: "inactive" },
      {
        id: "standing-edge",
        start: "gran",
        end: "mum",
        label: "parentOf",
        temporalState: "active",
      },
      {
        id: "event-edge-2",
        start: "gran",
        end: "mum",
        label: "parentOf",
        temporalState: "timeless",
      },
    ],
  });
  assert.deepEqual(
    scoped.edges.map((edge) => edge.id),
    ["standing-edge"],
  );
});

test("an inverse descent edge is turned so every arrow points from the higher level to the lower one", () => {
  const scoped = scopeToStoryGraph(config, {
    nodes: [{ id: "gran" }, { id: "mum" }],
    edges: [{ id: "e1", start: "mum", end: "gran", label: "childOf" }],
  });
  assert.deepEqual(
    scoped.edges.map((edge) => [edge.start, edge.end]),
    [["gran", "mum"]],
  );
});

test("two nodes joined by two relations show one line, keeping the descent one", () => {
  const both = {
    ...config,
    entityIds: ["owner", "firm"],
    descent: ["owns"],
    descentInverse: ["manages"],
  };
  const scoped = scopeToStoryGraph(both, {
    nodes: [{ id: "owner" }, { id: "firm" }],
    edges: [
      { id: "m", start: "owner", end: "firm", label: "manages" },
      { id: "o", start: "owner", end: "firm", label: "owns" },
    ],
  });
  assert.deepEqual(
    scoped.edges.map((edge) => edge.id),
    ["o"],
  );
});

test("positions from scoped data keep the higher level on the upper row", () => {
  const both = {
    ...config,
    entityIds: ["owner", "firm", "manager"],
    descent: ["owns"],
    descentInverse: ["manages"],
  };
  const scoped = scopeToStoryGraph(both, {
    nodes: [{ id: "owner" }, { id: "firm" }, { id: "manager" }],
    edges: [
      { id: "o", start: "owner", end: "firm", label: "owns" },
      { id: "m", start: "manager", end: "firm", label: "manages" },
    ],
  });
  const positions = storyGraphPositions(both, scoped);
  assert.ok(positions.get("owner").y < positions.get("firm").y);
  assert.ok(positions.get("firm").y < positions.get("manager").y);
});

test("radial structures keep the hub at the origin and hold authored slots across time scopes", () => {
  const graph = {
    ...config,
    layout: "radial",
    centerId: "mum",
    descent: ["charges", "investigates"],
  };
  assert.deepEqual(storyGraphConfig({ extensions: { graph } }), graph);
  assert.equal(
    storyGraphConfig({ extensions: { graph: { ...graph, centerId: "stranger" } } }),
    null,
  );

  const full = storyGraphPositions(graph, {
    nodes: [{ id: "partner" }, { id: "kid" }, { id: "gran" }, { id: "mum" }],
    edges: [],
  });
  assert.deepEqual(full.get("mum"), { x: 0, y: 0, rank: 0 });
  const radius = Math.hypot(full.get("gran").x, full.get("gran").y);
  assert.ok(radius > 0);
  assert.ok(Math.abs(Math.hypot(full.get("kid").x, full.get("kid").y) - radius) < 1e-8);
  assert.ok(Math.abs(Math.hypot(full.get("partner").x, full.get("partner").y) - radius) < 1e-8);
  const filtered = storyGraphPositions(graph, { nodes: [{ id: "kid" }, { id: "mum" }], edges: [] });
  assert.deepEqual(filtered.get("kid"), full.get("kid"));
  assert.equal(filtered.has("partner"), false);
});

test("radial structures preserve distinct relationships between the same two entities", () => {
  const graph = {
    ...config,
    layout: "radial",
    centerId: "mum",
    descent: ["charges", "investigates"],
  };
  const scoped = scopeToStoryGraph(graph, {
    nodes: [{ id: "mum" }, { id: "kid" }, { id: "partner" }, { id: "stranger" }],
    edges: [
      { id: "charge", start: "mum", end: "kid", label: "charges" },
      { id: "inquiry", start: "mum", end: "kid", label: "investigates" },
      { id: "older", start: "mum", end: "partner", label: "charges", temporalState: "inactive" },
      { id: "outside", start: "mum", end: "stranger", label: "charges" },
    ],
  });
  assert.deepEqual(
    scoped.edges.map(({ id }) => id),
    ["charge", "inquiry"],
  );
  assert.deepEqual(
    scoped.nodes.map(({ id }) => id),
    ["mum", "kid"],
  );
});

test("parallel structure edges take separate lanes regardless of direction", async () => {
  const { parallelStructureEdgeLanes } = await import("../src/layout/story-graph-layout.ts");
  const lanes = parallelStructureEdgeLanes([
    { id: "p", start: "a", end: "b" },
    { id: "q", start: "b", end: "a" },
    { id: "r", start: "a", end: "c" },
  ]);
  assert.equal(lanes.get("p"), -0.5);
  assert.equal(lanes.get("q"), -0.5);
  assert.equal(lanes.get("r"), 0);
});

test("comparison scopes each structure separately and bridges the two rings with canonical shared nodes", () => {
  const graph = (centerId, member, predicate) => ({
    layout: "radial",
    centerId,
    entityIds: [centerId, member, "shared", "shared-company"],
    descent: [predicate],
    descentInverse: [],
    peer: [],
  });
  const comparison = {
    layout: "comparison",
    graphs: [graph("left", "left-only", "charges"), graph("right", "right-only", "investigates")],
  };
  const data = {
    nodes: ["left", "right", "left-only", "right-only", "shared", "shared-company"].map((id) => ({
      id,
    })),
    edges: [
      { id: "lr", start: "left", end: "left-only", label: "charges" },
      { id: "rr", start: "right", end: "right-only", label: "investigates" },
      { id: "ls", start: "left", end: "shared", label: "charges" },
      { id: "rs", start: "right", end: "shared", label: "investigates" },
      { id: "lc", start: "left", end: "shared-company", label: "charges" },
      { id: "rc", start: "right", end: "shared-company", label: "investigates" },
      { id: "cross", start: "left-only", end: "right-only", label: "charges" },
      { id: "wrong", start: "left", end: "shared", label: "investigates" },
    ],
  };
  const scoped = scopeToStoryGraph(comparison, data);
  assert.deepEqual(
    scoped.edges.map(({ id }) => id),
    ["lr", "rr", "ls", "rs", "lc", "rc"],
  );
  assert.equal(scoped.nodes.filter(({ id }) => id === "shared").length, 1);
  const positions = storyGraphPositions(comparison, scoped);
  assert.ok(positions.get("left").x < positions.get("shared").x);
  assert.ok(positions.get("shared").x < positions.get("right").x);
  assert.notEqual(positions.get("shared").y, positions.get("shared-company").y);
  assert.ok(positions.get("left-only").x < positions.get("shared").x);
  assert.ok(positions.get("right-only").x > positions.get("shared").x);
  assert.equal(positions.get("left").y, positions.get("right").y);
  const later = {
    nodes: scoped.nodes.filter(({ id }) => id !== "shared-company"),
    edges: scoped.edges.slice(0, 4),
  };
  assert.deepEqual(storyGraphPositions(comparison, later).get("shared"), positions.get("shared"));

  const third = {
    ...config,
    entityIds: ["ancestor", "shared"],
    descent: ["parents"],
    descentInverse: [],
    peer: [],
  };
  const multi = { ...comparison, graphs: [...comparison.graphs, third] };
  const multiScope = scopeToStoryGraph(multi, {
    nodes: [...data.nodes, { id: "ancestor" }],
    edges: [...data.edges, { id: "parents", start: "ancestor", end: "shared", label: "parents" }],
  });
  const multiPositions = storyGraphPositions(multi, multiScope);
  assert.equal(multiPositions.size, multiScope.nodes.length);
  assert.equal(multiPositions.get("shared").x, 0);
  assert.ok(multiScope.edges.some(({ id }) => id === "parents"));
  assert.notDeepEqual(multiPositions.get("ancestor"), multiPositions.get("left"));
});
