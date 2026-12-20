import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import * as rail from "../src/layout/temporal-relationship-rail.ts";

test("relationship lanes pack intersecting intervals deterministically and expose every overflow member", () => {
  assert.equal(typeof rail.packRelationshipRail, "function");
  const input = [
    { id: "a", start: 0, end: 100 },
    { id: "b", start: 5, end: 12 },
    { id: "c", start: 6, end: 15 },
    { id: "d", start: 7, end: 20 },
    { id: "e", start: 8, end: 25 },
    { id: "f", start: 101, end: 110 },
  ];
  const packed = rail.packRelationshipRail(input, 4);
  assert.deepEqual(packed, rail.packRelationshipRail([...input].reverse(), 4));
  assert.deepEqual(
    packed.bands.map(({ id, lane }) => [id, lane]),
    [
      ["a", 0],
      ["b", 1],
      ["c", 2],
      ["f", 0],
    ],
  );
  assert.deepEqual(
    packed.overflow.map(({ memberIds, lane }) => ({ memberIds, lane })),
    [{ memberIds: ["d", "e"], lane: 3 }],
  );
  assert.deepEqual(
    [...packed.bands.map((x) => x.id), ...packed.overflow.flatMap((x) => x.memberIds)].sort(),
    input.map((x) => x.id).sort(),
  );
});

test("lane reuse requires strict separation; exact touches and point collisions remain distinct", () => {
  assert.equal(typeof rail.packRelationshipRail, "function");
  const input = [
    { id: "a", start: 0, end: 5 },
    { id: "b", start: 5, end: 5 },
    { id: "c", start: 6, end: 7 },
  ];
  const packed = rail.packRelationshipRail(input, 4);
  assert.deepEqual(
    packed.bands.map(({ id, lane }) => [id, lane]),
    [
      ["a", 0],
      ["b", 1],
      ["c", 0],
    ],
  );
  assert.deepEqual(packed.overflow, []);
});

test("an imprecise instant is a knowledge window, not duration or midnight", () => {
  assert.equal(typeof rail.relationshipRailMark, "function");
  const start = Date.UTC(2020, 0, 1);
  const mark = rail.relationshipRailMark(
    { type: "instant", start: { value: "2020-01", precision: "month" } },
    start,
    start,
  );
  assert.equal(mark.kind, "precision-window");
  assert.equal(mark.start, start);
  assert.equal(mark.end, Date.UTC(2020, 1, 1) - 1);
  assert.equal(mark.label, "2020-01");
  const second = rail.relationshipRailMark(
    { type: "instant", start: { value: "2020-01-01T10:00:00", precision: "second" } },
    start,
    start,
  );
  assert.equal(second.kind, "point");
  assert.equal(second.start, second.end);
});

test("actual interval, unresolved end and approximate instant have distinct semantics", () => {
  assert.equal(typeof rail.relationshipRailMark, "function");
  const start = Date.UTC(2020, 0, 1),
    end = Date.UTC(2020, 1, 1);
  const point = { value: "2020-01-01", precision: "day" };
  assert.equal(
    rail.relationshipRailMark(
      { type: "interval", start: point, end: { value: "2020-02-01", precision: "day" } },
      start,
      end,
    ).kind,
    "interval",
  );
  const open = rail.relationshipRailMark(
    { type: "interval", start: point, openEnd: true },
    start,
    start,
  );
  assert.equal(open.kind, "open-end");
  assert.equal(open.start, open.end);
  assert.equal(
    rail.relationshipRailMark(
      { type: "instant", start: { ...point, certainty: "approximate" } },
      start,
      start,
    ).kind,
    "precision-window",
  );
  assert.equal(rail.relationshipRailMark(null, start, end), null);
});

test("guide rail uses only selected chapter and exact lead membership", () => {
  assert.equal(typeof rail.guideRailContext, "function");
  const chapters = [
    { id: "a", title: "First", from: 0, to: 50, leadIds: ["x", "y"] },
    { id: "b", title: "Second", from: 30, to: 90, leadIds: ["x"] },
  ];
  const path = [
    { chapterId: "a", eventId: "x", index: 0, extent: { from: 4, to: 5 } },
    { chapterId: "a", eventId: "y", index: 1, extent: { from: 10, to: 10 } },
    { chapterId: "b", eventId: "x", index: 2, extent: { from: 4, to: 5 } },
  ];
  const context = rail.guideRailContext({ chapters, path }, 1);
  assert.equal(context.id, "a");
  assert.deepEqual(
    context.leads.map(({ id, current }) => [id, current]),
    [
      ["x", false],
      ["y", true],
    ],
  );
  assert.equal(rail.guideRailContext({ chapters, path }, null), null);
});

