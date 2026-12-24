import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import {
  createWorldDagLayoutTargets,
  loadWorldDagExpertEngine,
} from "../src/layout/world-dag-layout.ts";
import {
  createWorldForceScene,
  DEFAULT_WORLD_FORCE_SCENE_POLICY,
  worldForceComponentCollisionRadiusPx,
} from "../src/layout/world-force-scene.ts";
import {
  WORLD_ENTITY_MIN_HIT_RADIUS_PX,
  worldNodeVisualFootprintRadiusPx,
} from "../src/layout/world-graph-style.ts";
import {
  createProjectedWorldEdge,
  createProjectedWorldInstance,
  createWorldProjection,
  worldInstanceId,
} from "../src/projection/world-projection.ts";

// Expert operators (Zherebko, grid, simplex) and the automatic dense family load on demand.
await loadWorldDagExpertEngine();

function sampleProjection() {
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
            sourceAltitude: 15,
            influence: 0.8,
            precisionRadiusMeters: 25,
          },
        ],
        temporalWeight: 0.5,
        visualWeight: 1,
        retained: false,
        visualAltitude: 1200,
        localOffset: { eastMeters: 40, northMeters: -20 },
      }),
      createProjectedWorldInstance({
        id: bob,
        canonicalId: "bob",
        occurrenceId: "meeting",
        geographicAnchors: [],
        temporalWeight: 0.5,
        visualWeight: 0.25,
        retained: false,
      }),
    ],
    edges: [
      createProjectedWorldEdge({
        id: "meeting",
        sourceInstanceId: alice,
        targetInstanceId: bob,
        temporalWeight: 0.5,
        visible: true,
        retained: false,
      }),
    ],
  });
}

test("WorldProjection composes into a deterministic force scene without place nodes", () => {
  const scene = createWorldForceScene(sampleProjection());

  assert.equal(scene.nodes.length, 2);
  assert.equal(scene.edges.length, 1);
  assert.equal(scene.anchors.length, 1);

  assert.deepEqual(
    scene.nodes.map((node) => node.canonicalId),
    ["alice", "bob"],
  );
  assert.equal(scene.anchors[0].placeId, "stockholm");
  assert.equal(
    scene.nodes.some((node) => node.canonicalId === "stockholm"),
    false,
  );
});

test("force nodes preserve derived local offset and target visual altitude", () => {
  const scene = createWorldForceScene(sampleProjection());
  const alice = scene.nodes.find((node) => node.canonicalId === "alice");

  assert.ok(alice);
  assert.equal(alice.initialEastMeters, 40);
  assert.equal(alice.initialNorthMeters, -20);
  assert.equal(alice.initialVisualAltitudeMeters, 1200);
  assert.equal(alice.targetVisualAltitudeMeters, 1200);
});

test("continuity projection supplies only the initial force pose", () => {
  const target = sampleProjection();
  const initial = createWorldProjection({
    instances: target.instances.map((instance) =>
      instance.canonicalId === "alice"
        ? createProjectedWorldInstance({
            ...instance,
            localOffset: { eastMeters: 500_000, northMeters: -250_000 },
            visualAltitude: 8_000,
          })
        : instance,
    ),
    edges: target.edges,
  });

  const scene = createWorldForceScene(target, undefined, {
    initialProjection: initial,
  });
  const alice = scene.nodes.find((node) => node.canonicalId === "alice");

  assert.ok(alice);
  assert.equal(alice.initialEastMeters, 500_000);
  assert.equal(alice.initialNorthMeters, -250_000);
  assert.equal(alice.initialVisualAltitudeMeters, 8_000);
  assert.equal(
    alice.targetVisualAltitudeMeters,
    1_200,
    "handoff altitude is an initial pose; the committed projection remains the force target",
  );
});

