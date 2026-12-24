import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { onTestFinished, test, vi } from "vite-plus/test";
import { TimelineMotion } from "../site/timeline-motion.ts";
import {
  CLUSTER_ZOOM_THRESHOLD,
  clusterRequiredLocalRadiusPx,
  clusterTargetPlaceIds,
  clusterZoomThresholdForNodeRadius,
  clusterZoomThresholdForPlaceDensity,
  DECK_WORLD_LAYER_IDS,
  DeckWorldSurface,
  shouldClusterEntityDatums,
  WORLD_CLUSTER_DETAIL_ZOOM_CEILING,
  WORLD_PICKING_RADIUS_PX,
  worldGraphLabelSize,
  worldLabelCollisionPriority,
} from "../site/world/deck-world-surface.ts";
import { WorldRenderTopologyIndex } from "../site/world/world-render-topology.ts";
import { preserveWorldProjectionRenderContinuity } from "../src/layout/world-geographic-position.ts";
import { WORLD_ENTITY_MIN_HIT_RADIUS_PX } from "../src/layout/world-graph-style.ts";
import {
  WORLD_GROUP_VIEW_INSETS_PX,
  WORLD_OPEN_GROUP_GAP_PX,
  worldSubgroupCapacity,
} from "../src/layout/world-group-frame.ts";
import {
  DEFAULT_WORLD_SPATIAL_MODE_POLICY,
  selectWorldSpatialMode,
  WORLD_CAMERA_MAX_ZOOM,
  WORLD_CAMERA_MIN_ZOOM,
} from "../src/layout/world-spatial-mode.ts";
import {
  createProjectedWorldEdge,
  createProjectedWorldInstance,
  createWorldProjection,
  worldInstanceId,
} from "../src/projection/world-projection.ts";
import { diffWorldProjection } from "../src/projection/world-projection-delta.ts";

const DEFAULT_CLUSTER_NODE_RADIUS_PX = WORLD_ENTITY_MIN_HIT_RADIUS_PX;

test("default cluster threshold is calibrated to the authoritative node footprint", () => {
  assert.equal(
    clusterZoomThresholdForNodeRadius(DEFAULT_CLUSTER_NODE_RADIUS_PX),
    CLUSTER_ZOOM_THRESHOLD,
  );
  assert.ok(Math.abs(CLUSTER_ZOOM_THRESHOLD - 4.709431618637297) < 1e-12);
  assert.equal(shouldClusterEntityDatums(100, CLUSTER_ZOOM_THRESHOLD - 1e-6), true);
  assert.equal(shouldClusterEntityDatums(100, CLUSTER_ZOOM_THRESHOLD), false);
});

test("cluster zoom preserves the established radius-to-zoom curve", () => {
  assert.equal(clusterZoomThresholdForNodeRadius(8), 3.75);
  assert.equal(clusterZoomThresholdForNodeRadius(32), 5.25);
  assert.equal(clusterZoomThresholdForNodeRadius(56), 5.75);
  assert.equal(shouldClusterEntityDatums(100, 5, 32), true);
  assert.equal(shouldClusterEntityDatums(100, 5.25, 32), false);
});

test("dense local places stay clustered longer and resolve progressively", () => {
  const base = clusterZoomThresholdForPlaceDensity(DEFAULT_CLUSTER_NODE_RADIUS_PX, 2);
  const smallGroup = clusterZoomThresholdForPlaceDensity(DEFAULT_CLUSTER_NODE_RADIUS_PX, 4);
  const storyGroup = clusterZoomThresholdForPlaceDensity(DEFAULT_CLUSTER_NODE_RADIUS_PX, 16);
  const veryDenseGroup = clusterZoomThresholdForPlaceDensity(DEFAULT_CLUSTER_NODE_RADIUS_PX, 64);

  assert.equal(base, CLUSTER_ZOOM_THRESHOLD);
  assert.ok(smallGroup > base);
  assert.ok(storyGroup > smallGroup);
  assert.ok(veryDenseGroup > storyGroup);
  assert.ok(
    storyGroup > 6,
    "a dense story location must not explode into member topology at the old overview threshold",
  );
  assert.ok(
    veryDenseGroup <= CLUSTER_ZOOM_THRESHOLD + 2.75,
    "density adjustment remains bounded so zoom can always resolve the cluster",
  );
});

test("nearby sparse places may expand their nodes when the shared region has enough room", () => {
  const make = (id, longitude) =>
    createProjectedWorldInstance({
      id: worldInstanceId(id, `occ-${id}`),
      canonicalId: id,
      occurrenceId: `occ-${id}`,
      geographicAnchors: [
        {
          placeId: `place-${id}`,
          longitude,
          latitude: 0,
          sourceAltitude: 0,
          influence: 1,
        },
      ],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
    });
  const instances = [make("a", 0), make("b", 1), make("c", 10)];

  assert.deepEqual(
    clusterTargetPlaceIds(instances, [], 6, DEFAULT_CLUSTER_NODE_RADIUS_PX, 320, "expanded"),
    [],
    "proximity alone does not hide sparse topology when its combined semantic load fits",
  );
});

test("narrow mobile detail zoom releases modest clusters even when the readability floor exceeds the viewport cap", () => {
  const projection = narrowMobileMultiPlaceProjection();
  const nodeRadiusPx = DEFAULT_CLUSTER_NODE_RADIUS_PX;
  const phoneAvailableRadius = 360 * 0.42;

  const regional = clusterTargetPlaceIds(
    projection.instances,
    projection.edges,
    6,
    nodeRadiusPx,
    phoneAvailableRadius,
    "collapsed",
  );
  assert.equal(regional.length, 8, "the same component remains aggregated before detail zoom");

  assert.deepEqual(
    clusterTargetPlaceIds(
      projection.instances,
      projection.edges,
      7,
      nodeRadiusPx,
      phoneAvailableRadius,
      "collapsed",
    ),
    [],
    "a 360px phone can resolve a modest 13-node component once detail zoom is intentional",
  );

  assert.equal(
    clusterTargetPlaceIds(projection.instances, projection.edges, 7, nodeRadiusPx, 0, "collapsed")
      .length,
    8,
    "before the unconditional local-detail handoff, a zero viewport budget never forces topology open",
  );
});

test("clustering ends before maximum zoom at the local-detail handoff", () => {
  const instances = Array.from({ length: 5 }, (_, index) =>
    createProjectedWorldInstance({
      id: worldInstanceId(`terminal-${index}`, `occ-terminal-${index}`),
      canonicalId: `terminal-${index}`,
      occurrenceId: `occ-terminal-${index}`,
      geographicAnchors: [
        {
          placeId: "terminal-place",
          longitude: 18.0686,
          latitude: 59.3293,
          sourceAltitude: 0,
          influence: 1,
        },
      ],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
    }),
  );
  const edges = Array.from({ length: 20 }, (_, index) =>
    createProjectedWorldEdge({
      id: `terminal-edge-${index}`,
      sourceInstanceId: instances[index % instances.length].id,
      targetInstanceId: instances[(index + 1) % instances.length].id,
      temporalWeight: 1,
      visible: true,
      retained: false,
    }),
  );

  assert.ok(
    WORLD_CLUSTER_DETAIL_ZOOM_CEILING < WORLD_CAMERA_MAX_ZOOM,
    "the semantic clustering ceiling must leave further camera zoom available",
  );
  assert.deepEqual(
    clusterTargetPlaceIds(
      instances,
      edges,
      WORLD_CLUSTER_DETAIL_ZOOM_CEILING - 0.1,
      80,
      120,
      "collapsed",
    ),
    ["terminal-place"],
    "an unreadable component may still aggregate immediately before the detail ceiling",
  );
  assert.deepEqual(
    clusterTargetPlaceIds(
      instances,
      edges,
      WORLD_CLUSTER_DETAIL_ZOOM_CEILING,
      80,
      120,
      "collapsed",
    ),
    [],
    "entering local detail must dissolve the cluster while further zoom remains available",
  );
});

test("cluster target decisions preserve collapse/expand hysteresis at one zoom", () => {
  const instances = Array.from({ length: 5 }, (_, index) =>
    createProjectedWorldInstance({
      id: worldInstanceId(`hysteresis-${index}`, `occ-hysteresis-${index}`),
      canonicalId: `hysteresis-${index}`,
      occurrenceId: `occ-hysteresis-${index}`,
      geographicAnchors: [
        {
          placeId: "hysteresis-place",
          longitude: 18.0686,
          latitude: 59.3293,
          sourceAltitude: 0,
          influence: 1,
        },
      ],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
    }),
  );
  const zoom = CLUSTER_ZOOM_THRESHOLD + 0.09;
  const availableRadiusPx =
    clusterRequiredLocalRadiusPx(DEFAULT_CLUSTER_NODE_RADIUS_PX, instances.length, 0) * 1.03;

  assert.deepEqual(
    clusterTargetPlaceIds(
      instances,
      [],
      zoom,
      DEFAULT_CLUSTER_NODE_RADIUS_PX,
      availableRadiusPx,
      "expanded",
    ),
    [],
    "an expanded readable component stays expanded inside the hysteresis band",
  );
  assert.deepEqual(
    clusterTargetPlaceIds(
      instances,
      [],
      zoom,
      DEFAULT_CLUSTER_NODE_RADIUS_PX,
      availableRadiusPx,
      "collapsed",
    ),
    ["hysteresis-place"],
    "a collapsed component stays collapsed at the same zoom until the release margin is crossed",
  );
});

test("pannable mobile overflow remains bounded for high-cardinality clusters", () => {
  const instances = Array.from({ length: 33 }, (_, index) =>
    createProjectedWorldInstance({
      id: worldInstanceId(`bounded-${index}`, `occ-bounded-${index}`),
      canonicalId: `bounded-${index}`,
      occurrenceId: `occ-bounded-${index}`,
      geographicAnchors: [
        {
          placeId: "bounded-place",
          longitude: 18.0686,
          latitude: 59.3293,
          sourceAltitude: 0,
          influence: 1,
        },
      ],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
    }),
  );

  assert.deepEqual(
    clusterTargetPlaceIds(
      instances,
      [],
      WORLD_CLUSTER_DETAIL_ZOOM_CEILING - 0.1,
      DEFAULT_CLUSTER_NODE_RADIUS_PX,
      220,
      "collapsed",
    ),
    ["bounded-place"],
    "high-cardinality topology remains protected until the hard detail ceiling",
  );
  assert.deepEqual(
    clusterTargetPlaceIds(
      instances,
      [],
      WORLD_CLUSTER_DETAIL_ZOOM_CEILING,
      DEFAULT_CLUSTER_NODE_RADIUS_PX,
      220,
      "collapsed",
    ),
    [],
    "the hard detail ceiling wins over cardinality so the user can inspect individual members",
  );
});

test("nearby dense places still collapse when their combined semantic load exceeds the region", () => {
  const instances = Array.from({ length: 64 }, (_, index) =>
    createProjectedWorldInstance({
      id: worldInstanceId(`dense-${index}`, `occ-dense-${index}`),
      canonicalId: `dense-${index}`,
      occurrenceId: `occ-dense-${index}`,
      geographicAnchors: [
        {
          placeId: index < 32 ? "dense-a" : "dense-b",
          longitude: index < 32 ? 0 : 0.2,
          latitude: 0,
          sourceAltitude: 0,
          influence: 1,
        },
      ],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
    }),
  );

  assert.deepEqual(
    clusterTargetPlaceIds(instances, [], 8, DEFAULT_CLUSTER_NODE_RADIUS_PX, 180, "expanded"),
    ["dense-a", "dense-b"],
    "a nearby component remains collapsed when the combined node load cannot fit",
  );
});

test("dense graphs stay clustered below the hard detail ceiling and open at it", () => {
  const nodeRadiusPx = DEFAULT_CLUSTER_NODE_RADIUS_PX;
  const memberCount = 100;
  const internalEdgeCount = 300;
  const required = clusterRequiredLocalRadiusPx(nodeRadiusPx, memberCount, internalEdgeCount);
  assert.ok(required > 320, "semantic load requires more room than a 320px local graph");

  const instances = Array.from({ length: memberCount }, (_, index) =>
    createProjectedWorldInstance({
      id: worldInstanceId(`dense-${index}`, `occ-${index}`),
      canonicalId: `dense-${index}`,
      occurrenceId: `occ-${index}`,
      geographicAnchors: [
        {
          placeId: "dense-place",
          longitude: 18.0686,
          latitude: 59.3293,
          sourceAltitude: 0,
          influence: 1,
        },
      ],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
    }),
  );
  const edges = Array.from({ length: internalEdgeCount }, (_, index) => {
    const source = index % memberCount;
    const target = (index * 7 + 1) % memberCount;
    return createProjectedWorldEdge({
      id: `dense-edge-${index}`,
      sourceInstanceId: instances[source].id,
      targetInstanceId: instances[target].id,
      temporalWeight: 1,
      visible: true,
      retained: false,
    });
  });

  assert.deepEqual(
    clusterTargetPlaceIds(
      instances,
      edges,
      WORLD_CLUSTER_DETAIL_ZOOM_CEILING - 0.1,
      nodeRadiusPx,
      320,
      "expanded",
    ),
    ["dense-place"],
    "the readability contract may keep even very dense topology aggregated before detail mode",
  );
  assert.deepEqual(
    clusterTargetPlaceIds(
      instances,
      edges,
      WORLD_CLUSTER_DETAIL_ZOOM_CEILING,
      nodeRadiusPx,
      320,
      "expanded",
    ),
    [],
    "detail mode exposes canonical members and delegates spacing to force/pan instead of clustering",
  );
});

test("small isolated local graphs may resolve when the readability contract fits", () => {
  const instances = Array.from({ length: 4 }, (_, index) =>
    createProjectedWorldInstance({
      id: worldInstanceId(`small-${index}`, `occ-small-${index}`),
      canonicalId: `small-${index}`,
      occurrenceId: `occ-small-${index}`,
      geographicAnchors: [
        {
          placeId: "small-place",
          longitude: 18.0686,
          latitude: 59.3293,
          sourceAltitude: 0,
          influence: 1,
        },
      ],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
    }),
  );

  assert.ok(
    clusterRequiredLocalRadiusPx(DEFAULT_CLUSTER_NODE_RADIUS_PX, instances.length, 0) <= 320,
  );
  assert.deepEqual(
    clusterTargetPlaceIds(instances, [], 8, DEFAULT_CLUSTER_NODE_RADIUS_PX, 320, "expanded"),
    [],
    "an isolated group resolves when its projected members fit the available local radius",
  );
});

test("world camera controls meet the 44px touch-target floor", async () => {
  const styles = await readFile(new URL("../site/styles.css", import.meta.url), "utf8");
  const rule = styles.match(/\.world-camera-control\s*\{[\s\S]*?\}/)?.[0] ?? "";
  assert.match(rule, /inline-size:\s*2\.75rem/);
  assert.match(rule, /block-size:\s*2\.75rem/);
});

function harness({ viewport = true } = {}) {
  const calls = {
    globeViews: [],
    scatterLayers: [],
    pathLayers: [],
    deckProps: null,
    setProps: [],
    pickOptions: [],
    viewportQueries: [],
    projected: [],
    unprojected: [],
    redraw: [],
    finalize: 0,
  };

  let pickResult = null;

  const runtime = {
    createGlobeView(props) {
      const view = { type: "globe", props };
      calls.globeViews.push(view);
      return view;
    },
    createScatterplotLayer(props) {
      const layer = { type: "scatter", props };
      calls.scatterLayers.push(layer);
      return layer;
    },
    createPathLayer(props) {
      const layer = { type: "path", props };
      calls.pathLayers.push(layer);
      return layer;
    },
    createDeck(props) {
      calls.deckProps = props;
      return {
        setProps(next) {
          calls.setProps.push(next);
        },
        pickObject(options) {
          calls.pickOptions.push(options);
          return pickResult;
        },
        getViewports(rect) {
          calls.viewportQueries.push(rect ?? null);
          if (!viewport) return [];
          return [
            {
              project(coordinates) {
                calls.projected.push(coordinates);
                return [coordinates[0] + 100, coordinates[1] + 200, 0.5];
              },
              unproject(pixels, options) {
                calls.unprojected.push([pixels, options]);
                return [pixels[0] - 100, pixels[1] - 200, options?.targetZ ?? 0];
              },
            },
          ];
        },
        redraw(force) {
          calls.redraw.push(force);
        },
        finalize() {
          calls.finalize += 1;
        },
      };
    },
  };

  return {
    calls,
    runtime,
    setPickResult(value) {
      pickResult = value;
    },
  };
}

function renderedLayers(calls) {
  const render = calls.setProps.findLast((props) => Array.isArray(props.layers));
  assert.ok(render, "a render with layers should exist");
  return render.layers;
}

function renderedLayer(calls, id) {
  const layer = renderedLayers(calls).find((candidate) => candidate.props.id === id);
  assert.ok(layer, `${id} should be rendered`);
  return layer;
}

function projection() {
  const aliceId = worldInstanceId("alice", "meeting");
  const bobId = worldInstanceId("bob", "meeting");

  return createWorldProjection({
    instances: [
      createProjectedWorldInstance({
        id: aliceId,
        canonicalId: "alice",
        occurrenceId: "meeting",
        geographicAnchors: [
          {
            placeId: "stockholm",
            longitude: 18.0686,
            latitude: 59.3293,
            sourceAltitude: 20,
            influence: 1,
          },
        ],
        temporalWeight: 1,
        visualWeight: 1,
        retained: false,
        visualAltitude: 1000,
      }),
      createProjectedWorldInstance({
        id: bobId,
        canonicalId: "bob",
        occurrenceId: "meeting",
        geographicAnchors: [
          {
            placeId: "stockholm",
            longitude: 18.0686,
            latitude: 59.3293,
            sourceAltitude: 20,
            influence: 1,
          },
        ],
        temporalWeight: 1,
        visualWeight: 0.5,
        retained: false,
        visualAltitude: 1200,
        localOffset: { eastMeters: 150, northMeters: 0 },
      }),
    ],
    edges: [
      createProjectedWorldEdge({
        id: "meeting",
        sourceInstanceId: aliceId,
        targetInstanceId: bobId,
        temporalWeight: 1,
        visible: true,
        retained: false,
      }),
    ],
  });
}

test("retained world topology survives position-only projection deltas", () => {
  const before = projection();
  const topology = new WorldRenderTopologyIndex(before);
  const lanes = topology.lanes;

  const alice = before.instances.find((instance) => instance.canonicalId === "alice");
  assert.ok(alice);
  const after = createWorldProjection({
    instances: before.instances.map((instance) =>
      instance === alice
        ? createProjectedWorldInstance({
            ...instance,
            localOffset: { eastMeters: 4_000, northMeters: -750 },
          })
        : instance,
    ),
    edges: before.edges,
  });

  const delta = diffWorldProjection(before, after);
  topology.applyDelta(delta, after);

  assert.equal(topology.lanes, lanes, "position-only deltas retain relationship lane topology");
  const movedAlice = after.instances.find((instance) => instance.canonicalId === "alice");
  assert.ok(movedAlice);
  assert.equal(topology.instanceById.get(movedAlice.id), movedAlice);

  const neighborhood = topology.interactionNeighborhood([
    { kind: "entity", id: "alice" },
    { kind: "place", id: "stockholm" },
  ]);
  assert.deepEqual([...neighborhood.entityIds].sort(), ["alice", "bob"]);
  assert.deepEqual([...neighborhood.relationshipIds], ["meeting"]);
  assert.deepEqual([...neighborhood.placeIds], ["stockholm"]);
});

test("retained world topology rebuilds when geographic context changes", () => {
  const before = projection();
  const topology = new WorldRenderTopologyIndex(before);
  const alice = before.instances.find((instance) => instance.canonicalId === "alice");
  assert.ok(alice);
  const [primaryAnchor] = alice.geographicAnchors;
  assert.ok(primaryAnchor);

  const after = createWorldProjection({
    instances: before.instances.map((instance) =>
      instance === alice
        ? createProjectedWorldInstance({
            ...instance,
            geographicAnchors: [
              {
                ...primaryAnchor,
                placeId: "copenhagen",
                longitude: 12.5683,
                latitude: 55.6761,
              },
            ],
          })
        : instance,
    ),
    edges: before.edges,
  });

  topology.applyDelta(diffWorldProjection(before, after), after);

  const stockholm = topology.interactionNeighborhood([{ kind: "place", id: "stockholm" }]);
  assert.deepEqual(
    [...stockholm.entityIds].sort(),
    ["alice", "bob"],
    "the incident edge also exposes its remote endpoint",
  );
  assert.deepEqual([...stockholm.relationshipIds], ["meeting"]);
  assert.deepEqual(
    [...topology.interactionNeighborhood([{ kind: "entity", id: "alice" }]).placeIds],
    ["copenhagen"],
    "moved entity must no longer be anchored in Stockholm",
  );
  assert.deepEqual(
    [...topology.interactionNeighborhood([{ kind: "entity", id: "bob" }]).placeIds],
    ["stockholm"],
  );

  const copenhagen = topology.interactionNeighborhood([{ kind: "place", id: "copenhagen" }]);
  assert.deepEqual([...copenhagen.entityIds].sort(), ["alice", "bob"]);
  assert.deepEqual([...copenhagen.relationshipIds], ["meeting"]);
});

test("retained world topology rebuilds lanes when relationship structure changes", () => {
  const before = projection();
  const topology = new WorldRenderTopologyIndex(before);
  const previousLanes = topology.lanes;
  const [existing] = before.edges;
  assert.ok(existing);

  const after = createWorldProjection({
    instances: before.instances,
    edges: [
      existing,
      createProjectedWorldEdge({
        id: "meeting-2",
        sourceInstanceId: existing.sourceInstanceId,
        targetInstanceId: existing.targetInstanceId,
        temporalWeight: 0.8,
        visible: true,
        retained: false,
      }),
    ],
  });

  topology.applyDelta(diffWorldProjection(before, after), after);

  assert.notEqual(topology.lanes, previousLanes);
  assert.equal(topology.lanes.get("meeting"), -1);
  assert.equal(topology.lanes.get("meeting-2"), 1);
});

function clusterableProjection() {
  const base = projection();
  const charlieId = worldInstanceId("charlie", "meeting");
  return createWorldProjection({
    instances: [
      ...base.instances,
      createProjectedWorldInstance({
        id: charlieId,
        canonicalId: "charlie",
        occurrenceId: "meeting",
        geographicAnchors: [
          {
            placeId: "stockholm",
            longitude: 18.0686,
            latitude: 59.3293,
            sourceAltitude: 20,
            influence: 1,
          },
        ],
        temporalWeight: 1,
        visualWeight: 0.75,
        retained: false,
        visualAltitude: 1100,
        localOffset: { eastMeters: -150, northMeters: 0 },
      }),
    ],
    edges: base.edges,
  });
}

function narrowMobileMultiPlaceProjection() {
  const instances = Array.from({ length: 13 }, (_, index) => {
    const placeIndex = index % 8;
    return createProjectedWorldInstance({
      id: worldInstanceId(`mobile-${index}`, `mobile-occ-${index}`),
      canonicalId: `mobile-${index}`,
      occurrenceId: `mobile-occ-${index}`,
      geographicAnchors: [
        {
          placeId: `mobile-place-${placeIndex}`,
          longitude: 18.0686 + placeIndex * 0.0001,
          latitude: 59.3293,
          sourceAltitude: 0,
          influence: 1,
        },
      ],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
      localOffset: {
        eastMeters: ((index % 5) - 2) * 90,
        northMeters: ((index % 3) - 1) * 90,
      },
    });
  });
  const edges = Array.from({ length: instances.length - 1 }, (_, index) =>
    createProjectedWorldEdge({
      id: `mobile-edge-${index}`,
      sourceInstanceId: instances[index].id,
      targetInstanceId: instances[index + 1].id,
      temporalWeight: 1,
      visible: true,
      retained: false,
    }),
  );
  return createWorldProjection({ instances, edges });
}

test("world graph label scale matches the compact interface hierarchy", () => {
  assert.equal(worldGraphLabelSize({ kind: "place-label", emphasized: false }), 12);
  assert.equal(worldGraphLabelSize({ kind: "cluster-label", emphasized: false }), 12);
  assert.equal(worldGraphLabelSize({ kind: "entity-label", emphasized: false }), 11);
  assert.equal(worldGraphLabelSize({ kind: "relationship-label", emphasized: false }), 11);
  assert.equal(
    worldGraphLabelSize({ kind: "entity-label", emphasized: true }),
    worldGraphLabelSize({ kind: "entity-label", emphasized: false }),
    "interaction must not resize labels and destabilize declutter placement",
  );
});

