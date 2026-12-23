import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

import {
  clusterMembershipWithHysteresis,
  geometryMeasurementKey,
  planAggregateLanes,
  planCardCrossOffsets,
  planCommittedTemporalLayout,
  planLaneCrossOffsets,
} from "../src/layout/temporal-layout.ts";

test("cluster hysteresis uses separate enter and exit thresholds", () => {
  const thresholds = { enterPx: 80, exitPx: 120 };
  assert.equal(clusterMembershipWithHysteresis(false, 90, thresholds), false);
  assert.equal(clusterMembershipWithHysteresis(false, 79, thresholds), true);
  assert.equal(clusterMembershipWithHysteresis(true, 100, thresholds), true);
  assert.equal(clusterMembershipWithHysteresis(true, 121, thresholds), false);
});

test("rapid reversal inside hysteresis band cannot flap cluster membership", () => {
  const thresholds = { enterPx: 80, exitPx: 120 };
  let clustered = clusterMembershipWithHysteresis(false, 79, thresholds);
  for (const distance of [84, 92, 105, 88, 117, 96]) {
    clustered = clusterMembershipWithHysteresis(clustered, distance, thresholds);
    assert.equal(clustered, true);
  }
});

test("cross-axis lane offsets use measured extents and preserve nearest-first packing", () => {
  const offsets = planLaneCrossOffsets(
    [
      { lane: 0, blockSize: 180 },
      { lane: 0, blockSize: 220 },
      { lane: 1, blockSize: 260 },
      { lane: 2, blockSize: 120 },
    ],
    { axisOffsetPx: 44, laneGapPx: 16, routingSlackPx: 44 },
  );

  assert.deepEqual(offsets, {
    0: 44,
    1: 344,
    2: 594,
  });
  assert.ok(offsets[0] < offsets[1]);
  assert.ok(offsets[1] < offsets[2]);

  const portrait = planLaneCrossOffsets(
    [
      { lane: 0, blockSize: 110 },
      { lane: 1, blockSize: 210 },
    ],
    { axisOffsetPx: 34, laneGapPx: 8, crossAlignment: "end" },
  );
  assert.deepEqual(portrait, { 0: 34, 1: 152 });

  const sparse = planLaneCrossOffsets([{ lane: 2, blockSize: 300 }], {
    axisOffsetPx: 44,
    laneGapPx: 16,
    routingSlackPx: 44,
  });
  assert.deepEqual(sparse, { 2: 44 });
});

test("portrait lane spacing clears an outer card's orthogonal connector offset", () => {
  const offsets = planLaneCrossOffsets(
    [
      { lane: 0, blockSize: 110 },
      { lane: 1, blockSize: 210, routingOffsetPx: 22 },
    ],
    { axisOffsetPx: 34, laneGapPx: 8, crossAlignment: "end" },
  );
  assert.equal(offsets[1] - offsets[0], 140);
});

test("card packing fills a nearby hole instead of inheriting a distant obstacle", () => {
  const cards = [
    { id: "wide", lane: 0, position: 0, inlineSize: 60, blockSize: 200, primaryOffset: 0 },
    { id: "bridge", lane: 1, position: 50, inlineSize: 60, blockSize: 35, primaryOffset: 0 },
    { id: "local", lane: 0, position: 85, inlineSize: 60, blockSize: 32, primaryOffset: 0 },
    { id: "probe", lane: 2, position: 85, inlineSize: 60, blockSize: 44, primaryOffset: 0 },
  ];
  for (const [crossAlignment, expected] of [
    ["end", 74],
    ["center", 80],
  ]) {
    const options = { pixelLength: 200, axisOffsetPx: 34, laneGapPx: 8, crossAlignment };
    const offsets = planCardCrossOffsets(cards, options);
    assert.equal(offsets.probe, expected, crossAlignment);
    assert.ok(offsets.bridge > offsets.probe);
    assert.deepEqual(planCardCrossOffsets([...cards].reverse(), options), offsets);
  }
});

test("cluster aggregates reclaim the nearest legal lane instead of inheriting member distance", () => {
  const lanes = planAggregateLanes(
    [
      { id: "cluster:a", position: 180, inlineSize: 56 },
      { id: "cluster:b", position: 420, inlineSize: 56 },
      { id: "cluster:c", position: 680, inlineSize: 56 },
    ],
    [
      // A normal card blocks lane zero only near cluster:b.
      { lane: 0, position: 420, inlineSize: 120 },
      // A distant member lane must not force unrelated aggregates outward.
      { lane: 2, position: 40, inlineSize: 120 },
    ],
    { maxLanes: 3, laneGapPx: 16 },
  );

  assert.equal(lanes["cluster:a"], 0);
  assert.equal(lanes["cluster:b"], 1);
  assert.equal(lanes["cluster:c"], 0);
});

test("cluster aggregate packing opens one more lane instead of overlapping a card when every lane is taken", () => {
  const lanes = planAggregateLanes(
    [{ id: "cluster", position: 200, inlineSize: 80 }],
    [
      { lane: 0, position: 170, inlineSize: 100 },
      { lane: 1, position: 200, inlineSize: 180 },
      { lane: 2, position: 200, inlineSize: 220 },
    ],
    { maxLanes: 3, laneGapPx: 16 },
  );

  assert.equal(lanes.cluster, 3);
});

test("cluster aggregate packing respects cards that sit in lanes beyond the cap", () => {
  const lanes = planAggregateLanes(
    [{ id: "cluster", position: 200, inlineSize: 80 }],
    [
      { lane: 0, position: 200, inlineSize: 180 },
      { lane: 1, position: 200, inlineSize: 180 },
      { lane: 2, position: 200, inlineSize: 180 },
      { lane: 3, position: 200, inlineSize: 180 },
    ],
    { maxLanes: 3, laneGapPx: 16 },
  );

  assert.equal(lanes.cluster, 4);
});