test("visible relationship access is inclusive, chronological, and independent of lane overflow", () => {
  const extents = [
    { id: "late", start: 20, end: 25 },
    { id: "standing", start: 0, end: 10 },
    { id: "hidden", start: 26, end: 30 },
    { id: "point", start: 10, end: 10 },
    { id: "overlap", start: 15, end: 35 },
    { id: "buffered", start: 0, end: 9 },
  ];
  assert.deepEqual(rail.visibleRelationshipRailIds(extents, { start: 10, end: 25 }), [
    "standing",
    "point",
    "overlap",
    "late",
  ]);
  assert.deepEqual(rail.visibleRelationshipRailIds(extents.reverse(), { start: 10, end: 25 }), [
    "standing",
    "point",
    "overlap",
    "late",
  ]);
  assert.deepEqual(rail.visibleRelationshipRailIds(extents, { start: 36, end: 40 }), []);
});

test("overflow chips stay compact, merge pixel collisions and list only actual in-view members", () => {
  const extents = [
    { id: "before", start: 0, end: 9 },
    { id: "long", start: 8, end: 80 },
    { id: "near", start: 43, end: 45 },
    { id: "nearby", start: 49, end: 49 },
    { id: "end", start: 99, end: 100 },
  ];
  const groups = [
    { id: "before", lane: 3, start: 0, end: 80, memberIds: ["before", "long"] },
    { id: "near", lane: 3, start: 43, end: 45, memberIds: ["near"] },
    { id: "nearby", lane: 3, start: 49, end: 49, memberIds: ["nearby"] },
    { id: "end", lane: 3, start: 99, end: 100, memberIds: ["end"] },
  ];
  const viewport = { start: 10, end: 100 };
  const position = (time) => 20 + (time - 10) * 4;
  assert.equal(typeof rail.planRelationshipOverflowChips, "function");
  const plan = rail.planRelationshipOverflowChips(groups, extents, viewport, position, 20, 380);
  assert.deepEqual(
    plan,
    rail.planRelationshipOverflowChips(
      groups.slice().reverse(),
      extents.slice().reverse(),
      viewport,
      position,
      20,
      380,
    ),
  );
  assert.deepEqual(
    plan.map((chip) => chip.memberIds),
    [["long", "near", "nearby"], ["end"]],
  );
  for (const chip of plan) {
    assert.equal(chip.length, 44);
    assert.ok(chip.position >= 20 && chip.position + chip.length <= 380);
  }
  assert.ok(plan[0].position + plan[0].length + 4 <= plan[1].position);
});

test("contextual moment marks use inclusive intersection and clip only visible temporal extents", () => {
  const moments = [
    { id: "past", name: "Past", start: 0, end: 9, kind: "precision-window", label: "day only" },
    {
      id: "window",
      name: "Window",
      start: 5,
      end: 15,
      kind: "precision-window",
      label: "day only",
    },
    { id: "point", name: "Point", start: 20, end: 20, kind: "point", label: "exact" },
    { id: "later", name: "Later", start: 21, end: 30, kind: "interval", label: "period" },
  ];
  const marks = rail.contextualMomentMarks(moments, { start: 10, end: 20 });
  assert.deepEqual(
    marks.map(({ id, start, end, kind }) => ({ id, start, end, kind })),
    [
      { id: "window", start: 10, end: 15, kind: "precision-window" },
      { id: "point", start: 20, end: 20, kind: "point" },
    ],
  );
  assert.equal(marks[0].label, "day only");
  assert.equal(moments[1].start, 5);
});

test("moment span collisions group every visible member without moving its time", () => {
  const moments = [
    { id: "cover", name: "Broad window", start: 5, end: 100, kind: "precision-window" },
    { id: "within", name: "Point within", start: 50, end: 50, kind: "point" },
    { id: "touch", name: "Touches window", start: 100, end: 110, kind: "interval" },
    { id: "next", name: "Separate window", start: 111, end: 120, kind: "precision-window" },
  ];
  const marks = rail.contextualMomentMarks(moments, { start: 0, end: 150 });
  const groups = rail.groupContextualMomentMarks(marks, (time) => time);
  assert.deepEqual(
    groups.map((group) => group.map((mark) => mark.id)),
    [["cover", "within", "touch", "next"]],
  );
  // At higher magnification adjacent, non-intersecting spans may become individually reachable.
  const expanded = rail.groupContextualMomentMarks(marks, (time) => time * 100);
  assert.deepEqual(
    expanded.map((group) => group.map((mark) => mark.id)),
    [["cover", "within", "touch"], ["next"]],
  );
  assert.deepEqual(
    expanded.flat().map((mark) => [mark.start, mark.end]),
    marks.map((mark) => [mark.start, mark.end]),
  );
  assert.deepEqual(
    rail.groupContextualMomentMarks([...marks].reverse(), (time) => time * 100),
    expanded,
  );
});