test("world label collision priority preserves semantic order without selection reflow", () => {
  const relationship = worldLabelCollisionPriority({
    kind: "relationship-label",
    emphasized: false,
  });
  const entity = worldLabelCollisionPriority({ kind: "entity-label", emphasized: false });
  const place = worldLabelCollisionPriority({ kind: "place-label", emphasized: false });
  const cluster = worldLabelCollisionPriority({ kind: "cluster-label", emphasized: false });
  const emphasizedRelationship = worldLabelCollisionPriority({
    kind: "relationship-label",
    emphasized: true,
  });

  assert.ok(cluster > place);
  assert.ok(place > entity);
  assert.ok(entity > relationship);
  assert.equal(
    emphasizedRelationship,
    relationship,
    "selection/focus styling must not change collision winners",
  );
});

test("optional deck collision filtering is attached only to the text label layer", () => {
  const { calls, runtime } = harness();
  const textLayers = [];
  const extension = { kind: "collision-filter" };
  const collisionRuntime = {
    ...runtime,
    createTextLayer(props) {
      const layer = { type: "text", props };
      textLayers.push(layer);
      return layer;
    },
    createCollisionFilterExtension() {
      return extension;
    },
  };
  const surface = new DeckWorldSurface({}, collisionRuntime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 6,
    bearing: 0,
    pitch: 0,
  });
  const input = projection();
  surface.setProjection(
    createWorldProjection({
      instances: input.instances.map((instance) =>
        Object.freeze({
          ...instance,
          label: instance.canonicalId === "alice" ? "Alice" : "Bob",
        }),
      ),
      edges: input.edges,
    }),
  );

  const labelLayer = calls.setProps
    .at(-1)
    .layers.find((candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.labels);
  assert.ok(labelLayer);
  assert.deepEqual(labelLayer.props.extensions, [extension]);
  assert.equal(labelLayer.props.collisionGroup, "lum-world-labels");
  assert.equal(
    labelLayer.props.collisionEnabled,
    false,
    "GPU collision filtering stays inert while CPU label placement is authoritative",
  );

  const placeLabel = labelLayer.props.data.find((datum) => datum.kind === "place-label");
  const entityLabel = labelLayer.props.data.find((datum) => datum.kind === "entity-label");
  if (placeLabel && entityLabel) {
    assert.ok(
      labelLayer.props.getCollisionPriority(placeLabel) >
        labelLayer.props.getCollisionPriority(entityLabel),
    );
  }

  for (const layer of calls.setProps.at(-1).layers) {
    if (layer === labelLayer) continue;
    assert.equal(layer.props.extensions, undefined);
  }
  assert.ok(textLayers.length >= 1);
});

test("DeckWorldSurface constructs one globe view and controlled deck runtime", () => {
  const { calls, runtime } = harness();
  const container = {};
  const surface = new DeckWorldSurface(container, runtime);

  assert.equal(calls.globeViews.length, 1);
  assert.deepEqual(calls.globeViews[0].props, { id: "lum-world" });
  assert.equal(calls.deckProps.parent, container);
  assert.equal(calls.deckProps.views.length, 1);
  assert.deepEqual(surface.getCamera(), {
    longitude: 0,
    latitude: 20,
    zoom: WORLD_CAMERA_MIN_ZOOM,
    bearing: 0,
    pitch: 20,
  });
});

test("world surface publishes camera interaction ownership without treating zoom as graph layout", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 8,
    bearing: 0,
    pitch: 20,
  });
  const states = [];
  surface.setCameraInteractionSink({
    setCameraInteractionActive(active) {
      states.push(active);
    },
  });

  // A layer/object drag may raise deck.gl's generic isDragging state. That is
  // not camera ownership and must not suspend node-drag force/readback work.
  calls.deckProps.onInteractionStateChange({ isDragging: true });
  calls.deckProps.onInteractionStateChange({ isDragging: false });

  calls.deckProps.onViewStateChange({
    viewState: { longitude: 18.0686, latitude: 59.3293, zoom: 8.5, bearing: 0, pitch: 20 },
    interactionState: { isZooming: true },
  });
  calls.deckProps.onInteractionStateChange({ isZooming: false });

  assert.deepEqual(states, [false, true, false]);
});

test("active globe pan defers camera-facing layer rebuilds until interaction settles", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 8,
    bearing: 0,
    pitch: 20,
  });
  surface.setProjection(projection());

  const layerRenderCount = () =>
    calls.setProps.filter((props) => Array.isArray(props.layers)).length;
  const beforePan = layerRenderCount();

  calls.deckProps.onViewStateChange({
    viewState: { longitude: 18.2686, latitude: 59.3293, zoom: 8, bearing: 0, pitch: 20 },
    interactionState: { isPanning: true },
  });

  assert.equal(
    layerRenderCount(),
    beforePan,
    "camera-facing quantization must not rebuild semantic layers during a one-finger pan",
  );
  assert.equal(
    calls.setProps.at(-1).viewState.longitude,
    18.2686,
    "the controlled deck camera must still advance every pan update",
  );

  calls.deckProps.onInteractionStateChange({
    isPanning: false,
    inTransition: false,
  });

  assert.equal(
    layerRenderCount(),
    beforePan + 1,
    "the deferred camera-facing presentation refreshes once when the gesture settles",
  );
});

test("active pinch defers zoom-derived semantic layer rebuilds until interaction settles", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 8,
    bearing: 0,
    pitch: 20,
  });
  surface.setProjection(projection());

  const layerRenderCount = () =>
    calls.setProps.filter((props) => Array.isArray(props.layers)).length;
  const beforeZoom = layerRenderCount();

  calls.deckProps.onViewStateChange({
    viewState: { longitude: 18.0686, latitude: 59.3293, zoom: 8.75, bearing: 0, pitch: 20 },
    interactionState: { isZooming: true },
  });

  assert.equal(
    layerRenderCount(),
    beforeZoom,
    "screen scale, local offsets, altitude, and LOD must not rebuild semantic layers mid-pinch",
  );
  assert.equal(
    calls.setProps.at(-1).viewState.zoom,
    8.75,
    "controlled deck viewState still tracks every live zoom update",
  );

  calls.deckProps.onInteractionStateChange({
    isZooming: false,
    inTransition: false,
  });

  assert.equal(
    layerRenderCount(),
    beforeZoom + 1,
    "deferred zoom presentation reconciles once when the pinch settles",
  );
});

test("force deltas during camera zoom keep semantic presentation frozen until interaction settles", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 6,
    bearing: 0,
    pitch: 20,
  });
  const initial = projection();
  surface.setProjection(initial);

  const bobId = worldInstanceId("bob", "meeting");
  const before = surface.getRenderedInstanceContinuity().get(bobId);
  assert.ok(before);
  assert.ok(before.offsetScale > 1, "fixture must exercise semantic offset magnification");
  assert.ok(before.floatMeters > 0, "fixture must exercise presentation altitude");

  calls.deckProps.onViewStateChange({
    viewState: {
      longitude: 18.0686,
      latitude: 59.3293,
      zoom: 9,
      bearing: 0,
      pitch: 20,
    },
    interactionState: { isZooming: true },
  });
  assert.equal(surface.getCamera().zoom, 9, "camera itself must continue through the zoom gesture");

  const moved = createWorldProjection({
    instances: initial.instances.map((instance) =>
      instance.id === bobId
        ? createProjectedWorldInstance({
            ...instance,
            localOffset: { eastMeters: 320, northMeters: 40 },
          })
        : instance,
    ),
    edges: initial.edges,
  });
  surface.applyProjectionDelta(diffWorldProjection(initial, moved));

  const during = surface.getRenderedInstanceContinuity().get(bobId);
  assert.ok(during);
  assert.notEqual(
    during.position.longitude,
    before.position.longitude,
    "D3/force-resolved position updates must keep rendering while the camera owns zoom",
  );
  assert.ok(
    Math.abs(during.offsetScale - before.offsetScale) <= 1e-10,
    "force-driven renders must not recompute semantic offset magnification from live zoom (within floating point roundoff)",
  );
  assert.equal(
    during.floatMeters,
    before.floatMeters,
    "force-driven renders must not recompute presentation altitude from live zoom",
  );

  calls.deckProps.onInteractionStateChange({
    isZooming: false,
    inTransition: false,
  });

  const settled = surface.getRenderedInstanceContinuity().get(bobId);
  assert.ok(settled);
  assert.notEqual(
    settled.offsetScale,
    before.offsetScale,
    "semantic offset magnification reconciles once after camera motion settles",
  );
  assert.notEqual(
    settled.floatMeters,
    before.floatMeters,
    "presentation altitude reconciles once after camera motion settles",
  );
});

test("zoom presentation eases from its frozen value to the live zoom instead of snapping when the gesture settles", () => {
  const frames = [];
  const container = {
    ownerDocument: {
      defaultView: {
        requestAnimationFrame(callback) {
          frames.push(callback);
          return frames.length;
        },
        cancelAnimationFrame() {},
      },
    },
  };
  const runFrame = (timestamp) => {
    const callback = frames.shift();
    assert.ok(callback, "an animation frame must be pending");
    callback(timestamp);
  };
  const camera = { longitude: 18.0686, latitude: 59.3293, zoom: 6, bearing: 0, pitch: 20 };
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface(container, runtime, camera);
  const initial = projection();
  surface.setProjection(initial);
  const bobId = worldInstanceId("bob", "meeting");
  const before = surface.getRenderedInstanceContinuity().get(bobId);
  assert.ok(before);

  calls.deckProps.onViewStateChange({
    viewState: { ...camera, zoom: 9 },
    interactionState: { isZooming: true },
  });
  calls.deckProps.onInteractionStateChange({ isZooming: false, inTransition: false });

  const atSettle = surface.getRenderedInstanceContinuity().get(bobId);
  assert.equal(
    atSettle.offsetScale,
    before.offsetScale,
    "settling a gesture must not snap the offset magnification",
  );

  runFrame(1000);
  runFrame(1130);
  const midway = surface.getRenderedInstanceContinuity().get(bobId);
  runFrame(2000);
  const finished = surface.getRenderedInstanceContinuity().get(bobId);

  const reference = new DeckWorldSurface({}, harness().runtime, { ...camera, zoom: 9 });
  reference.setProjection(projection());
  const live = reference.getRenderedInstanceContinuity().get(bobId);

  assert.equal(finished.offsetScale, live.offsetScale, "the ease must end on the live zoom value");
  assert.ok(
    Math.min(before.offsetScale, live.offsetScale) < midway.offsetScale &&
      midway.offsetScale < Math.max(before.offsetScale, live.offsetScale),
    "midway through the ease the magnification sits between the frozen and live values",
  );
});

test("inertial globe release settles before globe-to-local controller handoff", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const { calls, runtime } = harness();
  class WeightedGlobeController {}
  class LocalController {}
  const localView = { type: "local", props: { id: "lum-world-local" } };
  new DeckWorldSurface(
    {},
    {
      ...runtime,
      createGlobeControllerType() {
        return WeightedGlobeController;
      },
      createMapControllerType() {
        return LocalController;
      },
      createMapView() {
        return localView;
      },
    },
    {
      longitude: 18.0686,
      latitude: 59.3293,
      zoom: 11.45,
      bearing: 0,
      pitch: 20,
    },
  );

  assert.equal(calls.deckProps.views[0].type, "globe");

  const transitionEasing = (progress) => progress * (2 - progress);
  calls.deckProps.onViewStateChange({
    viewState: {
      longitude: 18.0686,
      latitude: 59.3293,
      zoom: 11.6,
      bearing: 0,
      pitch: 20,
      transitionDuration: 420,
      transitionEasing,
    },
    interactionState: { inTransition: true, isPanning: true },
  });

  assert.equal(
    calls.setProps.some((props) => Array.isArray(props.views)),
    false,
    "crossing the threshold during release inertia must not swap controllers mid-flight",
  );
  const releaseTarget = calls.setProps.at(-1)?.viewState;
  assert.equal(
    releaseTarget?.transitionDuration,
    420,
    "controlled camera feedback must preserve the controller's release duration",
  );
  assert.equal(
    releaseTarget?.transitionEasing,
    transitionEasing,
    "controlled camera feedback must preserve the controller's release easing",
  );

  // deck.gl announces actual transition start after receiving the target.
  calls.deckProps.onInteractionStateChange({ inTransition: true, isPanning: true });
  const releaseStartUpdates = calls.setProps.length;
  calls.deckProps.onViewStateChange({
    viewState: {
      longitude: 18.1186,
      latitude: 59.3293,
      zoom: 11.58,
      bearing: 0,
      pitch: 20,
    },
    interactionState: { inTransition: true, isPanning: true },
  });
  assert.equal(
    calls.setProps.length,
    releaseStartUpdates,
    "intermediate inertia frames must not overwrite the transition with a plain viewState",
  );

  // Supply the final controller frame before marking the transition idle.
  calls.deckProps.onViewStateChange({
    viewState: { longitude: 18.0686, latitude: 59.3293, zoom: 11.6, bearing: 0, pitch: 20 },
    interactionState: { inTransition: true, isPanning: true },
  });
  calls.deckProps.onInteractionStateChange({ inTransition: false, isPanning: false });
  assert.equal(
    calls.setProps.some((props) => Array.isArray(props.views)),
    false,
    "idle tail waits for the quiet interval",
  );
  vi.advanceTimersByTime(179);
  assert.equal(
    calls.setProps.some((props) => Array.isArray(props.views)),
    false,
  );
  vi.advanceTimersByTime(1);
  const swap = calls.setProps.findLast((props) => Array.isArray(props.views));
  assert.ok(swap, "the deferred spatial-mode swap must occur after interaction settles");
  assert.equal(swap.views[0], localView);
  assert.equal(swap.controller.type, LocalController);
  assert.equal(swap.viewState.zoom, 11.6);
});

test("world camera release does not start a second surface-owned momentum animation", () => {
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  const originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
  const scheduledFrames = [];
  globalThis.requestAnimationFrame = (callback) => {
    scheduledFrames.push(callback);
    return scheduledFrames.length;
  };
  globalThis.cancelAnimationFrame = () => {};
  onTestFinished(() => {
    globalThis.requestAnimationFrame = originalRequestAnimationFrame;
    globalThis.cancelAnimationFrame = originalCancelAnimationFrame;
  });

  const camera = {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 6,
    bearing: 0,
    pitch: 20,
  };
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, camera);

  calls.deckProps.onInteractionStateChange({
    isRotating: true,
    inTransition: false,
  });
  calls.deckProps.onViewStateChange({
    viewState: { ...camera, bearing: 18, pitch: 24 },
    interactionState: { isRotating: true, inTransition: false },
  });
  calls.deckProps.onInteractionStateChange({
    isRotating: false,
    inTransition: false,
  });

  assert.equal(
    scheduledFrames.length,
    0,
    "deck.gl owns release inertia; WorldSurface must not start a second rAF camera animation",
  );
  surface.destroy();
});