test("temporal weight modulates edge and anchor influence without changing topology", () => {
  const scene = createWorldForceScene(sampleProjection());

  assert.equal(scene.edges[0].strength, DEFAULT_WORLD_FORCE_SCENE_POLICY.edgeStrength * 0.5);
  assert.equal(
    scene.anchors[0].influence,
    0.8 * DEFAULT_WORLD_FORCE_SCENE_POLICY.anchorInfluenceScale * 0.5,
  );
});

test("force collision matches the visible/touch footprint for default markers", () => {
  const scene = createWorldForceScene(sampleProjection());
  const alice = scene.nodes.find((node) => node.canonicalId === "alice");
  const bob = scene.nodes.find((node) => node.canonicalId === "bob");

  assert.ok(alice);
  assert.ok(bob);
  assert.ok(alice.mass > bob.mass);
  assert.equal(alice.collisionRadiusPx, worldNodeVisualFootprintRadiusPx({ visualWeight: 1 }));
  assert.equal(bob.collisionRadiusPx, worldNodeVisualFootprintRadiusPx({ visualWeight: 0.25 }));
  // Whole-pixel body radii mean the visible footprint may exceed the 22px touch floor, but only
  // by less than one pixel, and never below it.
  for (const node of [alice, bob]) {
    assert.ok(node.collisionRadiusPx >= WORLD_ENTITY_MIN_HIT_RADIUS_PX);
    assert.ok(node.collisionRadiusPx < WORLD_ENTITY_MIN_HIT_RADIUS_PX + 1);
  }
  assert.equal(alice.collisionRadiusMeters, bob.collisionRadiusMeters);
  assert.equal(
    bob.collisionRadiusMeters,
    DEFAULT_WORLD_FORCE_SCENE_POLICY.baseCollisionRadiusMeters *
      (bob.collisionRadiusPx / WORLD_ENTITY_MIN_HIT_RADIUS_PX),
    "physical collision scales the established floor by the visible footprint ratio",
  );
});

test("default force spacing remains independent from compact screen marker scale", () => {
  assert.equal(DEFAULT_WORLD_FORCE_SCENE_POLICY.baseCollisionRadiusMeters, 360);
  // The 2.4 layout scale introduced in #1224 intentionally widens edge spacing.
  assert.equal(DEFAULT_WORLD_FORCE_SCENE_POLICY.edgeRestLengthMeters, 2160);
  assert.ok(
    DEFAULT_WORLD_FORCE_SCENE_POLICY.edgeRestLengthMeters >
      DEFAULT_WORLD_FORCE_SCENE_POLICY.baseCollisionRadiusMeters * 2,
  );
});

test("custom policy remains explicit and deterministic", () => {
  const scene = createWorldForceScene(sampleProjection(), {
    baseMass: 2,
    visualWeightMassScale: 3,
    baseCollisionRadiusMeters: 200,
    edgeStrength: 0.2,
    edgeRestLengthMeters: 900,
    anchorInfluenceScale: 0.5,
  });

  const alice = scene.nodes.find((node) => node.canonicalId === "alice");
  assert.ok(alice);
  assert.equal(alice.mass, 5);
  assert.equal(alice.collisionRadiusPx, worldNodeVisualFootprintRadiusPx({ visualWeight: 1 }));
  assert.equal(
    alice.collisionRadiusMeters,
    200 * (alice.collisionRadiusPx / WORLD_ENTITY_MIN_HIT_RADIUS_PX),
  );
  assert.equal(scene.edges[0].strength, 0.1);
  assert.equal(scene.edges[0].restLengthMeters, 900);
  assert.equal(scene.anchors[0].influence, 0.2);
});

test("invalid force policy values fail before reaching a backend", () => {
  assert.throws(
    () =>
      createWorldForceScene(sampleProjection(), {
        ...DEFAULT_WORLD_FORCE_SCENE_POLICY,
        edgeRestLengthMeters: 0,
      }),
    /rest length/,
  );

  assert.throws(
    () =>
      createWorldForceScene(sampleProjection(), {
        ...DEFAULT_WORLD_FORCE_SCENE_POLICY,
        anchorInfluenceScale: -1,
      }),
    /anchor influence/,
  );
});

