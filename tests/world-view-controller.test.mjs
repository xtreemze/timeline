import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import {
  WORLD_DRAG_LAYOUT_PUSH_INTERVAL_MS,
  WorldViewRuntimeController,
} from "../site/world/world-view-controller.ts";
import { resolveWorldRenderPosition } from "../src/layout/world-geographic-position.ts";
import {
  createProjectedWorldEdge,
  createProjectedWorldInstance,
  createWorldProjection,
  worldInstanceId,
} from "../src/projection/world-projection.ts";

function projection() {
  const alice = worldInstanceId("alice", "meeting");
  const bob = worldInstanceId("bob", "meeting");
  return createWorldProjection({
    instances: [
      createProjectedWorldInstance({
        id: alice,
        canonicalId: "alice",
        occurrenceId: "meeting",
        geographicAnchors: [
          {
            placeId: "stockholm",
            longitude: 18.0686,
            latitude: 59.3293,
            influence: 1,
          },
        ],
        temporalWeight: 1,
        visualWeight: 1,
        retained: false,
        visualAltitude: 1000,
      }),
      createProjectedWorldInstance({
        id: bob,
        canonicalId: "bob",
        occurrenceId: "meeting",
        geographicAnchors: [
          {
            placeId: "stockholm",
            longitude: 18.0686,
            latitude: 59.3293,
            influence: 1,
          },
        ],
        temporalWeight: 1,
        visualWeight: 1,
        retained: false,
        visualAltitude: 1000,
      }),
    ],
    edges: [
      createProjectedWorldEdge({
        id: "meeting",
        sourceInstanceId: alice,
        targetInstanceId: bob,
        temporalWeight: 1,
        visible: true,
        retained: false,
      }),
    ],
  });
}

function harness({
  settled = false,
  readback = false,
  emptyReadback = false,
  delta = false,
  gpuBridge = false,
  renderedPositions = null,
  renderedContinuity = null,
} = {}) {
  const calls = [];
  const diagnostics = { running: false, settled, energy: 0, iteration: 0 };
  let pin = null;
  let readbackReads = 0;

  const surface = {
    setProjection(value) {
      calls.push(["surface:projection", value]);
    },
    previewProjection(value) {
      calls.push(["surface:preview", value]);
    },
    setRelationshipRoutes(value) {
      calls.push(["surface:routes", value]);
    },
    setTemporalWindow(value) {
      calls.push(["surface:window", value]);
    },
    setSelection(value) {
      calls.push(["surface:selection", value]);
    },
    getCamera() {
      return { longitude: 0, latitude: 0, zoom: 1, bearing: 0, pitch: 0 };
    },
    setCamera() {},
    focusEntity() {},
    focusOccurrence() {},
    focusPlace() {},
    pick() {
      return null;
    },
    getCapabilities() {
      return {
        globe: true,
        depthPicking: true,
        directNodeDrag: true,
        gpuFiltering: false,
        localPrecisionMode: false,
      };
    },
    refresh() {
      calls.push(["surface:refresh"]);
    },
    destroy() {
      calls.push(["surface:destroy"]);
    },
  };

  if (delta) {
    surface.applyProjectionDelta = (value) => calls.push(["surface:delta", value]);
  }
  if (renderedPositions) {
    surface.getRenderedInstancePositions = () => renderedPositions;
  }
  if (renderedContinuity) {
    surface.getRenderedInstanceContinuity = () => renderedContinuity;
  }
  surface.setProjectionHandoffPresentation = (value) => calls.push(["surface:handoff", value]);
  surface.clearProjectionHandoffPresentation = () => calls.push(["surface:handoff-clear"]);

  const backend = {
    setScene(scene) {
      calls.push(["force:scene", scene]);
    },
    setPin(value) {
      pin = value;
      calls.push(["force:pin", value]);
    },
    setTuning(tuning, scope) {
      calls.push(["force:tuning", tuning, scope]);
    },
    apply(request) {
      diagnostics.running = request.reason !== "idle";
      if (request.reason === "idle") diagnostics.settled = true;
      calls.push(["force:apply", request]);
    },
    stop() {
      diagnostics.running = false;
      calls.push(["force:stop"]);
    },
    step(deltaMs) {
      diagnostics.iteration += 1;
      calls.push(["force:step", deltaMs]);
    },
    getDiagnostics() {
      return { ...diagnostics };
    },
    destroy() {
      calls.push(["force:destroy"]);
    },
  };

  const options = { surface, forceBackend: backend };
  if (readback) {
    options.layoutReadback = {
      read() {
        readbackReads += 1;
        if (emptyReadback) return [];
        const id = worldInstanceId("alice", "meeting");
        return [
          {
            instanceId: id,
            eastMeters: 100,
            northMeters: 50,
            visualAltitudeMeters: 1500,
          },
        ];
      },
    };
  }
  if (gpuBridge) {
    options.gpuLayoutBridge = {
      syncFrame() {
        calls.push(["gpu-layout:sync"]);
      },
      destroy() {
        calls.push(["gpu-layout:destroy"]);
      },
    };
  }

  return {
    calls,
    backend,
    surface,
    controller: new WorldViewRuntimeController(options),
    diagnostics,
    getPin: () => pin,
    getReadbackReads: () => readbackReads,
  };
}