test("cluster aggregate packing still takes the nearest free lane before opening a new one", () => {
  const lanes = planAggregateLanes(
    [{ id: "cluster", position: 200, inlineSize: 80 }],
    [{ lane: 0, position: 200, inlineSize: 180 }],
    { maxLanes: 3, laneGapPx: 16 },
  );

  assert.equal(lanes.cluster, 1);
});

test("unclustered cards never share a lane while their cards overlap", () => {
  const day = 1_000_000;
  const plan = planCommittedTemporalLayout({
    viewport: { start: 0, end: 20 * day },
    pixelLength: 400,
    maxLanes: 4,
    occurrences: [
      { id: "a", start: 3 * day },
      { id: "b", start: 7 * day },
      { id: "c", start: 8 * day },
      { id: "d", start: 2 * day, end: 102 * day },
      { id: "e", start: 18 * day },
      { id: "f", start: 18 * day },
      { id: "g", start: 10 * day, end: 110 * day },
      { id: "h", start: day, end: 101 * day },
    ],
    measurements: Object.fromEntries(
      ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => [
        id,
        { inlineSize: 190, blockSize: 56 },
      ]),
    ),
  });

  const open = plan.placements.filter((placement) => !placement.clustered);
  for (const [index, left] of open.entries()) {
    for (const right of open.slice(index + 1)) {
      if (left.lane !== right.lane) continue;
      assert.ok(
        Math.abs(left.position - right.position) >= 190,
        `${left.id} and ${right.id} overlap in lane ${left.lane}`,
      );
    }
  }
});

test("measurement identity changes only with scene identity or content revision", () => {
  const first = geometryMeasurementKey("occurrence:a", 7);
  assert.equal(first, geometryMeasurementKey("occurrence:a", 7));
  assert.notEqual(first, geometryMeasurementKey("occurrence:a", 8));
  assert.notEqual(first, geometryMeasurementKey("occurrence:b", 7));
});

test("committed layout planning is deterministic and capped at three lanes by default", () => {
  const input = {
    viewport: { start: 0, end: 1_000 },
    occurrences: [
      { id: "a", start: 100, end: null },
      { id: "b", start: 130, end: null },
      { id: "c", start: 800, end: 900 },
    ],
    previous: {
      lanes: { a: 0, b: 1, c: 0 },
      clusters: [],
    },
    measurements: {
      a: { inlineSize: 120, blockSize: 52 },
      b: { inlineSize: 120, blockSize: 76 },
      c: { inlineSize: 160, blockSize: 52 },
    },
  };

  const first = planCommittedTemporalLayout(input);
  const second = planCommittedTemporalLayout(structuredClone(input));
  assert.deepEqual(second, first);
  assert.ok(Object.values(first.lanes).every((lane) => lane >= 0 && lane <= 2));
});

test("long ranges move their card away from the temporal midpoint while instants keep exact positions", () => {
  const plan = planCommittedTemporalLayout({
    viewport: { start: 0, end: 1_000 },
    pixelLength: 1_000,
    occurrences: [
      { id: "range", start: 100, end: 900 },
      { id: "instant", start: 500 },
    ],
    measurements: {
      range: { inlineSize: 120, blockSize: 52 },
      instant: { inlineSize: 120, blockSize: 52 },
    },
  });

  assert.ok([0.24, 0.76].includes(plan.anchorRatios.range));
  assert.equal(plan.anchorRatios.instant, 0.5);
  const instant = plan.placements.find((placement) => placement.id === "instant");
  const range = plan.placements.find((placement) => placement.id === "range");
  assert.equal(instant?.position, 500);
  assert.notEqual(range?.position, 500);
});

test("range anchor selection avoids exact-date card pressure when an alternate quarter is available", () => {
  const plan = planCommittedTemporalLayout({
    viewport: { start: 0, end: 1_000 },
    pixelLength: 1_000,
    occurrences: [
      { id: "range", start: 100, end: 900 },
      { id: "instant", start: 292 },
    ],
    measurements: {
      range: { inlineSize: 120, blockSize: 52 },
      instant: { inlineSize: 120, blockSize: 52 },
    },
  });

  assert.equal(plan.anchorRatios.range, 0.76);
});

test("range anchor hysteresis keeps the previous side when its score remains near-optimal", () => {
  const plan = planCommittedTemporalLayout({
    viewport: { start: 0, end: 1_000 },
    pixelLength: 1_000,
    occurrences: [{ id: "range", start: 100, end: 900 }],
    previous: {
      anchorRatios: { range: 0.24 },
    },
    measurements: {
      range: { inlineSize: 120, blockSize: 52 },
    },
  });

  assert.equal(plan.anchorRatios.range, 0.24);
});

test("short ranges stay centered and yield the nearest lane to coincident instants", () => {
  const plan = planCommittedTemporalLayout({
    viewport: { start: 0, end: 1_000 },
    pixelLength: 1_000,
    occurrences: [
      { id: "range", start: 480, end: 520 },
      { id: "instant", start: 500 },
    ],
    measurements: {
      range: { inlineSize: 120, blockSize: 52 },
      instant: { inlineSize: 120, blockSize: 52 },
    },
  });

  assert.equal(plan.anchorRatios.range, 0.5);
  assert.equal(plan.lanes.instant, 0);
  assert.equal(plan.lanes.range, 1);
});

test("exact-date events reclaim lane zero from a previously centered range when it becomes legal", () => {
  const plan = planCommittedTemporalLayout({
    viewport: { start: 0, end: 1_000 },
    pixelLength: 1_000,
    occurrences: [
      { id: "range", start: 100, end: 900 },
      { id: "instant", start: 500 },
    ],
    previous: {
      lanes: { range: 0, instant: 1 },
      anchorRatios: { range: 0.24, instant: 0.5 },
    },
    measurements: {
      range: { inlineSize: 120, blockSize: 52 },
      instant: { inlineSize: 120, blockSize: 52 },
    },
  });

  assert.equal(plan.lanes.instant, 0);
  assert.equal(plan.anchorRatios.instant, 0.5);
});

