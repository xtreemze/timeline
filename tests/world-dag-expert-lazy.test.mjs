import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import {
  createWorldDagLayout,
  loadWorldDagExpertEngine,
  onWorldDagExpertEngineLoaded,
  worldDagExpertEngineLoaded,
  worldDagExpertFallbackCount,
  worldDagLayoutNeedsExpertEngine,
} from "../src/layout/world-dag-layout.ts";
import {
  createProjectedWorldEdge,
  createProjectedWorldInstance,
  createWorldProjection,
  worldInstanceId,
} from "../src/projection/world-projection.ts";

// Every test file gets a fresh module registry, so the expert engine starts
// unloaded here. The order of these tests matters.
const place = { placeId: "place", longitude: 18, latitude: 59, influence: 1 };

function instance(name) {
  return createProjectedWorldInstance({
    id: worldInstanceId(name, `occ-${name}`),
    canonicalId: name,
    occurrenceId: `occ-${name}`,
    geographicAnchors: [place],
    temporalWeight: 1,
    visualWeight: 0.5,
    retained: false,
  });
}

function chain() {
  const [a, b, c] = ["a", "b", "c"].map(instance);
  const edge = (id, source, target) =>
    createProjectedWorldEdge({
      id,
      sourceInstanceId: source.id,
      targetInstanceId: target.id,
      temporalWeight: 1,
      visible: true,
      retained: false,
    });
  return createWorldProjection({
    instances: [a, b, c],
    edges: [edge("ab", a, b), edge("bc", b, c), edge("ac", a, c)],
  });
}

test("the default chart path and exact decrossing never load the expert engine", () => {
  const projection = chain();
  for (const strategy of [
    "longest-auto-greedy",
    "longest-opt-greedy",
    "longest-two-layer-greedy",
  ]) {
    const layout = createWorldDagLayout(projection, { reorganize: true, strategy });
    assert.equal(layout.targets.length, 3);
  }
  assert.equal(worldDagExpertEngineLoaded(), false);
  assert.equal(worldDagExpertFallbackCount(), 0);
});

test("settings outside the default path are recognised as expert choices", () => {
  assert.equal(worldDagLayoutNeedsExpertEngine({}), false);
  assert.equal(
    worldDagLayoutNeedsExpertEngine({ algorithm: "sugiyama", coordinate: "greedy" }),
    false,
  );
  assert.equal(worldDagLayoutNeedsExpertEngine({ algorithm: "grid" }), true);
  assert.equal(worldDagLayoutNeedsExpertEngine({ algorithm: "zherebko" }), true);
  assert.equal(worldDagLayoutNeedsExpertEngine({ coordinate: "quad" }), true);
  assert.equal(worldDagLayoutNeedsExpertEngine({ strategy: "simplex-two-layer-greedy" }), true);
});

test("an expert choice made before the engine arrives still lays out, then arranges again on arrival", async () => {
  const projection = chain();
  const early = createWorldDagLayout(projection, { reorganize: true, coordinate: "quad" });
  assert.equal(early.targets.length, 3, "the default path stands in while the engine loads");
  const fallbacks = worldDagExpertFallbackCount();
  assert.ok(fallbacks > 0);

  const arrived = new Promise((resolve) => onWorldDagExpertEngineLoaded(resolve));
  await loadWorldDagExpertEngine();
  await arrived;
  assert.equal(worldDagExpertEngineLoaded(), true);

  const later = createWorldDagLayout(projection, { reorganize: true, coordinate: "quad" });
  assert.equal(later.targets.length, 3);
  assert.equal(worldDagExpertFallbackCount(), fallbacks, "no fallback once the engine is loaded");
});
