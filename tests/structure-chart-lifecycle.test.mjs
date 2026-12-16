import assert from "node:assert/strict";
import { test, vi } from "vite-plus/test";

const factory = {
  create: vi.fn(() => ({
    destroy: vi.fn(),
    setProjection: vi.fn(),
    transitionProjection: vi.fn(),
    updateTemporalEdges: vi.fn(),
    refreshLayout: vi.fn(),
    setSelection: vi.fn(),
    getMode: () => "test",
  })),
};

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
  const view = TemporalGraphView.create(root, factory);
  const instance = factory.create.mock.results.at(-1).value;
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
  const next = TemporalGraphView.create(root, factory);
  assert.notEqual(factory.create.mock.results.at(-1).value, instance);
  next.destroy();
});

test("a chart reflects canonical selection without focusing or rebuilding topology", () => {
  const { root } = chartRoot();
  const view = TemporalGraphView.create(root, factory);
  const instance = factory.create.mock.results.at(-1).value;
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
    assert.deepEqual(instance.setSelection.mock.lastCall, [{ kind: "entity", id: "a" }]);
    view.setSelection({ kind: "relationship", id: "r" });
    assert.deepEqual(instance.setSelection.mock.lastCall, [{ kind: "relationship", id: "r" }]);
    view.setSelection({ kind: "place", id: "some-place" });
    assert.deepEqual(instance.setSelection.mock.lastCall, [null]);
    assert.equal(instance.setProjection.mock.calls.length, 1);
  } finally {
    view.destroy();
    vi.unstubAllGlobals();
  }
});

test("structure projection preserves node style but relationship hue is independent of category", async () => {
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
      {
        id: "r", start: "a", end: "b", label: "owns", temporalState: "active",
        properties: { attributes: { label: "owns a controlling interest in" } },
      },
      {
        id: "s", start: "c", end: "b", label: "manages", temporalState: "active",
        properties: { attributes: { label: "serves as manager of", inverseLabel: "has as manager" } },
      },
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
      descentInverse: ["manages"],
      peer: [],
    });
    view.setModel(model);
    const [projection] = setProjection.mock.lastCall;
    assert.equal(projection.edges[0].label, "owns a controlling interest in");
    assert.equal(projection.edges[0].predicate, "owns");
    assert.ok(projection.positions.get("a").y < projection.positions.get("b").y);
    assert.equal(projection.edges[1].sourceId, "b");
    assert.equal(projection.edges[1].targetId, "c");
    assert.equal(projection.edges[1].label, "has as manager");
    assert.equal(projection.edges[1].predicate, "manages");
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
    assert.equal(projection.edges[0].attributes?.style?.categoryColor, undefined);
    view.setModel({ ...model, categories: [{ id: "red", color: "#a56522" }, model.categories[1]] });
    assert.equal(
      transitionProjection.mock.calls.length,
      0,
      "category-only changes must not cause an edge style transition when node styles are unchanged",
    );
  } finally {
    view.destroy();
    vi.unstubAllGlobals();
  }
});