test("force scene preserves automatic dense layout unless Sugiyama is explicitly requested", () => {
  const count = 24;
  const instances = Array.from({ length: count }, (_, index) =>
    createProjectedWorldInstance({
      id: worldInstanceId(`dense-force-${index}`, "dense-force"),
      canonicalId: `dense-force-${index}`,
      occurrenceId: "dense-force",
      geographicAnchors: [
        {
          placeId: "stockholm",
          longitude: 18.0686,
          latitude: 59.3293,
          influence: 1,
        },
      ],
      temporalWeight: 1,
      visualWeight: 0,
      retained: false,
    }),
  );
  const edges = [];
  for (let source = 0; source < instances.length; source += 1) {
    for (let target = source + 1; target < instances.length; target += 1) {
      edges.push(
        createProjectedWorldEdge({
          id: `dense-force-${source}-${target}`,
          sourceInstanceId: instances[source].id,
          targetInstanceId: instances[target].id,
          temporalWeight: 1,
          visible: true,
          retained: false,
        }),
      );
    }
  }
  const projection = createWorldProjection({ instances, edges });

  const automatic = createWorldForceScene(projection, undefined, { reorganizeDag: true });
  const explicitSugiyama = createWorldForceScene(projection, undefined, {
    reorganizeDag: true,
    dagAlgorithm: "sugiyama",
  });
  const positions = (scene) =>
    scene.nodes.map((node) => [
      node.id,
      Math.round(node.layoutTargetEastMeters ?? 0),
      Math.round(node.layoutTargetNorthMeters ?? 0),
    ]);

  assert.notDeepEqual(
    positions(automatic),
    positions(explicitSugiyama),
    "omitting dagAlgorithm must preserve automatic dense-family selection rather than forcing Sugiyama",
  );
});

test("custom visible node size expands the force body instead of clipping through neighbours", () => {
  const id = worldInstanceId("large", "styled");
  const projection = createWorldProjection({
    instances: [
      createProjectedWorldInstance({
        id,
        canonicalId: "large",
        occurrenceId: "styled",
        kind: "person",
        style: { radius: 24, borderWidth: 6 },
        geographicAnchors: [],
        temporalWeight: 1,
        visualWeight: 0,
        retained: false,
      }),
    ],
    edges: [],
  });
  const [node] = createWorldForceScene(projection).nodes;
  assert.equal(node.collisionRadiusPx, 30);
  assert.equal(
    node.collisionRadiusMeters,
    DEFAULT_WORLD_FORCE_SCENE_POLICY.baseCollisionRadiusMeters * (30 / 22),
  );
});

test("force scene keeps physical collision exact while hubs reserve connectivity clearance", () => {
  const hub = worldInstanceId("hub", "network");
  const leaves = Array.from({ length: 8 }, (_, index) =>
    worldInstanceId(`leaf-${index}`, "network"),
  );
  const instances = [
    createProjectedWorldInstance({
      id: hub,
      canonicalId: "hub",
      occurrenceId: "network",
      kind: "person",
      geographicAnchors: [],
      temporalWeight: 1,
      visualWeight: 0,
      retained: false,
    }),
    ...leaves.map((id, index) =>
      createProjectedWorldInstance({
        id,
        canonicalId: `leaf-${index}`,
        occurrenceId: "network",
        kind: "person",
        geographicAnchors: [],
        temporalWeight: 1,
        visualWeight: 0,
        retained: false,
      }),
    ),
  ];
  const edges = leaves.map((leaf, index) =>
    createProjectedWorldEdge({
      id: `hub-edge-${index}`,
      sourceInstanceId: hub,
      targetInstanceId: leaf,
      temporalWeight: 1,
      visible: true,
      retained: false,
    }),
  );

  const scene = createWorldForceScene(createWorldProjection({ instances, edges }));
  const hubNode = scene.nodes.find((node) => node.id === hub);
  const leafNode = scene.nodes.find((node) => node.id === leaves[0]);

  assert.ok(hubNode);
  assert.ok(leafNode);
  assert.equal(hubNode.collisionRadiusPx, leafNode.collisionRadiusPx);
  assert.equal(hubNode.collisionRadiusMeters, leafNode.collisionRadiusMeters);
  assert.equal(hubNode.connectivityDegree, 8);
  assert.equal(leafNode.connectivityDegree, 1);
  assert.ok((hubNode.connectivityClearanceMeters ?? 0) > 0);
  assert.equal(leafNode.connectivityClearanceMeters ?? 0, 0);
});

