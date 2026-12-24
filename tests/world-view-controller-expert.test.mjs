import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { WorldViewRuntimeController } from "../site/world/world-view-controller.ts";
import {
  loadWorldDagExpertEngine,
  worldDagExpertEngineLoaded,
} from "../src/layout/world-dag-layout.ts";
import {
  createProjectedWorldEdge,
  createProjectedWorldInstance,
  createWorldProjection,
  worldInstanceId,
} from "../src/projection/world-projection.ts";

function projection() {
  const place = { placeId: "stockholm", longitude: 18, latitude: 59, influence: 1 };
  const [a, b, c] = ["a", "b", "c"].map((name) =>
    createProjectedWorldInstance({
      id: worldInstanceId(name, "meeting"),
      canonicalId: name,
      occurrenceId: "meeting",
      geographicAnchors: [place],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
    }),
  );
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

function controllerWithCalls() {
  const calls = [];
  const surface = {
    setProjection() {},
    previewProjection() {},
    setRelationshipRoutes() {},
    setTemporalWindow() {},
    setSelection() {},
    getCamera: () => ({ longitude: 0, latitude: 0, zoom: 1, bearing: 0, pitch: 0 }),
    setCamera() {},
    pick: () => null,
    getCapabilities: () => ({ globe: true, depthPicking: true, directNodeDrag: true }),
    refresh() {},
    destroy() {},
  };
  const backend = {
    setScene: (scene) => calls.push(scene),
    setPin() {},
    setTuning() {},
    apply() {},
    stop() {},
    step() {},
    getDiagnostics: () => ({ running: false, settled: true, energy: 0, iteration: 0 }),
    destroy() {},
  };
  return { calls, controller: new WorldViewRuntimeController({ surface, forceBackend: backend }) };
}

test("a layout asked for before the expert engine loads is arranged again when it arrives", async () => {
  const { calls, controller } = controllerWithCalls();
  controller.setProjection(projection());
  assert.equal(worldDagExpertEngineLoaded(), false, "the default path must not load the engine");

  controller.reorganizeDag({ coordinate: "quad" });
  const scenesBefore = calls.length;
  await loadWorldDagExpertEngine();
  assert.ok(calls.length > scenesBefore, "the controller arranges again once the engine arrives");
  controller.destroy();
});

test("a destroyed controller ignores the engine arriving", async () => {
  const { calls, controller } = controllerWithCalls();
  controller.setProjection(projection());
  controller.destroy();
  const scenes = calls.length;
  await loadWorldDagExpertEngine();
  assert.equal(calls.length, scenes);
});