test("projection updates feed force scene and WorldSurface from one revision", () => {
  const { calls, controller } = harness();
  const input = projection();

  controller.setProjection(input);

  assert.equal(controller.state().projectionRevision, 1);
  assert.equal(controller.state().hasProjection, true);
  assert.equal(calls[0][0], "force:scene");
  assert.equal(calls[1][0], "surface:routes");
  assert.ok(calls[1][1].length > 0, "local DAG route hints reach the renderer");
  assert.equal(calls[2][0], "force:apply");
  assert.deepEqual(calls[3], ["surface:projection", input]);
});

test("transient world projection previews update the surface without replacing force ownership", () => {
  const { calls, controller } = harness({ readback: true, delta: true });
  const committed = projection();
  const preview = createWorldProjection({
    instances: committed.instances.slice(0, 1),
    edges: [],
  });

  controller.setProjection(committed);
  calls.length = 0;

  controller.previewProjection(preview);

  assert.equal(
    controller.state().projectionRevision,
    1,
    "preview is not a committed projection revision",
  );
  assert.equal(
    calls.some(([name]) => name === "force:scene"),
    false,
    "timeline preview must not rebuild the D3 force scene",
  );
  assert.deepEqual(
    calls.find(([name]) => name === "surface:preview"),
    ["surface:preview", preview],
    "preview topology is rendered immediately",
  );
  assert.equal(
    controller.getRenderProjection().edges.length,
    committed.edges.length,
    "committed render projection remains authoritative for force state",
  );

  calls.length = 0;
  controller.step(60);
  assert.ok(
    calls.some(([name]) => name === "force:step"),
    "physics continues advancing during timeline preview",
  );
  assert.equal(
    calls.some(([name]) => name === "surface:delta"),
    false,
    "committed-force readback must not overwrite preview-only topology",
  );

  calls.length = 0;
  controller.setProjection(preview);
  assert.ok(
    calls.some(([name]) => name === "force:scene"),
    "settled timeline commit installs the new force scene once",
  );
  assert.ok(
    calls.some(([name]) => name === "surface:projection"),
    "preview lifecycle is committed through the normal surface projection path",
  );
});

