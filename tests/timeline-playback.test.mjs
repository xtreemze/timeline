import { storyRoutes } from "../src/projection/story-routes.ts";
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { playbackGap, timelinePlayback } from "../src/projection/timeline-playback.ts";

const point = (value, precision = "minute") => ({ value, precision });
const event = (id, value, precision) => ({ id, title: id, point: point(value, precision) });
const moment = (id, value) => ({ id, name: id, point: point(value) });

test("playback interleaves selected occurrences and moments by absolute time, preserving source clocks", () => {
  const steps = timelinePlayback([
    event("second", "2025-06-30T12:05-05:00"),
    {
      ...event("first", "2025-06-30T18:00+02:00"),
      moments: [
        moment("depart", "2025-06-30T18:00+02:00"),
        moment("arrive", "2025-06-30T11:10-06:00"),
      ],
    },
    { ...event("unknown-date"), point: point("invalid") },
  ]);
  assert.deepEqual(
    steps.map((step) => step.momentId ?? step.occurrenceId),
    ["depart", "second", "arrive"],
  );
  assert.equal(steps[2].point.value, "2025-06-30T11:10-06:00");
});

test("date-only episode headers never introduce an apparent midnight before timed moments", () => {
  const [step, next] = timelinePlayback([
    {
      ...event("episode", "2025-06-29", "day"),
      moments: [moment("tracked", "2025-06-29T23:00-05:00")],
    },
    event("next", "2025-06-30T10:00-05:00"),
  ]);
  assert.equal(step.momentId, "tracked");
  assert.equal(playbackGap(step, next), "11h between timestamps");
  const [coarse, fine] = timelinePlayback([
    event("day", "2025-06-29", "day"),
    event("clock", "2025-06-30T10:00-05:00"),
  ]);
  assert.equal(playbackGap(coarse, fine), "");
});

test("only line geometry explicitly included in the selected story appears as a route", () => {
  const places = [
    { id: "stop", geometry: { type: "Point", coordinates: [0, 0] } },
    {
      id: "a",
      name: "Missed",
      geometry: {
        type: "LineString",
        coordinates: [
          [3, 5],
          [6, 8],
        ],
      },
      attributes: { route: { status: "missed" } },
    },
    {
      id: "b",
      name: "Other story",
      geometry: {
        type: "LineString",
        coordinates: [
          [0, 1],
          [1, 2],
        ],
      },
    },
  ];
  assert.deepEqual(storyRoutes(places, ["stop", "a", "missing"]), [
    {
      id: "a",
      name: "Missed",
      status: "missed",
      paths: [
        [
          [3, 5],
          [6, 8],
        ],
      ],
    },
  ]);
  assert.deepEqual(storyRoutes(places, []), []);
});

test("observed journey tracks retain gaps between recorded line segments", () => {
  const segments = [
    [
      [1, 2],
      [3, 4],
    ],
    [
      [5, 6],
      [7, 8],
    ],
  ];
  const [route] = storyRoutes(
    [
      {
        id: "observations",
        name: "Aircraft observations",
        geometry: { type: "MultiLineString", coordinates: segments },
        attributes: { route: { status: "observed" } },
      },
    ],
    ["observations"],
  );
  assert.equal(route?.status, "observed");
  assert.deepEqual(route.paths, segments);
});
