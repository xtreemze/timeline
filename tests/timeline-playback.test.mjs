import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  previewPlaybackStops,
  storyPlaybackMap,
  storyPlaybackPosition,
  storyPlaybackTrail,
} from "../src/projection/story-playback-map.ts";
import { storyRoutes } from "../src/projection/story-routes.ts";
import {
  guidedTimelinePlayback,
  playbackGap,
  playbackIntervals,
  timelinePlayback,
} from "../src/projection/timeline-playback.ts";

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

test("playback has one reference clock across midnight and preserves original local clocks", async () => {
  const projection = await import("../src/projection/timeline-playback.ts");
  const steps = timelinePlayback([
    event("scheduled", "2026-03-05T23:47-05:00"),
    event("missed", "2026-03-05T23:34-06:00"),
  ]);
  assert.equal(
    typeof projection.playbackReferenceClock,
    "function",
    "playback exposes a UTC clock",
  );
  assert.deepEqual(
    steps.map(({ point, instant }) => projection.playbackReferenceClock(point, instant)),
    ["2026-03-06T04:47", "2026-03-06T05:34"],
  );
  assert.equal(steps[1].point.value, "2026-03-05T23:34-06:00");
  assert.equal(
    projection.playbackReferenceClock(point("2026-03-05T23:34"), steps[1].instant),
    null,
  );
  assert.equal(
    projection.playbackReferenceClock(point("2026-03-05", "day"), steps[1].instant),
    null,
  );
  assert.equal(
    projection.playbackReferenceClock(
      point("2026-03-05T23:34:12.123-06:00", "millisecond"),
      Date.parse("2026-03-06T05:34:12.123Z"),
    ),
    "2026-03-06T05:34:12.123",
  );
});

test("one authored wait brackets intervening playback steps without replacing them", async () => {
  const projection = await import("../src/projection/timeline-playback.ts");
  const steps = timelinePlayback([
    {
      ...event("outbound", "2026-03-05T22:19-05:00"),
      moments: [moment("scheduled", "2026-03-05T22:19-05:00")],
    },
    event("toward-morning", "2026-03-06T01:40-05:00"),
    event("onward", "2026-03-06T12:00-05:00"),
  ]);
  const start = { occurrenceId: "outbound", momentId: "scheduled" };
  const end = { occurrenceId: "onward" };
  assert.equal(
    typeof projection.playbackIntervals,
    "function",
    "playback can retain an authored waiting interval",
  );
  const [wait] = projection.playbackIntervals(steps, [
    { label: "Overnight wait at the airport", start, end },
    { label: "Unresolved", start, end: { occurrenceId: "other" } },
    { label: "Backwards", start: end, end: start },
  ]);
  assert.deepEqual(
    projection.playbackIntervals(steps.slice(1), [{ label: "Filtered", start, end }]),
    [],
  );
  assert.equal(wait.label, "Overnight wait at the airport");
  assert.equal(wait.firstStep, 0);
  assert.equal(wait.lastStep, 2);
  assert.equal(wait.duration, "13h 41m");
  assert.deepEqual(
    steps.slice(wait.firstStep, wait.lastStep + 1).map((step) => step.occurrenceId),
    ["outbound", "toward-morning", "onward"],
  );
});