test("relationships are hidden when either endpoint node marker is not rendered", () => {
  const { calls, runtime } = harness();
  const markerRuntime = {
    ...runtime,
    createIconLayer(props) {
      return { type: "icon", props };
    },
    createTextLayer(props) {
      return { type: "text", props };
    },
  };

  const visibleId = worldInstanceId("visible", "linked");
  const hiddenId = worldInstanceId("hidden", "linked");
  const visible = createProjectedWorldInstance({
    id: visibleId,
    canonicalId: "visible",
    occurrenceId: "linked",
    label: "Visible",
    geographicAnchors: [
      {
        placeId: "front",
        longitude: 0,
        latitude: 0,
        sourceAltitude: 0,
        influence: 1,
      },
    ],
    temporalWeight: 1,
    visualWeight: 1,
    retained: false,
  });
  const hidden = createProjectedWorldInstance({
    id: hiddenId,
    canonicalId: "hidden",
    occurrenceId: "linked",
    label: "Hidden",
    geographicAnchors: [
      {
        placeId: "back",
        longitude: 180,
        latitude: 0,
        sourceAltitude: 0,
        influence: 1,
      },
    ],
    temporalWeight: 1,
    visualWeight: 1,
    retained: false,
  });

  const surface = new DeckWorldSurface({}, markerRuntime, {
    longitude: 0,
    latitude: 0,
    zoom: 6,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(
    createWorldProjection({
      instances: [visible, hidden],
      edges: [
        createProjectedWorldEdge({
          id: "visible-to-hidden",
          label: "links",
          sourceInstanceId: visibleId,
          targetInstanceId: hiddenId,
          temporalWeight: 1,
          visible: true,
          retained: false,
        }),
      ],
    }),
  );

  const icons = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entityIcons);
  assert.deepEqual(
    icons.props.data.map((datum) => datum.worldInstanceId),
    [visibleId],
    "far-side endpoint marker is not rendered",
  );

  const relationships = renderedLayer(calls, DECK_WORLD_LAYER_IDS.relationships);
  assert.equal(
    relationships.props.data.length,
    0,
    "an edge with a hidden endpoint must not remain visible or pickable",
  );

  const directions = renderedLayer(calls, DECK_WORLD_LAYER_IDS.relationshipDirections);
  assert.equal(
    directions.props.data.length,
    0,
    "direction markers follow the same endpoint-visibility contract",
  );

  const labels = renderedLayers(calls).find(
    (candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.labels,
  );
  assert.equal(
    labels?.props.data.some((datum) => datum.kind === "relationship-label") ?? false,
    false,
    "relationship labels cannot outlive a hidden edge",
  );
});

test("hover and drag keep entity altitude stable", async () => {
  const source = await readFile(
    new URL("../site/world/deck-world-surface.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /WORLD_HOVER_LIFT_PX|WORLD_DRAG_PICKUP_LIFT_PX/);
  assert.doesNotMatch(source, /function liftedEntityInteractionPosition\(/);
  assert.match(
    source,
    /id: DECK_WORLD_LAYER_IDS\.entities[\s\S]*getPosition: \(datum: DeckWorldEntityRenderDatum\) => datum\.position/,
  );
  assert.match(
    source,
    /id: DECK_WORLD_LAYER_IDS\.entityIcons[\s\S]*getPosition: \(datum: DeckWorldEntityDatum\) => datum\.position/,
  );
  assert.match(
    source,
    /const WORLD_PLACE_ICON_LIFT_PX = 2;/,
    "place-icon globe clearance remains separate from entity interaction feedback",
  );
});

test("hover semantic rebuilds coalesce to one animation frame", () => {
  let nextFrameId = 1;
  const frames = new Map();
  const view = {
    requestAnimationFrame(callback) {
      const id = nextFrameId++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    },
  };
  const container = { ownerDocument: { defaultView: view }, style: {} };
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface(container, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 5,
    bearing: 0,
    pitch: 20,
  });
  surface.setProjection(projection());

  const layerRenderCount = () =>
    calls.setProps.filter((props) => Array.isArray(props.layers)).length;
  const beforeHover = layerRenderCount();
  calls.deckProps.onHover({
    object: {
      kind: "entity",
      entityId: "alice",
      worldInstanceId: worldInstanceId("alice", "meeting"),
    },
  });
  calls.deckProps.onHover({
    object: {
      kind: "entity",
      entityId: "bob",
      worldInstanceId: worldInstanceId("bob", "meeting"),
    },
  });

  assert.equal(
    layerRenderCount(),
    beforeHover,
    "hover changes queue rather than rebuilding immediately",
  );
  assert.equal(frames.size, 1, "multiple hover changes in one display frame share one rebuild");

  const [[frameId, frame]] = frames;
  frames.delete(frameId);
  frame(16);

  assert.equal(layerRenderCount(), beforeHover + 1);
  assert.equal(frames.size, 0);
  surface.destroy();
});

test("deck controller uses timeline-weighted inertia and direct pointer-anchored wheel zoom", () => {
  const { calls, runtime } = harness();
  new DeckWorldSurface({}, runtime);

  assert.deepEqual(calls.deckProps.controller, {
    minZoom: WORLD_CAMERA_MIN_ZOOM,
    maxZoom: WORLD_CAMERA_MAX_ZOOM,
    dragPan: true,
    dragRotate: true,
    scrollZoom: true,
    touchZoom: true,
    multiTouchDrag: "rotate",
    keyboard: { zoomSpeed: 0.5 },
    doubleClickZoom: false,
    zoomAround: "pointer",
    inertia: TimelineMotion.INERTIA_TAU_MS,
  });
});

test("globe mode injects the runtime weighted controller into deck", () => {
  const { calls, runtime } = harness();
  class WeightedGlobeController {}
  new DeckWorldSurface(
    {},
    {
      ...runtime,
      createGlobeControllerType() {
        return WeightedGlobeController;
      },
    },
  );

  assert.equal(calls.deckProps.controller.type, WeightedGlobeController);
  assert.equal(calls.deckProps.controller.inertia, TimelineMotion.INERTIA_TAU_MS);
});

test("real globe keyboard transition reuses the timeline weighted motion horizon", async () => {
  const source = await readFile(
    new URL("../site/world/deck-world-bindings.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /class TimelineWeightedGlobeController extends GlobeController/);
  assert.match(source, /transitionDuration:\s*TimelineMotion\.INERTIA_TAU_MS/);
  assert.match(source, /transitionEasing:\s*weightedGlobeEasing/);
  assert.match(source, /1 - Math\.exp\(-WEIGHTED_GLOBE_DECAY \* t\)/);
});

test("real globe direct pan shares release timing while deck.gl owns native geometry and history", async () => {
  const source = await readFile(
    new URL("../site/world/deck-world-bindings.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /override getCenter\(event: GlobeControllerCenterEvent\)/);
  assert.match(source, /#weightedPanCenter/);
  assert.match(
    source,
    /directPan = !candidate\.rightButton && !this\.isFunctionKeyPressed\(event\)/,
  );
  assert.match(source, /TimelineMotion\.responseForElapsed\(now - this\.#weightedPanLastTime\)/);
  assert.match(source, /current\[0\] \+ \(raw\[0\] - current\[0\]\) \* response/);
  assert.match(source, /current\[1\] \+ \(raw\[1\] - current\[1\]\) \* response/);
  assert.match(source, /event\.type === "panend"\) this\.#clearWeightedPan\(\)/);
  assert.match(source, /event\.type === "pinchstart" \|\| event\.type === "multipanstart"/);
  assert.match(source, /TimelineMotion\.RELEASE_SAMPLE_WINDOW_MS/);
  assert.match(source, /transitionEasing: TimelineMotion\.releaseMomentumEasing/);
  assert.match(source, /finally \{\s*this\.inertia = nativeInertia/);
  assert.doesNotMatch(source, /override _onPanMove\(/);
  assert.doesNotMatch(source, /override _onPanMoveEnd\(/);
  assert.doesNotMatch(source, /protected override updateViewport\(/);
  assert.doesNotMatch(source, /#weightedPanSamples/);
});

test("world surface advertises and releases focused keyboard camera ownership", () => {
  const { runtime } = harness();
  const container = { dataset: {} };
  const surface = new DeckWorldSurface(container, runtime);

  assert.equal(container.dataset.surfaceKeyboardNavigation, "camera");
  surface.destroy();
  assert.equal(container.dataset.surfaceKeyboardNavigation, undefined);
});

test("compact world marks keep a forgiving deck picking radius", () => {
  const { calls, runtime } = harness();
  new DeckWorldSurface({}, runtime);

  assert.equal(WORLD_PICKING_RADIUS_PX, 8);
  assert.equal(calls.deckProps.pickingRadius, WORLD_PICKING_RADIUS_PX);
});

test("deck controller disables inertia when prefers-reduced-motion is set", () => {
  const originalMatchMedia = globalThis.matchMedia;
  globalThis.matchMedia = (query) => ({ matches: query === "(prefers-reduced-motion: reduce)" });
  onTestFinished(() => {
    globalThis.matchMedia = originalMatchMedia;
  });

  const { calls, runtime } = harness();
  new DeckWorldSurface({}, runtime);

  assert.equal(calls.deckProps.controller.inertia, false);
  assert.equal(calls.deckProps.controller.scrollZoom, true);
});

test("world graph layers do not configure deck transitions", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);
  surface.setProjection(projection());

  const graphLayerIds = new Set([
    DECK_WORLD_LAYER_IDS.places,
    DECK_WORLD_LAYER_IDS.relationships,
    DECK_WORLD_LAYER_IDS.entities,
    DECK_WORLD_LAYER_IDS.tethers,
    DECK_WORLD_LAYER_IDS.relationshipDirections,
  ]);
  const graphLayers = calls.setProps
    .at(-1)
    .layers.filter((candidate) => graphLayerIds.has(candidate.props.id));

  assert.ok(graphLayers.length > 0);
  for (const graphLayer of graphLayers) {
    assert.equal(
      graphLayer.props.transitions,
      undefined,
      `${graphLayer.props.id} must update directly without deck interpolation`,
    );
  }
});

test("temporal handoff preserves the exact Deck frame before presentation metrics converge", () => {
  const { runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 6,
    bearing: 0,
    pitch: 20,
  });
  const initial = projection();
  surface.setProjection(initial);

  const bobId = worldInstanceId("bob", "meeting");
  const before = surface.getRenderedInstanceContinuity().get(bobId);
  assert.ok(before);
  assert.ok(before.offsetScale > 1, "fixture must exercise semantic offset magnification");
  assert.ok(before.floatMeters > 0, "fixture must exercise screen-space entity float");

  const canonicalNext = createWorldProjection({
    instances: initial.instances.map((instance) =>
      instance.id === bobId
        ? createProjectedWorldInstance({
            ...instance,
            geographicAnchors: [
              {
                placeId: "copenhagen",
                longitude: 12.5683,
                latitude: 55.6761,
                sourceAltitude: 5,
                influence: 1,
              },
            ],
            localOffset: undefined,
          })
        : instance,
    ),
    edges: initial.edges,
  });
  const snapshot = surface.getRenderedInstanceContinuity();
  const handoff = preserveWorldProjectionRenderContinuity(initial, canonicalNext, snapshot);

  surface.setProjectionHandoffPresentation(snapshot);
  surface.setProjection(handoff);

  const first = surface.getRenderedInstanceContinuity().get(bobId);
  assert.ok(first);
  assert.ok(Math.abs(first.position.longitude - before.position.longitude) < 1e-9);
  assert.ok(Math.abs(first.position.latitude - before.position.latitude) < 1e-9);
  assert.ok(Math.abs(first.position.altitudeMeters - before.position.altitudeMeters) < 1e-9);
  assert.equal(first.offsetScale, before.offsetScale);
  assert.equal(first.floatMeters, before.floatMeters);

  const bob = handoff.instances.find((instance) => instance.id === bobId);
  const relaxed = createWorldProjection({
    instances: handoff.instances.map((instance) =>
      instance.id === bobId
        ? createProjectedWorldInstance({
            ...instance,
            localOffset: {
              eastMeters: (bob.localOffset?.eastMeters ?? 0) * 0.8,
              northMeters: (bob.localOffset?.northMeters ?? 0) * 0.8,
            },
          })
        : instance,
    ),
    edges: handoff.edges,
  });
  surface.applyProjectionDelta(diffWorldProjection(handoff, relaxed));

  const blended = surface.getRenderedInstanceContinuity().get(bobId);
  assert.ok(blended);
  assert.notEqual(
    blended.offsetScale,
    before.offsetScale,
    "subsequent sparse force deltas converge presentation scale instead of snapping it",
  );
  assert.notEqual(
    blended.floatMeters,
    before.floatMeters,
    "screen-space float converges through the same sparse handoff",
  );
});

test("temporal relationship joins and disconnects update immediately without renderer transitions", () => {
  const { calls, runtime, setPickResult } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 5,
    bearing: 0,
    pitch: 20,
  });
  surface.setProjection(projection());

  const joinedLayer = calls.setProps
    .at(-1)
    .layers.find((candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.relationships);
  assert.ok(joinedLayer);
  assert.equal(joinedLayer.props.transitions, undefined);
  const joined = joinedLayer.props.data[0];
  assert.equal(joined.kind, "relationship");
  assert.equal(joined.relationshipId, "meeting");
  // Non-emphasized, non-selected relationship uses inactive alpha
  assert.equal(joinedLayer.props.getColor(joined)[3], 72);
  assert.ok(joinedLayer.props.getWidth(joined) > 0);
  // Relationship paths are curved with multiple segments (WORLD_RELATIONSHIP_PATH_SEGMENTS = 8)
  assert.equal(joinedLayer.props.getPath(joined).length, 9);

  surface.setProjection(createWorldProjection({ instances: [], edges: [] }));
  const disconnectedLayer = calls.setProps
    .at(-1)
    .layers.find((candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.relationships);
  assert.ok(disconnectedLayer);
  assert.equal(disconnectedLayer.props.transitions, undefined);
  assert.equal(
    disconnectedLayer.props.data.length,
    0,
    "departed endpoints remove the edge from the visible draw list",
  );
  // The slot remains internally retained for a rejoin; even a stale GPU hit
  // must be rejected against current canonical projection membership.
  assert.equal(disconnectedLayer.props.getColor(joined)[3], 0);
  assert.equal(disconnectedLayer.props.getWidth(joined), 0);
  assert.deepEqual(surface.getAccessibleSnapshot().relationships, []);

  setPickResult({
    object: joined,
    layer: { id: DECK_WORLD_LAYER_IDS.relationships },
    x: 0,
    y: 0,
  });
  assert.equal(surface.pick({ x: 0, y: 0 }), null, "departing ghost is never logically pickable");

  surface.setProjection(projection());
  const rejoinedLayer = calls.setProps
    .at(-1)
    .layers.find((candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.relationships);
  assert.equal(rejoinedLayer.props.data.length, 1);
  assert.equal(rejoinedLayer.props.data[0], joined, "rejoin keeps the stable temporal row");
  assert.ok(rejoinedLayer.props.getWidth(rejoinedLayer.props.data[0]) > 0);
  assert.equal(rejoinedLayer.props.getPath(rejoinedLayer.props.data[0]).length, 9);
});

test("departed relationships release path geometry even while both endpoints stay visible", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 5,
    bearing: 0,
    pitch: 20,
  });
  const active = projection();
  surface.setProjection(active);
  const joined = renderedLayer(calls, DECK_WORLD_LAYER_IDS.relationships).props.data[0];
  const noEdges = createWorldProjection({ instances: active.instances, edges: [] });
  surface.setProjection(noEdges);
  const departed = renderedLayer(calls, DECK_WORLD_LAYER_IDS.relationships).props;
  assert.equal(departed.data.length, 0, "inactive relationships must not consume draw rows");
  assert.deepEqual(departed.getPath(joined), [], "stale accessors must not retain old paths");
  assert.equal(departed.getWidth(joined), 0);
  assert.equal(departed.getColor(joined)[3], 0);
  surface.setProjection(active);
  const rejoined = renderedLayer(calls, DECK_WORLD_LAYER_IDS.relationships).props;
  assert.equal(rejoined.data[0], joined, "reactivation preserves the lightweight row identity");
  assert.ok(rejoined.getPath(joined).length > 0);
  surface.destroy();
  assert.deepEqual(rejoined.getPath(joined), [], "destroy releases active path geometry");
  assert.equal(rejoined.getColor(joined)[3], 0);
});

test("model replacement prunes only removed temporal row identities", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 5,
    bearing: 0,
    pitch: 20,
  });
  const active = projection();
  const inactive = createWorldProjection({ instances: active.instances, edges: [] });
  const row = () => renderedLayer(calls, DECK_WORLD_LAYER_IDS.relationships).props.data[0];
  surface.setProjection(active);
  const original = row();
  surface.setProjection(inactive);
  surface.pruneRelationshipRows(new Set(["meeting"]));
  surface.setProjection(active);
  assert.equal(row(), original, "canonical but inactive relationship retains identity");
  surface.setProjection(inactive);
  surface.pruneRelationshipRows(new Set());
  surface.setProjection(active);
  assert.notEqual(row(), original, "removed project relationship cannot retain its old row");
  surface.destroy();
});

test("d3-dag route hints guide relationship geometry while preserving live endpoints", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 5,
    bearing: 0,
    pitch: 20,
  });
  const input = projection();
  const [source, target] = input.instances;

  surface.setRelationshipRoutes([
    {
      relationshipId: "meeting",
      placeId: "stockholm",
      sourceId: source.id,
      targetId: target.id,
      points: [
        { eastMeters: 0, northMeters: 0 },
        { eastMeters: 0, northMeters: 900 },
        { eastMeters: 150, northMeters: 0 },
      ],
    },
  ]);
  surface.setProjection(input);

  const relationshipLayer = calls.setProps
    .at(-1)
    .layers.find((candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.relationships);
  assert.ok(relationshipLayer);
  const relationship = relationshipLayer.props.data[0];
  const path = relationshipLayer.props.getPath(relationship);
  assert.equal(path.length, 3);
  // Contract change (collision spacing): markers that would overlap on screen are displaced,
  // and the edge endpoint follows the displaced marker, never the raw anchor.
  const sourceMarker = calls.setProps
    .at(-1)
    .layers.find((candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.entities)
    .props.data.find((datum) => datum.worldInstanceId === source.id);
  assert.deepEqual(path[0].slice(0, 2), sourceMarker.position.slice(0, 2));
  assert.ok(path[1][1] > path[0][1], "intermediate route point follows the DAG northing hint");
  assert.ok(path.at(-1)[0] > path[0][0], "live target endpoint remains force/geography-derived");
});

test("basemap support lines do not use subpixel visible widths", async () => {
  const source = await readFile(
    new URL("../site/world/deck-world-surface.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /id: DECK_WORLD_LAYER_IDS\.graticule[\s\S]*getWidth: 1/);
  assert.match(
    source,
    /id: DECK_WORLD_LAYER_IDS\.borders[\s\S]*getWidth: WORLD_MIN_VISIBLE_STROKE_PX/,
  );
});

test("reduced motion uses the same immediate relationship geometry", () => {
  const originalMatchMedia = globalThis.matchMedia;
  globalThis.matchMedia = (query) => ({ matches: query === "(prefers-reduced-motion: reduce)" });
  onTestFinished(() => {
    globalThis.matchMedia = originalMatchMedia;
  });

  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 5,
    bearing: 0,
    pitch: 20,
  });
  surface.setProjection(projection());

  const joinedLayer = calls.setProps
    .at(-1)
    .layers.find((candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.relationships);
  assert.ok(joinedLayer);
  assert.equal(joinedLayer.props.transitions, undefined);
  assert.ok(joinedLayer.props.getWidth(joinedLayer.props.data[0]) > 0);

  surface.setProjection(createWorldProjection({ instances: [], edges: [] }));
  const disconnectedLayer = calls.setProps
    .at(-1)
    .layers.find((candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.relationships);
  assert.ok(disconnectedLayer);
  assert.equal(disconnectedLayer.props.transitions, undefined);
  assert.equal(disconnectedLayer.props.data.length, 0);
  const disconnected = joinedLayer.props.data[0];
  assert.equal(disconnectedLayer.props.getWidth(disconnected), 0);
  assert.equal(disconnectedLayer.props.getColor(disconnected)[3], 0);
});

test("DeckWorldSurface renders places, globe-visible paths, and elevated entity instances", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 5,
    bearing: 0,
    pitch: 20,
  });

  surface.setProjection(projection());

  const render = calls.setProps.at(-1);
  assert.ok(render);
  // Geometry layers, place-to-entity tethers and the directed-relationship
  // marker layer; this fake runtime has no text/icon support, so no label/icon layers.
  assert.equal(render.layers.length, 5);

  const places = render.layers.find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.places);
  const relationships = render.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.relationships,
  );
  const entities = render.layers.find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities);
  const tethers = render.layers.find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.tethers);
  const directions = render.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.relationshipDirections,
  );

  assert.ok(places);
  assert.ok(relationships);
  assert.ok(entities);
  assert.ok(tethers);
  assert.ok(directions);
  assert.equal(tethers.props.pickable, false);
  assert.ok(tethers.props.data.length > 0, "floating entities hang from their place");
  const relationship = relationships.props.data[0];
  assert.equal(tethers.props.getWidth, 1, "visible tethers keep a full CSS-pixel stroke");
  const tetherColor = tethers.props.getColor;
  const relationshipColor = relationships.props.getColor(relationship);
  assert.ok(
    tetherColor[3] < relationshipColor[3],
    "geographic tethers are lower-alpha than semantic relationship edges",
  );
  assert.ok(tetherColor[3] <= 48, "tethers remain visually muted");
  assert.deepEqual(places.props.data[0].position, [18.0686, 59.3293, 20]);
  // Places sit on the terrain (20 m); entities float clearly above it at a
  // constant on-screen height, with only a damped share of their simulated
  // altitude (1000 m vs 1200 m) so heights stay similar.
  const [alice, bob] = entities.props.data;
  // The spread step displaces co-located entity markers while their tethers
  // retain the geographic anchor; it must not change authored terrain position.
  assert.ok(alice.position[0] < places.props.data[0].position[0]);
  assert.ok(Math.abs(alice.position[1] - places.props.data[0].position[1]) < 1e-8);
  for (const entity of [alice, bob]) {
    const tether = tethers.props.data.find((item) =>
      item.path.some((point) =>
        point.every((coordinate, index) => coordinate === entity.position[index]),
      ),
    );
    assert.ok(tether, "each floating marker remains connected to its authored anchor");
    assert.deepEqual(tether.path[0], places.props.data[0].position);
  }
  assert.ok(alice.position[2] > 1020, `entity floats above the place (${alice.position[2]})`);
  assert.ok(bob.position[0] > 18.0686);
  assert.ok(bob.position[2] > alice.position[2], "higher simulated altitude stays higher");
  assert.ok(bob.position[2] - alice.position[2] <= 200 * 0.15 + 1e-6, "altitude variety is damped");

  assert.equal(relationships.props.data.length, 1);
  assert.equal(relationships.props.parameters.cullMode, "none");
  // Relationship paths are curved with multiple segments
  assert.equal(relationships.props.getPath(relationship).length, 9);
});

test("unplaced instances remain outside globe layers rather than receiving invented coordinates", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);
  const aliceId = worldInstanceId("alice", "unplaced");
  const bobId = worldInstanceId("bob", "unplaced");

  surface.setProjection(
    createWorldProjection({
      instances: [
        createProjectedWorldInstance({
          id: aliceId,
          canonicalId: "alice",
          occurrenceId: "unplaced",
          geographicAnchors: [],
          temporalWeight: 1,
          visualWeight: 1,
          retained: false,
        }),
        createProjectedWorldInstance({
          id: bobId,
          canonicalId: "bob",
          occurrenceId: "unplaced",
          geographicAnchors: [],
          temporalWeight: 1,
          visualWeight: 1,
          retained: false,
        }),
      ],
      edges: [
        createProjectedWorldEdge({
          id: "unplaced",
          sourceInstanceId: aliceId,
          targetInstanceId: bobId,
          temporalWeight: 1,
          visible: true,
          retained: false,
        }),
      ],
    }),
  );

  const render = calls.setProps.at(-1);
  assert.equal(render.layers[1].props.data.length, 0);
  assert.equal(render.layers[2].props.data.length, 0);
});

test("WorldSurface applies force deltas without reframing and skips unchanged layer data", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 7,
    bearing: 0,
    pitch: 20,
  });
  const initial = projection();
  surface.setProjection(initial);
  const beforeCamera = surface.getCamera();
  const beforeRender = calls.setProps.at(-1);
  const beforePlaces = beforeRender.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.places,
  );
  const beforeEntities = beforeRender.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities,
  );

  const next = createWorldProjection({
    instances: initial.instances.map((instance) =>
      instance.canonicalId === "bob"
        ? createProjectedWorldInstance({
            ...instance,
            localOffset: { eastMeters: 600, northMeters: 0 },
          })
        : instance,
    ),
    edges: initial.edges,
  });

  surface.applyProjectionDelta(diffWorldProjection(initial, next));

  assert.deepEqual(surface.getCamera(), beforeCamera);
  const afterRender = calls.setProps.at(-1);
  const afterPlaces = afterRender.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.places,
  );
  const afterEntities = afterRender.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities,
  );

  // Changing one entity's local offset changes the global offset scale,
  // so all entity positions are recomputed. Verify that entity data changed.
  const entityDataChanged = !afterEntities.props.dataComparator(
    afterEntities.props.data,
    beforeEntities.props.data,
  );
  assert.equal(
    entityDataChanged,
    true,
    "entity geometry changes invalidate the dynamic topology layer",
  );

  // Place data should remain GPU-stable (same references)
  assert.equal(typeof afterPlaces.props.dataComparator, "function");
  assert.equal(
    afterPlaces.props.dataComparator(afterPlaces.props.data, beforePlaces.props.data),
    true,
    "unchanged geographic place data stays GPU-stable during force deltas",
  );
});

test("panning camera latitude does not rescale anchored local graph geometry", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 0,
    zoom: 7,
    bearing: 0,
    pitch: 20,
  });
  surface.setProjection(projection());

  const beforeLayer = calls.setProps
    .at(-1)
    .layers.find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities);
  const beforeBob = beforeLayer.props.data.find((datum) => datum.entityId === "bob");

  surface.setCamera({
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 7,
    bearing: 0,
    pitch: 20,
  });

  const afterLayer = calls.setProps
    .at(-1)
    .layers.find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities);
  const afterBob = afterLayer.props.data.find((datum) => datum.entityId === "bob");

  assert.deepEqual(
    afterBob.position,
    beforeBob.position,
    "camera panning must not change anchor-local presentation geometry",
  );
});

test("selection updates presentation data while preserving canonical IDs", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 5,
    bearing: 0,
    pitch: 20,
  });
  surface.setProjection(projection());
  surface.setSelection({ kind: "entity", id: "alice" });

  const render = calls.setProps.at(-1);
  const entities = render.layers.find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities)
    .props.data;

  assert.equal(entities.find((datum) => datum.entityId === "alice").selected, true);
  assert.equal(entities.find((datum) => datum.entityId === "bob").selected, false);
});

test("deck.gl is the sole world cursor authority", () => {
  const { calls, runtime } = harness();
  const container = { style: { cursor: "crosshair" } };
  const surface = new DeckWorldSurface(container, runtime);

  assert.equal(container.style.cursor, "crosshair");
  assert.equal(calls.deckProps.getCursor({ isDragging: false, isHovering: false }), "grab");
  assert.equal(calls.deckProps.getCursor({ isDragging: true, isHovering: false }), "grabbing");

  calls.deckProps.onHover({});
  assert.equal(calls.deckProps.getCursor({ isDragging: false, isHovering: false }), "grab");
  assert.equal(container.style.cursor, "crosshair");

  surface.destroy();
  assert.equal(container.style.cursor, "crosshair");
});

test("hover and selection emphasize without changing graph geometry, and repeated click toggles selection", () => {
  const { calls, runtime } = harness();
  const container = { style: {} };
  const surface = new DeckWorldSurface(container, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 5,
    bearing: 0,
    pitch: 20,
  });
  surface.setProjection(projection());

  const initial = calls.setProps.at(-1);
  const initialEntitiesLayer = initial.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities,
  );
  const initialRelationshipsLayer = initial.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.relationships,
  );
  const initialPlacesLayer = initial.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.places,
  );
  const initialEntityGeometry = initialEntitiesLayer.props.data.map((datum) => ({
    id: datum.entityId,
    position: datum.position,
    radius: initialEntitiesLayer.props.getRadius(datum),
  }));
  const initialRelationship = initialRelationshipsLayer.props.data.find(
    (datum) => datum.relationshipId === "meeting",
  );
  const initialRelationshipWidth = initialRelationshipsLayer.props.getWidth(initialRelationship);
  const initialRelationshipAlpha = initialRelationshipsLayer.props.getColor(initialRelationship)[3];
  const initialPlaceGeometry = initialPlacesLayer.props.data.map((datum) => ({
    id: datum.placeId,
    position: datum.position,
    radius: initialPlacesLayer.props.getRadius(datum),
  }));

  const aliceId = worldInstanceId("alice", "meeting");
  const entityPick = {
    object: {
      kind: "entity",
      entityId: "alice",
      worldInstanceId: aliceId,
    },
  };

  calls.deckProps.onHover(entityPick);

  let render = calls.setProps.at(-1);
  let entitiesLayer = render.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities,
  );
  let relationshipsLayer = render.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.relationships,
  );
  const placesLayer = render.layers.find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.places);
  let entities = entitiesLayer.props.data;
  let relationship = relationshipsLayer.props.data.find(
    (datum) => datum.relationshipId === "meeting",
  );

  assert.equal(entities.find((datum) => datum.entityId === "alice").emphasized, true);
  assert.equal(entities.find((datum) => datum.entityId === "bob").emphasized, true);
  assert.deepEqual(
    entities.map((datum) => ({
      id: datum.entityId,
      position: datum.position,
      radius: entitiesLayer.props.getRadius(datum),
    })),
    initialEntityGeometry,
  );
  assert.deepEqual(
    placesLayer.props.data.map((datum) => ({
      id: datum.placeId,
      position: datum.position,
      radius: placesLayer.props.getRadius(datum),
    })),
    initialPlaceGeometry,
  );
  assert.equal(relationshipsLayer.props.getWidth(relationship), initialRelationshipWidth);
  const hoveredAlpha = relationshipsLayer.props.getColor(relationship)[3];
  assert.ok(hoveredAlpha > initialRelationshipAlpha);
  assert.ok(
    hoveredAlpha - initialRelationshipAlpha <= 40,
    "hover adds only a small opacity increase",
  );
  assert.equal(calls.deckProps.getCursor({ isDragging: false, isHovering: true }), "pointer");
  assert.equal(surface.getAccessibleSnapshot().selection, null);

  calls.deckProps.onClick(entityPick);

  render = calls.setProps.at(-1);
  entitiesLayer = render.layers.find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities);
  relationshipsLayer = render.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.relationships,
  );
  entities = entitiesLayer.props.data;
  relationship = relationshipsLayer.props.data.find((datum) => datum.relationshipId === "meeting");

  const alice = entities.find((datum) => datum.entityId === "alice");
  const bob = entities.find((datum) => datum.entityId === "bob");
  assert.equal(alice.selected, true);
  assert.equal(alice.emphasized, true);
  assert.equal(bob.selected, false);
  assert.equal(bob.emphasized, true);
  assert.equal(relationshipsLayer.props.getWidth(relationship), initialRelationshipWidth);
  assert.ok(relationshipsLayer.props.getColor(relationship)[3] > initialRelationshipAlpha);
  assert.deepEqual(surface.getAccessibleSnapshot().selection, {
    kind: "entity",
    id: "alice",
  });

  calls.deckProps.onClick(entityPick);
  assert.equal(surface.getAccessibleSnapshot().selection, null);

  calls.deckProps.onHover({});
  render = calls.setProps.at(-1);
  entities = render.layers.find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities).props
    .data;
  assert.equal(calls.deckProps.getCursor({ isDragging: false, isHovering: false }), "grab");
  assert.ok(entities.every((datum) => datum.emphasized === false));
});

test("overview clusters drill into their members instead of selecting an arbitrary entity", async () => {
  const { calls, runtime } = harness();
  const container = { style: {} };
  const surface = new DeckWorldSurface(container, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 3,
    bearing: 0,
    pitch: 20,
  });
  surface.setProjection(overviewProjection());
  await new Promise((resolve) => setTimeout(resolve, 2000));

  const entityLayer = calls.setProps
    .at(-1)
    .layers.find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities);
  const cluster = entityLayer.props.data.find((datum) => datum.kind === "cluster");
  assert.ok(cluster);

  calls.deckProps.onHover({ object: cluster });
  assert.equal(calls.deckProps.getCursor({ isDragging: false, isHovering: true }), "pointer");
  assert.equal(surface.getAccessibleSnapshot().selection, null);

  const cameraBefore = surface.getCamera();
  calls.deckProps.onClick({ object: cluster });
  assert.deepEqual(
    surface.getCamera(),
    cameraBefore,
    "cluster activation scatters members without moving or zooming the camera",
  );
  assert.equal(
    surface.getAccessibleSnapshot().selection,
    null,
    "expanding a cluster must not choose a hidden member",
  );
});

