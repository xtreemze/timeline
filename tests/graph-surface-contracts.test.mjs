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