test("committed temporal anchor changes preserve exact Deck presentation for force handoff", () => {
  const aliceId = worldInstanceId("alice", "meeting");
  const visiblePosition = Object.freeze({
    longitude: 18.2,
    latitude: 59.4,
    altitudeMeters: 3_100,
  });
  const offsetScale = 3.5;
  const floatMeters = 2_400;
  const renderedContinuity = new Map([
    [
      aliceId,
      Object.freeze({
        position: visiblePosition,
        offsetScale,
        floatMeters,
      }),
    ],
  ]);
  const { calls, controller } = harness({
    readback: true,
    delta: true,
    renderedContinuity,
  });
  const initial = projection();

  controller.setProjection(initial);
  controller.step(16);

  const next = createWorldProjection({
    instances: initial.instances.map((instance) =>
      instance.canonicalId === "alice"
        ? createProjectedWorldInstance({
            ...instance,
            geographicAnchors: [
              {
                placeId: "copenhagen",
                longitude: 12.5683,
                latitude: 55.6761,
                influence: 1,
              },
            ],
            temporalWeight: 0.75,
          })
        : instance,
    ),
    edges: initial.edges,
  });

  controller.setProjection(next);

  const after = controller.getRenderProjection();
  const afterAlice = after.instances.find((instance) => instance.canonicalId === "alice");
  const afterPosition = resolveWorldRenderPosition(afterAlice, offsetScale, floatMeters);
  assert.ok(afterPosition);
  assert.ok(Math.abs(afterPosition[0] - visiblePosition.longitude) < 1e-9);
  assert.ok(Math.abs(afterPosition[1] - visiblePosition.latitude) < 1e-9);
  assert.ok(Math.abs(afterPosition[2] - visiblePosition.altitudeMeters) < 1e-9);
  assert.equal(afterAlice.geographicAnchors[0].placeId, "copenhagen");
  assert.equal(afterAlice.temporalWeight, 0.75);

  const handoffCall = calls.filter(([name]) => name === "surface:handoff").at(-1);
  assert.equal(handoffCall?.[1], renderedContinuity);

  const latestScene = calls.filter(([name]) => name === "force:scene").at(-1)?.[1];
  const forceAlice = latestScene.nodes.find((node) => node.canonicalId === "alice");
  assert.equal(forceAlice.initialEastMeters, afterAlice.localOffset.eastMeters);
  assert.equal(forceAlice.initialNorthMeters, afterAlice.localOffset.northMeters);
  assert.equal(forceAlice.initialVisualAltitudeMeters, afterAlice.visualAltitude);
  assert.equal(
    forceAlice.targetVisualAltitudeMeters,
    next.instances.find((instance) => instance.canonicalId === "alice").visualAltitude,
  );
  assert.notEqual(
    forceAlice.initialVisualAltitudeMeters,
    forceAlice.targetVisualAltitudeMeters,
    "continuity altitude must seed the force without replacing the committed target",
  );

  const latestDelta = calls.filter(([name]) => name === "surface:delta").at(-1)?.[1];
  const handoffAlice = latestDelta.updatedInstances.find(
    (instance) => instance.canonicalId === "alice",
  );
  assert.deepEqual(handoffAlice.localOffset, afterAlice.localOffset);
});

test("runtime delegates temporal window and canonical selection to WorldSurface", () => {
  const { calls, controller } = harness();

  controller.setTemporalWindow({ start: 10, end: 20 });
  controller.setSelection({ kind: "entity", id: "alice" });

  assert.deepEqual(calls, [
    ["surface:window", { start: 10, end: 20 }],
    ["surface:selection", { kind: "entity", id: "alice" }],
  ]);
});

test("optional reference readback applies derived layout without changing source projection", () => {
  const { calls, controller } = harness({ readback: true });
  const input = projection();
  const before = JSON.stringify(input);

  controller.setProjection(input);
  controller.step(16);

  const output = controller.getRenderProjection();
  const alice = output.instances.find((instance) => instance.canonicalId === "alice");

  assert.deepEqual(alice.localOffset, { eastMeters: 100, northMeters: 50 });
  assert.equal(alice.visualAltitude, 1500);
  assert.equal(JSON.stringify(input), before);
  assert.equal(calls.at(-1)[0], "surface:projection");
});

test("CPU force readback applies incremental WorldSurface deltas", () => {
  const { calls, controller } = harness({ readback: true, delta: true });
  const input = projection();

  controller.setProjection(input);
  const projectionCallsBefore = calls.filter(([name]) => name === "surface:projection").length;
  controller.step(16);

  assert.equal(
    calls.filter(([name]) => name === "surface:projection").length,
    projectionCallsBefore,
    "force frames do not replace the whole projection",
  );
  const deltaCall = calls.find(([name]) => name === "surface:delta");
  assert.ok(deltaCall);
  assert.deepEqual(
    deltaCall[1].updatedInstances.map((instance) => instance.canonicalId),
    ["alice"],
  );
  assert.deepEqual(deltaCall[1].addedInstances, []);
  assert.deepEqual(deltaCall[1].removedInstanceIds, []);
  assert.deepEqual(deltaCall[1].addedEdges, []);
  assert.deepEqual(deltaCall[1].updatedEdges, []);
  assert.deepEqual(deltaCall[1].removedEdgeIds, []);
});

test("delta-capable CPU readback materializes a full render snapshot only on demand", () => {
  const { calls, controller } = harness({ readback: true, delta: true });
  controller.setProjection(projection());

  controller.step(16);
  const deltasAfterFirstPush = calls.filter(([name]) => name === "surface:delta").length;
  const output = controller.getRenderProjection();
  const alice = output.instances.find((instance) => instance.canonicalId === "alice");

  assert.deepEqual(alice.localOffset, { eastMeters: 100, northMeters: 50 });
  assert.equal(alice.visualAltitude, 1500);

  // The harness intentionally returns the same sparse sample again. A second
  // eligible push must be a no-op instead of invalidating the renderer.
  controller.step(50);
  assert.equal(calls.filter(([name]) => name === "surface:delta").length, deltasAfterFirstPush);
});