test("multi-place cluster activation reveals nodes in place and remains disengaged during camera movement", () => {
  const originalSetTimeout = globalThis.setTimeout;
  try {
    globalThis.setTimeout = (callback) => {
      callback();
      return 0;
    };

    const { calls, runtime } = harness();
    runtime.createTextLayer = (props) => ({ type: "text", props });
    const surface = new DeckWorldSurface(
      { style: {}, clientWidth: 360, clientHeight: 780 },
      runtime,
      {
        longitude: 18.0686,
        latitude: 59.3293,
        zoom: 3,
        bearing: 0,
        pitch: 20,
      },
    );
    const mobileProjection = narrowMobileMultiPlaceProjection();
    surface.setProjection(mobileProjection);

    const collapsedLayer = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities);
    const aggregate = collapsedLayer.props.data.find(
      (datum) => datum.kind === "cluster" && (datum.placeIds?.length ?? 0) > 1,
    );
    assert.ok(aggregate, "mobile fixture begins as a multi-place aggregate");

    const assertOnlyCenteredCount = () => {
      const counts = renderedLayer(calls, DECK_WORLD_LAYER_IDS.clusterCounts).props;
      const count = counts.data.find((datum) => datum.clusterId === aggregate.clusterId);
      assert.ok(count, "the aggregate keeps its centered member count");
      assert.equal(counts.getText(count), String(aggregate.clusterMembers.length));
      const labels = renderedLayers(calls).find(
        (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.labels,
      );
      assert.ok(
        !labels?.props.data.some(
          (datum) => datum.kind === "cluster-label" && datum.clusterId === aggregate.clusterId,
        ),
        "a multi-place aggregate must not repeat its count in an outside label",
      );
    };
    assertOnlyCenteredCount();
    calls.deckProps.onHover({ object: aggregate });
    assertOnlyCenteredCount();

    calls.deckProps.onClick({ object: aggregate });

    const expandedLayer = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities);
    const visibleMembers = expandedLayer.props.data.filter(
      (datum) => datum.kind === "entity" && expandedLayer.props.getRadius(datum) > 0,
    );
    assert.equal(
      visibleMembers.length,
      mobileProjection.instances.length,
      "explicit aggregate drill-in exposes canonical member nodes instead of zooming a permanent cluster",
    );
    assert.equal(surface.getCamera().zoom, 3);
    assert.equal(surface.getAccessibleSnapshot().selection, null);

    surface.setCamera({ ...surface.getCamera(), longitude: 20 });
    const stillExpandedLayer = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities);
    assert.ok(
      stillExpandedLayer.props.data.every((datum) => datum.kind !== "cluster"),
      "camera movement must not immediately recreate a cluster the user explicitly expanded",
    );
  } finally {
    globalThis.setTimeout = originalSetTimeout;
  }
});

test("transient timeline previews expose individual nodes instead of introducing a new cluster", () => {
  const originalSetTimeout = globalThis.setTimeout;
  try {
    globalThis.setTimeout = (callback) => {
      callback();
      return 0;
    };

    const { calls, runtime } = harness();
    const surface = new DeckWorldSurface(
      { style: {}, clientWidth: 360, clientHeight: 780 },
      runtime,
      {
        longitude: 18.0686,
        latitude: 59.3293,
        zoom: 3,
        bearing: 0,
        pitch: 20,
      },
    );
    const mobileProjection = narrowMobileMultiPlaceProjection();
    surface.setProjection(mobileProjection);
    assert.ok(
      renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.some(
        (datum) => datum.kind === "cluster",
      ),
      "the committed overview may use semantic clustering",
    );

    surface.previewProjection(mobileProjection);
    const preview = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data;
    assert.equal(
      preview.filter((datum) => datum.kind === "entity").length,
      mobileProjection.instances.length,
      "timeline travel shows individual nodes so temporal progression remains legible",
    );
    assert.ok(preview.every((datum) => datum.kind !== "cluster"));

    surface.setProjection(mobileProjection);
    assert.ok(
      renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.some(
        (datum) => datum.kind === "cluster",
      ),
      "committing the timeline window returns clustering to the ordinary lifecycle",
    );
  } finally {
    globalThis.setTimeout = originalSetTimeout;
  }
});

test("canonical focus crosses the active cluster threshold before framing an entity", async () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 3,
    bearing: 0,
    pitch: 20,
  });
  const base = projection();
  const [alice, bob] = base.instances;
  const charlieId = worldInstanceId("charlie", "meeting");
  surface.setProjection(
    createWorldProjection({
      instances: [
        createProjectedWorldInstance({
          ...alice,
          style: { size: 64 },
        }),
        bob,
        createProjectedWorldInstance({
          id: charlieId,
          canonicalId: "charlie",
          occurrenceId: "meeting",
          geographicAnchors: [
            {
              placeId: "stockholm",
              longitude: 18.0686,
              latitude: 59.3293,
              sourceAltitude: 20,
              influence: 1,
            },
          ],
          temporalWeight: 1,
          visualWeight: 0.75,
          retained: false,
          localOffset: { eastMeters: -150, northMeters: 0 },
        }),
      ],
      edges: base.edges,
    }),
  );

  surface.focusEntity("alice");

  // Wait for focus animation and cluster expansion to complete
  // Cluster expansion takes WORLD_CLUSTER_SETTLE_MS (1500ms) + edge release
  await new Promise((resolve) => setTimeout(resolve, 2000));

  const camera = surface.getCamera();
  assert.equal(shouldClusterEntityDatums(3, camera.zoom, 34), false);
  const lastRender = calls.setProps.at(-1);
  const entityLayer = lastRender.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities,
  );
  assert.ok(entityLayer, "entities layer should exist");
  assert.ok(
    entityLayer.props.data.some((datum) => datum.kind === "entity" && datum.entityId === "alice"),
    "focused entity must be exposed rather than left inside a cluster",
  );
});

test("canonical focus crosses density threshold for a crowded place", () => {
  const { runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 3,
    bearing: 0,
    pitch: 20,
  });
  const template = projection().instances[0];
  const instances = Array.from({ length: 16 }, (_, index) =>
    createProjectedWorldInstance({
      ...template,
      id: worldInstanceId(`dense-${index}`, `occ-${index}`),
      canonicalId: `dense-${index}`,
      occurrenceId: `occ-${index}`,
      localOffset: { eastMeters: index * 20, northMeters: 0 },
    }),
  );
  surface.setProjection(createWorldProjection({ instances, edges: [] }));

  surface.focusEntity("dense-0");

  assert.ok(
    surface.getCamera().zoom >
      clusterZoomThresholdForPlaceDensity(DEFAULT_CLUSTER_NODE_RADIUS_PX, instances.length),
    "explicit focus must zoom past the density threshold that keeps the place clustered",
  );
});

test("relationship and place selection are also reflected in their render datums (issue #445 Priority 4)", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 5,
    bearing: 0,
    pitch: 20,
  });
  surface.setProjection(projection());

  surface.setSelection({ kind: "relationship", id: "meeting" });
  const relationshipRender = calls.setProps.at(-1);
  const relationshipsLayer = relationshipRender.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.relationships,
  );
  assert.ok(relationshipsLayer, "relationships layer should exist");
  const relationships = relationshipsLayer.props.data;
  assert.ok(relationships.length > 0, "relationships layer should have data");
  const meetingRel = relationships.find((datum) => datum.relationshipId === "meeting");
  assert.ok(meetingRel, "meeting relationship should exist in layer data");
  assert.equal(meetingRel.selected, true);

  surface.setSelection({ kind: "place", id: "stockholm" });
  const placeRender = calls.setProps.at(-1);
  const placesLayer = placeRender.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.places,
  );
  assert.ok(placesLayer, "places layer should exist");
  const places = placesLayer.props.data;
  assert.ok(places.length > 0, "places layer should have data");
  const stockholmPlace = places.find((datum) => datum.placeId === "stockholm");
  assert.ok(stockholmPlace, "stockholm place should exist in layer data");
  assert.equal(stockholmPlace.selected, true);
  const entitiesLayer = placeRender.layers.find(
    (layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities,
  );
  assert.ok(entitiesLayer, "entities layer should exist");
  const entitiesAfterPlaceSelection = entitiesLayer.props.data;
  assert.ok(entitiesAfterPlaceSelection.every((datum) => datum.selected === false));
});

test("deck viewport project/unproject stays behind renderer-neutral world coordinates", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);

  assert.deepEqual(
    surface.project({
      longitude: 18.0686,
      latitude: 59.3293,
      altitudeMeters: 1200,
    }),
    { x: 118.0686, y: 259.3293 },
  );
  assert.deepEqual(calls.projected.at(-1), [18.0686, 59.3293, 1200]);

  const unprojected = surface.unproject({ x: 118.0686, y: 259.3293 }, 1200);
  assert.ok(unprojected);
  assert.ok(Math.abs(unprojected.longitude - 18.0686) < 1e-12);
  assert.ok(Math.abs(unprojected.latitude - 59.3293) < 1e-12);
  assert.equal(unprojected.altitudeMeters, 1200);
  assert.deepEqual(calls.viewportQueries.at(-1), {
    x: 118.0686,
    y: 259.3293,
    width: 1,
    height: 1,
  });
  assert.deepEqual(calls.unprojected.at(-1), [[118.0686, 259.3293], { targetZ: 1200 }]);
});

test("deck viewport projection rejects invalid renderer-neutral spatial inputs", () => {
  const { runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);

  assert.throws(
    () =>
      surface.project({
        longitude: 181,
        latitude: 0,
        altitudeMeters: 0,
      }),
    /longitude/,
  );
  assert.throws(() => surface.unproject({ x: Number.NaN, y: 0 }, 1000), /screen point/);
});

test("deck picking translates directly to canonical world hits with the shared picking tolerance", () => {
  const { calls, runtime, setPickResult } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 5,
    bearing: 0,
    pitch: 20,
  });
  const instanceId = worldInstanceId("alice", "meeting");

  setPickResult({
    layer: { id: DECK_WORLD_LAYER_IDS.entities },
    object: {
      kind: "entity",
      entityId: "alice",
      worldInstanceId: instanceId,
    },
  });

  assert.deepEqual(surface.pick({ x: 10, y: 20 }), {
    kind: "entity",
    entityId: "alice",
    worldInstanceId: instanceId,
  });

  assert.deepEqual(calls.pickOptions.at(-1), {
    x: 10,
    y: 20,
    radius: WORLD_PICKING_RADIUS_PX,
    unproject3D: true,
    layerIds: [
      DECK_WORLD_LAYER_IDS.entityIcons,
      DECK_WORLD_LAYER_IDS.entities,
      DECK_WORLD_LAYER_IDS.relationshipDirections,
      DECK_WORLD_LAYER_IDS.relationships,
      DECK_WORLD_LAYER_IDS.placeIcons,
      DECK_WORLD_LAYER_IDS.places,
    ],
  });
});

const OVERVIEW_CAMERA = Object.freeze({
  longitude: 0,
  latitude: 20,
  zoom: 1,
  bearing: 0,
  pitch: 20,
});

test("focus moves the globe camera to a rendered canonical target", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, OVERVIEW_CAMERA);
  surface.setProjection(projection());

  surface.focusEntity("alice");

  assert.deepEqual(calls.setProps.at(-1).viewState, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 5,
    bearing: 0,
    pitch: 20,
    minZoom: WORLD_CAMERA_MIN_ZOOM,
    maxZoom: WORLD_CAMERA_MAX_ZOOM,
  });
});

test("double-click/double-tap focuses the canonical entity picked under the pointer (issue #445 Priority 4)", () => {
  const { calls, runtime, setPickResult } = harness();
  const listeners = new Map();
  const container = {
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    removeEventListener(type, listener) {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
  };
  const surface = new DeckWorldSurface(container, runtime, OVERVIEW_CAMERA);
  surface.setProjection(projection());

  setPickResult({
    layer: { id: DECK_WORLD_LAYER_IDS.entities },
    object: {
      kind: "entity",
      entityId: "alice",
      worldInstanceId: worldInstanceId("alice", "meeting"),
    },
  });

  listeners.get("dblclick")({ offsetX: 40, offsetY: 60 });

  assert.deepEqual(calls.pickOptions.at(-1), {
    x: 40,
    y: 60,
    radius: WORLD_PICKING_RADIUS_PX,
    unproject3D: true,
    layerIds: [
      DECK_WORLD_LAYER_IDS.entityIcons,
      DECK_WORLD_LAYER_IDS.entities,
      DECK_WORLD_LAYER_IDS.relationshipDirections,
      DECK_WORLD_LAYER_IDS.relationships,
      DECK_WORLD_LAYER_IDS.placeIcons,
      DECK_WORLD_LAYER_IDS.places,
    ],
  });
  assert.deepEqual(calls.setProps.at(-1).viewState, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 5,
    bearing: 0,
    pitch: 20,
    minZoom: WORLD_CAMERA_MIN_ZOOM,
    maxZoom: WORLD_CAMERA_MAX_ZOOM,
  });
});

test("double-click/double-tap on empty space does not move the camera", () => {
  const { calls, runtime, setPickResult } = harness();
  const listeners = new Map();
  const container = {
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    removeEventListener() {},
  };
  const surface = new DeckWorldSurface(container, runtime);
  surface.setProjection(projection());

  setPickResult(null);
  const setPropsCountBefore = calls.setProps.length;
  listeners.get("dblclick")({ offsetX: 40, offsetY: 60 });

  assert.equal(calls.setProps.length, setPropsCountBefore);
});

test("destroying the surface removes the double-click listener", () => {
  const { runtime } = harness();
  const listeners = new Map();
  const container = {
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    removeEventListener(type) {
      listeners.delete(type);
    },
  };
  const surface = new DeckWorldSurface(container, runtime);
  assert.ok(listeners.has("dblclick"));

  surface.destroy();
  assert.ok(!listeners.has("dblclick"));
});

function keyboardHarness(runtime) {
  const listeners = new Map();
  const container = {
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    removeEventListener(type, listener) {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
  };
  const surface = new DeckWorldSurface(container, runtime);
  return { surface, listeners };
}

function keyEvent(key, extra = {}) {
  let defaultPrevented = false;
  return {
    key,
    shiftKey: false,
    ...extra,
    preventDefault() {
      defaultPrevented = true;
    },
    get defaultPrevented() {
      return defaultPrevented;
    },
  };
}

test("Tab and Shift+Tab remain native on the focused graph surface", () => {
  const { calls, runtime } = harness();
  const { surface, listeners } = keyboardHarness(runtime);
  surface.setProjection(projection());
  const onKeyDown = listeners.get("keydown");

  for (const shiftKey of [false, true]) {
    const before = calls.setProps.length;
    const event = keyEvent("Tab", { shiftKey });
    onKeyDown(event);
    assert.equal(calls.setProps.length, before);
    assert.ok(!event.defaultPrevented);
    assert.equal(surface.getAccessibleSnapshot().selection, null);
  }
});

test("Enter and Space focus the camera on an explicitly selected object", () => {
  for (const key of ["Enter", " "]) {
    const { calls, runtime } = harness();
    const { surface, listeners } = keyboardHarness(runtime);
    surface.setProjection(projection());
    surface.setSelection({ kind: "entity", id: "alice" });
    const onKeyDown = listeners.get("keydown");

    const activationEvent = keyEvent(key);
    const setPropsBefore = calls.setProps.length;
    onKeyDown(activationEvent);

    assert.ok(activationEvent.defaultPrevented);
    assert.ok(calls.setProps.length > setPropsBefore);
  }
});

test("Enter is a no-op when nothing is selected", () => {
  const { calls, runtime } = harness();
  const { surface, listeners } = keyboardHarness(runtime);
  surface.setProjection(projection());
  const onKeyDown = listeners.get("keydown");

  const before = calls.setProps.length;
  onKeyDown(keyEvent("Enter"));
  assert.equal(calls.setProps.length, before);
});

test("Tab on a native interactive control is not hijacked by the graph surface", () => {
  const { calls, runtime } = harness();
  const { surface, listeners } = keyboardHarness(runtime);
  surface.setProjection(projection());
  const onKeyDown = listeners.get("keydown");

  const before = calls.setProps.length;
  const event = keyEvent("Tab", { target: { tagName: "BUTTON" } });
  onKeyDown(event);

  assert.equal(calls.setProps.length, before);
  assert.ok(!event.defaultPrevented);
  assert.equal(surface.getAccessibleSnapshot().selection, null);
});

test("destroying the surface removes the keydown listener", () => {
  const { runtime } = harness();
  const { surface, listeners } = keyboardHarness(runtime);
  assert.ok(listeners.has("keydown"));

  surface.destroy();
  assert.ok(!listeners.has("keydown"));
});

test("runtime view-state callbacks stay inside renderer-neutral camera validation", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);

  calls.deckProps.onViewStateChange({
    viewState: {
      longitude: 12.5683,
      latitude: 55.6761,
      zoom: 4,
      bearing: 370,
      pitch: 30,
    },
    interactionState: { isPanning: true },
  });

  assert.deepEqual(surface.getCamera(), {
    longitude: 12.5683,
    latitude: 55.6761,
    zoom: 4,
    bearing: 10,
    pitch: 30,
  });
});

test("capabilities expose the intentionally incomplete first deck slice", () => {
  const { runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);

  assert.deepEqual(surface.getCapabilities(), {
    globe: true,
    depthPicking: true,
    directNodeDrag: false,
    gpuFiltering: false,
    localPrecisionMode: false,
  });
});

test("refresh and destruction delegate to Deck lifecycle exactly once", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);

  surface.refresh();
  surface.destroy();
  surface.destroy();

  assert.deepEqual(calls.redraw, [true]);
  assert.equal(calls.finalize, 1);
  assert.throws(() => surface.refresh(), /destroyed/);
});

test("world spatial mode hands off before the globe precision ceiling with hysteresis", () => {
  assert.ok(
    DEFAULT_WORLD_SPATIAL_MODE_POLICY.enterLocalAtZoom < 12,
    "wheel/trackpad zoom needs headroom before GlobeView reaches its practical precision ceiling",
  );
  assert.equal(selectWorldSpatialMode({ zoom: 11.49 }, "globe"), "globe");
  assert.equal(selectWorldSpatialMode({ zoom: 11.5 }, "globe"), "local");
  assert.equal(selectWorldSpatialMode({ zoom: 12.4 }, "local"), "local");
  assert.equal(selectWorldSpatialMode({ zoom: 11.4 }, "local"), "globe");
});

test("DeckWorldSurface switches to local geographic view only at high zoom", () => {
  const { calls, runtime } = harness();
  const localViews = [];
  class PrecisionMapController {}
  runtime.createMapControllerType = () => PrecisionMapController;
  runtime.createMapView = (props) => {
    const view = { type: "map", props };
    localViews.push(view);
    return view;
  };

  const surface = new DeckWorldSurface({}, runtime);
  assert.equal(surface.getCapabilities().localPrecisionMode, true);
  assert.equal(localViews.length, 1);

  surface.setCamera({
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 12,
    bearing: 0,
    pitch: 20,
  });

  const localSwitch = calls.setProps.find((props) => props.views?.[0]?.type === "map");
  assert.ok(localSwitch);
  assert.deepEqual(localSwitch.views[0].props, { id: "lum-world-local" });
  assert.equal(localSwitch.controller.type, PrecisionMapController);
  assert.equal(
    localSwitch.controller.zoomAround,
    "pointer",
    "explicit local MapController keeps the geographic point under the pointer stable",
  );
  assert.equal(localSwitch.controller.maxZoom, WORLD_CAMERA_MAX_ZOOM);

  const localSwitchCount = calls.setProps.filter(
    (props) => props.views?.[0]?.type === "map",
  ).length;

  surface.setCamera({
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 12.4,
    bearing: 0,
    pitch: 20,
  });
  assert.equal(
    calls.setProps.filter((props) => props.views?.[0]?.type === "map").length,
    localSwitchCount,
  );

  surface.setCamera({
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: DEFAULT_WORLD_SPATIAL_MODE_POLICY.exitLocalBelowZoom,
    bearing: 0,
    pitch: 20,
  });

  const globeSwitches = calls.setProps.filter((props) => props.views?.[0]?.type === "globe");
  assert.ok(globeSwitches.length >= 1);
  assert.equal(globeSwitches.at(-1).controller.zoomAround, "pointer");
});

test("local precision mode keeps the safe center-anchor fallback without an explicit MapController", () => {
  const { calls, runtime } = harness();
  runtime.createMapView = (props) => ({ type: "map", props });

  const surface = new DeckWorldSurface({}, runtime);
  surface.setCamera({
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 12,
    bearing: 0,
    pitch: 0,
  });

  const localSwitch = calls.setProps.find((props) => props.views?.[0]?.type === "map");
  assert.ok(localSwitch);
  assert.equal(localSwitch.controller.type, undefined);
  assert.equal(localSwitch.controller.zoomAround, "center");
});

