import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { structureHarness, structureProjection } from "./support/deck-structure-harness.mjs";

test("structure auto-fit yields to explicit user camera ownership until recenter", () => {
  const h = structureHarness();
  try {
    h.surface.setProjection(structureProjection);
    assert.deepEqual(h.camera().target, [0, 80, 0]);
    h.props().onViewStateChange({ viewState: { target: [20, 15, 0], zoom: 2 } });
    const owned = h.camera();
    h.container.clientWidth = 350;
    h.surface.refreshLayout();
    h.surface.transitionProjection(structureProjection);
    assert.deepEqual(h.camera(), owned);
    h.surface.recenter();
    assert.deepEqual(h.camera().target, [0, 80, 0]);
    assert.notDeepEqual(h.camera(), owned);
  } finally {
    h.surface.destroy();
  }
});
