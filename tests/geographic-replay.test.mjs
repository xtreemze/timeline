import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  geographicReplayTimeline,
  projectGeographicBasemap,
  projectGeographicReplay,
} from "../src/projection/geographic-replay.ts";

const layers = [
  { id: "route", label: "Route" },
  { id: "moving", label: "Moving" },
  { id: "counts", label: "Counts" },
];
const point = (coordinates) => ({ type: "Point", coordinates });
const fixture = Object.freeze({
  layers,
  features: [
    {
      id: "route-1",
      layerId: "route",
      label: "Synthetic route",
      geometry: {
        type: "LineString",
        coordinates: [
          [0, 0],
          [1, 1],
        ],
      },
    },
    {
      id: "vehicle-1",
      layerId: "moving",
      label: "Moving subject",
      geometry: null,
      observationKind: "position",
      maxAgeMs: 300,
    },
    {
      id: "station-1",
      layerId: "counts",
      label: "Station",
      geometry: point([2, 2]),
      observationKind: "count",
      maxAgeMs: 500,
    },
  ],
  observations: [
    {
      id: "p1",
      featureId: "vehicle-1",
      kind: "position",
      observedAt: 1000,
      receivedAt: 1100,
      position: [0, 0],
    },
    {
      id: "p3",
      featureId: "vehicle-1",
      kind: "position",
      observedAt: 1200,
      receivedAt: 1250,
      position: [1, 1],
    },
    {
      id: "p2-late",
      featureId: "vehicle-1",
      kind: "position",
      observedAt: 1100,
      receivedAt: 1300,
      position: [0.5, 0.5],
    },
    {
      id: "c1",
      featureId: "station-1",
      kind: "count",
      observedAt: 1000,
      receivedAt: 1000,
      count: 0,
    },
    {
      id: "c2",
      featureId: "station-1",
      kind: "count",
      observedAt: 1250,
      receivedAt: 1260,
      count: null,
    },
  ],
  events: [
    { id: "schedule", featureId: "vehicle-1", kind: "scheduled", at: 1150, label: "Planned stop" },
    {
      id: "prediction",
      featureId: "vehicle-1",
      kind: "predicted",
      at: 1350,
      label: "Predicted stop",
      receivedAt: 1250,
    },
  ],
});
const at = (cursor, visibleLayerIds = layers.map((l) => l.id)) =>
  projectGeographicReplay(fixture, {
    mode: "history",
    at: cursor,
    range: { start: 900, end: 2000 },
    visibleLayerIds,
  });
const row = (cursor, id) => at(cursor).find((x) => x.id === id);

test("only exact known observations display; late arrivals do not rewrite newer GPS", () => {
  assert.equal(row(1090, "vehicle-1").geometry, null);
  assert.deepEqual(row(1150, "vehicle-1").geometry, point([0, 0]));
  assert.equal(row(1150, "vehicle-1").observationId, "p1");
  assert.deepEqual(row(1290, "vehicle-1").geometry, point([1, 1]));
  assert.deepEqual(row(1300, "vehicle-1").geometry, point([1, 1]));
  assert.equal(row(1300, "vehicle-1").ageMs, 100);
  assert.equal(row(1501, "vehicle-1").state, "stale");
  assert.equal(row(1501, "vehicle-1").geometry, null);
});
test("missing is not zero, stale never promoted, fixed geometry not rewritten", () => {
  assert.equal(row(999, "station-1").state, "unknown");
  assert.equal(row(1000, "station-1").count, 0);
  assert.equal(row(1260, "station-1").count, null);
  assert.equal(row(1260, "station-1").state, "unknown");
  assert.deepEqual(row(2000, "station-1").geometry, point([2, 2]));
  const before = JSON.stringify(fixture);
  assert.deepEqual(
    at(1300, ["route"]).map((x) => x.id),
    ["route-1"],
  );
  assert.equal(JSON.stringify(fixture), before);
});
test("timeline receipt moments and scheduled or predicted events remain distinct", () => {
  const timeline = geographicReplayTimeline(fixture, { start: 900, end: 1400 });
  assert.equal(timeline.find((x) => x.id === "p2-late").at, 1300);
  assert.equal(timeline.find((x) => x.id === "p2-late").observedAt, 1100);
  assert.equal(timeline.find((x) => x.id === "prediction").kind, "predicted");
  assert.equal(timeline.find((x) => x.id === "schedule").kind, "scheduled");
  assert.equal(timeline.find((x) => x.id === "prediction").at, 1350);
  assert.ok(timeline.every((x, i) => i === 0 || timeline[i - 1].at <= x.at));
});
test("invalid points and duplicate ambiguous identities never masquerade as observations", () => {
  const broken = {
    ...fixture,
    observations: [
      ...fixture.observations,
      {
        id: "bad",
        featureId: "vehicle-1",
        kind: "position",
        observedAt: 1300,
        receivedAt: 1300,
        position: [500, 0],
      },
      {
        id: "duplicate",
        featureId: "vehicle-1",
        kind: "position",
        observedAt: 1300,
        receivedAt: 1300,
        position: [4, 0],
      },
      {
        id: "duplicate",
        featureId: "vehicle-1",
        kind: "position",
        observedAt: 1300,
        receivedAt: 1300,
        position: [5, 0],
      },
    ],
  };
  const rows = projectGeographicReplay(broken, {
    mode: "live",
    at: 1300,
    range: { start: 900, end: 2000 },
    visibleLayerIds: ["moving"],
  });
  assert.equal(rows[0].observationId, "p3");
});