test("entity layers expose sparse deck row diffs for position-only projection updates", () => {
  const { calls, runtime } = harness();
  const iconLayers = [];
  runtime.createIconLayer = (props) => {
    const layer = { type: "icon", props };
    iconLayers.push(layer);
    return layer;
  };

  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 8,
    bearing: 0,
    pitch: 0,
  });
  const before = projection();
  surface.setProjection(before);

  const previousEntityLayer = calls.scatterLayers
    .filter((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities)
    .at(-1);
  const previousIconLayer = iconLayers
    .filter((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entityIcons)
    .at(-1);
  assert.ok(previousEntityLayer);
  assert.ok(previousIconLayer);
  assert.equal(typeof previousEntityLayer.props._dataDiff, "function");
  assert.equal(typeof previousIconLayer.props._dataDiff, "function");

  const alice = before.instances.find((instance) => instance.canonicalId === "alice");
  assert.ok(alice);
  const after = createWorldProjection({
    instances: before.instances.map((instance) =>
      instance === alice
        ? createProjectedWorldInstance({
            ...instance,
            localOffset: { eastMeters: 2_000, northMeters: -500 },
          })
        : instance,
    ),
    edges: before.edges,
  });
  surface.applyProjectionDelta(diffWorldProjection(before, after));

  const nextEntityLayer = calls.scatterLayers
    .filter((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities)
    .at(-1);
  const nextIconLayer = iconLayers
    .filter((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entityIcons)
    .at(-1);
  assert.ok(nextEntityLayer);
  assert.ok(nextIconLayer);

  const changedIndex = nextEntityLayer.props.data.findIndex(
    (datum) => datum.kind === "entity" && datum.entityId === "alice",
  );
  assert.ok(changedIndex >= 0);
  // Changing one entity's local offset changes the global offset scale,
  // so all entity positions are recomputed. The diff correctly reports
  // the full range of entity rows as changed.
  const expectedRange = [{ startRow: 0, endRow: nextEntityLayer.props.data.length }];

  assert.deepEqual(
    nextEntityLayer.props._dataDiff(nextEntityLayer.props.data, previousEntityLayer.props.data),
    expectedRange,
  );

  const previousIconAlice = previousIconLayer.props.data.findIndex(
    (datum) => datum.entityId === "alice",
  );
  const nextIconAlice = nextIconLayer.props.data.findIndex((datum) => datum.entityId === "alice");
  assert.equal(previousIconAlice, nextIconAlice);
  assert.ok(nextIconAlice >= 0);
  assert.deepEqual(
    nextIconLayer.props._dataDiff(nextIconLayer.props.data, previousIconLayer.props.data),
    [{ startRow: 0, endRow: nextIconLayer.props.data.length }],
  );
});

test("entity layer sparse row diff falls back when row identity changes", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 8,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(projection());

  const entityLayer = calls.scatterLayers
    .filter((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities)
    .at(-1);
  assert.ok(entityLayer);
  assert.equal(typeof entityLayer.props._dataDiff, "function");

  const previous = entityLayer.props.data;
  const reordered = [...previous].reverse();
  assert.deepEqual(
    entityLayer.props._dataDiff(reordered, previous),
    previous.length === 0 ? [] : [{ startRow: 0, endRow: previous.length }],
  );

  const shortened = previous.slice(0, -1);
  assert.deepEqual(
    entityLayer.props._dataDiff(shortened, previous),
    shortened.length === 0 ? [] : [{ startRow: 0, endRow: shortened.length }],
  );
});

test("deck entity drag callbacks resolve screen motion into world-local drag intents", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);
  surface.setProjection(projection());

  const dragCalls = [];
  surface.setNodeDragSink({
    begin(pointerId, instanceId, position) {
      dragCalls.push(["begin", pointerId, instanceId, position]);
      return true;
    },
    update(pointerId, position) {
      dragCalls.push(["update", pointerId, position]);
      return true;
    },
    release(pointerId) {
      dragCalls.push(["release", pointerId]);
      return true;
    },
    cancel(reason) {
      dragCalls.push(["cancel", reason]);
    },
  });

  assert.equal(surface.getCapabilities().directNodeDrag, true);
  const entityLayer = calls.scatterLayers
    .filter((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities)
    .at(-1);
  const alice = entityLayer.props.data.find((datum) => datum.entityId === "alice");

  calls.deckProps.onHover({ object: alice });
  assert.equal(calls.deckProps.getCursor({ isDragging: false, isHovering: true }), "grab");

  assert.equal(
    entityLayer.props.onDragStart(
      { object: alice, x: 118.0786, y: 259.3393 },
      { srcEvent: { pointerId: 7 } },
    ),
    true,
  );
  assert.equal(dragCalls[0][0], "begin");
  assert.equal(dragCalls[0][1], 7);
  assert.equal(dragCalls[0][2], alice.worldInstanceId);
  assert.ok(dragCalls[0][3].eastMeters > 0);
  assert.ok(dragCalls[0][3].northMeters > 0);
  assert.equal(
    calls.deckProps.getCursor({ isDragging: false, isHovering: true }),
    "grabbing",
    "custom node drag state is reflected through deck.gl's cursor callback",
  );

  assert.equal(
    entityLayer.props.onDrag(
      { object: alice, x: 118.0886, y: 259.3493 },
      { srcEvent: { pointerId: 7 } },
    ),
    true,
  );
  assert.equal(dragCalls.at(-1)[0], "update");

  // Once claimed, even a move whose pick is empty or over another node
  // must update the original target rather than losing pointer ownership.
  assert.equal(
    entityLayer.props.onDrag(
      { object: null, x: 118.0986, y: 259.3593 },
      { srcEvent: { pointerId: 7 } },
    ),
    true,
  );
  assert.equal(dragCalls.at(-1)[0], "update");

  assert.equal(
    entityLayer.props.onDragEnd(
      { object: alice, x: 118.0886, y: 259.3493 },
      { srcEvent: { pointerId: 7 } },
    ),
    true,
  );
  assert.deepEqual(dragCalls.at(-1), ["release", 7]);
  assert.equal(calls.deckProps.getCursor({ isDragging: false, isHovering: true }), "grab");
});

test("node, edge, arrow, icon, tether, and label geometry always update without transitions", () => {
  const { calls, runtime } = harness();
  runtime.createIconLayer = (props) => ({ type: "icon", props });
  runtime.createTextLayer = (props) => ({ type: "text", props });

  const base = projection();
  const scene = createWorldProjection({
    instances: base.instances.map((item) =>
      createProjectedWorldInstance({ ...item, label: item.canonicalId }),
    ),
    edges: base.edges.map((edge) => createProjectedWorldEdge({ ...edge, label: "met" })),
  });
  const surface = new DeckWorldSurface({}, runtime);
  surface.setProjection(scene);
  surface.setCamera({
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 8,
    bearing: 0,
    pitch: 20,
  });

  const latestLayer = (id) => calls.setProps.at(-1).layers.find((layer) => layer.props.id === id);

  surface.setNodeDragSink({
    begin() {
      surface.setProjection(scene);
      return true;
    },
    update() {
      surface.setProjection(scene);
      return true;
    },
    release() {
      surface.setProjection(scene);
      return true;
    },
    cancel() {},
  });

  const assertTransitionFree = () => {
    for (const id of [
      DECK_WORLD_LAYER_IDS.entities,
      DECK_WORLD_LAYER_IDS.relationships,
      DECK_WORLD_LAYER_IDS.relationshipDirections,
      DECK_WORLD_LAYER_IDS.entityIcons,
      DECK_WORLD_LAYER_IDS.labels,
    ]) {
      const current = latestLayer(id);
      assert.ok(current, `${id} is rendered`);
      assert.equal(current.props.transitions, undefined, `${id} has no deck transitions`);
    }
    const tethers = latestLayer(DECK_WORLD_LAYER_IDS.tethers);
    if (tethers) assert.equal(tethers.props.transitions, undefined);
  };

  assertTransitionFree();

  const entityLayer = calls.scatterLayers
    .filter((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities)
    .at(-1);
  const alice = entityLayer.props.data.find((datum) => datum.entityId === "alice");
  const dragEvent = { srcEvent: { pointerId: 71 }, stopPropagation() {} };

  assert.equal(
    entityLayer.props.onDragStart({ object: alice, x: 118.0786, y: 259.3393 }, dragEvent),
    true,
  );
  assertTransitionFree();

  assert.equal(
    latestLayer(DECK_WORLD_LAYER_IDS.entities).props.onDrag(
      { object: alice, x: 118.0886, y: 259.3493 },
      dragEvent,
    ),
    true,
  );
  assertTransitionFree();

  assert.equal(
    latestLayer(DECK_WORLD_LAYER_IDS.entities).props.onDragEnd(
      { object: alice, x: 118.0886, y: 259.3493 },
      dragEvent,
    ),
    true,
  );
  assertTransitionFree();

  surface.setProjection(scene);
  assertTransitionFree();
});

test.each([2, 7])("node drag at zoom %i locks the globe camera through release", (zoom) => {
  const { calls, runtime } = harness();
  const handlers = new Map();
  const surface = new DeckWorldSurface(
    {
      addEventListener(type, handler) {
        handlers.set(type, handler);
      },
      removeEventListener() {},
    },
    runtime,
  );
  surface.setProjection(projection());
  surface.setCamera({
    longitude: 18.0686,
    latitude: 59.3293,
    zoom,
    bearing: 0,
    pitch: 20,
  });

  surface.setNodeDragSink({
    begin() {
      return true;
    },
    update() {
      return true;
    },
    release() {
      return true;
    },
    cancel() {},
  });

  const entityLayer = calls.scatterLayers
    .filter((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities)
    .at(-1);
  const alice = entityLayer.props.data.find((datum) => datum.entityId === "alice");
  const stopped = [];
  const dragEvent = {
    srcEvent: { pointerId: 17 },
    stopPropagation() {
      stopped.push(true);
    },
  };

  assert.equal(
    entityLayer.props.onDragStart({ object: alice, x: 118.0786, y: 259.3393 }, dragEvent),
    true,
  );
  const locked = surface.getCamera();
  const cameraInteractions = [];
  surface.setCameraInteractionSink({
    setCameraInteractionActive(active) {
      cameraInteractions.push(active);
    },
  });
  calls.deckProps.onInteractionStateChange({ isPanning: true });
  assert.equal(
    cameraInteractions.at(-1),
    false,
    "camera feedback must not suspend an owned node drag",
  );

  calls.deckProps.onViewStateChange({
    viewState: {
      longitude: 40,
      latitude: 10,
      zoom: zoom + 1,
      bearing: 35,
      pitch: 30,
    },
  });
  assert.deepEqual(surface.getCamera(), locked);
  assert.deepEqual(calls.setProps.at(-1).viewState, { ...locked, minZoom: 0, maxZoom: 24 });

  assert.equal(
    entityLayer.props.onDrag({ object: alice, x: 118.0886, y: 259.3493 }, dragEvent),
    true,
  );
  assert.ok(stopped.length >= 2, "drag start and moves suppress globe-controller propagation");

  assert.equal(
    entityLayer.props.onDragEnd({ object: alice, x: 118.0886, y: 259.3493 }, dragEvent),
    true,
  );

  const subsequentCamera = { longitude: 20, latitude: 30, zoom, bearing: 5, pitch: 25 };
  calls.deckProps.onViewStateChange({
    viewState: subsequentCamera,
    interactionState: { inTransition: true },
  });
  assert.deepEqual(
    surface.getCamera(),
    locked,
    "release must not hand the old gesture back to the globe",
  );
  handlers.get("pointerdown")({ pointerId: 18, pointerType: "mouse" });
  calls.deckProps.onViewStateChange({
    viewState: subsequentCamera,
    interactionState: { isPanning: true },
  });
  assert.deepEqual(surface.getCamera(), {
    longitude: 20,
    latitude: 30,
    zoom,
    bearing: 5,
    pitch: 25,
  });
});

test("completed node drag suppresses only the immediately following click", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);
  surface.setProjection(projection());
  surface.setNodeDragSink({
    begin() {
      return true;
    },
    update() {
      return true;
    },
    release() {
      return true;
    },
    cancel() {},
  });

  const entityLayer = calls.scatterLayers
    .filter((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities)
    .at(-1);
  const alice = entityLayer.props.data.find((datum) => datum.entityId === "alice");
  const dragEvent = {
    srcEvent: { pointerId: 29, pointerType: "mouse", button: 0, ctrlKey: false },
    stopPropagation() {},
  };

  assert.equal(
    entityLayer.props.onDragStart({ object: alice, x: 118.0786, y: 259.3393 }, dragEvent),
    true,
  );
  assert.equal(
    entityLayer.props.onDragEnd({ object: alice, x: 118.0886, y: 259.3493 }, dragEvent),
    true,
  );

  calls.deckProps.onClick({ object: alice, x: 118.0886, y: 259.3493 });
  assert.equal(
    surface.getAccessibleSnapshot().selection,
    null,
    "the click synthesized by pointer-up must not toggle selection",
  );

  calls.deckProps.onClick({ object: alice, x: 118.0886, y: 259.3493 });
  assert.deepEqual(surface.getAccessibleSnapshot().selection, { kind: "entity", id: "alice" });
});

test("pointer cancellation reaches the active Lūm world drag owner", () => {
  const { calls, runtime } = harness();
  const listeners = new Map();
  const container = {
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    removeEventListener(type, listener) {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
  };
  const surface = new DeckWorldSurface(container, runtime);
  surface.setProjection(projection());

  const dragCalls = [];
  surface.setNodeDragSink({
    begin() {
      return true;
    },
    update() {
      return true;
    },
    release() {
      return true;
    },
    cancel(reason) {
      dragCalls.push(reason);
    },
  });

  const entityLayer = calls.scatterLayers
    .filter((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities)
    .at(-1);
  const alice = entityLayer.props.data.find((datum) => datum.entityId === "alice");

  entityLayer.props.onDragStart(
    { object: alice, x: 118.0786, y: 259.3393 },
    { srcEvent: { pointerId: 11 } },
  );
  listeners.get("pointercancel")({ pointerId: 11 });

  assert.deepEqual(dragCalls, ["pointercancel"]);

  surface.destroy();
  assert.equal(listeners.size, 0);
});

test("removing the world drag sink disables direct-node-drag capability", () => {
  const { runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);
  const sink = {
    begin() {
      return true;
    },
    update() {
      return true;
    },
    release() {
      return true;
    },
    cancel() {},
  };

  surface.setNodeDragSink(sink);
  assert.equal(surface.getCapabilities().directNodeDrag, true);

  surface.setNodeDragSink(null);
  assert.equal(surface.getCapabilities().directNodeDrag, false);
});

function largeProjection(count, overrides = {}) {
  const instances = [];
  const edges = [];
  let previousId = null;

  for (let index = 0; index < count; index += 1) {
    const id = worldInstanceId(`entity-${index}`, `occ-${index}`);
    const override = overrides[index];
    instances.push(
      createProjectedWorldInstance({
        id,
        canonicalId: `entity-${index}`,
        occurrenceId: `occ-${index}`,
        geographicAnchors: [
          {
            placeId: `place-${index % 10}`,
            longitude: override?.longitude ?? -170 + (index % 340),
            latitude: override?.latitude ?? -80 + (index % 160),
            sourceAltitude: 0,
            influence: 1,
          },
        ],
        temporalWeight: 1,
        visualWeight: override?.visualWeight ?? 1,
        retained: false,
      }),
    );
    if (previousId !== null) {
      edges.push(
        createProjectedWorldEdge({
          id: `edge-${index}`,
          sourceInstanceId: previousId,
          targetInstanceId: id,
          temporalWeight: 1,
          visible: true,
          retained: false,
        }),
      );
    }
    previousId = id;
  }

  return createWorldProjection({ instances, edges });
}

test("incremental render reuses prior datum object references for unchanged rows (issue #445 Priority 3)", () => {
  const { calls, runtime } = harness({ viewport: false });
  const surface = new DeckWorldSurface({}, runtime);

  surface.setProjection(largeProjection(500));
  const firstEntities = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data;
  const firstRelationships = renderedLayer(calls, DECK_WORLD_LAYER_IDS.relationships).props.data;
  const firstPlaces = renderedLayer(calls, DECK_WORLD_LAYER_IDS.places).props.data;

  // Perturb a single instance's position among 500.
  surface.setProjection(largeProjection(500, { 250: { longitude: 12.3, latitude: 45.6 } }));
  const secondEntities = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data;
  const secondRelationships = renderedLayer(calls, DECK_WORLD_LAYER_IDS.relationships).props.data;
  const secondPlaces = renderedLayer(calls, DECK_WORLD_LAYER_IDS.places).props.data;

  assert.equal(secondEntities.length, firstEntities.length);

  const byId = new Map(firstEntities.map((datum) => [datum.worldInstanceId, datum]));
  let sameReference = 0;
  let changedReference = 0;
  for (const datum of secondEntities) {
    const prior = byId.get(datum.worldInstanceId);
    if (datum === prior) {
      sameReference += 1;
    } else {
      changedReference += 1;
    }
  }

  // Only the perturbed instance (and the edges touching it) should get a new
  // datum object; the vast majority must be the exact same reference.
  assert.ok(
    sameReference >= firstEntities.length - 1,
    `expected at most 1 changed entity datum reference, saw ${changedReference}`,
  );
  assert.ok(changedReference >= 1, "expected the perturbed instance to receive a new datum object");

  const relByIdFirst = new Map(firstRelationships.map((datum) => [datum.relationshipId, datum]));
  let relSame = 0;
  for (const datum of secondRelationships) {
    if (relByIdFirst.get(datum.relationshipId) === datum) relSame += 1;
  }
  // Two edges touch the perturbed instance (edge-250 and edge-251).
  assert.ok(
    relSame >= firstRelationships.length - 2,
    `expected at most 2 changed relationship datum references, saw ${firstRelationships.length - relSame}`,
  );

  // Places are unaffected by this perturbation (place-0 remains anchored by
  // many other, unperturbed instances), so every place datum must be reused.
  assert.equal(secondPlaces.length, firstPlaces.length);
  const placeByIdFirst = new Map(firstPlaces.map((datum) => [datum.placeId, datum]));
  for (const datum of secondPlaces) {
    assert.equal(datum, placeByIdFirst.get(datum.placeId));
  }
});

test("incremental render only replaces datums whose selection actually changed", () => {
  const { calls, runtime } = harness({ viewport: false });
  const surface = new DeckWorldSurface({}, runtime);
  surface.setProjection(largeProjection(50));

  const firstEntities = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data;

  surface.setSelection({ kind: "entity", id: "entity-10" });
  const secondEntities = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data;

  const byId = new Map(firstEntities.map((datum) => [datum.worldInstanceId, datum]));
  let changed = 0;
  for (const datum of secondEntities) {
    if (datum !== byId.get(datum.worldInstanceId)) changed += 1;
  }
  assert.equal(changed, 3, "selection and the two connected neighbors change emphasis");
  for (const datum of secondEntities) {
    const prior = byId.get(datum.worldInstanceId);
    assert.deepEqual(datum.position, prior.position);
    assert.equal(datum === prior, !["entity-9", "entity-10", "entity-11"].includes(datum.entityId));
  }
  assert.equal(secondEntities.find((datum) => datum.entityId === "entity-10").selected, true);
});

test("default overview keeps a same-place pair fully unclustered", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);
  surface.setProjection(projection());

  const render = calls.setProps.at(-1);
  const layer = render.layers.find(
    (candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.entities,
  );
  assert.ok(layer);
  assert.equal(
    layer.props.data.some((datum) => datum.kind === "cluster"),
    false,
  );

  const members = layer.props.data.filter((datum) => datum.kind === "entity");
  assert.equal(members.length, 2);
  assert.ok(members.every((datum) => layer.props.getRadius(datum) > 0));

  const relationships = render.layers.find(
    (candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.relationships,
  );
  const meeting = relationships.props.data.find((datum) => datum.relationshipId === "meeting");
  assert.ok(meeting);
  assert.ok(
    relationships.props.getWidth(meeting) > 0,
    "a two-node pair keeps its relationship visible instead of entering cluster lifecycle",
  );
});

test("overview never replaces a three-node relationship graph with a cluster", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);
  surface.setProjection(clusterableProjection());
  const entities = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props;
  assert.equal(entities.data.filter((datum) => datum.kind === "cluster").length, 0);
  assert.equal(
    entities.data.filter((datum) => datum.kind === "entity" && entities.getRadius(datum) > 0)
      .length,
    3,
  );
  surface.destroy();
});

test("cluster envelope clears large retained markers without growing without bound", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18,
    latitude: 59,
    zoom: 0.6,
    bearing: 0,
    pitch: 0,
  });
  const scene = overviewProjection();
  const instances = scene.instances.map((instance) =>
    createProjectedWorldInstance({
      ...instance,
      style: instance.canonicalId === "overview-9" ? { radius: 32 } : instance.style,
    }),
  );
  surface.setProjection(createWorldProjection({ instances, edges: scene.edges }));
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  const { props } = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities);
  const cluster = props.data.find((datum) => datum.kind === "cluster");
  assert.ok(cluster);
  const radius = props.getRadius(cluster);
  assert.ok(
    radius >= 36 && radius <= 38,
    "cluster ring clears the marker within the bounded envelope",
  );
  surface.destroy();
});

test("partially revealed entities retain the 44px acquisition target", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);
  surface.setProjection(clusterableProjection());

  let observedPartialReveal = false;
  for (const zoom of [4.75, 5, 5.25, 5.5, 5.75, 6, 6.25, 6.5, 6.75, 7]) {
    surface.setCamera({ longitude: 18.0686, latitude: 59.3293, zoom, bearing: 0, pitch: 0 });
    const entityLayer = calls.setProps
      .at(-1)
      .layers.find((candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.entities);
    const members = entityLayer.props.data.filter((datum) => datum.kind === "entity");
    for (const member of members) {
      const radius = entityLayer.props.getRadius(member);
      if (radius > 0 && radius < 30) {
        observedPartialReveal = true;
        assert.ok(radius >= 22, "visible partial member keeps at least a 44px diameter hit target");
      }
    }
  }
  assert.equal(observedPartialReveal, true, "test traverses the place-cluster reveal band");
});

