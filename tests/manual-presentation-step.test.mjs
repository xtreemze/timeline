import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  createManualPresentationTransaction,
  prepareManualPresentationStep,
} from "../src/projection/manual-presentation-step.ts";
import { storyPlaybackMap } from "../src/projection/story-playback-map.ts";
import { playbackTransition, timelinePlayback } from "../src/projection/timeline-playback.ts";

const occurrence = (id, value, precision = "minute") => ({
  id,
  title: id,
  point: { value, precision },
});
const [a, b] = timelinePlayback([
  occurrence("a", "2026-01-01T10:00Z"),
  occurrence("b", "2026-01-01T11:00Z"),
]);

test("manual step begins easing immediately, unlike autoplay dwell, and preserves reverse authored order", () => {
  assert.equal(playbackTransition(a, b, 0.25).ratio, 0);
  assert.deepEqual(playbackTransition(a, b, 0.25, "manual"), {
    ratio: 0.15625,
    instant: a.instant + 562500,
  });
  assert.deepEqual(playbackTransition(b, a, 0.25, "manual"), {
    ratio: 0.15625,
    instant: b.instant - 562500,
  });
  assert.deepEqual(playbackTransition(a, b, 1, "manual"), { ratio: 1, instant: b.instant });
});

test("manual motion interpolates presentation ratio without inventing a precise time for coarse timestamps", () => {
  const [coarse] = timelinePlayback([occurrence("coarse", "2026-01-02", "day")]);
  assert.deepEqual(playbackTransition(b, coarse, 0.5, "manual"), { ratio: 0.5, instant: null });
});

const sampleManualPresentationStep = (segment, progress, reducedMotion) =>
  prepareManualPresentationStep(segment)(progress, reducedMotion);

const place = (id, coordinates) => ({ id, name: id, geometry: { type: "Point", coordinates } });
const places = [place("west", [170, 0]), place("east", [-170, 0])];
const route = {
  id: "track",
  name: "Observed track",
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
};
const map = storyPlaybackMap(
  [a, b],
  [route],
  places,
  [
    {
      routeId: "track",
      fromPlaceId: "west",
      toPlaceId: "east",
      start: { occurrenceId: "a" },
      end: { occurrenceId: "b" },
    },
  ],
  [],
);

test("manual frames use the existing authored map sampler for gaps, reverse, and exact endpoint", () => {
  const forward = sampleManualPresentationStep({ from: a, to: b, map }, 0.5);
  const reverse = sampleManualPresentationStep({ from: b, to: a, map }, 0.5);
  assert.equal(forward.ratio, 0.5);
  assert.equal(forward.position.mode, "gap");
  assert.equal(Math.abs(forward.position.coordinate[0]), 180);
  assert.deepEqual(reverse.position.coordinate, forward.position.coordinate);
  assert.equal(reverse.position.mode, "gap");
  assert.deepEqual(
    sampleManualPresentationStep({ from: b, to: a, map }, 1).position.coordinate,
    [170, 0],
  );
  assert.deepEqual(
    sampleManualPresentationStep({ from: a, to: b, map }, 0, true).position.coordinate,
    [-170, 0],
  );
});

test("uncovered or coarse times are only regional camera motion between known stops, unknown destination is not fabricated", () => {
  const [coarse] = timelinePlayback([occurrence("coarse", "2026-01-02", "day")]);
  const sample = sampleManualPresentationStep(
    { from: b, to: coarse, map, visibleFrom: [179, 20], toStop: [-179, 30] },
    0.5,
  );
  assert.equal(sample.instant, null);
  assert.equal(sample.position.regional, true);
  assert.equal(Math.abs(sample.position.coordinate[0]), 180);
  assert.equal(sample.position.coordinate[1], 25);
  assert.equal(sample.position.mode, undefined);
  assert.equal(
    sampleManualPresentationStep({ from: b, to: coarse, map, visibleFrom: [179, 20] }, 0.5)
      .position,
    null,
  );
  const [later] = timelinePlayback([occurrence("later", "2026-01-01T12:00Z")]);
  assert.equal(sampleManualPresentationStep({ from: b, to: later, map }, 0.5).position, null);
});