test("a range chooses a near-rail anchor using the horizontal card edges", () => {
  const plan = planCommittedTemporalLayout({
    viewport: { start: 0, end: 1000 },
    pixelLength: 1000,
    cardAnchorInsetPx: 24,
    occurrences: [
      { id: "point", start: 230 },
      { id: "range", start: 330, end: 570 },
    ],
    measurements: {
      point: { inlineSize: 160, blockSize: 44 },
      range: { inlineSize: 160, blockSize: 44 },
    },
  });
  assert.equal(plan.anchorRatios.range, 0.5);
  assert.equal(plan.lanes.range, 0);
});

test("cards slide along their own marker to use a free space on the nearest lane in either orientation", () => {
  for (const cardAnchorInsetPx of [undefined, 24]) {
    const plan = planCommittedTemporalLayout({
      viewport: { start: 0, end: 300 },
      pixelLength: 300,
      laneGapPx: 8,
      cardAnchorInsetPx,
      allowPrimaryShift: true,
      occurrences: [
        { id: "early", start: 46 },
        { id: "probe", start: 151 },
        { id: "late", start: 295 },
      ],
      measurements: {
        early: { inlineSize: 61, blockSize: 44 },
        probe: { inlineSize: 158, blockSize: 44 },
        late: { inlineSize: 59, blockSize: 44 },
      },
    });
    const [early, probe, late] = plan.placements;
    assert.equal(probe.lane, 0);
    assert.equal(probe.position, 151);
    const start = ({ position, primaryOffset }) => position + primaryOffset;
    assert.ok(start(early) + early.inlineSize + 8 <= start(probe));
    assert.ok(start(probe) + probe.inlineSize + 8 <= start(late));
    assert.ok(start(probe) < probe.position && probe.position < start(probe) + probe.inlineSize);
  }
});

test("cards reclaim the nearest free lane after a blocker moves away", () => {
  for (const cardAnchorInsetPx of [undefined, 32]) {
    const plan = planCommittedTemporalLayout({
      viewport: { start: 0, end: 100 },
      pixelLength: 1000,
      occurrences: [
        { id: "point", start: 30 },
        { id: "range", start: 70, end: 72 },
      ],
      cardAnchorInsetPx,
      previous: { lanes: { point: 0, range: 2 } },
    });
    assert.equal(plan.lanes.range, 0);
  }
});

test("three nearby occurrences use lanes before a fourth forces clustering", () => {
  const common = {
    viewport: { start: 0, end: 1_000 },
    pixelLength: 1_000,
    measurements: {
      a: { inlineSize: 120, blockSize: 52 },
      b: { inlineSize: 120, blockSize: 52 },
      c: { inlineSize: 120, blockSize: 52 },
      d: { inlineSize: 120, blockSize: 52 },
    },
  };
  const three = planCommittedTemporalLayout({
    ...common,
    occurrences: [
      { id: "a", start: 100 },
      { id: "b", start: 130 },
      { id: "c", start: 160 },
    ],
  });
  assert.equal(three.clusters.length, 0);
  assert.equal(new Set(Object.values(three.lanes)).size, 3);

  const four = planCommittedTemporalLayout({
    ...common,
    occurrences: [
      { id: "a", start: 100 },
      { id: "b", start: 130 },
      { id: "c", start: 160 },
      { id: "d", start: 190 },
    ],
  });
  assert.equal(four.clusters.length, 1);
  assert.deepEqual(four.clusters[0].itemIds, ["a", "b", "c", "d"]);
});

test("a cluster is led by its most significant member and ranks the rest", () => {
  const plan = planCommittedTemporalLayout({
    viewport: { start: 0, end: 1000 },
    pixelLength: 1000,
    maxLanes: 3,
    clusterThresholds: { enterPx: 80, exitPx: 120 },
    occurrences: [
      { id: "a", start: 100, significance: 2 },
      { id: "b", start: 130, significance: 5 },
      { id: "c", start: 160 },
      { id: "d", start: 190, significance: 5 },
    ],
  });
  const [cluster] = plan.clusters;
  assert.equal(cluster.leaderId, "b", "ties go to the earlier event");
  assert.deepEqual(cluster.rankedItemIds, ["b", "d", "a", "c"]);
  assert.deepEqual(cluster.itemIds, ["a", "b", "c", "d"], "identity stays alphabetical and stable");
});

test("without ratings the earliest member leads", () => {
  const plan = planCommittedTemporalLayout({
    viewport: { start: 0, end: 1000 },
    pixelLength: 1000,
    maxLanes: 3,
    clusterThresholds: { enterPx: 80, exitPx: 120 },
    occurrences: [
      { id: "d", start: 100 },
      { id: "c", start: 130 },
      { id: "b", start: 160 },
      { id: "a", start: 190 },
    ],
  });
  assert.equal(plan.clusters[0].leaderId, "d");
});

test("previous cluster membership survives inside exit hysteresis and splits beyond it", () => {
  const base = {
    viewport: { start: 0, end: 1_000 },
    occurrences: [
      { id: "a", start: 100 },
      { id: "b", start: 200 },
    ],
    previous: {
      lanes: { a: 0, b: 1 },
      clusters: [{ id: "cluster:a|b", itemIds: ["a", "b"] }],
    },
    clusterThresholds: { enterPx: 80, exitPx: 120 },
  };

  const retained = planCommittedTemporalLayout({ ...base, pixelLength: 1_000 });
  assert.equal(retained.clusters.length, 1);

  const split = planCommittedTemporalLayout({
    ...base,
    occurrences: [
      { id: "a", start: 100 },
      { id: "b", start: 300 },
    ],
    pixelLength: 1_000,
  });
  assert.equal(split.clusters.length, 0);
});