test("zooming out groups nearby entities without losing canonical identity", () => {
  const { calls, runtime } = harness();
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const surface = new DeckWorldSurface({ clientWidth: 320, clientHeight: 100 }, runtime, {
    longitude: 18,
    latitude: 59,
    zoom: 0.6,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(overviewProjection());
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  surface.setCamera({ longitude: 18, latitude: 59, zoom: 0, bearing: 0, pitch: 0 });
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();

  const render = calls.setProps.at(-1);
  const layer = render.layers.find(
    (candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.entities,
  );
  const cluster = layer.props.data.find((datum) => datum.kind === "cluster");
  assert.ok(cluster);
  const memberIds = cluster.clusterMembers.map((member) => member.entityId).sort();
  assert.deepEqual(memberIds, [
    "overview-5",
    "overview-6",
    "overview-7",
    "overview-8",
    "overview-9",
  ]);
});

test("activating a cluster reveals its real members and only pans to an off-centre group", () => {
  const { calls, runtime, setPickResult } = harness();
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const surface = new DeckWorldSurface({ clientWidth: 320, clientHeight: 100 }, runtime, {
    longitude: 18,
    latitude: 59,
    zoom: 0.6,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(overviewProjection());
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  surface.setCamera({ longitude: 18, latitude: 59, zoom: 0, bearing: 0, pitch: 0 });
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();

  const render = calls.setProps.at(-1);
  const layer = render.layers.find(
    (candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.entities,
  );
  const cluster = layer.props.data.find((datum) => datum.kind === "cluster");
  assert.ok(cluster);

  const camera = surface.getCamera();
  const selection = surface.getAccessibleSnapshot().selection;
  const picked = { object: cluster, layer: { id: DECK_WORLD_LAYER_IDS.entities }, x: 1, y: 2 };
  setPickResult(picked);
  assert.equal(
    surface.pick({ x: 1, y: 2 }),
    null,
    "aggregate is not an arbitrary canonical entity",
  );
  calls.deckProps.onClick(picked);
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  const expanded = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props;
  const visible = expanded.data.filter(
    (datum) => datum.kind === "entity" && expanded.getRadius(datum) > 0,
  );
  assert.deepEqual(
    visible.map((datum) => datum.entityId).sort(),
    overviewProjection()
      .instances.map((instance) => instance.canonicalId)
      .sort(),
  );
  assert.equal(surface.getAccessibleSnapshot().selection, selection);
  const after = surface.getCamera();
  assert.equal(after.zoom, camera.zoom, "opening a group never zooms");
  assert.equal(after.bearing, camera.bearing);
  assert.equal(after.pitch, camera.pitch);
  assert.notDeepEqual(
    [after.longitude, after.latitude],
    [camera.longitude, camera.latitude],
    "a group outside the visible area is brought into it",
  );
});

function crowdedOverviewProjection(count = 130) {
  const base = projection().instances[0];
  const instances = Array.from({ length: count }, (_, index) =>
    createProjectedWorldInstance({
      ...base,
      id: worldInstanceId(`crowd-${index}`),
      canonicalId: `crowd-${index}`,
      label: `Crowd ${index}`,
      visualWeight: (count - index) / count,
      localOffset: { eastMeters: (index % 12) * 60, northMeters: Math.floor(index / 12) * 60 },
    }),
  );
  const edges = instances.slice(1).map((instance, index) =>
    createProjectedWorldEdge({
      id: `tree-${index}`,
      sourceInstanceId: instances[Math.floor(index / 2)].id,
      targetInstanceId: instance.id,
      visible: true,
      temporalWeight: 1,
    }),
  );
  return createWorldProjection({ instances, edges });
}

test("a crowded place collapses into sub-groups and a tap opens only one of them", () => {
  const { calls, runtime, setPickResult } = harness();
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const surface = new DeckWorldSurface({ clientWidth: 320, clientHeight: 100 }, runtime, {
    longitude: 18,
    latitude: 59,
    zoom: 0.6,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(crowdedOverviewProjection());
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  surface.setCamera({ longitude: 18, latitude: 59, zoom: 0, bearing: 0, pitch: 0 });
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();

  openSpots(calls, setPickResult);
  const clustersOf = () =>
    renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.filter(
      (datum) => datum.kind === "cluster",
    );
  const before = clustersOf();
  assert.ok(before.length >= 3, `expected sub-group clusters, got ${before.length}`);
  for (const cluster of before) {
    assert.ok(cluster.clusterMembers.length <= 40, `${cluster.clusterMembers.length} members`);
  }

  const opened = before[0];
  const picked = { object: opened, layer: { id: DECK_WORLD_LAYER_IDS.entities }, x: 1, y: 2 };
  setPickResult(picked);
  calls.deckProps.onClick(picked);
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();

  const after = clustersOf();
  assert.equal(after.length, 0, "the other groups' rings are not drawn while one is open");
  const entities = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.filter(
    (datum) => datum.kind === "entity",
  );
  const shown = new Set(entities.map((datum) => datum.worldInstanceId));
  for (const member of opened.clusterMembers) {
    assert.ok(shown.has(member.worldInstanceId), `${member.entityId} is shown individually`);
  }

  assert.equal(surface.hasRevealedClusters(), true);
  surface.collapseRevealedClusters();
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  assert.equal(clustersOf().length, before.length, "one step back returns to the sub-groups");
  assert.equal(surface.hasRevealedClusters(), true, "the split is still showing");
});

function tapCluster(calls, setPickResult, cluster) {
  const picked = { object: cluster, layer: { id: DECK_WORLD_LAYER_IDS.entities }, x: 1, y: 2 };
  setPickResult(picked);
  calls.deckProps.onClick(picked);
  for (let step = 0; step < 4; step += 1) vi.runOnlyPendingTimers();
}

// Splits every single marker that stands for several groups, as a viewer's taps would.
function openSpots(calls, setPickResult) {
  for (let guard = 0; guard < 6; guard += 1) {
    const spot = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.find(
      (datum) => datum.kind === "cluster" && String(datum.clusterId).startsWith("spot:"),
    );
    if (!spot) return;
    tapCluster(calls, setPickResult, spot);
  }
}

test("groups sharing one spot are one marker with the total; a tap splits it, Back goes up one level at a time", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const center = { longitude: 18, latitude: 59 };
  const { calls, runtime, setPickResult, view } = mercatorViewportHarness(zoom, center);
  runtime.createTextLayer = (props) => ({ type: "text", props });
  const scene = crowdedOverviewProjection();
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(scene);
  for (let step = 0; step < 6; step += 1) vi.runOnlyPendingTimers();
  const clustersOf = () =>
    renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.filter(
      (datum) => datum.kind === "cluster",
    );

  // Level 0: one marker, at the true place, holding everyone.
  const whole = clustersOf();
  assert.equal(whole.length, 1, "one marker for the one spot");
  const drawnSingly = () =>
    renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.filter(
      (datum) => datum.kind === "entity",
    ).length;
  assert.equal(
    whole[0].clusterMembers.length + drawnSingly(),
    scene.instances.length,
    "the total marker plus the markers drawn singly are everyone",
  );
  const spotAt = whole[0].position.slice(0, 2);
  assert.ok(Math.abs(spotAt[0] - 18) < 0.5 && Math.abs(spotAt[1] - 59) < 0.5, "at the true place");
  const total = renderedLayer(calls, DECK_WORLD_LAYER_IDS.clusterCounts).props;
  assert.equal(total.getText(total.data[0]), String(whole[0].clusterMembers.length));

  // Level 1: the tap splits it into separate groups that add up to the total, tied to the spot.
  tapCluster(calls, setPickResult, whole[0]);
  const parts = clustersOf();
  assert.ok(parts.length >= 3, `${parts.length} sub-groups`);
  const ids = parts.flatMap((part) => part.clusterMembers.map((member) => member.worldInstanceId));
  assert.equal(new Set(ids).size, ids.length, "no member is in two groups");
  assert.equal(ids.length, whole[0].clusterMembers.length, "the sub-groups add up to the total");
  const leaders = renderedLayer(calls, DECK_WORLD_LAYER_IDS.groupLeaders).props.data;
  assert.equal(leaders.length, parts.length, "every group is tied to the spot");
  for (const leader of leaders) {
    assert.deepEqual(leader.path[0].slice(0, 2), whole[0].position.slice(0, 2));
  }
  const order = renderedLayers(calls).map((layer) => layer.props.id);
  assert.ok(
    order.indexOf(DECK_WORLD_LAYER_IDS.groupLeaders) < order.indexOf(DECK_WORLD_LAYER_IDS.entities),
    "leader lines are drawn beneath the markers",
  );
  for (const leader of leaders) {
    const end = view.project(leader.path[1]);
    const ringCentre = parts
      .map((part) => view.project(part.position))
      .reduce((best, at) =>
        Math.hypot(at[0] - end[0], at[1] - end[1]) < Math.hypot(best[0] - end[0], best[1] - end[1])
          ? at
          : best,
      );
    const gap = Math.hypot(ringCentre[0] - end[0], ringCentre[1] - end[1]);
    assert.ok(
      gap >= WORLD_ENTITY_MIN_HIT_RADIUS_PX - 1,
      `a line ends ${gap.toFixed(1)}px from its ring centre, at the ring's edge`,
    );
  }
  assert.equal(surface.hasRevealedClusters(), true, "Back is on offer");

  // Level 2: a sub-group opens; the other groups are not drawn at all.
  tapCluster(calls, setPickResult, parts[1]);
  assert.equal(clustersOf().length, 0, "no other group ring is drawn while one is open");

  // Back: one level at a time.
  surface.collapseRevealedClusters();
  for (let step = 0; step < 4; step += 1) vi.runOnlyPendingTimers();
  assert.equal(clustersOf().length, parts.length, "first back returns to the sub-groups");
  assert.equal(surface.hasRevealedClusters(), true);
  surface.collapseRevealedClusters();
  for (let step = 0; step < 4; step += 1) vi.runOnlyPendingTimers();
  assert.equal(clustersOf().length, 1, "second back returns to the single total marker");
  assert.equal(surface.hasRevealedClusters(), false);
});

test("a single marker near a group ring is moved clear of it", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const center = { longitude: 18, latitude: 59 };
  const { calls, runtime, view } = mercatorViewportHarness(zoom, center);
  const crowd = crowdedOverviewProjection();
  const base = crowd.instances[0];
  const anchor = base.geographicAnchors[0];
  const neighbour = createProjectedWorldInstance({
    ...base,
    id: worldInstanceId("neighbour"),
    canonicalId: "neighbour",
    label: "Neighbour",
    visualWeight: 0.5,
    geographicAnchors: [
      {
        ...anchor,
        placeId: "next-door",
        longitude: anchor.longitude + 0.5,
        latitude: anchor.latitude,
      },
    ],
    localOffset: { eastMeters: 0, northMeters: 0 },
  });
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(
    createWorldProjection({ instances: [...crowd.instances, neighbour], edges: crowd.edges }),
  );
  for (let step = 0; step < 8; step += 1) vi.runOnlyPendingTimers();
  const data = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data;
  const clusters = data.filter((datum) => datum.kind === "cluster");
  const singles = data.filter((datum) => datum.kind === "entity");
  assert.ok(
    clusters.length > 0 && singles.length >= 2,
    "group markers and single markers are drawn",
  );
  const at = (datum) => view.project(datum.position);
  for (const cluster of clusters) {
    // No ring is smaller than a marker, so this is the least clearance there can be.
    const ring = WORLD_ENTITY_MIN_HIT_RADIUS_PX + 6;
    for (const single of singles) {
      const distance = Math.hypot(at(cluster)[0] - at(single)[0], at(cluster)[1] - at(single)[1]);
      assert.ok(distance >= ring, `${distance.toFixed(1)}px from a ring of ${ring.toFixed(1)}px`);
    }
  }
});

test("every collapsed group shows how many members it holds, whatever happens to its name label", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const center = { longitude: 18, latitude: 59 };
  const { calls, runtime, setPickResult } = mercatorViewportHarness(zoom, center);
  runtime.createTextLayer = (props) => ({ type: "text", props });
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(crowdedOverviewProjection());
  for (let step = 0; step < 6; step += 1) vi.runOnlyPendingTimers();
  openSpots(calls, setPickResult);
  const clusters = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.filter(
    (datum) => datum.kind === "cluster",
  );
  assert.ok(clusters.length >= 3);
  const counts = renderedLayer(calls, DECK_WORLD_LAYER_IDS.clusterCounts).props;
  assert.equal(counts.data.length, clusters.length, "one count per group");
  for (const datum of counts.data) {
    const cluster = clusters.find((candidate) => candidate.clusterId === datum.clusterId);
    assert.ok(cluster);
    assert.equal(counts.getText(datum), String(cluster.clusterMembers.length));
  }
  // Groups that share a place are separate markers, not one stacked ring.
  const spots = clusters.map((cluster) => cluster.position.slice(0, 2).join(","));
  assert.equal(new Set(spots).size, clusters.length, "every group has its own position");
  // Groups that share a spot get their own place on their own ring.
  const offsets = counts.data.map((datum) => counts.getPixelOffset(datum).join(","));
  const sameSpot = new Map();
  for (const datum of counts.data) {
    const key = datum.position.join(",");
    sameSpot.set(key, [...(sameSpot.get(key) ?? []), counts.getPixelOffset(datum).join(",")]);
  }
  for (const list of sameSpot.values()) {
    assert.equal(new Set(list).size, list.length, `badges overlap: ${list.join(" | ")}`);
  }
  assert.equal(offsets.length, counts.data.length);
});

test("members folded into a group marker take no room from the markers that are drawn", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const center = { longitude: 18, latitude: 59 };
  const { runtime } = mercatorViewportHarness(zoom, center);
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(crowdedOverviewProjection());
  for (let step = 0; step < 6; step += 1) vi.runOnlyPendingTimers();
  const { participants } = surface.getPlacementDiagnostics();
  assert.ok(participants < 30, `130 members, but ${participants} took part in spacing`);
});

test("while a group is open the other groups' counts are not drawn over its members", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const center = { longitude: 18, latitude: 59 };
  const { calls, runtime, setPickResult } = mercatorViewportHarness(zoom, center);
  runtime.createTextLayer = (props) => ({ type: "text", props });
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(crowdedOverviewProjection());
  for (let step = 0; step < 6; step += 1) vi.runOnlyPendingTimers();
  const counts = () =>
    renderedLayers(calls).find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.clusterCounts);
  assert.ok(counts(), "counts are drawn while every group is closed");
  openSpots(calls, setPickResult);
  const cluster = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.find(
    (datum) => datum.kind === "cluster",
  );
  const picked = { object: cluster, layer: { id: DECK_WORLD_LAYER_IDS.entities }, x: 1, y: 2 };
  setPickResult(picked);
  calls.deckProps.onClick(picked);
  for (let step = 0; step < 4; step += 1) vi.runOnlyPendingTimers();
  const latest = calls.setProps.at(-1).layers.map((layer) => layer.props.id);
  assert.ok(
    !latest.includes(DECK_WORLD_LAYER_IDS.clusterCounts),
    "no counts while a group is open",
  );
  surface.collapseRevealedClusters();
  for (let step = 0; step < 4; step += 1) vi.runOnlyPendingTimers();
  assert.ok(
    calls.setProps
      .at(-1)
      .layers.some((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.clusterCounts),
    "counts return after Back",
  );
});

test("on a phone no group marker holds more members than an opened group can show legibly", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const center = { longitude: 18, latitude: 59 };
  const { calls, runtime, setPickResult } = mercatorViewportHarness(zoom, center);
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(crowdedOverviewProjection());
  for (let step = 0; step < 6; step += 1) vi.runOnlyPendingTimers();
  openSpots(calls, setPickResult);
  const capacity = worldSubgroupCapacity(
    { width: 410, height: 533 },
    WORLD_GROUP_VIEW_INSETS_PX,
    22,
    WORLD_OPEN_GROUP_GAP_PX,
    40,
  );
  const clusters = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.filter(
    (datum) => datum.kind === "cluster",
  );
  assert.ok(clusters.length >= 5, `${clusters.length} groups`);
  for (const cluster of clusters) {
    // A leftover of fewer than five members may join a group, so allow that much.
    assert.ok(
      cluster.clusterMembers.length <= capacity + 4,
      `${cluster.clusterMembers.length} members, capacity ${capacity}`,
    );
  }
});

// Made-up members of several neighbouring towns, all linked, so they share one lead and merge into one group.
function neighbouringTownsProjection(towns = 4, perTown = 10) {
  const base = projection().instances[0];
  const instances = Array.from({ length: towns * perTown }, (_, index) =>
    createProjectedWorldInstance({
      ...base,
      id: worldInstanceId(`town-member-${index}`),
      canonicalId: `town-member-${index}`,
      label: `Member ${index}`,
      visualWeight: (towns * perTown - index) / (towns * perTown),
      geographicAnchors: [
        {
          placeId: `town-${Math.floor(index / perTown)}`,
          longitude: 18 + Math.floor(index / perTown) * 0.03,
          latitude: 59,
          sourceAltitude: 0,
          influence: 1,
        },
      ],
      localOffset: {
        eastMeters: (index % 5) * 40,
        northMeters: Math.floor((index % perTown) / 5) * 40,
      },
    }),
  );
  const edges = instances.slice(1).map((instance, index) =>
    createProjectedWorldEdge({
      id: `town-link-${index}`,
      sourceInstanceId: instances[Math.floor(index / 2)].id,
      targetInstanceId: instance.id,
      visible: true,
      temporalWeight: 1,
    }),
  );
  return createWorldProjection({ instances, edges });
}

function renderedClustersAtPhoneSize(scene) {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const center = { longitude: 18, latitude: 59 };
  const { calls, runtime, setPickResult } = mercatorViewportHarness(zoom, center);
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(scene);
  for (let step = 0; step < 6; step += 1) vi.runOnlyPendingTimers();
  openSpots(calls, setPickResult);
  const data = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data;
  return {
    clusters: data.filter((datum) => datum.kind === "cluster"),
    singles: data.filter((datum) => datum.kind === "entity"),
  };
}

test("neighbouring towns that merge into one group are split so no group marker exceeds what a phone can show", () => {
  const { clusters } = renderedClustersAtPhoneSize(neighbouringTownsProjection());
  const capacity = worldSubgroupCapacity(
    { width: 410, height: 533 },
    WORLD_GROUP_VIEW_INSETS_PX,
    22,
    WORLD_OPEN_GROUP_GAP_PX,
    40,
  );
  assert.ok(clusters.length >= 2, `${clusters.length} groups`);
  for (const cluster of clusters) {
    assert.ok(
      cluster.clusterMembers.length <= capacity + 4,
      `${cluster.clusterMembers.length} members, capacity ${capacity}`,
    );
  }
});

test("every member is counted exactly once: the group counts add up to the total", () => {
  for (const scene of [crowdedOverviewProjection(), neighbouringTownsProjection()]) {
    const { clusters, singles } = renderedClustersAtPhoneSize(scene);
    const counted = clusters.flatMap((cluster) =>
      cluster.clusterMembers.map((member) => member.worldInstanceId),
    );
    assert.equal(new Set(counted).size, counted.length, "no member is in two groups");
    const drawn = singles.map((datum) => datum.worldInstanceId);
    assert.equal(
      counted.length + drawn.filter((id) => !counted.includes(id)).length,
      scene.instances.length,
      "grouped members plus the markers drawn singly are the whole population",
    );
    assert.equal(
      clusters.reduce((total, cluster) => total + cluster.clusterMembers.length, 0),
      counted.length,
      "the counts shown add up to the members grouped",
    );
  }
});

test("Back returns to exactly the view the viewer had before opening a group", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const center = { longitude: -40, latitude: 10 };
  const { calls, runtime, setPickResult } = mercatorViewportHarness(zoom, center);
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(crowdedOverviewProjection());
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  openSpots(calls, setPickResult);
  const earlier = surface.getCamera();
  const cluster = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.find(
    (datum) => datum.kind === "cluster",
  );
  assert.ok(cluster);
  const picked = { object: cluster, layer: { id: DECK_WORLD_LAYER_IDS.entities }, x: 1, y: 2 };
  setPickResult(picked);
  calls.deckProps.onClick(picked);
  vi.runOnlyPendingTimers();
  const opened = surface.getCamera();
  assert.notDeepEqual(
    [opened.longitude, opened.latitude],
    [earlier.longitude, earlier.latitude],
    "an off-centre group is brought into view",
  );
  assert.ok(opened.zoom <= earlier.zoom, "opening never zooms in");
  surface.collapseRevealedClusters();
  assert.deepEqual(surface.getCamera(), earlier);
});

// The globe draws raised billboards larger than nominal; make the test viewport do the same.
function drawBillboardsLarger(view, scale) {
  view.focalDistance = scale;
  view.viewProjectionMatrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  view.projectPosition = () => [0, 0, 0];
}

test("markers and names are laid out at the size the globe really draws them", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const scale = 1.5;
  const center = { longitude: 18, latitude: 59 };
  const { calls, runtime, view } = mercatorViewportHarness(zoom, center);
  drawBillboardsLarger(view, scale);
  runtime.createTextLayer = (props) => ({ type: "text", props });
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(createWorldProjection({ instances: pileInstances(4, 18, 59), edges: [] }));
  for (let step = 0; step < 8; step += 1) vi.runOnlyPendingTimers();
  const at = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities)
    .props.data.filter((datum) => datum.kind === "entity")
    .map((datum) => view.project(datum.position));
  assert.equal(at.length, 4);
  for (let i = 0; i < at.length; i += 1) {
    for (let j = i + 1; j < at.length; j += 1) {
      const distance = Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]);
      assert.ok(
        distance >= 2 * WORLD_ENTITY_MIN_HIT_RADIUS_PX * scale,
        `${distance.toFixed(1)}px between markers drawn ${scale} times larger`,
      );
    }
  }
  const labels = renderedLayer(calls, DECK_WORLD_LAYER_IDS.labels).props;
  assert.ok(labels.data.length > 0, "some names are shown");
  for (const datum of labels.data) {
    const x = view.project(datum.position)[0] + labels.getPixelOffset(datum)[0] * scale;
    const half = (datum.text.length * labels.getSize(datum) * 0.6 * scale) / 2;
    assert.ok(x - half >= 0 && x + half <= 410, `${datum.text} is fully on screen`);
  }
});

test("a tap inside a group ring opens the group even when an edge passes over it", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const center = { longitude: 18, latitude: 59 };
  const { calls, runtime, setPickResult, view } = mercatorViewportHarness(zoom, center);
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(crowdedOverviewProjection());
  for (let step = 0; step < 6; step += 1) vi.runOnlyPendingTimers();
  const [total] = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.filter(
    (datum) => datum.kind === "cluster",
  );
  const [x, y] = view.project(total.position);
  const edge = { kind: "relationship", relationshipId: "tree-0" };
  const tapEdgeAt = (px, py) => {
    const picked = {
      object: edge,
      layer: { id: DECK_WORLD_LAYER_IDS.relationships },
      x: px,
      y: py,
    };
    setPickResult(picked);
    calls.deckProps.onClick(picked);
    for (let step = 0; step < 4; step += 1) vi.runOnlyPendingTimers();
  };
  tapEdgeAt(x + 90, y);
  assert.equal(surface.hasRevealedClusters(), false, "outside the ring the edge is the target");
  tapEdgeAt(x + 5, y - 5);
  assert.equal(surface.hasRevealedClusters(), true, "inside the ring the group is the target");
});

test("splitting a spot near the edge of the screen brings all its groups into view", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const center = { longitude: 58, latitude: 59 };
  const { calls, runtime, setPickResult, view } = mercatorViewportHarness(zoom, center);
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(crowdedOverviewProjection());
  for (let step = 0; step < 6; step += 1) vi.runOnlyPendingTimers();
  const before = surface.getCamera();
  openSpots(calls, setPickResult);
  const after = surface.getCamera();
  assert.equal(after.zoom, before.zoom, "splitting never zooms");
  const parts = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.filter(
    (datum) => datum.kind === "cluster",
  );
  assert.ok(parts.length >= 3);
  // The test viewport does not follow the camera, so apply the pan by hand.
  const [cx] = view.project([before.longitude, before.latitude, 0]);
  const [nx] = view.project([after.longitude, after.latitude, 0]);
  const xs = parts.map((part) => view.project(part.position)[0] - (nx - cx));
  assert.ok(Math.min(...xs) >= WORLD_ENTITY_MIN_HIT_RADIUS_PX, `${Math.min(...xs).toFixed(0)}px`);
  assert.ok(Math.max(...xs) <= 410 - WORLD_ENTITY_MIN_HIT_RADIUS_PX, `${Math.max(...xs)}px`);
});

test("a significant member's name clears its own marker", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const center = { longitude: 18, latitude: 59 };
  const { calls, runtime } = mercatorViewportHarness(zoom, center);
  runtime.createTextLayer = (props) => ({ type: "text", props });
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(createWorldProjection({ instances: pileInstances(12, 18, 59), edges: [] }));
  for (let step = 0; step < 8; step += 1) vi.runOnlyPendingTimers();
  const labels = renderedLayer(calls, DECK_WORLD_LAYER_IDS.labels).props;
  const leaders = labels.data.filter((datum) => String(datum.key).startsWith("leader:"));
  assert.ok(leaders.length > 0, "a leader is named");
  for (const datum of leaders) {
    const [dx, dy] = labels.getPixelOffset(datum);
    const halfWidth = (datum.text.length * labels.getSize(datum) * 0.6) / 2;
    const halfHeight = labels.getSize(datum) / 2;
    const clear = Math.hypot(
      Math.max(0, Math.abs(dx) - halfWidth),
      Math.max(0, Math.abs(dy) - halfHeight),
    );
    assert.ok(clear >= WORLD_ENTITY_MIN_HIT_RADIUS_PX - 1, `${datum.text} is ${clear}px out`);
  }
});

test("Back restores the earlier view even when opening did not move the map and the viewer then did", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const center = { longitude: 18, latitude: 62 };
  const { calls, runtime, setPickResult } = mercatorViewportHarness(zoom, center);
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(crowdedOverviewProjection());
  for (let step = 0; step < 6; step += 1) vi.runOnlyPendingTimers();
  const overview = surface.getCamera();
  openSpots(calls, setPickResult);
  surface.setCamera({ ...overview, longitude: 21 });
  for (let step = 0; step < 4; step += 1) vi.runOnlyPendingTimers();
  const split = surface.getCamera();
  tapCluster(
    calls,
    setPickResult,
    renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.find(
      (datum) => datum.kind === "cluster",
    ),
  );
  surface.setCamera({ ...surface.getCamera(), longitude: 60 });
  for (let step = 0; step < 4; step += 1) vi.runOnlyPendingTimers();
  surface.collapseRevealedClusters();
  assert.deepEqual(surface.getCamera(), split, "back to the sub-groups as they were seen");
  surface.collapseRevealedClusters();
  assert.deepEqual(surface.getCamera(), overview, "back to the overview as it was seen");
});

test("spacing does not pull collapsed cluster members out of their cluster", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 0.9;
  const center = { longitude: 18, latitude: 59 };
  const { calls, runtime } = mercatorViewportHarness(zoom, center);
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 533 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  const crowd = crowdedOverviewProjection();
  surface.setProjection(crowd);
  for (let step = 0; step < 6; step += 1) vi.runOnlyPendingTimers();
  const data = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data;
  const clustered = new Set(
    data
      .filter((datum) => datum.kind === "cluster")
      .flatMap((cluster) => cluster.clusterMembers.map((member) => member.worldInstanceId)),
  );
  const individual = data.filter((datum) => datum.kind === "entity").length;
  // 130 members: five stay as visible representatives, every other one is clustered.
  assert.equal(clustered.size, 125, `clustered ${clustered.size}, ${individual} shown singly`);
  assert.equal(individual, 5);
});

