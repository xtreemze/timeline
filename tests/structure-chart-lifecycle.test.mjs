import assert from "node:assert/strict";
import { test, vi } from "vite-plus/test";

const orb = vi.hoisted(() => ({
  create: vi.fn(() => ({
    destroy: vi.fn(),
    setData: vi.fn(),
    transitionData: vi.fn(),
    updateTemporalEdges: vi.fn(),
    refreshLayout: vi.fn(),
    select: vi.fn(),
    clearSelection: vi.fn(),
    getMode: () => "test",
  })),
}));
vi.mock("../src/orb-graph-entry.js", () => ({ TimelineOrbGraph: orb }));

import { TemporalGraphView } from "../site/temporal-graph-view.ts";

function chartRoot() {
  const canvas = new EventTarget();
  const timeline = new EventTarget();
  const root = new EventTarget();
  root.querySelector = (selector) => (selector.includes(".story-chart-canvas") ? canvas : null);
  root.closest = () => ({
    querySelector: (selector) => (selector === ".timeline-surface" ? timeline : null),
  });
  root.dataset = {};
  return { root, timeline };
}

test("closing a chart disposes the graph surface exactly once and detaches timeline tracking", () => {
  const { root, timeline } = chartRoot();
  const add = vi.spyOn(timeline, "addEventListener");
  const remove = vi.spyOn(timeline, "removeEventListener");
  const view = TemporalGraphView.create(root);
  const instance = orb.create.mock.results.at(-1).value;
  assert.equal(add.mock.calls.length, 3);
  assert.equal(
    typeof view.destroy,
    "function",
    "a closed chart must release its renderer and gesture listeners",
  );
  view.destroy();
  view.destroy();
  assert.equal(instance.destroy.mock.calls.length, 1);
  assert.deepEqual(
    remove.mock.calls.map(([type, listener]) => [type, listener]),
    add.mock.calls.map(([type, listener]) => [type, listener]),
  );
  const next = TemporalGraphView.create(root);
  assert.notEqual(orb.create.mock.results.at(-1).value, instance);
  next.destroy();
});

test("a chart reflects canonical selection without focusing or rebuilding topology", () => {
  const { root } = chartRoot();
  const view = TemporalGraphView.create(root);
  const instance = orb.create.mock.results.at(-1).value;
  vi.stubGlobal("TimelineGraph", {
    graphForWindow: () => ({
      nodes: [{ id: "a" }, { id: "b" }],
      edges: [{ id: "r", start: "a", end: "b" }],
    }),
    neighborhoodGraph: () => ({ nodes: [], edges: [] }),
  });
  try {
    view.setModel({ entities: [{ id: "a" }, { id: "b" }] });
    assert.equal(
      typeof view.setSelection,
      "function",
      "the chart must consume shared canonical selection",
    );
    view.setSelection({ kind: "entity", id: "a" });
    assert.deepEqual(instance.select.mock.lastCall, ["node", "a"]);
    view.setSelection({ kind: "relationship", id: "r" });
    assert.deepEqual(instance.select.mock.lastCall, ["edge", "r"]);
    view.setSelection({ kind: "place", id: "some-place" });
    assert.equal(instance.clearSelection.mock.calls.length, 1);
    assert.equal(instance.setData.mock.calls.length, 1);
  } finally {
    view.destroy();
    vi.unstubAllGlobals();
  }
});

test("structure projection inherits map category and tag colors without overwriting authored styles", async () => {
  const { root } = chartRoot();
  const setProjection = vi.fn();
  const transitionProjection = vi.fn();
  const surface = {
    setProjection,
    transitionProjection,
    updateTemporalEdges: vi.fn(),
    setSelection: vi.fn(),
    getMode: () => "test",
    destroy: vi.fn(),
  };
  const view = TemporalGraphView.create(root, { create: () => surface });
  const graphData = {
    nodes: [
      { id: "a", properties: { attributes: { style: { fillColor: "#112233" } } } },
      { id: "b" },
      { id: "c" },
    ],
    edges: [
      { id: "r", start: "a", end: "b", label: "owns", temporalState: "active" },
      { id: "s", start: "b", end: "c", label: "owns", temporalState: "active" },
    ],
  };
  vi.stubGlobal("TimelineGraph", {
    graphForWindow: () => graphData,
    neighborhoodGraph: () => ({ nodes: [], edges: [] }),
  });
  const model = {
    entities: graphData.nodes,
    relationships: [
      { id: "r", itemIds: ["e"] },
      { id: "s", itemIds: ["f"] },
    ],
    items: [
      { id: "e", categoryId: "red", tags: [{ hue: 145 }] },
      { id: "f", categoryId: "blue" },
    ],
    categories: [
      { id: "red", color: "#b42318" },
      { id: "blue", color: "#2459aa" },
    ],
  };
  try {
    view.setStoryGraph({
      layout: "generations",
      entityIds: ["a", "b", "c"],
      descent: ["owns"],
      descentInverse: [],
      peer: [],
    });
    view.setModel(model);
    const [projection] = setProjection.mock.lastCall;
    const a = projection.nodes.find((node) => node.id === "a");
    const b = projection.nodes.find((node) => node.id === "b");
    const c = projection.nodes.find((node) => node.id === "c");
    const { occurrenceNodeSemanticStyle } = await import(
      "../src/presentation/occurrence-semantic-color.ts"
    );
    const inherited = occurrenceNodeSemanticStyle(["#b42318"], [145]);
    const blue = occurrenceNodeSemanticStyle(["#2459aa"], []);
    assert.deepEqual(a.attributes.style, {
      fillColor: "#112233",
      borderColor: inherited.borderColor,
    });
    assert.equal(b.attributes?.style, undefined, "conflicting hues fall back to the entity type");
    assert.deepEqual(c.attributes.style, blue);
    assert.equal(projection.edges[0].attributes.style.categoryColor, "#b42318");
    view.setModel({ ...model, categories: [{ id: "red", color: "#a56522" }, model.categories[1]] });
    assert.equal(
      transitionProjection.mock.lastCall[0].edges[0].attributes.style.categoryColor,
      "#a56522",
    );
  } finally {
    view.destroy();
    vi.unstubAllGlobals();
  }
});