test("connectivity clearance grows sublinearly with graph degree", () => {
  const build = (neighborCount) => {
    const hub = worldInstanceId(`hub-${neighborCount}`, "network");
    const leaves = Array.from({ length: neighborCount }, (_, index) =>
      worldInstanceId(`leaf-${neighborCount}-${index}`, "network"),
    );
    const instances = [
      createProjectedWorldInstance({
        id: hub,
        canonicalId: `hub-${neighborCount}`,
        occurrenceId: "network",
        geographicAnchors: [],
        temporalWeight: 1,
        visualWeight: 0,
        retained: false,
      }),
      ...leaves.map((id, index) =>
        createProjectedWorldInstance({
          id,
          canonicalId: `leaf-${neighborCount}-${index}`,
          occurrenceId: "network",
          geographicAnchors: [],
          temporalWeight: 1,
          visualWeight: 0,
          retained: false,
        }),
      ),
    ];
    const edges = leaves.map((leaf, index) =>
      createProjectedWorldEdge({
        id: `edge-${neighborCount}-${index}`,
        sourceInstanceId: hub,
        targetInstanceId: leaf,
        temporalWeight: 1,
        visible: true,
        retained: false,
      }),
    );
    const scene = createWorldForceScene(createWorldProjection({ instances, edges }));
    return scene.nodes.find((node) => node.id === hub);
  };

  const degreeTwo = build(2);
  const degreeFour = build(4);
  const degreeNine = build(9);
  assert.ok(degreeTwo && degreeFour && degreeNine);
  assert.equal(degreeTwo.connectivityClearanceMeters ?? 0, 0);
  assert.ok(
    (degreeFour.connectivityClearanceMeters ?? 0) > (degreeTwo.connectivityClearanceMeters ?? 0),
  );
  assert.ok(
    (degreeNine.connectivityClearanceMeters ?? 0) > (degreeFour.connectivityClearanceMeters ?? 0),
  );
  assert.ok(
    (degreeNine.connectivityClearanceMeters ?? 0) <
      (degreeFour.connectivityClearanceMeters ?? 0) * 3,
    "hub spacing must grow sublinearly instead of exploding with degree",
  );
});

test("parallel relationships contribute to hub spacing because they need routing room", () => {
  const hub = worldInstanceId("parallel-hub", "network");
  const peer = worldInstanceId("parallel-peer", "network");
  const instances = [
    createProjectedWorldInstance({
      id: hub,
      canonicalId: "parallel-hub",
      occurrenceId: "network",
      geographicAnchors: [],
      temporalWeight: 1,
      visualWeight: 0,
      retained: false,
    }),
    createProjectedWorldInstance({
      id: peer,
      canonicalId: "parallel-peer",
      occurrenceId: "network",
      geographicAnchors: [],
      temporalWeight: 1,
      visualWeight: 0,
      retained: false,
    }),
  ];
  const edges = Array.from({ length: 4 }, (_, index) =>
    createProjectedWorldEdge({
      id: `parallel-${index}`,
      sourceInstanceId: hub,
      targetInstanceId: peer,
      temporalWeight: 1,
      visible: true,
      retained: false,
    }),
  );
  const scene = createWorldForceScene(createWorldProjection({ instances, edges }));
  const hubNode = scene.nodes.find((node) => node.id === hub);
  const peerNode = scene.nodes.find((node) => node.id === peer);

  assert.ok(hubNode && peerNode);
  assert.equal(hubNode.connectivityDegree, 4);
  assert.equal(peerNode.connectivityDegree, 4);
  assert.ok((hubNode.connectivityClearanceMeters ?? 0) > 0);
  assert.ok((peerNode.connectivityClearanceMeters ?? 0) > 0);
});