test("playback holds the opening timestamp, then eases to the next recorded time", async () => {
  const projection = await import("../src/projection/timeline-playback.ts");
  const [from, to] = timelinePlayback([
    event("outbound", "2026-03-05T23:19-05:00"),
    event("onward", "2026-03-06T12:19-05:00"),
  ]);
  assert.equal(
    typeof projection.playbackTransition,
    "function",
    "playback interpolates between steps",
  );
  const sample = (progress) => projection.playbackTransition(from, to, progress);
  assert.deepEqual(sample(0.25), { ratio: 0, instant: from.instant });
  assert.ok(sample(0.4).ratio < 0.18);
  assert.equal(sample(0.625).ratio, 0.5);
  assert.equal(sample(0.625).instant, from.instant + (to.instant - from.instant) / 2);
  assert.ok(sample(0.85).ratio > 0.82);
  assert.deepEqual(sample(1.05), { ratio: 1, instant: to.instant });
  const [coarse] = timelinePlayback([event("day", "2026-03-05", "day")]);
  assert.equal(projection.playbackTransition(coarse, to, 0.625).instant, null);
});
test("story map follows authored bends, holds at the airport across unrelated events, and skips missed routes", () => {
  const steps = timelinePlayback(
    ["leave", "land", "report", "depart", "arrive"].map((id, hour) => ({
      id,
      title: id,
      point: { value: `2026-01-01T0${hour}:00Z`, precision: "minute" },
    })),
  );
  const place = (id, coordinates) => ({ id, name: id, geometry: { type: "Point", coordinates } });
  const places = [place("Start", [0, 0]), place("Tocumen", [2, 0]), place("Finish", [6, 0])];
  const leg = (routeId, fromPlaceId, toPlaceId, start, end, travelMode = "flight") => ({
    routeId,
    fromPlaceId,
    toPlaceId,
    travelMode,
    start: { occurrenceId: start },
    end: { occurrenceId: end },
  });
  const routes = [
    {
      id: "route",
      name: "Inbound",
      status: "observed",
      paths: [
        [
          [0, 0],
          [1, 1],
          [2, 0],
        ],
      ],
    },
    {
      id: "missed",
      name: "Missed",
      status: "missed",
      paths: [
        [
          [2, 0],
          [4, 3],
          [6, 0],
        ],
      ],
    },
    {
      id: "outbound",
      name: "Replacement",
      status: "schematic",
      paths: [
        [
          [2, 0],
          [6, 0],
        ],
      ],
    },
  ];
  const waits = playbackIntervals(steps, [
    {
      label: "Overnight",
      placeId: "Tocumen",
      start: { occurrenceId: "land" },
      end: { occurrenceId: "depart" },
    },
  ]);
  const map = storyPlaybackMap(
    steps,
    routes,
    places,
    [
      leg("route", "Start", "Tocumen", "leave", "land", "road"),
      leg("missed", "Tocumen", "Finish", "land", "depart"),
      leg("outbound", "Tocumen", "Finish", "depart", "arrive"),
    ],
    waits,
  );
  const position = (hours) => storyPlaybackPosition(map, steps[0].instant + hours * 3_600_000);
  assert.deepEqual(position(0.5).coordinate, [1, 1]);
  assert.deepEqual(position(0.5).travel, {
    from: [0, 0],
    to: [2, 0],
    flight: false,
    progress: 0.5,
    cruise: 1,
  });
  assert.equal(position(3.5).travel.flight, true);
  assert.equal(position(3.5).travel.cruise, 1);
  assert.ok(position(3.1).travel.cruise > 0 && position(3.1).travel.cruise < 1);
  assert.ok(position(3.9).travel.cruise > 0 && position(3.9).travel.cruise < 1);
  assert.equal(position(4).travel, undefined);
  for (const hours of [1, 1.5, 2, 2.5, 3]) {
    assert.deepEqual(position(hours), { coordinate: [2, 0], label: "Tocumen", mode: "stop" });
  }
  assert.deepEqual(position(3.5).coordinate, [4, 0]);
  assert.deepEqual(position(4).coordinate, [6, 0]);
  const missedOnly = storyPlaybackMap(
    steps,
    routes,
    places,
    [leg("missed", "Tocumen", "Finish", "land", "depart")],
    [],
  );
  assert.equal(storyPlaybackPosition(missedOnly, steps[2].instant), null);
});

test("story map flags observation gaps and takes the short way across the antimeridian", () => {
  const steps = timelinePlayback(
    ["leave", "land"].map((id, hour) => ({
      id,
      title: id,
      point: { value: `2026-01-01T0${hour}:00Z`, precision: "minute" },
    })),
  );
  const places = [
    { id: "west", name: "West", geometry: { type: "Point", coordinates: [170, 0] } },
    { id: "east", name: "East", geometry: { type: "Point", coordinates: [-170, 0] } },
  ];
  const routes = [
    {
      id: "track",
      name: "Track",
      status: "observed",
      paths: [
        [
          [170, 0],
          [175, 0],
        ],
        [
          [-175, 0],
          [-170, 0],
        ],
      ],
    },
  ];
  const map = storyPlaybackMap(
    steps,
    routes,
    places,
    [
      {
        routeId: "track",
        fromPlaceId: "west",
        toPlaceId: "east",
        start: { occurrenceId: "leave" },
        end: { occurrenceId: "land" },
      },
    ],
    [],
  );
  const midpoint = storyPlaybackPosition(map, steps[0].instant + 1_800_000);
  assert.equal(midpoint.mode, "gap");
  assert.equal(Math.abs(midpoint.coordinate[0]), 180);
  assert.equal(midpoint.coordinate[1], 0);
});