test("measured two-line height is preserved in placement geometry", () => {
  const plan = planCommittedTemporalLayout({
    viewport: { start: 0, end: 100 },
    occurrences: [{ id: "headline", start: 50 }],
    measurements: {
      headline: { inlineSize: 180, blockSize: 76 },
    },
  });
  assert.equal(plan.placements[0].blockSize, 76);
});

test("timeline decluttering reuses DAG-style greedy stability without importing graph topology layout", async () => {
  const source = await readFile(
    new URL("../src/layout/temporal-layout.ts", import.meta.url),
    "utf8",
  );

  assert.match(source, /function planAnchorRatios\(/);
  assert.match(source, /collisionPressure/);
  assert.match(source, /RANGE_ANCHOR_HYSTERESIS_SCORE_RATIO = 1\.12/);
  assert.doesNotMatch(source, /from ["']d3-dag["']/);
});

test("renderer performs global layout planning only through commit reconciliation", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  const renderStart = source.indexOf("  render(): void {");
  const renderEnd = source.indexOf("  createRecord(", renderStart);
  const renderBody = source.slice(renderStart, renderEnd);
  assert.doesNotMatch(renderBody, /planCommittedTemporalLayout/);

  const reconcileStart = source.indexOf("  reconcileCommittedLayout(): void {");
  const reconcileEnd = source.indexOf("  reconcileClusterScene(", reconcileStart);
  const reconcileBody = source.slice(reconcileStart, reconcileEnd);
  assert.match(reconcileBody, /planCommittedTemporalLayout/);
  assert.match(reconcileBody, /anchorRatios: this\.committedLayout\.anchorRatios/);
  assert.match(reconcileBody, /anchorRatios: planned\.anchorRatios/);

  const commitStart = source.indexOf("  commitInteraction(): void {");
  const commitEnd = source.indexOf("  scheduleRender(", commitStart);
  const commitBody = source.slice(commitStart, commitEnd);
  assert.match(commitBody, /measureCommittedGeometry\(\)/);
  assert.match(commitBody, /reconcileCommittedLayout\(\)/);
});

test("renderer aligns cards with padded temporal coordinates and defers geometry replanning while interacting", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");

  assert.match(source, /padding \+ scale\.coordinateFor\(time, this\.viewport, usable\)/);
  assert.match(
    source,
    /const anchorRatio = this\.committedLayout\.anchorRatios\[item\.id\] \?\? 0\.5/,
  );
  assert.match(source, /visibleIntervalAnchor\(item, this\.viewport, anchorRatio\)/);
  assert.match(
    source,
    /this\.positionRecord\([\s\S]{0,180}record,[\s\S]{0,120}primaryLength,[\s\S]{0,120}axisCross,[\s\S]{0,120}padding,[\s\S]{0,120}usable/,
  );
  assert.doesNotMatch(
    source,
    /positionRecord[\s\S]{0,1800}this\.surface\.getBoundingClientRect\(\)/,
  );
  assert.match(source, /geometryObserver: ResizeObserver \| null/);
  assert.match(source, /this\.geometryObserver\?\.observe\(terminal\)/);
  assert.match(
    source,
    /if \(this\.retention\.active\)[\s\S]{0,220}this\.geometryReflowPending = true/,
  );
});

test("committed clusters keep occurrence DOM alive and restore mature tile affordance", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  assert.match(source, /clusterScene = new Map<string, ClusterSceneRecord>/);
  assert.match(source, /timeline-cluster-tiles/);
  assert.match(source, /timeline-cluster-tile/);
  assert.match(source, /timeline-cluster-image/);
  assert.match(source, /expandedClusterItemIds/);
  // Contract change: choosing a cluster member never zooms or moves the view; the reader decides.
  assert.doesNotMatch(source, /clustering\.clusterExpansionViewport/);
  const activateStart = source.indexOf("  activateCommittedCluster(");
  const activateBody = source.slice(activateStart, source.indexOf("  clusterTapAt", activateStart));
  assert.match(
    activateBody,
    /this\.focusItem\(selectedId, \{ moveViewport: false, transition: false \}\)/,
  );
  assert.doesNotMatch(activateBody, /this\.viewport\s*=/);
  assert.match(source, /openClusterMembers\(/);
  assert.match(source, /node\.hidden = hiddenByCluster/);
  assert.doesNotMatch(source, /hiddenByCluster[\s\S]{0,300}removeRecord/);
});

test("clustering follows measured collision pressure rather than nearby event count", () => {
  const occurrences = [
    { id: "a", start: 100 },
    { id: "b", start: 130 },
    { id: "c", start: 160 },
    { id: "d", start: 190 },
  ];
  const narrowMeasurements = Object.fromEntries(
    occurrences.map(({ id }) => [id, { inlineSize: 20, blockSize: 52 }]),
  );
  const wideMeasurements = Object.fromEntries(
    occurrences.map(({ id }) => [id, { inlineSize: 120, blockSize: 52 }]),
  );
  const common = {
    viewport: { start: 0, end: 1_000 },
    occurrences,
    pixelLength: 1_000,
    maxLanes: 3,
    laneGapPx: 16,
    clusterThresholds: { enterPx: 80, exitPx: 120 },
  };

  const narrow = planCommittedTemporalLayout({
    ...common,
    measurements: narrowMeasurements,
  });
  assert.equal(narrow.clusters.length, 0);

  const wide = planCommittedTemporalLayout({
    ...common,
    measurements: wideMeasurements,
  });
  assert.equal(wide.clusters.length, 1);
  assert.deepEqual(wide.clusters[0].itemIds, ["a", "b", "c", "d"]);
});

test("coincident timestamps stay separate and gain enough perpendicular lanes", () => {
  const occurrences = [
    { id: "a", start: 500 },
    { id: "b", start: 500 },
    { id: "c", start: 500 },
    { id: "d", start: 500 },
  ];
  const plan = planCommittedTemporalLayout({
    viewport: { start: 0, end: 1_000 },
    occurrences,
    pixelLength: 1_000,
    maxLanes: 3,
    measurements: Object.fromEntries(
      occurrences.map(({ id }) => [id, { inlineSize: 120, blockSize: 52 }]),
    ),
  });

  assert.equal(plan.clusters.length, 0);
  assert.equal(new Set(Object.values(plan.lanes)).size, 4);
});

test("timeline event cards pack inward on measured one-sided lanes", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");

  const laneStart = source.indexOf("  laneIndexFor(");
  const laneEnd = source.indexOf("  installGeometryObserver(", laneStart);
  const laneBody = source.slice(laneStart, laneEnd);
  assert.match(laneBody, /return -\(this\.laneIndexFor\(item\) \+ 1\)/);
  assert.match(laneBody, /TIMELINE_CARD_DEFAULT_HORIZONTAL_CROSS_SIZE_PX/);
  assert.match(laneBody, /TIMELINE_CARD_DEFAULT_VERTICAL_CROSS_SIZE_PX/);
  assert.match(laneBody, /connectorRouting === "orthogonal"/);

  const reconcileStart = source.indexOf("  reconcileCommittedLayout(): void {");
  const reconcileEnd = source.indexOf("  updateClusterHaptics(", reconcileStart);
  const reconcileBody = source.slice(reconcileStart, reconcileEnd);
  assert.match(reconcileBody, /planAggregateLanes\(/);
  assert.match(reconcileBody, /!hiddenClusterItemIds\.has\(placement\.id\)/);
  assert.doesNotMatch(reconcileBody, /clusterRepresentativeIds/);
  assert.match(reconcileBody, /record\.lane = -\(lane \+ 1\)/);
  assert.match(
    reconcileBody,
    /planCardCrossOffsets\([\s\S]*visiblePlacements[\s\S]*clusterCrossAxisPlacements/,
  );
  assert.match(
    reconcileBody,
    /routingOffsetPx: item\.connectorRouting === "orthogonal" \? CONNECTOR_ROUTE_OFFSET_PX : 0/,
  );

  const clusterUpdateStart = source.indexOf("  updateClusterRecord(");
  const clusterUpdateEnd = source.indexOf("  positionCommittedClusters(", clusterUpdateStart);
  const clusterUpdateBody = source.slice(clusterUpdateStart, clusterUpdateEnd);
  assert.doesNotMatch(clusterUpdateBody, /visualLaneFor\(first\)/);

  const positionStart = source.indexOf("  positionRecord(");
  const positionEnd = source.indexOf("  animateEntry(", positionStart);
  const positionBody = source.slice(positionStart, positionEnd);
  assert.match(positionBody, /this\.committedCardCrossOffsets\[item\.id\]/);
  assert.match(positionBody, /const terminalCross = axisCross - laneDistance/);
  assert.match(
    positionBody,
    /this\.crossDistanceForLaneIndex\([\s\S]{0,100}laneIndex,[\s\S]{0,100}item\.connectorRouting \|\| "straight"/,
  );
  assert.match(positionBody, /this\.orientation === "horizontal"[\s\S]*: true;/);
  assert.doesNotMatch(positionBody, /axisCross \+ \(lane < 0/);

  const clusterStart = source.indexOf("  positionCommittedClusters(");
  const clusterEnd = source.indexOf("  activateCommittedCluster(", clusterStart);
  const clusterBody = source.slice(clusterStart, clusterEnd);
  assert.match(clusterBody, /const terminalCross = axisCross - laneDistance/);
  assert.match(clusterBody, /this\.orientation === "horizontal"[\s\S]*: true;/);
});

test("timeline interaction uses one padded coordinate system and direct pointer tracking", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");

  const wheelStart = source.indexOf('    this.surface.addEventListener(\n      "wheel"');
  const wheelEnd = source.indexOf("    const releasePointerCapture", wheelStart);
  const wheelBody = source.slice(wheelStart, wheelEnd);
  assert.match(wheelBody, /const padding = this\.axisPadding\(length\)/);
  assert.match(wheelBody, /const usable = Math\.max\(1, length - padding \* 2\)/);
  assert.match(
    wheelBody,
    /timelineWheelInput\(event, this\.orientation, length, this\.wheelGestureMode\)/,
  );
  assert.match(wheelBody, /if \(input\.mode === "pan"\)/);
  assert.match(wheelBody, /const temporalDelta = \(input\.deltaPixels \/ usable\) \* span/);
  assert.match(wheelBody, /motion\.estimatePointerVelocity\(this\.wheelPanSamples\)/);
  assert.match(wheelBody, /\(\) => this\.finishWheelGesture\(\)/);
  assert.match(wheelBody, /const factor = wheelZoomFactor\(input\.deltaPixels\)/);
  assert.match(wheelBody, /clamp\(\(primary - padding\) \/ usable, 0, 1\)/);

  const wheelReleaseStart = source.indexOf("  finishWheelGesture(): void {");
  const wheelReleaseEnd = source.indexOf("  cancelInertia(): void {", wheelReleaseStart);
  const wheelReleaseBody = source.slice(wheelReleaseStart, wheelReleaseEnd);
  assert.match(wheelReleaseBody, /motion\.estimatePointerVelocity\(this\.wheelPanSamples\)/);
  assert.match(wheelReleaseBody, /Math\.abs\(releaseVelocity\) >= motion\.STOP_VELOCITY_PX_PER_MS/);
  assert.match(wheelReleaseBody, /this\.startInertia\(-releaseVelocity, releaseUsableLength\)/);

  const abortStart = source.indexOf("    const abortSurfaceGesture = (): void => {");
  const abortEnd = source.indexOf('    this.surface.addEventListener(\n      "click"', abortStart);
  const abortBody = source.slice(abortStart, abortEnd);
  assert.match(abortBody, /this\.cancelWheelGesture\(\)/);
  assert.match(abortBody, /this\.wheelGestureMode/);

  assert.match(source, /if \(!this\.items\.length\) \{[\s\S]{0,180}this\.cancelWheelGesture\(\)/);

  const dragStart = source.indexOf('    this.surface.addEventListener("pointermove"');
  const dragEnd = source.indexOf("    const finishPointer", dragStart);
  const dragBody = source.slice(dragStart, dragEnd);
  assert.match(dragBody, /this\.viewport = target/);
  assert.doesNotMatch(dragBody, /responseForElapsed/);

  const positionStart = source.indexOf("  positionRecord(");
  const positionEnd = source.indexOf("  animateEntry(", positionStart);
  const positionBody = source.slice(positionStart, positionEnd);
  assert.match(positionBody, /padding \+ scale\.coordinateFor\(time, this\.viewport, usable\)/);
  // Label-side correction can measure the terminal before and after the change,
  // but must stay off the active gesture path.
  assert.match(
    positionBody,
    /const sideCorrectionStart =\s*!this\.retention\.active &&\s*previousLabelBefore !== null &&\s*\(offsetChanged \|\| \(this\.orientation === "horizontal" && previousLabelBefore !== labelBefore\)\)\s*\? terminal\.getBoundingClientRect\(\)\s*: null/,
  );
  assert.match(
    positionBody,
    /if \(sideCorrectionStart\) \{\s*const sideCorrectionEnd = terminal\.getBoundingClientRect\(\)/,
  );
  assert.equal(positionBody.match(/getBoundingClientRect/g)?.length, 2);
});

test("timeline caches tick labels instead of querying descendants every frame", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");

  assert.match(source, /tickLabelScene = new Map<string, HTMLSpanElement>\(\)/);

  const materializeStart = source.indexOf("  materializeTickHierarchy(");
  const materializeEnd = source.indexOf("  renderTemporalContext(", materializeStart);
  const materializeBody = source.slice(materializeStart, materializeEnd);
  assert.match(materializeBody, /let label = this\.tickLabelScene\.get\(key\)/);
  assert.match(materializeBody, /this\.tickLabelScene\.set\(key, label\)/);
  assert.doesNotMatch(materializeBody, /querySelector/);

  const collisionStart = source.indexOf("  resolveTickLabelCollisions(");
  const collisionEnd = source.indexOf("  retainedObjectCount(", collisionStart);
  const collisionBody = source.slice(collisionStart, collisionEnd);
  assert.match(collisionBody, /const label = this\.tickLabelScene\.get\(key\)/);
  assert.doesNotMatch(collisionBody, /querySelector/);

  assert.match(source, /this\.tickLabelScene\.clear\(\)/);
  assert.match(source, /this\.tickLabelScene\.delete\(key\)/);
});

test("timeline keeps one semantic date hierarchy during an active zoom gesture", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  const start = source.indexOf("  renderTemporalContext(");
  const end = source.indexOf("  relationshipBandLane(", start);
  const body = source.slice(start, end);

  assert.match(body, /const incomingHierarchy = false/);
  assert.match(body, /selected hierarchy becomes authoritative on commit/);
});

test("viewport dates keep six retained fields and roll complete changed calendar units", async () => {
  const source = await readFile(
    new URL("../site/timeline-viewport-dates.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /const UNITS: readonly Unit\[\] = \["day", "month", "year"\]/);
  assert.match(source, /for \(const edge of \["left", "right"\] as const\)/);
  assert.match(source, /this\.slots\.set\(/);
  assert.match(source, /Math\.sign\(time - previousTime\)/);
  assert.match(source, /current\.animate/);
  assert.match(source, /outgoing\.animate/);
  const updateBody = source.slice(source.indexOf("  update("));
  assert.doesNotMatch(updateBody, /replaceChildren|createElement|\.remove\(/);
  assert.match(updateBody, /if \(previous === next\) return/);
  assert.match(updateBody, /!reducedMotion/);
  assert.match(updateBody, /animation\.cancel\(\)/);
});

test("calendar context renders only viewport anchors while the tick hierarchy retains its identity", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  const start = source.indexOf("  renderTemporalContext(");
  const end = source.indexOf("  relationshipBandLane(", start);
  const body = source.slice(start, end);
  assert.match(
    body,
    /this\.viewportDates\.update\(\s*clustering\.planViewportDateLabels\(this\.viewport, authoritativeSpec\)/,
  );
  assert.doesNotMatch(body, /planTemporalAccents|materializeTemporalAccents|temporalContextLabel/);
  assert.match(body, /if \(!this\.retention\.active\) \{[\s\S]*this\.tickScene\.delete/);
  assert.match(body, /resolveTickLabelCollisions/);
});

test("tick collision packing keeps offscreen retained ticks in the phase calculation", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  const start = source.indexOf("  resolveTickLabelCollisions(");
  const end = source.indexOf("  retainedObjectCount(", start);
  const body = source.slice(start, end);

  assert.match(body, /inViewport: boolean/);
  assert.match(body, /inViewport: position >= minimum && position <= maximum/);
  assert.match(body, /const start = candidate\.position - candidate\.extent \/ 2/);
  assert.match(body, /const end = candidate\.position \+ candidate\.extent \/ 2/);
  assert.match(body, /candidate\.label\.hidden = !collisionVisible \|\| !candidate\.inViewport/);
  assert.match(body, /if \(collisionVisible\) lastEnd = end/);
  assert.doesNotMatch(body, /position < minimum \|\| position > maximum/);
  assert.doesNotMatch(body, /Math\.max\(minimum/);
  assert.doesNotMatch(body, /Math\.min\(maximum/);
});

test("portrait edge dates stay on the outer rail and reserve tabular date slots", async () => {
  const css = await readFile(new URL("../site/timeline-view.css", import.meta.url), "utf8");
  assert.match(
    css,
    /\.is-portrait \.timeline-viewport-date-anchor\s*\{[^}]*inset-block-start:\s*8px[^}]*writing-mode:\s*vertical-rl/s,
  );
  assert.match(css, /\[data-date-edge="left"\]\s*\{[^}]*inset-inline-start:\s*8px/s);
  assert.match(css, /\[data-date-edge="right"\]\s*\{[^}]*inset-inline-end:\s*8px/s);
  assert.match(css, /\[data-date-unit="day"\]\s*\{[^}]*inline-size:\s*2ch/s);
  assert.match(css, /\[data-date-unit="month"\]\s*\{[^}]*inline-size:\s*3ch/s);
  assert.match(css, /\[data-date-unit="year"\]\s*\{[^}]*min-inline-size:\s*4ch/s);
});

test("wide cards spaced beyond the cluster threshold still cluster instead of overlapping", () => {
  // Phone-width cards: centres 90 px apart (outside the 80 px enter threshold)
  // but each card is 200 px wide, so two lanes cannot hold six of them.
  const ids = ["a", "b", "c", "d", "e", "f"];
  const plan = planCommittedTemporalLayout({
    viewport: { start: 0, end: 1_000 },
    pixelLength: 1_000,
    maxLanes: 2,
    occurrences: ids.map((id, index) => ({ id, start: 100 + index * 90 })),
    measurements: Object.fromEntries(ids.map((id) => [id, { inlineSize: 200, blockSize: 52 }])),
  });

  assert.ok(plan.clusters.length > 0, "overflowing cards must form a cluster");
  const free = plan.placements.filter((placement) => !placement.clustered);
  for (const [index, left] of free.entries()) {
    for (const right of free.slice(index + 1)) {
      if (left.lane !== right.lane) continue;
      const gap =
        Math.abs(left.position - right.position) - (left.inlineSize + right.inlineSize) / 2;
      assert.ok(gap >= 0, `${left.id} and ${right.id} overlap in lane ${left.lane}`);
    }
  }
});

test("cards that hang to one side of their anchor are packed by their real extent", () => {
  // Left of the middle a card hangs after its anchor; right of it, before.
  const common = {
    viewport: { start: 0, end: 1_000 },
    pixelLength: 1_000,
    occurrences: [
      { id: "left", start: 450 },
      { id: "right", start: 580 },
    ],
    measurements: {
      left: { inlineSize: 100, blockSize: 52 },
      right: { inlineSize: 100, blockSize: 52 },
    },
  };
  const centred = planCommittedTemporalLayout(common);
  assert.equal(centred.lanes.left, centred.lanes.right);

  const sided = planCommittedTemporalLayout({ ...common, cardAnchorInsetPx: 30 });
  assert.notEqual(sided.lanes.left, sided.lanes.right);
});

test("cluster aggregates avoid cards by the cards' one-sided extent", () => {
  // A card left of the middle hangs after its anchor (100 → 300). Centred, it
  // would end at 200 and leave lane 0 free for an aggregate at 260.
  const options = { maxLanes: 2, laneGapPx: 0 };
  const obstacles = [{ lane: 0, position: 100, inlineSize: 200 }];
  const aggregates = [{ id: "cluster", position: 260, inlineSize: 60 }];
  assert.equal(planAggregateLanes(aggregates, obstacles, options).cluster, 0);
  assert.equal(
    planAggregateLanes(aggregates, obstacles, {
      ...options,
      pixelLength: 1_000,
      cardAnchorInsetPx: 0,
    }).cluster,
    1,
  );
});

test("phone-width cards never share a lane while overlapping", () => {
  const pixelLength = 314;
  const inset = 32;
  const width = 190;
  const anchors = [26, 26, 60, 140, 216, 230, 288, 300];
  const occurrences = anchors.map((position, index) => ({
    id: `e${index}`,
    start: Math.round((position / pixelLength) * 1_000),
  }));
  const measurements = Object.fromEntries(
    occurrences.map((occurrence) => [occurrence.id, { inlineSize: width, blockSize: 52 }]),
  );
  const plan = planCommittedTemporalLayout({
    viewport: { start: 0, end: 1_000 },
    pixelLength,
    occurrences,
    measurements,
    maxLanes: 2,
    cardAnchorInsetPx: inset,
  });
  const extentOf = (placement) =>
    placement.position < pixelLength / 2
      ? { start: placement.position - inset, end: placement.position - inset + width }
      : { start: placement.position + inset - width, end: placement.position + inset };
  const placed = plan.placements.filter((placement) => !placement.clustered);
  for (const [i, left] of placed.entries()) {
    for (const right of placed.slice(i + 1)) {
      if (left.lane !== right.lane) continue;
      const a = extentOf(left);
      const b = extentOf(right);
      assert.ok(
        a.end <= b.start || b.end <= a.start,
        `${left.id} and ${right.id} overlap in lane ${left.lane}`,
      );
    }
  }
});

test("a cluster that contains long ranges is anchored inside the visible window", () => {
  const day = 86_400_000;
  const viewport = { start: Date.UTC(2000, 8, 20), end: Date.UTC(2000, 9, 3) };
  const longRanges = Array.from({ length: 6 }, (_, index) => ({
    id: `range-${index}`,
    start: Date.UTC(1990, 0, 8) + index * day,
    end: Date.UTC(2013, 9, 1),
  }));
  const instants = [
    { id: "instant-a", start: Date.UTC(2000, 8, 22) },
    { id: "instant-b", start: Date.UTC(2000, 8, 24) },
  ];
  const measurements = Object.fromEntries(
    [...longRanges, ...instants].map((o) => [o.id, { inlineSize: 180, blockSize: 70 }]),
  );
  const plan = planCommittedTemporalLayout({
    viewport,
    occurrences: [...longRanges, ...instants],
    pixelLength: 360,
    maxLanes: 2,
    measurements,
  });
  assert.ok(plan.clusters.length > 0, "fixture must overflow into a cluster");
  for (const cluster of plan.clusters) {
    assert.ok(
      Number.isFinite(cluster.anchorTime) &&
        cluster.anchorTime >= viewport.start &&
        cluster.anchorTime <= viewport.end,
      `cluster anchor ${cluster.anchorTime} must lie inside the window, not at the centre of its whole span`,
    );
  }
});

test("a cluster keeps its identity while items drift in and out of it during pan and zoom", () => {
  const day = 86_400_000;
  const base = Date.UTC(2000, 0, 1);
  const dense = Array.from({ length: 12 }, (_, index) => ({
    id: `e${String(index).padStart(2, "0")}`,
    start: base + index * day,
  }));
  const measurements = Object.fromEntries(
    dense.map((o) => [o.id, { inlineSize: 180, blockSize: 70 }]),
  );
  const plan = (occurrences, viewport, previous) =>
    planCommittedTemporalLayout({
      viewport,
      occurrences,
      pixelLength: 360,
      maxLanes: 2,
      measurements,
      previous,
    });
  const first = plan(dense.slice(0, 11), { start: base - day, end: base + 12 * day });
  assert.ok(first.clusters.length > 0, "fixture must cluster");
  const second = plan(
    dense,
    { start: base - day, end: base + 13 * day },
    { lanes: first.lanes, anchorRatios: first.anchorRatios, clusters: first.clusters },
  );
  assert.ok(second.clusters.length > 0);
  const firstIds = new Set(first.clusters.map((cluster) => cluster.id));
  for (const cluster of second.clusters) {
    assert.ok(
      firstIds.has(cluster.id),
      `cluster ${cluster.id} is a new identity; a tile that gains one item must keep its id so it does not rebuild`,
    );
  }
});

const authoredBase = {
  viewport: { start: 0, end: 1000 },
  pixelLength: 1000,
  maxLanes: 3,
  clusterThresholds: { enterPx: 80, exitPx: 120 },
};

test("an authored group collapses into one tile even when its members are not pixel-close", () => {
  const plan = planCommittedTemporalLayout({
    ...authoredBase,
    occurrences: [
      { id: "a", start: 100, group: "raid" },
      { id: "b", start: 200, group: "raid", significance: 4 },
      { id: "c", start: 300, group: "raid" },
      { id: "z", start: 900 },
    ],
  });
  assert.equal(plan.clusters.length, 1);
  assert.deepEqual(plan.clusters[0].itemIds, ["a", "b", "c"]);
  assert.equal(plan.clusters[0].leaderId, "b");
  assert.equal(plan.clusters[0].authored, true);
  assert.equal(plan.placements.find((p) => p.id === "z").clustered, false);
});

test("an authored group expands into its own cards when there is room for each", () => {
  const plan = planCommittedTemporalLayout({
    ...authoredBase,
    occurrences: [
      { id: "a", start: 0, group: "raid" },
      { id: "b", start: 500, group: "raid" },
      { id: "c", start: 999, group: "raid" },
    ],
  });
  assert.equal(plan.clusters.length, 0, "1000px for three members is room enough");
});

test("a declared lead leads its authored group whatever the ratings", () => {
  const plan = planCommittedTemporalLayout({
    ...authoredBase,
    occurrences: [
      { id: "child1", start: 100, group: "g", significance: 5 },
      { id: "parent", start: 120, group: "g", lead: true, significance: 1 },
      { id: "child2", start: 140, group: "g", significance: 3 },
    ],
  });
  assert.equal(plan.clusters[0].leaderId, "parent");
  assert.deepEqual(plan.clusters[0].rankedItemIds, ["parent", "child1", "child2"]);
});

test("a group with one member in view is not a cluster, and ungrouped density still clusters", () => {
  const plan = planCommittedTemporalLayout({
    ...authoredBase,
    occurrences: [
      { id: "solo", start: 100, group: "g" },
      { id: "d1", start: 500 },
      { id: "d2", start: 520 },
      { id: "d3", start: 540 },
      { id: "d4", start: 560 },
    ],
  });
  assert.equal(plan.clusters.length, 1);
  assert.deepEqual(plan.clusters[0].itemIds, ["d1", "d2", "d3", "d4"]);
  assert.equal(plan.clusters[0].authored, false);
});

test("horizontal aggregates use the same one-sided footprint as rendered event cards", () => {
  const options = { maxLanes: 2, laneGapPx: 8, pixelLength: 1000, cardAnchorInsetPx: 32 };
  // Both anchors are in the second half: the aggregate extends to the left.
  // Its centred footprint appears clear, but its rendered leading edge overlaps the card.
  const obstacles = [{ lane: 0, position: 650, inlineSize: 160 }];
  const clusters = [{ id: "cluster", position: 865, inlineSize: 270 }];
  assert.equal(planAggregateLanes(clusters, obstacles, options).cluster, 1);
  // A genuinely separated aggregate may still reclaim the nearest lane.
  assert.equal(
    planAggregateLanes([{ id: "cluster", position: 980, inlineSize: 240 }], obstacles, options)
      .cluster,
    0,
  );
});

test("explicitly expanded cluster members stay on the timeline in separate collision lanes", () => {
  const members = ["a", "b", "c"].map((id) => ({ id, start: 100, group: "group" }));
  const plan = planCommittedTemporalLayout({
    ...authoredBase,
    occurrences: members,
    unclusteredIds: new Set(members.map((member) => member.id)),
  });
  assert.equal(plan.clusters.length, 0);
  assert.equal(new Set(plan.placements.map((placement) => placement.lane)).size, members.length);
  assert.ok(
    plan.placements.every((placement) => placement.position === plan.placements[0]?.position),
  );
});

test("oversized explicit expansion retains a reachable cluster rather than overlapping cards", () => {
  const members = Array.from({ length: 40 }, (_, index) => ({
    id: `dense-${index}`,
    start: 100 + index,
    group: "group",
  }));
  const plan = planCommittedTemporalLayout({
    ...authoredBase,
    occurrences: members,
    maxLanes: 2,
    unclusteredIds: new Set(members.map((member) => member.id)),
  });
  assert.equal(plan.clusters.length, 1);
  assert.equal(plan.clusters[0].itemIds.length, members.length);
});
