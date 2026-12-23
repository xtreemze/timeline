import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { storyPlaybackMap, storyPlaybackPosition } from "../src/projection/story-playback-map.ts";
import { storyRoutes } from "../src/projection/story-routes.ts";
import { timelinePlayback } from "../src/projection/timeline-playback.ts";

const point = (value, precision = "minute") => ({ value, precision });
const event = (id, value, precision) => ({ id, title: id, point: point(value, precision) });

test("playback follows only a unique estimated connector and keeps every interpolated step flagged", () => {
  const steps = timelinePlayback([
    event("leave", "2026-01-01T10:00Z"),
    event("land", "2026-01-01T11:00Z"),
  ]);
  const places = [
    { id: "a", name: "A", geometry: { type: "Point", coordinates: [0, 0] } },
    { id: "b", name: "B", geometry: { type: "Point", coordinates: [8, 0] } },
    {
      id: "track",
      name: "Track",
      attributes: { route: { status: "observed" } },
      geometry: {
        type: "MultiLineString",
        coordinates: [
          [
            [1, 0],
            [2, 0],
          ],
          [
            [6, 0],
            [7, 0],
          ],
        ],
      },
    },
  ];
  const connector = (id, status, coverage, coordinates) => ({
    id,
    name: id,
    attributes: { route: { status, coverage } },
    geometry: { type: "MultiLineString", coordinates },
  });
  const links = [
    [
      [0, 0],
      [0.5, 1],
      [1, 0],
    ],
    [
      [6, 0],
      [4, 2],
      [2, 0],
    ],
    [
      [7, 0],
      [7.5, 1],
      [8, 0],
    ],
  ];
  const bridge = connector("bridge", "estimated", "untracked-connector", links);
  const project = (fromPlaceId, toPlaceId, extras) => {
    const all = [...places, ...extras];
    const routes = storyRoutes(
      all,
      all.map(({ id }) => id),
    );
    return storyPlaybackMap(
      steps,
      routes,
      all,
      [
        {
          routeId: "track",
          fromPlaceId,
          toPlaceId,
          start: { occurrenceId: "leave" },
          end: { occurrenceId: "land" },
        },
      ],
      [],
    );
  };
  const middle = (map) => storyPlaybackPosition(map, steps[0].instant + 1_800_000);
  for (const [from, to] of [
    ["a", "b"],
    ["b", "a"],
  ]) {
    const map = project(from, to, [bridge]);
    assert.ok(Math.abs(middle(map).coordinate[1] - 2) < 1e-10);
    assert.equal(middle(map).mode, "gap");
    assert.deepEqual(
      map.legs[0].segments.map(({ gap }) => gap),
      [true, true, false, true, true, false, true, true],
    );
  }
  for (const extras of [
    [connector("unused", "missed", "untracked-connector", links)],
    [connector("other", "estimated", "other", links)],
    [
      connector("near", "estimated", "untracked-connector", [
        [
          [2.01, 0],
          [4, 2],
          [6, 0],
        ],
      ]),
    ],
    [
      bridge,
      connector("alternative", "estimated", "untracked-connector", [
        [
          [2, 0],
          [4, -2],
          [6, 0],
        ],
      ]),
    ],
  ]) {
    assert.equal(middle(project("a", "b", extras)).coordinate[1], 0);
  }
});
