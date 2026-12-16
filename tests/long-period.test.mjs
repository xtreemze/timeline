import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { LONG_PERIOD_MS, isLongPeriod } from "../src/application/long-period.ts";

const day = 86_400_000;

test("a range of a year or more is a long period", () => {
  assert.equal(LONG_PERIOD_MS, 365 * day);
  assert.equal(isLongPeriod({ start: 0, end: 365 * day }), true);
  assert.equal(isLongPeriod({ start: 0, end: 3 * 365 * day }), true);
});

test("shorter ranges, points and unresolved ends are not long periods", () => {
  assert.equal(isLongPeriod({ start: 0, end: 364 * day }), false);
  assert.equal(isLongPeriod({ start: 0, end: 0 }), false);
  assert.equal(isLongPeriod({ start: 0, end: null }), false);
  assert.equal(isLongPeriod({ start: Number.NaN, end: 5 * 365 * day }), false);
});

test("reversed bounds are measured by their distance", () => {
  assert.equal(isLongPeriod({ start: 2 * 365 * day, end: 0 }), true);
});

// Standing facts have their own presentation scope; canonical projection remains complete.
import { projectTimelineOccurrences } from "../src/projection/timeline-projection.ts";

const standingFixture = {
  entities: [{ id: "a", name: "A" }, { id: "b", name: "B" }],
  relationships: [
    { id: "ownership", subjectId: "a", objectId: "b", predicate: "owns", time: { type: "interval", start: "2000", end: "2010" } },
    { id: "membership", subjectId: "a", objectId: "b", predicate: "joins", time: { type: "interval", start: "2001", openEnd: true } },
    { id: "context", subjectId: "a", objectId: "b", predicate: "resides", time: { type: "interval", start: "2002", end: "2005" } },
    { id: "status", subjectId: "a", objectId: "b", predicate: "investigates", time: { type: "interval", start: "2003", openEnd: true } },
    { id: "episode", subjectId: "a", objectId: "b", predicate: "assists", time: { type: "interval", start: "2004-01-01", end: "2004-03-01" } },
    { id: "milestone", subjectId: "a", objectId: "b", predicate: "acquires", time: { type: "instant", start: "2005" } },
  ],
};

const scopes = new Set(["ownership", "membership", "milestone"]);
const ids = (options) => projectTimelineOccurrences(standingFixture, options).map((o) => o.relationshipId);

test("collapsed master chronology excludes structural intervals and other long or open periods", () => {
  assert.deepEqual(ids({ chartRelationshipIds: scopes, showPeriods: false }), ["episode", "milestone"]);
});

test("period expansion adds only contextual periods, not chart-owned standing relationships", () => {
  assert.deepEqual(ids({ chartRelationshipIds: scopes, showPeriods: true }), ["context", "status", "episode", "milestone"]);
});

test("a dedicated structure retains its dated relationships, while canonical activation remains unfiltered", () => {
  assert.deepEqual(ids({ chartRelationshipIds: scopes, structureRelationshipIds: scopes, showPeriods: false }), ["ownership", "membership", "milestone"]);
  assert.deepEqual(ids(), ["ownership", "membership", "context", "status", "episode", "milestone"]);
});
