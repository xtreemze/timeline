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