test("D3 component collision radius uses the largest rendered footprint", () => {
  const scene = createWorldForceScene(sampleProjection());
  assert.equal(
    worldForceComponentCollisionRadiusPx(scene.nodes),
    Math.max(...scene.nodes.map((node) => node.collisionRadiusPx)),
  );

  const tiny = scene.nodes.map((node) => ({ ...node, collisionRadiusPx: 1 }));
  assert.equal(worldForceComponentCollisionRadiusPx(tiny), 22);
});

function dagProjection({ reverse = false, cycle = false } = {}) {
  const alice = worldInstanceId("alice", "dag-a");
  const bob = worldInstanceId("bob", "dag-b");
  const carol = worldInstanceId("carol", "dag-c");
  const anchor = {
    placeId: "stockholm",
    longitude: 18.0686,
    latitude: 59.3293,
    influence: 1,
  };

  const instances = [
    createProjectedWorldInstance({
      id: alice,
      canonicalId: "alice",
      occurrenceId: "dag-a",
      geographicAnchors: [anchor],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
      localOffset: { eastMeters: 40, northMeters: 25 },
    }),
    createProjectedWorldInstance({
      id: bob,
      canonicalId: "bob",
      occurrenceId: "dag-b",
      geographicAnchors: [anchor],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
    }),
    createProjectedWorldInstance({
      id: carol,
      canonicalId: "carol",
      occurrenceId: "dag-c",
      geographicAnchors: [anchor],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
    }),
  ];
  const edges = [
    createProjectedWorldEdge({
      id: "dag-a-b",
      sourceInstanceId: alice,
      targetInstanceId: bob,
      temporalWeight: 1,
      visible: true,
      retained: false,
    }),
    createProjectedWorldEdge({
      id: "dag-b-c",
      sourceInstanceId: bob,
      targetInstanceId: carol,
      temporalWeight: 1,
      visible: true,
      retained: false,
    }),
  ];
  if (cycle) {
    edges.push(
      createProjectedWorldEdge({
        id: "dag-c-a",
        sourceInstanceId: carol,
        targetInstanceId: alice,
        temporalWeight: 1,
        visible: true,
        retained: false,
      }),
    );
  }

  return createWorldProjection({
    instances: reverse ? [...instances].reverse() : instances,
    edges: reverse ? [...edges].reverse() : edges,
  });
}

test("local DAG targets use deterministic Sugiyama top-to-bottom organization", () => {
  const first = createWorldDagLayoutTargets(dagProjection());
  const reversed = createWorldDagLayoutTargets(dagProjection({ reverse: true }));

  assert.deepEqual(first, reversed);
  assert.equal(first.length, 3);

  const byId = new Map(first.map((target) => [String(target.instanceId), target]));
  const alice = byId.get(String(worldInstanceId("alice", "dag-a")));
  const bob = byId.get(String(worldInstanceId("bob", "dag-b")));
  const carol = byId.get(String(worldInstanceId("carol", "dag-c")));

  assert.ok(alice);
  assert.ok(bob);
  assert.ok(carol);
  assert.ok(alice.northMeters > bob.northMeters);
  assert.ok(bob.northMeters > carol.northMeters);
});

