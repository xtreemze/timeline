import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { authoredPlaybackMoments, playbackOccurrences } from "../site/timeline-playback-data.ts";

const start = (value) => ({ start: { value } });

test("playback occurrences keep timed items and only moments that carry their own start", () => {
  const items = [
    {
      id: "a",
      title: "Arrival",
      time: start("2025-06-30T10:00:00Z"),
      extensions: {
        eventComposition: {
          moments: [
            { id: "m1", name: "Landing", time: start("2025-06-30T10:05:00Z") },
            { id: "m2", name: "No time" },
            { id: "m3", time: start("2025-06-30T10:10:00Z") },
          ],
        },
      },
    },
    { id: "b", title: "Undated" },
  ];
  const occurrences = playbackOccurrences(items);
  assert.equal(occurrences.length, 1);
  assert.equal(occurrences[0].id, "a");
  assert.deepEqual(
    occurrences[0].moments.map((moment) => [moment.id, moment.name]),
    [["m1", "Landing"]],
  );
  assert.equal(typeof occurrences[0].point.sortKey, "number");
});

test("authored moments are empty unless the event composition lists an array", () => {
  assert.deepEqual(authoredPlaybackMoments({ id: "x" }), []);
  assert.deepEqual(
    authoredPlaybackMoments({ extensions: { eventComposition: { moments: "no" } } }),
    [],
  );
  assert.deepEqual(
    authoredPlaybackMoments({ extensions: { eventComposition: { moments: [{ id: "m" }] } } }),
    [{ id: "m" }],
  );
});