test("empty sparse CPU readback skips projection rebuild and renderer invalidation", () => {
  const { calls, controller } = harness({
    readback: true,
    emptyReadback: true,
    delta: true,
  });
  controller.setProjection(projection());

  const before = calls.length;
  controller.step(16);
  const afterStepCalls = calls.slice(before);

  assert.deepEqual(
    afterStepCalls.map(([name]) => name),
    ["force:step"],
  );
});

test("direct drag CPU readback is capped near 60 Hz on high-refresh frame steps", () => {
  assert.equal(WORLD_DRAG_LAYOUT_PUSH_INTERVAL_MS, 16);
  const { controller, getReadbackReads } = harness({ readback: true, delta: true });
  const input = projection();
  const alice = input.instances.find((instance) => instance.canonicalId === "alice");
  controller.setProjection(input);
  // Consume the initial eager layout push so the assertions below measure
  // steady-state high-refresh drag cadence rather than first-frame startup.
  controller.step(50);

  assert.equal(
    controller.beginNodeDrag(7, alice.id, {
      eastMeters: 10,
      northMeters: 20,
      visualAltitudeMeters: 1200,
    }),
    true,
  );

  const before = getReadbackReads();
  controller.step(8);
  assert.equal(
    getReadbackReads(),
    before,
    "the first 120 Hz half-frame advances physics without rebuilding world layers",
  );

  controller.step(8);
  assert.equal(
    getReadbackReads(),
    before + 1,
    "two 8 ms steps coalesce into one CPU layout push near the 60 Hz display cadence",
  );

  controller.releaseNodeDrag(7);
});

test("world drag lifecycle is coordinated with force pin and post-drop settling", () => {
  const { controller, getPin, diagnostics } = harness();
  const input = projection();
  const alice = input.instances.find((instance) => instance.canonicalId === "alice");

  controller.setProjection(input);

  assert.equal(
    controller.beginNodeDrag(7, alice.id, {
      eastMeters: 10,
      northMeters: 20,
      visualAltitudeMeters: 1200,
    }),
    true,
  );
  assert.equal(getPin().instanceId, alice.id);

  assert.equal(
    controller.updateNodeDrag(7, {
      eastMeters: 40,
      northMeters: 50,
      visualAltitudeMeters: 1300,
    }),
    true,
  );
  assert.equal(getPin().eastMeters, 40);

  assert.equal(controller.releaseNodeDrag(7), true);
  assert.equal(getPin(), null);
  assert.equal(controller.state().settlingDrag, true);

  diagnostics.settled = true;
  controller.step(16);

  assert.equal(controller.state().settlingDrag, false);
  assert.equal(controller.getInteractionCoordinator().snapshot().phase, "committed");
});

test("a fresh node drag can interrupt post-drop settling immediately", () => {
  const { controller } = harness();
  const input = projection();
  const alice = input.instances.find((instance) => instance.canonicalId === "alice");
  const bob = input.instances.find((instance) => instance.canonicalId === "bob");

  controller.setProjection(input);

  assert.equal(
    controller.beginNodeDrag(7, alice.id, {
      eastMeters: 10,
      northMeters: 20,
      visualAltitudeMeters: 1200,
    }),
    true,
  );
  assert.equal(controller.releaseNodeDrag(7), true);
  assert.equal(controller.state().settlingDrag, true);

  assert.equal(
    controller.beginNodeDrag(8, bob.id, {
      eastMeters: -15,
      northMeters: 30,
      visualAltitudeMeters: 1200,
    }),
    true,
    "input must not wait for the previous force settle",
  );
  assert.equal(controller.state().dragging, true);
  assert.equal(controller.state().settlingDrag, false);
  assert.equal(controller.getInteractionCoordinator().snapshot().pointerIds[0], 8);
});

