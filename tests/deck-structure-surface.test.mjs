import assert from "node:assert/strict";
import { test, vi } from "vite-plus/test";
import { DeckStructureSurface, fitStructureCamera } from "../site/world/deck-structure-surface.ts";
import {
  planarEdgeArrowhead,
  WORLD_EDGE_ARROW_LENGTH_PX,
} from "../src/layout/world-semantic-presentation.ts";

test("short landscape structure fits reserve most of the canvas for generation rows", () => {
  const camera = fitStructureCamera([{ x: 0, y: 0 }, { x: 0, y: 170 }], 800, 110);
  const separation = 170 * 2 ** camera.zoom;
  assert.deepEqual(camera.target, [0, 85, 0]);
  assert.ok(separation >= 60, `generation separation: ${separation}px`);
  assert.ok(separation <= 110);
});

test("Cartesian hierarchy directions use the same fixed pixel head size across zooms", () => {
  for (const zoom of [-1, 0, 2]) {
    const path = planarEdgeArrowhead([0, 0, 0], [0, 200, 0], zoom, 20);
    assert.ok(path);
    const [wingA, apex, wingB] = path;
    assert.ok(apex[1] > wingA[1]);
    assert.equal(wingA[1], wingB[1]);
    assert.ok(Math.abs((apex[1] - wingA[1]) * 2 ** zoom - WORLD_EDGE_ARROW_LENGTH_PX) < 1e-8);
    assert.ok((200 - apex[1]) * 2 ** zoom >= 20);
  }
  assert.equal(planarEdgeArrowhead([0, 0, 0], [0, 0, 0], 0, 20), null);
});


test("a stationary hold can claim a node after its selected marker becomes pickable", () => {
  vi.useFakeTimers();
  vi.stubGlobal("Element", class {});
  const container = Object.assign(new EventTarget(), {
    dataset: {}, clientWidth: 400, clientHeight: 300,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  });
  const events = [];
  let markerReady = false;
  const deck = {
    setProps() {}, redraw() {}, finalize() {}, getViewports: () => [],
    pickObject: () => markerReady ? { object: { kind: "entity", id: "parent" } } : null,
  };
  const runtime = {
    createDeck: () => deck,
    createOrthographicView: (props) => props,
    createPathLayer: (props) => props,
    createIconLayer: (props) => props,
    createTextLayer: (props) => props,
  };
  const surface = new DeckStructureSurface(container, runtime, (event) => events.push(event));
  try {
    surface.setProjection({
      nodes: [{ id: "parent", label: "Parent", kind: "organization" }], edges: [],
      positions: new Map([["parent", { x: 0, y: 0 }]]),
    });
    container.dispatchEvent(Object.assign(new Event("pointerdown"), {
      button: 0, pointerId: 1, clientX: 200, clientY: 150,
    }));
    vi.advanceTimersByTime(100);
    markerReady = true;
    vi.advanceTimersByTime(350);
    assert.equal(container.dataset.worldTouchDrag, "active");
    assert.deepEqual(events.at(-1), {
      kind: "interaction-start", selection: { kind: "entity", id: "parent" },
      interaction: "long-press-drag",
    });
    container.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 1 }));
    assert.equal(container.dataset.worldTouchDrag, undefined);
  } finally {
    surface.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