test("guided playback preserves waypoint order and plays each lead's moments together", () => {
  const opening = {
    ...event("opening", "2025-06-30T12:00Z"),
    moments: [moment("follow-up", "2025-06-30T12:30Z"), moment("start", "2025-06-30T12:00Z")],
  };
  const earlier = event("earlier", "2025-06-30T11:00Z");
  const steps = guidedTimelinePlayback(
    [earlier, opening],
    [
      { eventId: "opening", index: 0 },
      { eventId: "filtered", index: 1 },
      { eventId: "earlier", index: 2 },
      { eventId: "opening", index: 3 },
    ],
  );
  assert.deepEqual(
    steps.map((step) => [step.waypointIndex, step.momentId ?? step.occurrenceId]),
    [
      [0, "start"],
      [0, "follow-up"],
      [2, "earlier"],
      [3, "start"],
      [3, "follow-up"],
    ],
  );
});

test("map preview crosses the antimeridian between known stops without drawing a route", () => {
  assert.deepEqual(previewPlaybackStops([179, 20], [-179, 30], 0), {
    coordinate: [179, 20],
    regional: true,
  });
  const preview = previewPlaybackStops([179, 20], [-179, 30], 0.5);
  assert.equal(Math.abs(preview.coordinate[0]), 180);
  assert.equal(preview.coordinate[1], 25);
  assert.equal(preview.travel.progress, 0.5);
  assert.equal(preview.travel.cruise, 0);
  assert.equal(previewPlaybackStops(undefined, [-179, 30], 0.5), null);
  assert.deepEqual(previewPlaybackStops([179, 20], undefined, 0.5)?.coordinate, [179, 20]);
});

test("recorded journey progress follows explicit sample times without bridging coverage gaps", () => {
  const utc = (minutes) => `2026-01-01T00:${String(minutes).padStart(2, "0")}Z`;
  const steps = timelinePlayback([event("leave", utc(0)), event("arrive", utc(50))]);
  const pointPlace = (id, coordinates) => ({
    id,
    name: id,
    geometry: { type: "Point", coordinates },
  });
  const paths = [
    [
      [170, 0],
      [175, 0],
      [179, 0],
    ],
    [
      [-178, 0],
      [-170, 0],
    ],
  ];
  const times = [
    [utc(2), utc(4), utc(20)],
    [utc(40), utc(45)],
  ];
  const places = [pointPlace("west", [170, 0]), pointPlace("east", [-170, 0])];
  const leg = {
    routeId: "track",
    fromPlaceId: "west",
    toPlaceId: "east",
    start: { occurrenceId: "leave" },
    end: { occurrenceId: "arrive" },
  };
  const makeMap = (waypointTimes, status = "observed") => {
    const routes = storyRoutes(
      [
        {
          id: "track",
          name: "Track",
          attributes: {
            route: { status, waypointTimes },
          },
          geometry: { type: "MultiLineString", coordinates: paths },
        },
      ],
      ["track"],
    );
    assert.deepEqual(routes[0].paths, paths, "untimed reference geometry is untouched");
    return storyPlaybackMap(steps, routes, places, [leg], []);
  };
  const map = makeMap(times);
  assert.deepEqual(storyPlaybackPosition(map, Date.parse(utc(10))).coordinate, [175, 0]);
  const trail = (minutes, previous = null) =>
    storyPlaybackTrail(map, Date.parse(utc(minutes)), previous);
  assert.equal(trail(1), null);
  const earliest = trail(4);
  assert.deepEqual(earliest.paths, [paths[0].slice(0, 2)]);
  assert.equal(trail(10, earliest), earliest, "idle frames reuse the same trail object");
  assert.deepEqual(trail(32).paths, [paths[0]]);
  assert.equal(trail(32).coverageGap, true);
  assert.deepEqual(trail(42).paths, [paths[0]]);
  assert.deepEqual(trail(45).paths, paths);
  assert.deepEqual(trail(50).paths, paths);
  for (const candidate of [
    makeMap(undefined),
    makeMap(times, "estimated"),
    makeMap([[utc(2)], times[1]]),
    makeMap([[utc(2), utc(20), utc(4)], times[1]]),
    makeMap([[utc(2), "2026-01-01T00:04", utc(20)], times[1]]),
    makeMap([[utc(2), "2026-02-31T00:04Z", utc(20)], times[1]]),
    makeMap([times[0], [utc(19), utc(45)]]),
  ])
    assert.equal(storyPlaybackTrail(candidate, Date.parse(utc(45)), null), null);
});