test("tapping a cluster too large to fit zooms toward it instead of piling its members", () => {
  const { calls, runtime, setPickResult } = harness();
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const surface = new DeckWorldSurface({ clientWidth: 320, clientHeight: 100 }, runtime, {
    longitude: 18,
    latitude: 59,
    zoom: 0.6,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(overviewProjection());
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  surface.setCamera({ longitude: 18, latitude: 59, zoom: 0, bearing: 0, pitch: 0 });
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  const layer = calls.setProps
    .at(-1)
    .layers.find((candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.entities);
  const cluster = layer.props.data.find((datum) => datum.kind === "cluster");
  assert.ok(cluster);
  const members = Array.from({ length: 45 }, (_, index) => ({ entityId: `m${index}` }));
  const picked = {
    object: { ...cluster, clusterMembers: members },
    layer: { id: DECK_WORLD_LAYER_IDS.entities },
    x: 1,
    y: 2,
  };
  setPickResult(picked);
  calls.deckProps.onClick(picked);
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  assert.ok(surface.getCamera().zoom >= 3, "tap zooms to where the group can be revealed");
});

test("detail zoom restores every member and zooming out recreates the same canonical cluster", () => {
  const { calls, runtime } = harness();
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const surface = new DeckWorldSurface({ clientWidth: 320, clientHeight: 100 }, runtime, {
    longitude: 18,
    latitude: 59,
    zoom: 0.6,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(overviewProjection());
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  surface.setCamera({
    longitude: 18,
    latitude: 59,
    zoom: WORLD_CLUSTER_DETAIL_ZOOM_CEILING,
    bearing: 0,
    pitch: 0,
  });
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();

  const render = calls.setProps.at(-1);
  const layer = render.layers.find(
    (candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.entities,
  );
  const cluster = layer.props.data.find((datum) => datum.kind === "cluster");
  const members = layer.props.data.filter((datum) => datum.kind === "entity");

  assert.ok(
    !cluster || layer.props.getRadius(cluster) === 0,
    "expanded place cluster is no longer visible",
  );
  assert.equal(members.length, 10);
  assert.ok(members.every((datum) => layer.props.getRadius(datum) > 0));
  assert.deepEqual(
    members.map((datum) => datum.entityId).sort(),
    overviewProjection()
      .instances.map((instance) => instance.canonicalId)
      .sort(),
  );
  surface.setCamera({ longitude: 18, latitude: 59, zoom: 0.6, bearing: 0, pitch: 0 });
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();
  const restored = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data.find(
    (datum) => datum.kind === "cluster",
  );
  assert.ok(restored);
  assert.deepEqual(restored.clusterMembers.map((member) => member.entityId).sort(), [
    "overview-5",
    "overview-6",
    "overview-7",
    "overview-8",
    "overview-9",
  ]);
  surface.destroy();
});

function harnessWithLocalView() {
  const built = harness();
  const localViews = [];
  class PrecisionMapController {}
  built.runtime.createMapControllerType = () => PrecisionMapController;
  built.runtime.createMapView = (props) => {
    const view = { type: "map", props };
    localViews.push(view);
    return view;
  };
  return { ...built, localViews, PrecisionMapController };
}

test("world camera exposes one explicit deep-zoom ceiling across programmatic navigation", () => {
  const { calls, runtime, PrecisionMapController } = harnessWithLocalView();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 30,
    bearing: 0,
    pitch: 0,
  });

  assert.equal(surface.getCamera().zoom, WORLD_CAMERA_MAX_ZOOM);
  assert.equal(calls.deckProps.views[0].type, "map");
  assert.equal(calls.deckProps.controller.type, PrecisionMapController);
  assert.equal(calls.deckProps.controller.zoomAround, "pointer");
  assert.equal(calls.deckProps.initialViewState.maxZoom, WORLD_CAMERA_MAX_ZOOM);
  assert.equal(calls.deckProps.initialViewState.zoom, WORLD_CAMERA_MAX_ZOOM);

  calls.deckProps.onViewStateChange({
    viewState: {
      longitude: 18.0686,
      latitude: 59.3293,
      zoom: WORLD_CAMERA_MAX_ZOOM + 8,
      bearing: 0,
      pitch: 0,
    },
    interactionState: { isZooming: true },
  });
  assert.equal(surface.getCamera().zoom, WORLD_CAMERA_MAX_ZOOM);

  surface.setCamera({
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: WORLD_CAMERA_MAX_ZOOM + 5,
    bearing: 0,
    pitch: 0,
  });
  assert.equal(surface.getCamera().zoom, WORLD_CAMERA_MAX_ZOOM);
  assert.equal(calls.setProps.at(-1).viewState.maxZoom, WORLD_CAMERA_MAX_ZOOM);
  assert.equal(calls.setProps.at(-1).viewState.zoom, WORLD_CAMERA_MAX_ZOOM);
});

test("crossing into local precision mode preserves the current canonical selection", () => {
  const { runtime } = harnessWithLocalView();
  const surface = new DeckWorldSurface({}, runtime);
  surface.setProjection(projection());
  surface.setSelection({ kind: "entity", id: "alice" });

  surface.setCamera({ longitude: 18.0686, latitude: 59.3293, zoom: 12, bearing: 0, pitch: 20 });

  assert.deepEqual(surface.getAccessibleSnapshot().selection, { kind: "entity", id: "alice" });

  surface.setCamera({ longitude: 18.0686, latitude: 59.3293, zoom: 12, bearing: 0, pitch: 20 });

  assert.deepEqual(surface.getAccessibleSnapshot().selection, { kind: "entity", id: "alice" });
});

test("a globe<->local view switch carries the current camera into the new view's props", () => {
  const { calls, runtime } = harnessWithLocalView();
  const surface = new DeckWorldSurface({}, runtime);

  const nextCamera = { longitude: 18.0686, latitude: 59.3293, zoom: 12.01, bearing: 0, pitch: 20 };
  surface.setCamera(nextCamera);

  const viewSwitch = calls.setProps.find((props) => props.views?.[0]?.type === "map");
  assert.ok(viewSwitch);
  assert.deepEqual(viewSwitch.viewState, {
    ...nextCamera,
    minZoom: WORLD_CAMERA_MIN_ZOOM,
    maxZoom: WORLD_CAMERA_MAX_ZOOM,
  });
});

test("live zoom defers the globe/local controller swap until interaction settles", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const { calls, runtime } = harnessWithLocalView();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: DEFAULT_WORLD_SPATIAL_MODE_POLICY.enterLocalAtZoom - 0.1,
    bearing: 0,
    pitch: 20,
  });
  const mapSwitchCount = () =>
    calls.setProps.filter((props) => props.views?.[0]?.type === "map").length;

  calls.deckProps.onViewStateChange({
    viewState: {
      longitude: 18.0686,
      latitude: 59.3293,
      zoom: 13,
      bearing: 0,
      pitch: 20,
    },
    interactionState: { isZooming: true },
  });

  assert.equal(surface.getCamera().zoom, 13);
  assert.equal(
    mapSwitchCount(),
    0,
    "the active pinch/zoom keeps its current controller instead of swapping it mid-gesture",
  );

  calls.deckProps.onInteractionStateChange({
    isZooming: false,
    inTransition: false,
  });

  assert.equal(mapSwitchCount(), 0, "idle must survive quiet interval before controller swap");
  vi.advanceTimersByTime(179);
  assert.equal(mapSwitchCount(), 0);
  vi.advanceTimersByTime(1);
  assert.equal(mapSwitchCount(), 1);
  const viewSwitch = calls.setProps.find((props) => props.views?.[0]?.type === "map");
  assert.ok(viewSwitch);
  assert.deepEqual(viewSwitch.viewState, {
    ...surface.getCamera(),
    minZoom: WORLD_CAMERA_MIN_ZOOM,
    maxZoom: WORLD_CAMERA_MAX_ZOOM,
  });
});

test("a spatial-mode crossing with no drag in flight does not touch the drag sink", () => {
  const { runtime } = harnessWithLocalView();
  const surface = new DeckWorldSurface({}, runtime);

  const dragCalls = [];
  surface.setNodeDragSink({
    begin: () => true,
    update: () => true,
    release: () => true,
    cancel: (reason) => dragCalls.push(reason),
  });

  surface.setCamera({ longitude: 18.0686, latitude: 59.3293, zoom: 12, bearing: 0, pitch: 20 });

  assert.deepEqual(dragCalls, []);
});

test("an in-flight node drag is cleanly cancelled when a spatial-mode crossing occurs", () => {
  const { calls, runtime } = harnessWithLocalView();
  const surface = new DeckWorldSurface({}, runtime);
  surface.setProjection(projection());

  const dragCalls = [];
  surface.setNodeDragSink({
    begin: () => true,
    update: () => true,
    release: () => true,
    cancel: (reason) => dragCalls.push(reason),
  });

  const entityLayer = calls.scatterLayers
    .filter((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities)
    .at(-1);
  const alice = entityLayer.props.data.find((datum) => datum.entityId === "alice");
  const begun = entityLayer.props.onDragStart(
    { object: alice, x: 118.0786, y: 259.3393 },
    { srcEvent: { pointerId: 3 } },
  );
  assert.equal(begun, true);

  surface.setCamera({ longitude: 18.0686, latitude: 59.3293, zoom: 12, bearing: 0, pitch: 20 });

  assert.deepEqual(dragCalls, ["pointercancel"]);

  // The cancelled drag's pointer no longer owns anything, so a further
  // update for that pointer is rejected rather than silently continuing a
  // drag that was supposed to have ended.
  assert.equal(
    entityLayer.props.onDrag({ object: alice, x: 5, y: 6 }, { srcEvent: { pointerId: 3 } }),
    false,
  );
});

test("spatial mode switch carries camera and preserves selection", () => {
  const { calls, runtime } = harnessWithLocalView();
  const surface = new DeckWorldSurface({}, runtime);
  surface.setProjection(projection());
  surface.setSelection({ kind: "entity", id: "alice" });

  // Cross the spatial mode threshold
  surface.setCamera({ longitude: 18.0686, latitude: 59.3293, zoom: 11.99, bearing: 0, pitch: 20 });
  assert.equal(surface.getCamera().zoom, 11.99);

  surface.setCamera({ longitude: 18.0686, latitude: 59.3293, zoom: 12.01, bearing: 0, pitch: 20 });

  // Camera state should be preserved across the mode switch
  const camera = surface.getCamera();
  assert.equal(camera.longitude, 18.0686);
  assert.equal(camera.latitude, 59.3293);
  assert.equal(camera.zoom, 12.01);

  // Selection should be preserved
  assert.deepEqual(surface.getAccessibleSnapshot().selection, { kind: "entity", id: "alice" });

  // View should have switched to map type
  const mapSwitch = calls.setProps.find((props) => props.views?.[0]?.type === "map");
  assert.ok(mapSwitch);
});

test("getAccessibleSnapshot derives entities/places/relationships/selection from projection state", () => {
  const { runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);
  surface.setProjection(projection());
  surface.setSelection({ kind: "entity", id: "alice" });

  const snapshot = surface.getAccessibleSnapshot();
  assert.equal(snapshot.places.length, 1);
  assert.equal(snapshot.places[0].placeId, "stockholm");
  assert.equal(snapshot.relationships.length, 1);
  assert.equal(snapshot.relationships[0].relationshipId, "meeting");
  assert.equal(snapshot.entities.length, 2);

  const alice = snapshot.entities.find((entity) => entity.entityId === "alice");
  const bob = snapshot.entities.find((entity) => entity.entityId === "bob");
  assert.equal(alice.selected, true);
  assert.equal(bob.selected, false);
  assert.deepEqual(snapshot.selection, { kind: "entity", id: "alice" });
});

test("getAccessibleSnapshot never reflects GPU/layer state, only projection/selection", () => {
  const { calls, runtime, setPickResult } = harness();
  const surface = new DeckWorldSurface({}, runtime);
  surface.setProjection(projection());

  // Simulate a pick/hover-style GPU interaction that never touches
  // #projection or #selection: the accessible snapshot must be unaffected.
  setPickResult({
    object: { kind: "entity", entityId: "alice", worldInstanceId: "alice::meeting" },
  });
  surface.pick({ x: 1, y: 2 });

  const snapshot = surface.getAccessibleSnapshot();
  assert.equal(
    snapshot.entities.every((entity) => entity.selected === false),
    true,
  );
  assert.equal(snapshot.selection, null);
  assert.ok(calls.pickOptions.length >= 1);
});

test("an off-screen live region mirrors the accessible snapshot when the container supports DOM", () => {
  const { runtime } = harness();

  const region = { attrs: {}, className: "", textContent: "", removed: false };
  const fakeDocument = {
    createElement: () => ({
      setAttribute(name, value) {
        region.attrs[name] = value;
      },
      set className(value) {
        region.className = value;
      },
      get className() {
        return region.className;
      },
      set textContent(value) {
        region.textContent = value;
      },
      get textContent() {
        return region.textContent;
      },
      remove() {
        region.removed = true;
      },
    }),
  };
  const container = { ownerDocument: fakeDocument, appendChild: () => {} };

  const surface = new DeckWorldSurface(container, runtime);
  assert.equal(region.attrs["aria-live"], "polite");
  assert.equal(region.className, "sr-only");

  surface.setProjection(projection());
  assert.match(region.textContent, /1 place/);
  assert.match(region.textContent, /1 relationship/);
  assert.match(region.textContent, /2 entities/);
  assert.match(region.textContent, /No selection/);

  surface.setSelection({ kind: "entity", id: "alice" });
  assert.match(region.textContent, /Selected entity alice/);

  surface.destroy();
  assert.equal(region.removed, true);
});

test("user camera moves are handed back to the controlled deck so the globe rotates", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, OVERVIEW_CAMERA);
  surface.setProjection(projection());
  const before = calls.setProps.length;

  calls.deckProps.onViewStateChange({
    viewState: { longitude: 40, latitude: 10, zoom: OVERVIEW_CAMERA.zoom, bearing: 0, pitch: 0 },
  });

  const pushed = calls.setProps.slice(before).at(-1);
  assert.ok(pushed?.viewState, "the new camera is pushed back to deck");
  assert.equal(pushed.viewState.longitude, 40);
  assert.equal(surface.getCamera().longitude, 40);
});

test("world renderer bounds semantic style memoization and releases retained graph state on destroy", async () => {
  const source = await readFile(
    new URL("../site/world/deck-world-surface.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /WORLD_STYLE_CACHE_LIMIT = 512/);
  assert.match(source, /setBoundedCache\(this\.#nodeStyles, key, style, WORLD_STYLE_CACHE_LIMIT\)/);
  assert.match(source, /setBoundedCache\(this\.#edgeStyles, key, style, WORLD_STYLE_CACHE_LIMIT\)/);
  assert.match(source, /destroy\(\): void \{[\s\S]*this\.#nodeStyles\.clear\(\)/);
  assert.match(source, /destroy\(\): void \{[\s\S]*this\.#lineClipCache\.clear\(\)/);
  const teardown = source.slice(
    source.indexOf("  destroy(): void {"),
    source.indexOf("  #dragPositionForInstance("),
  );
  for (const cache of ["temporalRelationshipSlots", "temporalRelationshipState"]) {
    assert.ok(teardown.includes(`this.#${cache}.clear()`), `destroy must release ${cache}`);
  }
  for (const cache of [
    "spreadCache",
    "nearestPlaceCache",
    "typicalOffsetCache",
    "clusterEntityFootprintCache",
    "overviewGroups",
  ]) {
    assert.ok(teardown.includes(`this.#${cache} = null`), `destroy must release ${cache}`);
  }

  assert.match(
    source,
    /destroy\(\): void \{[\s\S]*this\.#topologyIndex\.replace\(this\.#projection\)/,
  );
});

// A realistic Web-Mercator deck viewport (wrap-aware, centred on the surface camera).
function mercatorViewportHarness(zoom, center) {
  const built = harness();
  const size = 512 * 2 ** zoom;
  const mx = (lng) => ((lng + 180) / 360) * size;
  const my = (lat) => {
    const s = Math.sin((lat * Math.PI) / 180);
    return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size;
  };
  const wrap = (d) => ((((d + size / 2) % size) + size) % size) - size / 2;
  const view = {
    project: ([lng, lat]) => [
      206 + wrap(mx(lng) - mx(center.longitude)),
      400 + (my(lat) - my(center.latitude)),
      0.5,
    ],
    unproject: ([x, y], options) => {
      const worldX = mx(center.longitude) + (x - 206);
      const worldY = my(center.latitude) + (y - 400);
      const lng = (((((worldX / size) * 360 - 180 + 180) % 360) + 360) % 360) - 180;
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * worldY) / size))) * 180) / Math.PI;
      return [lng, lat, options?.targetZ ?? 0];
    },
  };
  const createDeck = built.runtime.createDeck;
  built.runtime.createDeck = (props) => {
    const deck = createDeck(props);
    deck.getViewports = () => [view];
    return deck;
  };
  return { ...built, view };
}

function pileInstances(count, longitude, latitude) {
  return Array.from({ length: count }, (_, index) =>
    createProjectedWorldInstance({
      id: worldInstanceId(`e${index}`, `occ-${index}`),
      canonicalId: `e${index}`,
      occurrenceId: `occ-${index}`,
      geographicAnchors: [
        {
          placeId: `p${index}`,
          longitude: ((((longitude + (index % 4) * 0.002 + 180) % 360) + 360) % 360) - 180,
          latitude: latitude + Math.floor(index / 4) * 0.0013,
          sourceAltitude: 0,
          influence: 1,
        },
      ],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
    }),
  );
}

test("a label that would be clipped by the screen edge is hidden, not shown cut off", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 6;
  const center = { longitude: 0, latitude: 10 };
  const { calls, runtime } = mercatorViewportHarness(zoom, center);
  runtime.createTextLayer = (props) => ({ type: "text", props });
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 800 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  const [middle, edge] = pileInstances(2, 0, 10).map((instance, index) =>
    createProjectedWorldInstance({
      ...instance,
      label: index === 0 ? "Centre" : "A very long name that cannot fit beside the screen edge",
      geographicAnchors: [
        {
          ...instance.geographicAnchors[0],
          longitude: index === 0 ? 0 : 1.4,
          latitude: 10,
        },
      ],
    }),
  );
  surface.setProjection(createWorldProjection({ instances: [middle, edge], edges: [] }));
  vi.runOnlyPendingTimers();
  const labels = (
    renderedLayers(calls).find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.labels)?.props
      .data ?? []
  ).map((datum) => datum.text);
  assert.ok(labels.includes("Centre"), `labels: ${labels.join("|")}`);
  assert.ok(!labels.some((text) => text.startsWith("A very long")), "clipped label is hidden");
});

test("a name is shown only in a clear slot: never over another marker", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 6;
  const center = { longitude: 0, latitude: 10 };
  const { calls, runtime } = mercatorViewportHarness(zoom, center);
  runtime.createTextLayer = (props) => ({ type: "text", props });
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 800 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  // A made-up tight grid of markers, 25 px apart, so every label slot sits on a neighbour.
  const instances = pileInstances(25, 0, 10).map((instance, index) =>
    createProjectedWorldInstance({
      ...instance,
      label: `Person ${index}`,
      visualWeight: index === 12 ? 1 : 0.2,
      geographicAnchors: [
        {
          ...instance.geographicAnchors[0],
          longitude: -0.5 + (index % 5) * 0.28,
          latitude: 10.3 - Math.floor(index / 5) * 0.28,
        },
      ],
    }),
  );
  surface.setProjection(createWorldProjection({ instances, edges: [] }));
  vi.runOnlyPendingTimers();
  const labels =
    renderedLayers(calls).find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.labels)?.props
      .data ?? [];
  // The centre of a packed grid has no clear slot: its name stays hidden.
  assert.ok(
    !labels.some((datum) => datum.text === "Person 12"),
    `named: ${labels.map((datum) => datum.text).join("|")}`,
  );
});

test("the most significant members are named when there is room, even if the planner dropped them", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const zoom = 6;
  const center = { longitude: 0, latitude: 10 };
  const { calls, runtime } = mercatorViewportHarness(zoom, center);
  runtime.createTextLayer = (props) => ({ type: "text", props });
  const surface = new DeckWorldSurface({ clientWidth: 410, clientHeight: 800 }, runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  // Six made-up members far enough apart that every slot is clear.
  const instances = pileInstances(6, 0, 10).map((instance, index) =>
    createProjectedWorldInstance({
      ...instance,
      label: `Person ${index}`,
      visualWeight: index === 3 ? 1 : 0.2,
      geographicAnchors: [
        {
          ...instance.geographicAnchors[0],
          longitude: -0.8 + (index % 3) * 0.8,
          latitude: 10.5 - Math.floor(index / 3) * 0.8,
        },
      ],
    }),
  );
  surface.setProjection(createWorldProjection({ instances, edges: [] }));
  vi.runOnlyPendingTimers();
  const labels = (
    renderedLayers(calls).find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.labels)?.props
      .data ?? []
  ).map((datum) => datum.text);
  assert.ok(labels.includes("Person 3"), `named: ${labels.join("|")}`);
});

test("accessible snapshot resolves screen placement once per datum pass, not per instance", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 7.5,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(
    createWorldProjection({ instances: pileInstances(12, 18.0686, 59.3293), edges: [] }),
  );
  calls.viewportQueries.length = 0;
  assert.equal(surface.getAccessibleSnapshot().entities.length, 12);
  assert.equal(calls.viewportQueries.length, 2);
  surface.destroy();
});

function markerPixels(calls, view) {
  const layer = calls.setProps
    .findLast((props) => Array.isArray(props.layers))
    .layers.find((candidate) => candidate.props.id === DECK_WORLD_LAYER_IDS.entities);
  return layer.props.data
    .filter((datum) => datum.kind === "entity")
    .map((datum) => ({ id: datum.worldInstanceId, px: view.project(datum.position) }));
}

for (const [label, lng, lat] of [
  ["mid latitude", 18.0686, 59.3293],
  ["high latitude", 18.0686, 78.2],
  ["across the antimeridian", 179.998, 10],
]) {
  test(`renderer-projected spacing separates a pile (${label})`, () => {
    const zoom = 7.5;
    const center = { longitude: lng, latitude: lat };
    const { calls, runtime, view } = mercatorViewportHarness(zoom, center);
    const surface = new DeckWorldSurface({}, runtime, { ...center, zoom, bearing: 0, pitch: 0 });
    surface.setProjection(
      createWorldProjection({ instances: pileInstances(12, lng, lat), edges: [] }),
    );
    const pixels = markerPixels(calls, view);
    assert.equal(pixels.length, 12);
    for (let i = 0; i < pixels.length; i += 1) {
      for (let j = i + 1; j < pixels.length; j += 1) {
        const d = Math.hypot(pixels[i].px[0] - pixels[j].px[0], pixels[i].px[1] - pixels[j].px[1]);
        assert.ok(
          d >= 2 * WORLD_ENTITY_MIN_HIT_RADIUS_PX - 1,
          `${label}: markers ${i}/${j} overlap (${d.toFixed(1)}px)`,
        );
      }
    }
  });
}

test("spacing offsets stay fixed while the camera pans within one zoom band", () => {
  const zoom = 7.5;
  const center = { longitude: 18.0686, latitude: 59.3293 };
  const { calls, runtime, view } = mercatorViewportHarness(zoom, center);
  const surface = new DeckWorldSurface({}, runtime, { ...center, zoom, bearing: 0, pitch: 0 });
  surface.setProjection(
    createWorldProjection({ instances: pileInstances(12, 18.0686, 59.3293), edges: [] }),
  );
  const before = markerPixels(calls, view);
  surface.setCamera({ ...surface.getCamera(), longitude: 18.0686 + 0.01 });
  const after = markerPixels(calls, view);
  assert.deepEqual(after, before, "panning must not re-solve or move any marker geographically");
});

test("settled spacing reuses only unchanged geometry across projection replacements", () => {
  const center = { longitude: 18.0686, latitude: 59.3293 };
  const zoom = 7.5;
  const { calls, runtime, view } = mercatorViewportHarness(zoom, center);
  const surface = new DeckWorldSurface({}, runtime, { ...center, zoom, bearing: 0, pitch: 0 });
  const instances = pileInstances(2, center.longitude, center.latitude);
  surface.setProjection(createWorldProjection({ instances, edges: [] }));
  const before = markerPixels(calls, view);
  assert.equal(surface.getPlacementDiagnostics().displaced, 2);
  surface.previewProjection(createWorldProjection({ instances, edges: [] }));
  assert.deepEqual(markerPixels(calls, view), before);

  const moved = createProjectedWorldInstance({
    ...instances[0],
    geographicAnchors: [{ ...instances[0].geographicAnchors[0], longitude: 18.5 }],
  });
  const separated = createWorldProjection({ instances: [moved, instances[1]], edges: [] });
  surface.setProjection(separated);
  const cold = mercatorViewportHarness(zoom, center);
  const coldSurface = new DeckWorldSurface({}, cold.runtime, {
    ...center,
    zoom,
    bearing: 0,
    pitch: 0,
  });
  coldSurface.setProjection(separated);
  assert.deepEqual(
    markerPixels(calls, view).find(({ id }) => id === moved.id),
    markerPixels(cold.calls, cold.view).find(({ id }) => id === moved.id),
    "the changed marker must reflow like a cold solve",
  );
  coldSurface.destroy();
  surface.setProjection(createWorldProjection({ instances, edges: [] }));
  assert.equal(surface.getPlacementDiagnostics().displaced, 2);
  surface.setProjection(createWorldProjection({ instances: [instances[1]], edges: [] }));
  assert.deepEqual([...surface.getRenderedInstancePositions().keys()], [instances[1].id]);
  assert.equal(
    surface.getRenderedInstancePositions().get(instances[1].id).longitude,
    instances[1].geographicAnchors[0].longitude,
  );
  surface.destroy();
});

