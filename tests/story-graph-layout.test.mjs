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
  assert.equal(storyGraphConfig({ extensions: { graph: { layout: "spiral", entityIds: ["a"] } } }), null);
  assert.equal(storyGraphConfig({ extensions: { graph: { layout: "generations", entityIds: [] } } }), null);
});

test("scoping keeps only the story's entities and the edges between them", () => {
  const scoped = scopeToStoryGraph(config, {
    nodes: [{ id: "gran" }, { id: "mum" }, { id: "stranger" }],
    edges: [
      { id: "e1", start: "gran", end: "mum", label: "parentOf" },
      { id: "e2", start: "mum", end: "stranger", label: "parentOf" },
    ],
  });
  assert.deepEqual(scoped.nodes.map((node) => node.id), ["gran", "mum"]);
  assert.deepEqual(scoped.edges.map((edge) => edge.id), ["e1"]);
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
  assert.deepEqual(scoped.edges.map((edge) => edge.id), ["e1"]);
});

test("members whose only relations are outside the time window drop out of the chart", () => {
  const scoped = scopeToStoryGraph(config, {
    nodes: [{ id: "gran" }, { id: "mum" }, { id: "kid" }],
    edges: [
      { id: "e1", start: "gran", end: "mum", label: "parentOf", temporalState: "timeless" },
      { id: "e2", start: "mum", end: "kid", label: "parentOf", temporalState: "inactive" },
    ],
  });
  assert.deepEqual(scoped.nodes.map((node) => node.id), ["gran", "mum"]);
  assert.deepEqual(scoped.edges.map((edge) => edge.id), ["e1"]);
});

test("the same relation recorded twice is drawn once, keeping the one that holds in the window", () => {
  const scoped = scopeToStoryGraph(config, {
    nodes: [{ id: "gran" }, { id: "mum" }],
    edges: [
      { id: "event-edge", start: "gran", end: "mum", label: "parentOf", temporalState: "inactive" },
      { id: "standing-edge", start: "gran", end: "mum", label: "parentOf", temporalState: "active" },
      { id: "event-edge-2", start: "gran", end: "mum", label: "parentOf", temporalState: "timeless" },
    ],
  });
  assert.deepEqual(scoped.edges.map((edge) => edge.id), ["standing-edge"]);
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
  const both = { ...config, entityIds: ["owner", "firm"], descent: ["owns"], descentInverse: ["manages"] };
  const scoped = scopeToStoryGraph(both, {
    nodes: [{ id: "owner" }, { id: "firm" }],
    edges: [
      { id: "m", start: "owner", end: "firm", label: "manages" },
      { id: "o", start: "owner", end: "firm", label: "owns" },
    ],
  });
  assert.deepEqual(scoped.edges.map((edge) => edge.id), ["o"]);
});

test("positions from scoped data keep the higher level on the upper row", () => {
  const both = { ...config, entityIds: ["owner", "firm", "manager"], descent: ["owns"], descentInverse: ["manages"] };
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
