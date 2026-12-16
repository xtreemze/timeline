import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { DECK_WORLD_LAYER_IDS } from "../site/world/deck-world-surface.ts";
import { structureHarness, structureProjection } from "./support/deck-structure-harness.mjs";

test("deck structure surface renders canonical hierarchy positions and relationship endpoints", () => {
  const h = structureHarness();
  try {
    h.surface.setProjection(structureProjection);
    const nodes = h.layer(DECK_WORLD_LAYER_IDS.entityIcons).data;
    const edges = h.layer(DECK_WORLD_LAYER_IDS.relationships).data;
    assert.deepEqual(
      nodes.map(({ id, position }) => ({ id, position })),
      [
        { id: "alice", position: [0, 0, 0] },
        { id: "bob", position: [0, 160, 0] },
      ],
    );
    assert.deepEqual(
      edges.map(({ id, path }) => ({ id, path })),
      [
        {
          id: "rel-1",
          path: [
            [0, 0, 0],
            [0, 160, 0],
          ],
        },
      ],
    );
    assert.equal(h.surface.getMode(), "deck.gl hierarchy");
    assert.equal(h.surface.getSimulationState().running, false);
  } finally {
    h.surface.destroy();
  }
});

test("deck structure temporal updates and transitions retain canonical identities and remove inactive paths", () => {
  const h = structureHarness();
  try {
    h.surface.setProjection(structureProjection);
    h.surface.updateTemporalEdges([{ ...structureProjection.edges[0], temporalState: "inactive" }]);
    assert.equal(h.layer(DECK_WORLD_LAYER_IDS.relationships).data.length, 0);
    assert.equal(h.layer(DECK_WORLD_LAYER_IDS.entityIcons).data.length, 2);
    h.surface.transitionProjection({
      ...structureProjection,
      positions: new Map([
        ["alice", { x: 40, y: -50 }],
        ["bob", { x: 90, y: 100 }],
      ]),
    });
    const [edge] = h.layer(DECK_WORLD_LAYER_IDS.relationships).data;
    assert.equal(edge.id, "rel-1");
    assert.deepEqual(edge.path, [
      [40, -50, 0],
      [90, 100, 0],
    ]);
    h.surface.transitionProjection({
      ...structureProjection,
      nodes: [structureProjection.nodes[0]],
    });
    assert.equal(
      h.layer(DECK_WORLD_LAYER_IDS.relationships).data.length,
      0,
      "missing endpoints hide edges",
    );
  } finally {
    h.surface.destroy();
  }
});

test("deck structure selection uses canonical identities and does not change topology", () => {
  const h = structureHarness();
  try {
    h.surface.setProjection(structureProjection);
    h.surface.setSelection({ kind: "entity", id: "alice" });
    assert.equal(h.layer(DECK_WORLD_LAYER_IDS.entityIcons).data[0].selected, true);
    assert.equal(h.events.length, 0, "programmatic selection must not echo");
    h.props().onClick({ object: { kind: "relationship", id: "rel-1" } });
    assert.deepEqual(h.events.at(-1), {
      kind: "selection-changed",
      selection: { kind: "relationship", id: "rel-1" },
    });
    assert.equal(h.layer(DECK_WORLD_LAYER_IDS.relationships).data[0].selected, true);
    h.props().onClick({ object: null });
    assert.deepEqual(h.events.at(-1), { kind: "selection-cleared" });
    assert.equal(h.layer(DECK_WORLD_LAYER_IDS.entityIcons).data.length, 2);
  } finally {
    h.surface.destroy();
  }
});

test("structure surface finalizes its renderer and camera diagnostics on disposal", () => {
  const h = structureHarness();
  h.surface.setProjection(structureProjection);
  h.surface.destroy();
  h.surface.destroy();
  assert.equal(h.finalizations(), 1);
  assert.equal(h.container.dataset.structureCamera, undefined);
  assert.equal(h.container.dataset.worldSpatialMode, undefined);
});

test("dense structure nodes spread at screen scale without changing generation rows or edge endpoints", () => {
  const h = structureHarness();
  try {
    const projection = {
      nodes: [
        { id: "a", label: "A", kind: "person" },
        { id: "b", label: "B", kind: "organization" },
        { id: "c", label: "C", kind: "person" },
      ],
      edges: [{ id: "rel", sourceId: "a", targetId: "c", label: "owns" }],
      positions: new Map([
        ["a", { x: 0, y: 0 }],
        ["b", { x: 10, y: 0 }],
        ["c", { x: 0, y: 30 }],
      ]),
    };
    h.surface.setProjection(projection);
    const nodes = () => h.layer(DECK_WORLD_LAYER_IDS.entityIcons).data;
    const points = nodes();
    assert.deepEqual(points.map((node) => node.position[1]), [0, 0, 30]);
    const scale = 2 ** h.camera().zoom;
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const a = points[i].position;
        const b = points[j].position;
        assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) * scale >= 44, "markers must not overlap");
      }
    }
    assert.deepEqual(h.layer(DECK_WORLD_LAYER_IDS.relationships).data[0].path, [
      points[0].position, points[2].position,
    ]);
    const before = points.map((node) => [...node.position]);
    h.surface.setSelection({ kind: "entity", id: "a" });
    assert.deepEqual(nodes().map((node) => node.position), before, "selection must not reflow nodes");
    for (let i = 0; i < 6; i++) h.surface.zoomIn();
    assert.deepEqual(nodes().map((node) => node.position), [[0, 0, 0], [10, 0, 0], [0, 30, 0]]);
    assert.deepEqual([...projection.positions.values()], [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 30 }]);
  } finally {
    h.surface.destroy();
  }
});

test("dragging a structure node pushes its neighbor aside without moving the held node or the camera", async () => {
  const priorElement = globalThis.Element;
  globalThis.Element = class {};
  const h = structureHarness(() => ({ object: { kind: "entity", id: "alice" } }));
  const pointer = (type, x, y) => h.container.dispatchEvent(Object.assign(new Event(type), {
    button: 0, pointerId: 1, clientX: x, clientY: y,
  }));
  const nodes = () => h.layer(DECK_WORLD_LAYER_IDS.entityIcons).data;
  try {
    h.surface.setProjection({
      ...structureProjection,
      positions: new Map([["alice", { x: 0, y: 0 }], ["bob", { x: 80, y: 0 }]]),
    });
    const camera = h.camera();
    pointer("pointerdown", 250, 200);
    await new Promise((resolve) => setTimeout(resolve, 450));
    assert.equal(h.container.dataset.worldTouchDrag, "active");
    pointer("pointermove", 330, 200);
    const [alice, bob] = nodes();
    assert.deepEqual(alice.position, [80, 0, 0], "held marker follows the pointer");
    assert.equal(bob.position[1], 0);
    assert.ok(Math.abs(bob.position[0] - alice.position[0]) >= 44, "neighbor yields to held marker");
    assert.deepEqual(h.camera(), camera);
    pointer("pointerup", 330, 200);
    assert.equal(h.container.dataset.worldTouchDrag, undefined);
    h.surface.setSelection(null);
    assert.deepEqual(nodes().map((node) => node.position), [alice.position, bob.position], "release and redraw keep the drop");
  } finally {
    h.surface.destroy();
    if (priorElement === undefined) delete globalThis.Element;
    else globalThis.Element = priorElement;
  }
});