test("cycles are removed only from the temporary local DAG", () => {
  const projection = dagProjection({ cycle: true });
  const targets = createWorldDagLayoutTargets(projection);

  assert.equal(projection.edges.length, 3);
  assert.equal(targets.length, 3);
  assert.equal(new Set(targets.map((target) => target.instanceId)).size, 3);
  assert.ok(targets.every((target) => Number.isFinite(target.eastMeters)));
  assert.ok(targets.every((target) => Number.isFinite(target.northMeters)));
});

test("multi-anchor entities remain unique and cross-place edges do not distort local DAGs", () => {
  const alice = worldInstanceId("alice", "multi-place");
  const bob = worldInstanceId("bob", "copenhagen");
  const projection = createWorldProjection({
    instances: [
      createProjectedWorldInstance({
        id: alice,
        canonicalId: "alice",
        occurrenceId: "multi-place",
        geographicAnchors: [
          {
            placeId: "stockholm",
            longitude: 18.0686,
            latitude: 59.3293,
            influence: 1,
          },
          {
            placeId: "copenhagen",
            longitude: 12.5683,
            latitude: 55.6761,
            influence: 0.25,
          },
        ],
        temporalWeight: 1,
        visualWeight: 1,
        retained: false,
      }),
      createProjectedWorldInstance({
        id: bob,
        canonicalId: "bob",
        occurrenceId: "copenhagen",
        geographicAnchors: [
          {
            placeId: "copenhagen",
            longitude: 12.5683,
            latitude: 55.6761,
            influence: 1,
          },
        ],
        temporalWeight: 1,
        visualWeight: 1,
        retained: false,
      }),
    ],
    edges: [
      createProjectedWorldEdge({
        id: "cross-place",
        sourceInstanceId: alice,
        targetInstanceId: bob,
        temporalWeight: 1,
        visible: true,
        retained: false,
      }),
    ],
  });

  const targets = createWorldDagLayoutTargets(projection);
  assert.equal(targets.length, 2);
  assert.equal(new Set(targets.map((target) => target.instanceId)).size, 2);
  assert.equal(targets.find((target) => target.instanceId === alice)?.placeId, "stockholm");
  assert.equal(targets.find((target) => target.instanceId === bob)?.placeId, "copenhagen");
});

test("force scenes keep current offsets while exposing soft DAG targets", () => {
  const projection = dagProjection();
  const scene = createWorldForceScene(projection);
  const alice = scene.nodes.find((node) => node.canonicalId === "alice");

  assert.ok(alice);
  assert.equal(alice.initialEastMeters, 40);
  assert.equal(alice.initialNorthMeters, 25);
  assert.ok(Number.isFinite(alice.layoutTargetEastMeters));
  assert.ok(Number.isFinite(alice.layoutTargetNorthMeters));
  assert.ok((alice.layoutTargetStrength ?? 0) > 0);
  assert.notEqual(alice.initialNorthMeters, alice.layoutTargetNorthMeters);
});

test("manual DAG rebuild preserves geographic anchors and keeps places out of the force graph", () => {
  const projection = dagProjection();
  const baseline = createWorldForceScene(projection);
  const reorganized = createWorldForceScene(projection, DEFAULT_WORLD_FORCE_SCENE_POLICY, {
    reorganizeDag: true,
  });

  assert.deepEqual(reorganized.anchors, baseline.anchors);
  assert.deepEqual(
    reorganized.nodes.map((node) => node.id),
    baseline.nodes.map((node) => node.id),
  );
  assert.equal(
    reorganized.nodes.some((node) => node.canonicalId === "stockholm"),
    false,
    "geographic places remain anchors rather than movable force nodes",
  );
  assert.ok(
    reorganized.nodes.every(
      (node) =>
        node.layoutTargetEastMeters === undefined ||
        (Number.isFinite(node.layoutTargetEastMeters) &&
          Number.isFinite(node.layoutTargetNorthMeters)),
    ),
  );
});