test("GPU layout bridge advances render state without CPU projection rebuild", () => {
  const { calls, controller } = harness({ gpuBridge: true });
  const input = projection();
  controller.setProjection(input);
  const projectionCallsBefore = calls.filter(([name]) => name === "surface:projection").length;

  controller.step(16);

  const stepIndex = calls.findIndex(([name]) => name === "force:step");
  const bridgeIndex = calls.findIndex(([name]) => name === "gpu-layout:sync");
  const projectionCallsAfter = calls.filter(([name]) => name === "surface:projection").length;

  assert.ok(stepIndex >= 0);
  assert.ok(bridgeIndex > stepIndex);
  assert.equal(projectionCallsAfter, projectionCallsBefore);
  assert.equal(controller.getRenderProjection(), input);
});

test("CPU readback and GPU layout bridge cannot both own one frame", () => {
  assert.throws(
    () => harness({ readback: true, gpuBridge: true }),
    /mutually exclusive execution paths/,
  );
});

test("destroy is idempotent and shuts down bridge, force, and surface execution", () => {
  const { calls, controller } = harness({ gpuBridge: true });
  controller.setProjection(projection());
  controller.destroy();
  controller.destroy();
  assert.equal(
    controller.getRenderProjection(),
    null,
    "destroy releases committed projection snapshots",
  );
  assert.equal(controller.state().hasProjection, false);

  assert.equal(calls.filter(([name]) => name === "gpu-layout:destroy").length, 1);
  assert.equal(calls.filter(([name]) => name === "force:destroy").length, 1);
  assert.equal(calls.filter(([name]) => name === "surface:destroy").length, 1);

  const bridgeIndex = calls.findIndex(([name]) => name === "gpu-layout:destroy");
  const forceIndex = calls.findIndex(([name]) => name === "force:destroy");
  const surfaceIndex = calls.findIndex(([name]) => name === "surface:destroy");
  assert.ok(bridgeIndex < forceIndex);
  assert.ok(forceIndex < surfaceIndex);
  assert.throws(() => controller.refresh(), /destroyed/);
});

test("subsequent projection revisions use WorldSurface delta updates when supported", () => {
  const { calls, controller } = harness({ delta: true });
  const initial = projection();
  const next = createWorldProjection({
    instances: initial.instances.map((instance) =>
      instance.canonicalId === "alice"
        ? createProjectedWorldInstance({ ...instance, visualWeight: 0.5 })
        : instance,
    ),
    edges: initial.edges,
  });

  controller.setProjection(initial);
  controller.setProjection(next);

  assert.equal(calls.filter(([name]) => name === "surface:projection").length, 1);
  const deltaCall = calls.find(([name]) => name === "surface:delta");
  assert.ok(deltaCall);
  assert.deepEqual(
    deltaCall[1].updatedInstances.map((instance) => instance.canonicalId),
    ["alice"],
  );
});

test("manual DAG reorganization rebuilds targets and routes while retaining geographic anchors", () => {
  const { calls, controller } = harness();
  const initialProjection = projection();
  const [alice, bob] = initialProjection.instances;
  const carol = createProjectedWorldInstance({
    ...alice,
    id: worldInstanceId("carol", "meeting"),
    canonicalId: "carol",
  });
  controller.setProjection(
    createWorldProjection({
      instances: [alice, bob, carol],
      edges: [
        ...initialProjection.edges,
        createProjectedWorldEdge({
          ...initialProjection.edges[0],
          id: "bob-carol",
          sourceInstanceId: bob.id,
          targetInstanceId: carol.id,
        }),
        createProjectedWorldEdge({
          ...initialProjection.edges[0],
          id: "alice-carol",
          sourceInstanceId: alice.id,
          targetInstanceId: carol.id,
        }),
      ],
    }),
  );
  const initialScene = calls.find(([name]) => name === "force:scene")?.[1];
  assert.ok(initialScene);
  assert.deepEqual(
    initialScene.relationshipRoutes.map((route) => route.points.length),
    [2, 2, 2],
  );

  calls.length = 0;
  assert.equal(controller.reorganizeDag(), true);

  const sceneCall = calls.find(([name]) => name === "force:scene");
  const routeCall = calls.find(([name]) => name === "surface:routes");
  const applyCall = calls.find(([name]) => name === "force:apply");

  assert.ok(sceneCall);
  assert.ok(routeCall);
  assert.ok(applyCall);
  assert.deepEqual(
    routeCall[1].map((route) => route.points.length),
    [2, 2, 2],
  );
  assert.deepEqual(sceneCall[1].anchors, initialScene.anchors);
  assert.equal(applyCall[1].reason, "topology");
  assert.equal(applyCall[1].reheat, true);
  assert.ok(applyCall[1].excitation > 0);
});

