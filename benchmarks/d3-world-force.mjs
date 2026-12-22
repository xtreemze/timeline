import { performance } from "node:perf_hooks";

import { D3WorldForceSimulation } from "../src/layout/d3-world-force-simulation.ts";

function positiveInteger(value) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

const checkMode = process.argv.includes("--check");
const requestedSizes = process.argv.slice(2).map(positiveInteger).filter(Boolean);
const sizes = requestedSizes.length ? requestedSizes : [1_000, 10_000, 50_000];

// A p95 needs enough samples to be a percentile and not just the slowest single step: with 8
// samples (or 2, or 1) it is the maximum, so one scheduler or GC pause fails the check. Each
// series also runs a few untimed warm-up calls first; the first call of a fresh simulation pays
// for lazy initialisation and JIT compilation, which no interactive frame pays again.
const SAMPLING = Object.freeze({
  1_000: Object.freeze({ setup: 20, drag: 60 }),
  10_000: Object.freeze({ setup: 8, drag: 60 }),
  50_000: Object.freeze({ setup: 3, drag: 60 }),
});
const SETUP_WARMUP = 1;
const TOPOLOGY_WARMUP_TICKS = 3;
const TOPOLOGY_TICKS = 60;
const DRAG_WARMUP_STEPS = 5;

const CI_CEILINGS = Object.freeze({
  1_000: Object.freeze({
    setupP95Ms: 50,
    topologyP95Ms: 100,
    sustainedSixtyHzMs: 1_500,
    changedSnapshotMs: 10,
    dragAcquireMs: 20,
    dragP95Ms: 5,
    dragSnapshotMs: 5,
  }),
  10_000: Object.freeze({
    setupP95Ms: 150,
    topologyP95Ms: 150,
    sustainedSixtyHzMs: 7_500,
    changedSnapshotMs: 15,
    dragAcquireMs: 25,
    dragP95Ms: 5,
    dragSnapshotMs: 5,
  }),
  50_000: Object.freeze({
    setupP95Ms: 500,
    topologyP95Ms: 500,
    sustainedSixtyHzMs: 30_000,
    changedSnapshotMs: 60,
    dragAcquireMs: 30,
    dragP95Ms: 8,
    dragSnapshotMs: 10,
  }),
});

function percentile(sorted, fraction) {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
  return sorted[index] ?? 0;
}

function summarize(samples) {
  const sorted = [...samples].sort((left, right) => left - right);
  const median =
    sorted.length % 2
      ? sorted[Math.floor(sorted.length / 2)]
      : ((sorted[sorted.length / 2 - 1] ?? 0) + (sorted[sorted.length / 2] ?? 0)) / 2;
  return {
    iterations: samples.length,
    medianMs: Number(median.toFixed(3)),
    p95Ms: Number(percentile(sorted, 0.95).toFixed(3)),
    minMs: Number((sorted[0] ?? 0).toFixed(3)),
    maxMs: Number((sorted.at(-1) ?? 0).toFixed(3)),
  };
}

function measure(fn, iterations) {
  const samples = [];
  for (let index = 0; index < iterations; index += 1) {
    const start = performance.now();
    fn();
    samples.push(performance.now() - start);
  }
  return summarize(samples);
}

function measureSetup(scene, nodeCount, iterations) {
  const samples = [];
  for (let index = 0; index < SETUP_WARMUP + iterations; index += 1) {
    const simulation = new D3WorldForceSimulation();
    const start = performance.now();
    simulation.setScene(scene);
    const elapsed = performance.now() - start;
    if (index >= SETUP_WARMUP) samples.push(elapsed);
    if (simulation.getSnapshot().length !== nodeCount) {
      throw new Error(`Unexpected production D3 snapshot size for ${nodeCount} nodes.`);
    }
    simulation.destroy();
  }
  return summarize(samples);
}

function sceneFixture(nodeCount, groupSize = 32) {
  const nodes = [];
  const edges = [];
  const anchors = [];
  const groupCount = Math.ceil(nodeCount / groupSize);

  for (let index = 0; index < nodeCount; index += 1) {
    const groupIndex = Math.floor(index / groupSize);
    const localIndex = index % groupSize;
    const id = `["entity-${index}",null]`;
    const placeId = `place-${groupIndex}`;
    const longitude = -170 + ((groupIndex * 47) % 340);
    const latitude = -70 + ((groupIndex * 17) % 140);
    const eastMeters = (localIndex % 8) * 900 - 3_150;
    const northMeters = Math.floor(localIndex / 8) * 900 - 1_350;

    nodes.push({
      id,
      canonicalId: `entity-${index}`,
      mass: 1,
      collisionRadiusPx: 22,
      collisionRadiusMeters: 360,
      connectivityDegree: localIndex > 0 && localIndex < groupSize - 1 ? 2 : 1,
      connectivityClearanceMeters: localIndex % 8 === 0 ? 180 : 0,
      initialEastMeters: eastMeters,
      initialNorthMeters: northMeters,
      targetVisualAltitudeMeters: 900,
    });

    anchors.push({
      instanceId: id,
      placeId,
      longitude,
      latitude,
      sourceAltitudeMeters: 0,
      influence: 1,
      precisionRadiusMeters: 120,
    });

    if (localIndex > 0) {
      edges.push({
        id: `relationship-${index}`,
        sourceId: `["entity-${index - 1}",null]`,
        targetId: id,
        strength: 0.6,
        restLengthMeters: 1_100,
      });
    }
  }

  return Object.freeze({
    nodes: Object.freeze(nodes),
    edges: Object.freeze(edges),
    anchors: Object.freeze(anchors),
    groupCount,
  });
}