test("interrupted camera uses current visible position rather than snapping to the authored start", () => {
  const sample = sampleManualPresentationStep({ from: a, to: b, map, visibleFrom: [175, 1] }, 0);
  assert.deepEqual(sample.position.coordinate, [175, 1]);
  assert.equal(sample.position.regional, true);
  assert.deepEqual(
    sampleManualPresentationStep({ from: a, to: b, map, visibleFrom: [175, 1] }, 1).position
      .coordinate,
    [-170, 0],
  );
});

test("authored holds remain stationary across a report at another place", () => {
  const holds = storyPlaybackMap(
    [a, b],
    [],
    places,
    [],
    [
      {
        label: "Hold",
        placeId: "west",
        firstStep: 0,
        lastStep: 1,
        duration: "1h",
        startUtc: "",
        endUtc: "",
      },
    ],
  );
  assert.deepEqual(
    sampleManualPresentationStep(
      { from: a, to: b, map: holds, fromStop: [170, 0], toStop: [-170, 0] },
      0.5,
    ).position.coordinate,
    [170, 0],
  );
});

test("single external frame owner can supersede without stale commit; exact destination commits once", () => {
  const events = [];
  const transaction = (id, startedAt, reducedMotion = false) =>
    createManualPresentationTransaction({
      startedAt,
      durationMs: 480,
      reducedMotion,
      paint: (progress) => events.push([id, "paint", progress]),
      commit: () => events.push([id, "commit"]),
    });
  const old = transaction("next", 0);
  assert.equal(old.tick(120), true);
  old.cancel();
  const reverse = transaction("previous", 120);
  assert.equal(old.tick(480), false);
  assert.equal(reverse.tick(360), true);
  assert.equal(reverse.tick(600), false);
  assert.equal(reverse.tick(900), false);
  assert.deepEqual(events, [
    ["next", "paint", 0.25],
    ["previous", "paint", 0.5],
    ["previous", "paint", 1],
    ["previous", "commit"],
  ]);
  const instant = transaction("reduced", 900, true);
  assert.equal(instant.tick(900), false);
  assert.deepEqual(events.slice(-2), [
    ["reduced", "paint", 1],
    ["reduced", "commit"],
  ]);
});

test("cancel during paint prevents stale destination commit", () => {
  let committed = false;
  const transition = createManualPresentationTransaction({
    startedAt: 0,
    durationMs: 100,
    paint: () => transition.cancel(),
    commit: () => {
      committed = true;
    },
  });
  assert.equal(transition.tick(100), false);
  assert.equal(committed, false);
});

test("touching authored hold times do not imply shared geography", () => {
  const middle = {
    ...a,
    occurrenceId: "middle",
    instant: (a.instant + b.instant) / 2,
    point: { value: "2026-01-01T10:30Z", precision: "minute" },
  };
  const holds = storyPlaybackMap(
    [a, middle, b],
    [],
    places,
    [],
    [
      {
        label: "West hold",
        placeId: "west",
        firstStep: 0,
        lastStep: 1,
        duration: "30m",
        startUtc: "",
        endUtc: "",
      },
      {
        label: "East hold",
        placeId: "east",
        firstStep: 1,
        lastStep: 2,
        duration: "30m",
        startUtc: "",
        endUtc: "",
      },
    ],
  );
  const frame = sampleManualPresentationStep(
    { from: a, to: b, map: holds, fromStop: [170, 0], toStop: [-170, 0] },
    0.5,
  );
  assert.equal(frame.position.regional, true);
  assert.equal(frame.position.mode, undefined);
});

test("external clock regressions cannot rewind a live transaction and invalid duration is rejected", () => {
  const events = [];
  const options = {
    startedAt: 0,
    durationMs: 100,
    paint: (p) => events.push(p),
    commit: () => events.push("commit"),
  };
  const tx = createManualPresentationTransaction(options);
  tx.tick(50);
  tx.tick(20);
  tx.tick(100);
  tx.tick(120);
  assert.deepEqual(events, [0.5, 0.5, 1, "commit"]);
  assert.throws(
    () => createManualPresentationTransaction({ ...options, durationMs: 0 }),
    RangeError,
  );
});