test("selected-place DAG settings reorganize only disposable layout while retaining authored anchors", () => {
  const { calls, controller } = harness();
  controller.setProjection(projection());
  const initialScene = calls.find(([name]) => name === "force:scene")?.[1];
  assert.ok(initialScene);

  calls.length = 0;
  assert.equal(
    controller.reorganizeDag({
      placeId: "stockholm",
      orientation: "left-to-right",
      algorithm: "sugiyama",
      strategy: "simplex-two-layer-greedy",
      coordinate: "quad",
      edgeStyle: "orthogonal",
    }),
    true,
  );

  const sceneCall = calls.find(([name]) => name === "force:scene");
  const applyCall = calls.find(([name]) => name === "force:apply");
  assert.ok(sceneCall);
  assert.ok(applyCall);
  assert.deepEqual(
    sceneCall[1].anchors,
    initialScene.anchors,
    "place-scoped organization must not rewrite geographic evidence",
  );
  assert.ok(
    sceneCall[1].relationshipRoutes[0].points.length >= 3,
    "selected-place edge routing should reach the disposable render route",
  );
  assert.equal(applyCall[1].reason, "topology");
  assert.equal(applyCall[1].reheat, true);
});

test("force tuning can target a selected place without rebuilding the canonical scene", () => {
  const { calls, controller } = harness();
  controller.setProjection(projection());
  calls.length = 0;

  const tuning = Object.freeze({
    collisionStrength: 0.95,
    collisionIterations: 5,
    connectivityClearanceScale: 1.5,
    manyBodyStrength: -3200,
    linkStrengthScale: 0.8,
    anchorStrengthScale: 1.2,
    dagStrengthScale: 1.4,
  });
  assert.equal(controller.setForceTuning(tuning, "stockholm"), true);

  assert.deepEqual(calls[0], ["force:tuning", tuning, { placeId: "stockholm" }]);
  assert.equal(
    calls.some(([name]) => name === "force:scene"),
    false,
    "force-only tuning must not rebuild or mutate projection ownership",
  );
  const applyCall = calls.find(([name]) => name === "force:apply");
  assert.ok(applyCall);
  assert.equal(applyCall[1].reason, "topology");
  assert.equal(applyCall[1].reheat, true);
});

test("camera navigation suspends passive world physics and resumes pending topology", () => {
  const { calls, controller } = harness();
  controller.setProjection(projection());

  calls.length = 0;
  assert.equal(controller.setCameraInteractionActive(true), true);
  assert.deepEqual(calls, [["force:stop"]]);
  assert.equal(controller.state().cameraInteractionActive, true);
  assert.equal(controller.state().simulationRunning, false);
  assert.equal(controller.state().simulationSettled, false);

  calls.length = 0;
  controller.step(16);
  assert.equal(
    calls.some(([name]) => name === "force:step"),
    false,
    "camera-owned frames must not spend main-thread time advancing passive topology",
  );

  calls.length = 0;
  assert.equal(controller.setCameraInteractionActive(false), true);
  const applyCall = calls.find(([name]) => name === "force:apply");
  assert.ok(applyCall, "ending camera ownership must resume the pending force request");
  assert.equal(applyCall[1].reason, "projection-update");
  assert.equal(controller.state().cameraInteractionActive, false);
  assert.equal(controller.state().simulationRunning, true);
});

test("manual force relaxation reheats the existing scene without rebuilding geographic ownership", () => {
  const { calls, controller } = harness();
  controller.setProjection(projection());

  calls.length = 0;
  assert.equal(controller.relaxForce(), true);

  assert.equal(
    calls.some(([name]) => name === "force:scene"),
    false,
  );
  const applyCall = calls.find(([name]) => name === "force:apply");
  assert.ok(applyCall);
  assert.equal(applyCall[1].reason, "topology");
  assert.equal(applyCall[1].reheat, true);
});

test("manual layout commands are inert until a world projection exists", () => {
  const { calls, controller } = harness();

  assert.equal(controller.reorganizeDag(), false);
  assert.equal(
    controller.setForceTuning({
      collisionStrength: 0.82,
      collisionIterations: 3,
      connectivityClearanceScale: 1,
      manyBodyStrength: -2600,
      linkStrengthScale: 1,
      anchorStrengthScale: 1,
      dagStrengthScale: 1,
    }),
    false,
  );
  assert.equal(controller.relaxForce(), false);
  assert.deepEqual(calls, []);
});