function createSimulation(scene) {
  const simulation = new D3WorldForceSimulation();
  simulation.setScene(scene);
  return simulation;
}

const results = [];

for (const nodeCount of sizes) {
  const scene = sceneFixture(nodeCount);
  const sampling = SAMPLING[nodeCount] ?? SAMPLING[1_000];

  const setup = measureSetup(scene, nodeCount, sampling.setup);

  const topology = createSimulation(scene);
  topology.getChangedSnapshot();
  topology.apply({ reason: "topology", excitation: 0.14, reheat: true });
  for (let index = 0; index < TOPOLOGY_WARMUP_TICKS; index += 1) topology.step(1000 / 60);
  topology.step(1000 / 60);
  const changedSnapshot = measure(() => topology.getChangedSnapshot(), 1);

  // One second of ticks at 60 Hz. Every tick is timed, so the same run gives the sustained total
  // and a real distribution for the per-step p95.
  const topologyTicks = [];
  for (let index = 0; index < TOPOLOGY_TICKS; index += 1) {
    const tickStart = performance.now();
    topology.step(1000 / 60);
    topologyTicks.push(performance.now() - tickStart);
  }
  const topologyStep = summarize(topologyTicks);
  const sustainedSixtyHzMs = topologyTicks.reduce((sum, value) => sum + value, 0);
  const topologyDiagnostics = topology.getDiagnostics();
  topology.destroy();

  const drag = createSimulation(scene);
  drag.getChangedSnapshot();
  const dragged = scene.nodes[0];
  if (!dragged) throw new Error("Production D3 benchmark requires at least one node.");
  const dragAcquireStart = performance.now();
  drag.setPin({
    instanceId: dragged.id,
    eastMeters: dragged.initialEastMeters + 20_000,
    northMeters: dragged.initialNorthMeters,
    visualAltitudeMeters: dragged.targetVisualAltitudeMeters,
  });
  drag.apply({ reason: "drag", excitation: 0.2, reheat: true });
  const dragAcquireMs = performance.now() - dragAcquireStart;
  // A real drag moves the pin every frame. Moving it here (untimed) keeps each timed step doing
  // drag work instead of timing a simulation that has already settled.
  const dragSamples = [];
  for (let index = 0; index < DRAG_WARMUP_STEPS + sampling.drag; index += 1) {
    drag.setPin({
      instanceId: dragged.id,
      eastMeters: dragged.initialEastMeters + 20_000 + index * 40,
      northMeters: dragged.initialNorthMeters + index * 15,
      visualAltitudeMeters: dragged.targetVisualAltitudeMeters,
    });
    drag.apply({ reason: "drag", excitation: 0.2, reheat: true });
    const stepStart = performance.now();
    drag.step(1000 / 60);
    const elapsed = performance.now() - stepStart;
    if (index >= DRAG_WARMUP_STEPS) dragSamples.push(elapsed);
  }
  const dragStep = summarize(dragSamples);
  let dragChangedNodes = 0;
  const dragChangedSnapshot = measure(() => {
    dragChangedNodes = drag.getChangedSnapshot().length;
  }, 1);
  drag.destroy();

  results.push({
    worldInstances: nodeCount,
    groups: scene.groupCount,
    relationships: scene.edges.length,
    setup,
    topologyStep,
    sustainedSixtyHzMs: Number(sustainedSixtyHzMs.toFixed(3)),
    changedSnapshot,
    topologyDiagnostics,
    dragAcquireMs: Number(dragAcquireMs.toFixed(3)),
    dragStep,
    dragChangedSnapshot,
    dragChangedNodes,
  });
}

if (checkMode) {
  for (const result of results) {
    const ceiling = CI_CEILINGS[result.worldInstances];
    if (!ceiling) continue;
    const checks = [
      ["setup p95", result.setup.p95Ms, ceiling.setupP95Ms],
      ["topology p95", result.topologyStep.p95Ms, ceiling.topologyP95Ms],
      ["60-tick topology", result.sustainedSixtyHzMs, ceiling.sustainedSixtyHzMs],
      ["changed snapshot", result.changedSnapshot.p95Ms, ceiling.changedSnapshotMs],
      ["drag acquisition", result.dragAcquireMs, ceiling.dragAcquireMs],
      ["drag p95", result.dragStep.p95Ms, ceiling.dragP95Ms],
      ["drag snapshot", result.dragChangedSnapshot.p95Ms, ceiling.dragSnapshotMs],
    ];
    for (const [label, actual, maximum] of checks) {
      if (actual > maximum) {
        throw new Error(
          `Production D3 ${result.worldInstances} ${label} exceeded CI ceiling: ${actual} ms > ${maximum} ms`,
        );
      }
    }
  }
}

// biome-ignore lint/suspicious/noConsole: benchmark emits machine-readable performance evidence.
console.log(
  JSON.stringify(
    {
      benchmark: "lum-world-force-d3-production",
      runtime: process.version,
      platform: process.platform,
      architecture: process.arch,
      fixture:
        "deterministic production D3 groups of <=32 nodes with local links and geographically separated anchors",
      results,
    },
    null,
    2,
  ),
);
