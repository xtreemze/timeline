import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import * as context from "../site/timeline-clustering.ts";

const { compactTickLabel, planTemporalAccents, temporalContextLabel } = context;

function utc(year, month, day, hour = 0) {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  date.setUTCHours(hour, 0, 0, 0);
  return date.getTime();
}

test("zoomed-in sparse windows always receive one ambient edge date", () => {
  const plan = planTemporalAccents([], {
    viewport: { start: utc(2026, 0, 15, 10), end: utc(2026, 0, 15, 16) },
    pixelLength: 900,
    padding: 64,
    orientation: "horizontal",
    spec: { unit: "hour" },
    minimumEdgeAccents: 1,
  });

  assert.equal(plan.edgeAccents.length, 1);
  assert.equal(plan.edgeAccents[0].label, "JAN 15, 2026");
  assert.equal(plan.edgeAccents[0].viewportContext, true);
});

test("active traversal can keep two or more distinct edge dates without duplicate labels", () => {
  const plan = planTemporalAccents([], {
    viewport: { start: utc(2026, 0, 15, 0), end: utc(2026, 0, 18, 0) },
    pixelLength: 900,
    padding: 64,
    orientation: "horizontal",
    spec: { unit: "hour" },
    minimumEdgeAccents: 2,
  });

  assert.ok(plan.edgeAccents.length >= 2);
  assert.equal(
    new Set(plan.edgeAccents.map((accent) => accent.label)).size,
    plan.edgeAccents.length,
  );
});

test("ambient edge identities stay stable while panning inside one calendar bucket", () => {
  const first = planTemporalAccents([], {
    viewport: { start: utc(2026, 0, 15, 8), end: utc(2026, 0, 15, 12) },
    pixelLength: 800,
    padding: 64,
    spec: { unit: "hour" },
    minimumEdgeAccents: 1,
  });
  const second = planTemporalAccents([], {
    viewport: { start: utc(2026, 0, 15, 9), end: utc(2026, 0, 15, 13) },
    pixelLength: 800,
    padding: 64,
    spec: { unit: "hour" },
    minimumEdgeAccents: 1,
  });

  assert.equal(first.edgeAccents[0].sceneTime, second.edgeAccents[0].sceneTime);
  assert.notEqual(first.edgeAccents[0].time, second.edgeAccents[0].time);
});

test("every tick carries its own finest-unit label, whatever else is on screen", () => {
  const sample = utc(2026, 0, 15, 12);
  for (const ambient of [true, false]) {
    assert.equal(compactTickLabel(sample, { unit: "year" }, ambient), "2026");
    assert.equal(compactTickLabel(sample, { unit: "month" }, ambient), "JAN");
    assert.equal(compactTickLabel(sample, { unit: "week" }, ambient), "15");
    assert.equal(compactTickLabel(sample, { unit: "day" }, ambient), "15");
    assert.equal(compactTickLabel(sample, { unit: "hour" }, ambient), "12:00");
    assert.equal(compactTickLabel(sample, { unit: "minute" }, ambient), "12:00");
  }
});

test("the context label names the coarser calendar unit above the tick unit", () => {
  const v = (a, b) => ({ start: a, end: b });
  const mid = (a, b) => v(a, b);
  assert.equal(
    temporalContextLabel(mid(utc(2010, 0, 1), utc(2012, 0, 1)), { unit: "month" }),
    "2010 → 2011",
  );
  assert.equal(
    temporalContextLabel(mid(utc(2010, 2, 1), utc(2010, 9, 1)), { unit: "month" }),
    "2010",
  );
  assert.equal(
    temporalContextLabel(mid(utc(2010, 8, 3), utc(2010, 9, 20)), { unit: "day" }),
    "SEP → OCT 2010",
  );
  assert.equal(
    temporalContextLabel(mid(utc(2010, 8, 3), utc(2010, 8, 20)), { unit: "day" }),
    "SEP 2010",
  );
  assert.equal(
    temporalContextLabel(mid(utc(2010, 4, 5, 6), utc(2010, 4, 5, 18)), { unit: "hour" }),
    "5 MAY 2010",
  );
  assert.equal(
    temporalContextLabel(mid(utc(2010, 4, 5, 20), utc(2010, 4, 6, 8)), { unit: "hour" }),
    "5 MAY → 6 MAY 2010",
  );
  assert.equal(
    temporalContextLabel(mid(utc(2010, 11, 31, 20), utc(2011, 0, 1, 8)), { unit: "hour" }),
    "31 DEC 2010 → 1 JAN 2011",
  );
  assert.equal(temporalContextLabel(mid(0, 1000), null), "");
});

// Both displayed endpoints name the actual camera boundary, including the
// tick visible exactly at the right boundary.

test("anchored viewport dates deduplicate shared calendar units without losing boundary years", () => {
  const plan = (start, end, unit = "day") => {
    assert.equal(
      typeof context.planViewportDateLabels,
      "function",
      "viewport date slots must be planned independently of events",
    );
    const { left, right } = context.planViewportDateLabels({ start, end }, { unit });
    return [left, right];
  };
  assert.deepEqual(plan(utc(2010, 8, 1), utc(2010, 8, 6)), [
    { day: "1", month: "", year: "" },
    { day: "6", month: "SEP", year: "2010" },
  ]);
  assert.deepEqual(plan(utc(2010, 8, 30), utc(2010, 9, 2)), [
    { day: "30", month: "SEP", year: "" },
    { day: "2", month: "OCT", year: "2010" },
  ]);
  assert.deepEqual(plan(utc(2010, 11, 31), utc(2011, 0, 1)), [
    { day: "31", month: "DEC", year: "2010" },
    { day: "1", month: "JAN", year: "2011" },
  ]);
  assert.deepEqual(plan(utc(2010, 8, 1, 6), utc(2010, 8, 1, 18), "hour"), [
    { day: "", month: "", year: "" },
    { day: "1", month: "SEP", year: "2010" },
  ]);
  assert.deepEqual(plan(utc(2010, 8, 1), utc(2010, 9, 31), "month"), [
    { day: "", month: "SEP", year: "" },
    { day: "", month: "OCT", year: "2010" },
  ]);
  assert.deepEqual(plan(utc(2010, 0, 1), utc(2014, 0, 1), "year"), [
    { day: "", month: "", year: "2010" },
    { day: "", month: "", year: "2014" },
  ]);
  assert.deepEqual(plan(utc(0, 11, 31), utc(1, 0, 1)), [
    { day: "31", month: "DEC", year: "1 BCE" },
    { day: "1", month: "JAN", year: "1" },
  ]);
  assert.deepEqual(plan(utc(2010, 8, 1), utc(2011, 8, 1)), [
    { day: "1", month: "SEP", year: "2010" },
    { day: "1", month: "SEP", year: "2011" },
  ]);
  assert.equal(context.planViewportDateLabels({ start: NaN, end: 0 }, { unit: "day" }), null);
});