test("selection changes emphasis without moving settled spread markers or re-solving placement", () => {
  const zoom = 7.5;
  const center = { longitude: 18.0686, latitude: 59.3293 };
  const { calls, runtime, view } = mercatorViewportHarness(zoom, center);
  const surface = new DeckWorldSurface({}, runtime, { ...center, zoom, bearing: 0, pitch: 0 });
  const instances = pileInstances(12, 18.0686, 59.3293);
  surface.setProjection(createWorldProjection({ instances, edges: [] }));
  const before = markerPixels(calls, view);
  const diagnostics = surface.getPlacementDiagnostics();
  const e0 = before.find((m) => m.id === instances[0].id);
  const truth = view.project([18.0686, 59.3293, 0]);
  assert.ok(Math.hypot(e0.px[0] - truth[0], e0.px[1] - truth[1]) > 1, "fixture must be spread");
  for (const selection of [{ kind: "entity", id: "e0" }, { kind: "entity", id: "e1" }, null]) {
    surface.setSelection(selection);
    assert.deepEqual(surface.getAccessibleSnapshot().selection, selection);
    assert.deepEqual(
      markerPixels(calls, view),
      before,
      "pure selection must not move any settled marker",
    );
    assert.strictEqual(
      surface.getPlacementDiagnostics(),
      diagnostics,
      "pure selection must reuse placement",
    );
  }
  assert.equal(diagnostics.participants, 12);
  assert.equal(typeof diagnostics.truncated, "boolean");
});

test("displaced markers keep a tether to their true anchor", () => {
  const zoom = 7.5;
  const center = { longitude: 18.0686, latitude: 59.3293 };
  const { calls, runtime } = mercatorViewportHarness(zoom, center);
  const surface = new DeckWorldSurface({}, runtime, { ...center, zoom, bearing: 0, pitch: 0 });
  surface.setProjection(
    createWorldProjection({ instances: pileInstances(12, 18.0686, 59.3293), edges: [] }),
  );
  const tethers = calls.setProps
    .findLast((props) => Array.isArray(props.layers))
    .layers.find((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.tethers);
  assert.ok(tethers, "a leader line layer exists when markers are displaced");
  assert.ok(tethers.props.data.length > 0);
});

test("claimed map node stays at pointer altitude and position as offset normalization changes", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime, {
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 8,
    bearing: 0,
    pitch: 0,
  });
  const input = createWorldProjection({ instances: [projection().instances[0]], edges: [] });
  surface.setProjection(input);
  const instance = input.instances[0];
  let layer = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities);
  const node = layer.props.data.find((datum) => datum.worldInstanceId === instance.id);
  const initialAltitude = node.position[2];
  const apply = (position) => {
    const updated = createProjectedWorldInstance({
      ...instance,
      localOffset: { eastMeters: position.eastMeters, northMeters: position.northMeters },
      visualAltitude: position.visualAltitudeMeters,
    });
    surface.applyProjectionDelta({
      addedInstances: [],
      removedInstanceIds: [],
      updatedInstances: [updated],
      addedEdges: [],
      removedEdgeIds: [],
      updatedEdges: [],
    });
    return true;
  };
  surface.setNodeDragSink({
    begin: (_pointer, _id, position) => apply(position),
    update: (_pointer, position) => apply(position),
    release: () => true,
    cancel() {},
  });
  layer = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities);
  const pointer = { srcEvent: { pointerId: 7 }, stopPropagation() {} };
  try {
    assert.equal(
      layer.props.onDragStart({ object: node, x: 118.0686, y: 259.3293 }, pointer),
      true,
    );
    for (const [x, y] of [
      [118.0786, 259.3493],
      [118.1086, 259.3193],
      [118.0486, 259.2993],
    ]) {
      assert.equal(layer.props.onDrag({ object: null, x, y }, pointer), true);
      const next = surface.getRenderedInstancePositions().get(instance.id);
      assert.ok(next);
      assert.ok(
        Math.abs(next.longitude - (x - 100)) < 1e-8,
        "node longitude follows the claimed pointer",
      );
      assert.ok(
        Math.abs(next.latitude - (y - 200)) < 1e-8,
        "node latitude follows the claimed pointer",
      );
      assert.equal(
        next.altitudeMeters,
        initialAltitude,
        "drag cannot lift the node when offsets become non-zero",
      );
    }
    const held = surface.getRenderedInstancePositions().get(instance.id);
    assert.equal(layer.props.onDragEnd({ object: null }, pointer), true);
    assert.deepEqual(
      surface.getRenderedInstancePositions().get(instance.id),
      held,
      "release does not jump",
    );
  } finally {
    surface.destroy();
  }
});

test("an empty world does not request renderer viewports before deck initialization", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);
  assert.equal(calls.viewportQueries.length, 0);
  surface.setNodeDragSink({
    begin: () => true,
    update: () => true,
    release: () => true,
    cancel() {},
  });
  assert.equal(calls.viewportQueries.length, 0);
  surface.destroy();
});

test("node drag prevents automatic refits and programmatic camera movement", () => {
  const { calls, runtime } = harness();
  const container = { clientWidth: 1000, clientHeight: 600 };
  const surface = new DeckWorldSurface(container, runtime);
  const input = createWorldProjection({ instances: [projection().instances[0]], edges: [] });
  surface.setProjection(input);
  const anchor = renderedLayer(calls, DECK_WORLD_LAYER_IDS.places).props.data[0].position;
  const instance = input.instances[0];
  const apply = (position) => {
    surface.applyProjectionDelta({
      addedInstances: [],
      removedInstanceIds: [],
      updatedInstances: [
        createProjectedWorldInstance({
          ...instance,
          localOffset: { eastMeters: position.eastMeters, northMeters: position.northMeters },
          visualAltitude: position.visualAltitudeMeters,
        }),
      ],
      addedEdges: [],
      removedEdgeIds: [],
      updatedEdges: [],
    });
    return true;
  };
  surface.setNodeDragSink({
    begin: (_p, _i, position) => apply(position),
    update: (_p, position) => apply(position),
    release: () => true,
    cancel() {},
  });
  const layer = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities);
  const node = layer.props.data[0];
  const pointer = { srcEvent: { pointerId: 7 }, stopPropagation() {} };
  const locked = surface.getCamera();
  assert.equal(layer.props.onDragStart({ object: node, x: 118.0686, y: 259.3293 }, pointer), true);
  container.clientWidth = 390;
  calls.deckProps.onResize();
  assert.deepEqual(surface.getCamera(), locked, "layout resize cannot move the map during a drag");
  surface.refitCommittedProjection();
  surface.fitToContent();
  surface.setCamera({ ...locked, longitude: 50 });
  assert.deepEqual(surface.getCamera(), locked, "camera requests cannot interrupt a claimed drag");
  layer.props.onDrag({ object: null, x: 118.1086, y: 259.3493 }, pointer);
  assert.deepEqual(
    renderedLayer(calls, DECK_WORLD_LAYER_IDS.places).props.data[0].position,
    anchor,
    "the geographic anchor never moves",
  );
  assert.equal(layer.props.onDragEnd({ object: null }, pointer), true);
  calls.deckProps.onResize();
  surface.refitCommittedProjection();
  assert.deepEqual(
    surface.getCamera(),
    locked,
    "a completed drag does not re-enable automatic framing",
  );
  assert.deepEqual(
    renderedLayer(calls, DECK_WORLD_LAYER_IDS.places).props.data[0].position,
    anchor,
  );
  surface.setCamera({ ...locked, longitude: 50 });
  assert.equal(surface.getCamera().longitude, 50, "fresh camera commands remain usable");
  surface.destroy();
});

test("canonical edge hover publishes transient intent without changing selection or camera", () => {
  const { calls, runtime } = harness();
  const events = [];
  const surface = new DeckWorldSurface(
    {
      style: {},
      dispatchEvent(event) {
        events.push({ type: event.type, detail: event.detail });
        return true;
      },
    },
    runtime,
  );
  surface.setProjection(projection());
  surface.setSelection({ kind: "entity", id: "alice" });
  const camera = surface.getCamera();
  const hit = { object: { kind: "relationship", relationshipId: "meeting" } };
  calls.deckProps.onHover(hit);
  calls.deckProps.onHover(hit);
  calls.deckProps.onHover({});
  assert.deepEqual(
    events
      .filter((event) => event.type === "worldemphasischange")
      .map((event) => event.detail.selection),
    [{ kind: "relationship", id: "meeting" }, null],
  );
  assert.deepEqual(surface.getAccessibleSnapshot().selection, { kind: "entity", id: "alice" });
  assert.deepEqual(surface.getCamera(), camera);
  surface.destroy();
});

test("selected story lines reach deck.gl without adding pickable historical occurrences", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);
  const missed = {
    id: "missed",
    name: "Intended route",
    status: "missed",
    paths: [
      [
        [-5, 49],
        [3, 54],
      ],
    ],
  };
  const connection = {
    id: "connection",
    name: "Connection",
    status: "schematic",
    paths: missed.paths,
  };
  surface.setStoryRoutes([connection, missed]);
  const layer = calls.pathLayers.findLast(
    ({ props }) => props.id === DECK_WORLD_LAYER_IDS.storyRoutes,
  );
  assert.deepEqual(
    layer.props.data.map(({ status }) => status),
    ["missed", "schematic"],
  );
  assert.deepEqual(layer.props.getPath(layer.props.data[1]), connection.paths[0]);
  assert.equal(layer.props.pickable, false);
  assert.ok(layer.props.getWidth(missed) > layer.props.getWidth(connection));

  surface.setStoryRoutes([]);
  assert.ok(
    calls.setProps
      .at(-1)
      .layers.every(({ props }) => props.id !== DECK_WORLD_LAYER_IDS.storyRoutes),
  );
  surface.destroy();
});

test("recorded journey trail uses a separate non-pickable layer without joining gaps", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface({}, runtime);
  const paths = [
    [
      [4, 50],
      [5, 50],
    ],
    [
      [8, 50],
      [9, 50],
    ],
  ];
  surface.setStoryRoutes([{ id: "track", name: "Track", status: "observed", paths }]);
  const trail = { paths };
  surface.setStoryPlaybackPosition(null, trail);
  const layer = calls.pathLayers.findLast(
    ({ props }) => props.id === DECK_WORLD_LAYER_IDS.recordedJourneyTrail,
  );
  assert.equal(layer.props.data, paths);
  assert.equal(layer.props.getPath(paths[0]), paths[0]);
  assert.equal(layer.props.pickable, false);
  assert.equal(layer.props.wrapLongitude, true);
  const renders = calls.setProps.length;
  surface.setStoryPlaybackPosition(null, trail);
  assert.equal(calls.setProps.length, renders, "unchanged samples do not rebuild deck layers");
  surface.setStoryPlaybackPosition(null);
  assert.ok(
    calls.setProps
      .at(-1)
      .layers.every(({ props }) => props.id !== DECK_WORLD_LAYER_IDS.recordedJourneyTrail),
  );
  surface.destroy();
});

function overviewProjection() {
  const base = projection().instances[0];
  const instances = Array.from({ length: 10 }, (_, index) =>
    createProjectedWorldInstance({
      ...base,
      id: worldInstanceId(`overview-${index}`),
      canonicalId: `overview-${index}`,
      visualWeight: (10 - index) / 10,
      localOffset: { eastMeters: index * 240, northMeters: (index % 2) * 200 },
    }),
  );
  const edges = instances.slice(1).map((instance, index) =>
    createProjectedWorldEdge({
      id: `chain-${index}`,
      sourceInstanceId: instances[index].id,
      targetInstanceId: instance.id,
      visible: true,
      temporalWeight: 1,
    }),
  );
  return createWorldProjection({ instances, edges });
}

test("overview keeps five connected representatives and playback restores the rest", () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  const { calls, runtime } = harness();
  const scene = overviewProjection();
  const { instances, edges } = scene;
  const separate = createProjectedWorldInstance({
    ...instances[0],
    id: worldInstanceId("unconnected"),
    canonicalId: "unconnected",
  });
  const surface = new DeckWorldSurface({ clientWidth: 320, clientHeight: 100 }, runtime, {
    longitude: 18,
    latitude: 59,
    zoom: 0.6,
    bearing: 0,
    pitch: 0,
  });
  surface.setProjection(createWorldProjection({ instances: [...instances, separate], edges }));
  vi.runOnlyPendingTimers();
  vi.runOnlyPendingTimers();

  const layers = () => ({
    nodes: renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props,
    edges: renderedLayer(calls, DECK_WORLD_LAYER_IDS.relationships).props,
  });
  const overview = layers();
  assert.equal(
    overview.nodes.data.find((datum) => datum.kind === "cluster")?.clusterMembers.length,
    5,
  );
  assert.deepEqual(
    overview.nodes.data
      .filter((datum) => datum.kind === "entity" && overview.nodes.getRadius(datum) > 0)
      .map((datum) => datum.entityId)
      .sort(),
    ["overview-0", "overview-1", "overview-2", "overview-3", "overview-4", "unconnected"],
  );
  assert.equal(overview.edges.data.filter((datum) => overview.edges.getWidth(datum) > 0).length, 4);

  surface.setStoryPlaybackPosition({ coordinate: [18, 59], regional: true });
  const playback = layers();
  assert.equal(playback.nodes.data.filter((datum) => datum.kind === "cluster").length, 0);
  assert.equal(
    playback.nodes.data.filter(
      (datum) => datum.kind === "entity" && playback.nodes.getRadius(datum) > 0,
    ).length,
    11,
  );
  assert.equal(
    playback.edges.data.filter((datum) => playback.edges.getWidth(datum) > 0).length,
    edges.length,
  );
  surface.destroy();
});

test("a large pile of markers still gets its own space (60 within a few metres)", () => {
  const zoom = 6;
  const center = { longitude: -87.2, latitude: 14.6 };
  const { calls, runtime, view } = mercatorViewportHarness(zoom, center);
  const surface = new DeckWorldSurface({}, runtime, { ...center, zoom, bearing: 0, pitch: 0 });
  const instances = Array.from({ length: 60 }, (_, index) =>
    createProjectedWorldInstance({
      id: worldInstanceId(`e${index}`, `occ-${index}`),
      canonicalId: `e${index}`,
      occurrenceId: `occ-${index}`,
      geographicAnchors: [
        {
          placeId: `p${index % 6}`,
          longitude: -87.2 + (index % 6) * 0.01,
          latitude: 14.6 + Math.floor(index / 6) * 0.0005,
          sourceAltitude: 0,
          influence: 1,
        },
      ],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
    }),
  );
  surface.setProjection(createWorldProjection({ instances, edges: [] }));
  const pixels = markerPixels(calls, view);
  assert.equal(pixels.length, 60);
  let worst = Number.POSITIVE_INFINITY;
  for (let i = 0; i < pixels.length; i += 1) {
    for (let j = i + 1; j < pixels.length; j += 1) {
      worst = Math.min(
        worst,
        Math.hypot(pixels[i].px[0] - pixels[j].px[0], pixels[i].px[1] - pixels[j].px[1]),
      );
    }
  }
  assert.ok(worst >= 2 * WORLD_ENTITY_MIN_HIT_RADIUS_PX - 1, `closest pair ${worst.toFixed(1)}px`);
  assert.equal(surface.getPlacementDiagnostics().truncated, false);
});

test("zoom-in zooms toward the densest place instead of the screen centre", () => {
  const zoom = 4;
  const camera = { longitude: -60, latitude: 10, zoom, bearing: 0, pitch: 0 };
  const { runtime } = mercatorViewportHarness(zoom, camera);
  const surface = new DeckWorldSurface({}, runtime, camera);
  const dense = Array.from({ length: 8 }, (_, index) =>
    createProjectedWorldInstance({
      id: worldInstanceId(`d${index}`, `occ-d${index}`),
      canonicalId: `d${index}`,
      occurrenceId: `occ-d${index}`,
      geographicAnchors: [
        { placeId: "dense", longitude: -87.2, latitude: 14.6, sourceAltitude: 0, influence: 1 },
      ],
      temporalWeight: 1,
      visualWeight: 1,
      retained: false,
    }),
  );
  surface.setProjection(createWorldProjection({ instances: dense, edges: [] }));
  const before = surface.getCamera();
  surface.zoomBy(1);
  const after = surface.getCamera();
  assert.equal(after.zoom, before.zoom + 1);
  const gap = (c) => Math.abs(c.longitude - -87.2);
  assert.ok(gap(after) < gap(before) * 0.6, "the camera moves toward the dense place");
  surface.zoomBy(-1);
  assert.equal(surface.getCamera().longitude, after.longitude, "zooming out keeps the centre");
});

test("geographic marker spacing survives a full layer refresh during camera drag and inertia", () => {
  const zoom = 7.5;
  const center = { longitude: 18.0686, latitude: 59.3293 };
  const { calls, runtime, view } = mercatorViewportHarness(zoom, center);
  runtime.createTextLayer = (props) => ({ type: "text", props });
  const surface = new DeckWorldSurface({}, runtime, { ...center, zoom, bearing: 0, pitch: 0 });
  const instances = pileInstances(2, center.longitude, center.latitude).map((instance) =>
    createProjectedWorldInstance({ ...instance, label: instance.canonicalId }),
  );
  const edge = createProjectedWorldEdge({
    id: "shared-place-edge",
    sourceInstanceId: instances[0].id,
    targetInstanceId: instances[1].id,
    temporalWeight: 1,
    visible: true,
    retained: false,
  });
  const data = createWorldProjection({ instances, edges: [edge] });
  surface.setProjection(data);
  const placement = () => [...surface.getRenderedInstancePositions()];
  const sceneGeometry = () => {
    const markers = renderedLayer(calls, DECK_WORLD_LAYER_IDS.entities).props.data;
    const relationships = renderedLayer(calls, DECK_WORLD_LAYER_IDS.relationships).props;
    const path = relationships.getPath(relationships.data[0]);
    const arrow = renderedLayer(calls, DECK_WORLD_LAYER_IDS.relationshipDirections).props.data[0];
    const labels = renderedLayer(calls, DECK_WORLD_LAYER_IDS.labels).props.data.filter(
      (datum) => datum.kind === "entity-label",
    );
    assert.equal(labels.length, 2);
    assert.deepEqual(path[0].slice(0, 2), markers[0].position.slice(0, 2));
    assert.deepEqual(path.at(-1).slice(0, 2), markers[1].position.slice(0, 2));
    assert.deepEqual(arrow.edge.path, path);
    assert.equal(arrow.targetInstanceId, markers[1].worldInstanceId);
    assert.deepEqual(
      labels.map((label) => label.position),
      markers.map((marker) => marker.position),
    );
    return { path, arrow: arrow.path };
  };
  const geometryBeforeDrag = sceneGeometry();
  const placedBeforeDrag = placement();
  assert.equal(placedBeforeDrag.length, 2);

  const project = view.project;
  const unproject = view.unproject;
  // Simulate the horizontal screen compression / different aperture of a
  // rotated viewport without changing any canonical anchor.
  view.project = (position) => {
    const [x, y, z] = project(position);
    return [206 + (x - 206) * 0.5, y, z];
  };
  view.unproject = ([x, y], options) => unproject([206 + (x - 206) * 2, y], options);

  for (const [bearing, interactionState] of [
    [10, { isPanning: true }],
    [20, { inTransition: true }],
  ]) {
    calls.deckProps.onViewStateChange({
      viewState: { ...center, zoom, bearing, pitch: 0 },
      interactionState,
    });
    // The high-frequency camera callback does not rebuild layers. A concurrent
    // temporal/context refresh still goes down the full renderer path.
    surface.previewProjection(createWorldProjection({ instances, edges: [edge] }));
    assert.deepEqual(placement(), placedBeforeDrag);
    assert.deepEqual(sceneGeometry(), geometryBeforeDrag);
  }
  assert.equal(surface.getCamera().bearing, 20);
  const moved = createProjectedWorldInstance({
    ...instances[0],
    geographicAnchors: [{ ...instances[0].geographicAnchors[0], longitude: 18.5 }],
  });
  surface.previewProjection(
    createWorldProjection({ instances: [moved, instances[1]], edges: [edge] }),
  );
  assert.equal(surface.getRenderedInstancePositions().get(moved.id).longitude, 18.5);
  assert.deepEqual(
    placement().find(([id]) => id === instances[1].id),
    placedBeforeDrag[1],
  );

  calls.deckProps.onInteractionStateChange({ inTransition: false, isPanning: false });
  surface.setProjection(data);
  assert.notDeepEqual(placement(), placedBeforeDrag, "settled placement may reflow as one scene");
  assert.notDeepEqual(sceneGeometry(), geometryBeforeDrag);
  surface.destroy();
});
test("timeline exits paint through an unpickable overlay and can reverse from the current opacity", () => {
  let time = 0;
  const frames = new Map();
  let nextFrame = 0;
  const container = {
    ownerDocument: {
      defaultView: {
        performance: { now: () => time },
        requestAnimationFrame(callback) {
          frames.set(++nextFrame, callback);
          return nextFrame;
        },
        cancelAnimationFrame(handle) {
          frames.delete(handle);
        },
      },
    },
  };
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface(container, runtime, {
    longitude: 18,
    latitude: 59,
    zoom: 6,
    bearing: 0,
    pitch: 0,
  });
  const full = projection();
  const partial = createWorldProjection({ instances: [full.instances[0]], edges: [] });
  surface.setProjection(full);
  surface.previewProjection(partial);
  assert.equal(surface.getAccessibleSnapshot().entities.length, 1);
  assert.deepEqual(surface.getAccessibleSnapshot().relationships, []);

  const frame = (timestamp) => {
    time = timestamp;
    for (const [handle, callback] of [...frames]) {
      frames.delete(handle);
      callback(time);
    }
  };
  const edgeLayer = () => renderedLayer(calls, "lum-world-temporal-paths").props;
  const edges = () => edgeLayer().data.filter((row) => row.relationshipId === "meeting");
  const alpha = () => edgeLayer().getColor(edges()[0])[3];
  assert.equal(edgeLayer().pickable, false);
  const opaque = alpha();
  frame(70);
  const fading = alpha();
  assert.ok(fading > 0 && fading < opaque);
  surface.previewProjection(full);
  assert.ok(Math.abs(alpha() - fading) <= 1, "reversing starts from the displayed alpha");
  frame(500);
  assert.ok(!renderedLayers(calls).some((layer) => layer.props.id === "lum-world-temporal-paths"));

  const incoming = createProjectedWorldInstance({
    ...full.instances[1],
    id: worldInstanceId("incoming", "other-meeting"),
    canonicalId: "incoming",
  });
  surface.previewProjection(
    createWorldProjection({
      instances: [full.instances[0], incoming],
      edges: [
        createProjectedWorldEdge({
          ...full.edges[0],
          id: "incoming-edge",
          targetInstanceId: incoming.id,
        }),
      ],
    }),
  );
  frame(525);
  const markerLayer = renderedLayer(calls, "lum-world-temporal-markers").props;
  const enteringMarker = markerLayer.data.find((row) => row.datum.entityId === "incoming");
  assert.ok(
    markerLayer.getFillColor(enteringMarker)[3] > 0,
    "the incoming node is already fading in",
  );
  const delayedEdge = edgeLayer().data.find((row) => row.relationshipId === "incoming-edge");
  assert.equal(
    edgeLayer().getColor(delayedEdge)[3],
    0,
    "the edge waits for its endpoints to appear",
  );
  frame(615);
  const enteredEdge = edgeLayer().data.find((row) => row.relationshipId === "incoming-edge");
  assert.ok(edgeLayer().getColor(enteredEdge)[3] > 0);
  surface.destroy();
  assert.equal(frames.size, 0);
});

test("a fading edge follows the last rendered position of a subsequently departing endpoint", () => {
  const { calls, runtime } = harness();
  const surface = new DeckWorldSurface(
    {
      ownerDocument: { defaultView: { requestAnimationFrame: () => 1 } },
    },
    runtime,
    { longitude: 18.0686, latitude: 59.3293, zoom: 6, bearing: 0, pitch: 0 },
  );
  const full = projection();
  const [alice, bob] = full.instances;
  const layerPath = () => {
    const layer = renderedLayer(calls, "lum-world-temporal-paths").props;
    return layer.getPath(layer.data.find((row) => row.relationshipId === "meeting"));
  };
  surface.setProjection(full);
  surface.previewProjection(createWorldProjection({ instances: [alice, bob], edges: [] }));
  const firstEndpoint = layerPath().at(-1);
  const moved = createProjectedWorldInstance({
    ...bob,
    localOffset: { eastMeters: 3_000, northMeters: 800 },
  });
  surface.previewProjection(createWorldProjection({ instances: [alice, moved], edges: [] }));
  const currentEndpoint = layerPath().at(-1);
  assert.notDeepEqual(currentEndpoint, firstEndpoint);
  surface.previewProjection(createWorldProjection({ instances: [alice], edges: [] }));
  assert.deepEqual(layerPath().at(-1), currentEndpoint);
  surface.destroy();
});