test("nearby default preserves local detail; regional intent adds fixed rail and airport markers", () => {
  const regional = {
    ...fixture,
    features: [
      ...fixture.features,
      {
        id: "rail",
        layerId: "route",
        label: "Regional rail",
        kind: "rail-station",
        extent: "regional",
        geometry: point([3, 3]),
      },
      {
        id: "airport",
        layerId: "route",
        label: "Regional airport",
        kind: "airport",
        extent: "regional",
        geometry: point([4, 4]),
      },
    ],
  };
  const view = {
    mode: "history",
    at: 1300,
    range: { start: 900, end: 1600 },
    visibleLayerIds: ["route"],
  };
  assert.deepEqual(
    projectGeographicReplay(regional, view).map((r) => r.id),
    ["route-1"],
  );
  assert.deepEqual(
    projectGeographicReplay(regional, { ...view, extent: "regional" }).map((r) => [r.id, r.kind]),
    [
      ["route-1", undefined],
      ["rail", "rail-station"],
      ["airport", "airport"],
    ],
  );
});

test("decorative basemap is bounded, extent-specific and never canonical", () => {
  const line = {
    type: "LineString",
    coordinates: [
      [0, 0],
      [1, 1],
    ],
  };
  const area = {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    ],
  };
  const nearby = { extents: ["nearby"], geometry: line, kind: "road" };
  const regional = { extents: ["regional"], geometry: area, kind: "land" };
  const both = { extents: ["nearby", "regional"], geometry: line };
  const invalid = [
    null,
    { extents: [], geometry: line },
    { extents: ["other"], geometry: line },
    { extents: ["nearby", "nearby"], geometry: line },
    { extents: ["nearby"], geometry: { ...line, coordinates: Array(2) } },
    { extents: ["nearby"], geometry: { ...line, coordinates: [[0, 0], Array(2)] } },
    { extents: ["nearby"], geometry: point([0, 0]) },
    {
      extents: ["nearby"],
      geometry: {
        ...line,
        coordinates: [
          [0, 0],
          [181, 0],
        ],
      },
    },
    {
      extents: ["nearby"],
      geometry: {
        ...area,
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
        ],
      },
    },
    { extents: ["nearby"], geometry: { ...line, coordinates: Array(10001).fill([0, 0]) } },
    { extents: ["nearby"], geometry: line, kind: "<script>" },
  ];
  const shapes = [nearby, regional, both, ...invalid];
  assert.deepEqual(projectGeographicBasemap(shapes, "nearby"), [nearby, both]);
  assert.deepEqual(projectGeographicBasemap(shapes, "regional"), [regional, both]);
  assert.deepEqual(projectGeographicBasemap(Array(4097).fill(nearby), "nearby"), []);
  const large = {
    extents: ["nearby"],
    geometry: { ...line, coordinates: Array(10000).fill([0, 0]) },
  };
  assert.deepEqual(projectGeographicBasemap(Array(11).fill(large), "nearby"), []);
});
