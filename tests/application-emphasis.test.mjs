import { test } from "vite-plus/test";
import assert from "node:assert/strict";
import * as selection from "../src/application/selection.ts";
import * as timelineSelection from "../src/application/timeline-selection.ts";
const { projectTimelineSelection } = timelineSelection;

const edge = { kind: "relationship", id: "edge-1" };
const sibling = { kind: "relationship", id: "edge-2" };
const items = [
  { id: "one", relations: [{ id: "edge-1", subjectId: "a", objectId: "b" }] },
  { id: "two", relations: [{ id: "edge-2", subjectId: "a", objectId: "b" }] },
  { id: "three", relations: [{ id: "edge-1", subjectId: "a", objectId: "b" }] },
];

test("transient emphasis is independent of persistent selection and resolves exact edge identity", () => {
  assert.equal(typeof selection.createApplicationEmphasisController, "function", "shared emphasis controller required");
  const committed = selection.createApplicationSelectionController();
  committed.select(sibling);
  const emphasis = selection.createApplicationEmphasisController();
  const updates = [];
  emphasis.subscribe((change) => updates.push(change));
  assert.equal(emphasis.preview(edge, "world"), true);
  assert.deepEqual(projectTimelineSelection(emphasis.current?.selection, items).itemIds, ["one", "three"]);
  assert.equal(emphasis.preview(edge, "world"), false);
  assert.equal(updates.length, 1);
  assert.equal(emphasis.clear("world"), true);
  assert.equal(emphasis.current, null);
  assert.deepEqual(committed.current, sibling);
});

test("stale surface exits and stale target exits cannot erase newer emphasis", () => {
  assert.equal(typeof selection.createApplicationEmphasisController, "function");
  const emphasis = selection.createApplicationEmphasisController();
  emphasis.preview(edge, "world");
  emphasis.preview(sibling, "timeline-pointer");
  assert.equal(emphasis.clear("world"), false);
  assert.equal(emphasis.clear("timeline-pointer", edge), false);
  assert.deepEqual(emphasis.current, { selection: sibling, source: "timeline-pointer" });
  assert.equal(emphasis.clear("timeline-pointer", sibling), true);
  assert.equal(emphasis.current, null);
});

test("item-specific emphasis preserves canonical context and reset clears it", () => {
  assert.equal(typeof selection.createApplicationEmphasisController, "function");
  const emphasis = selection.createApplicationEmphasisController();
  const contextual = { ...edge, itemId: "three" };
  emphasis.preview(contextual, "timeline-focus");
  assert.deepEqual(projectTimelineSelection(emphasis.current?.selection, items).itemIds, ["three"]);
  assert.equal(emphasis.reset(), true);
  assert.equal(emphasis.reset(), false);
});

test("composite event preview does not guess among multiple canonical edge owners", () => {
  assert.equal(typeof timelineSelection.selectionForTimelineItemEmphasis, "function");
  assert.deepEqual(timelineSelection.selectionForTimelineItemEmphasis(items[0]), { kind: "relationship", id: "edge-1", itemId: "one" });
  assert.equal(timelineSelection.selectionForTimelineItemEmphasis({
    id: "ambiguous", relationshipId: "edge-1", relations: [{ id: "edge-1" }, { id: "edge-2" }],
  }), null);
});

test("timeline projection joins derived cards and standalone participants by canonical identity", () => {
  const derived = { id: "derived-card", relationshipId: "edge-1" };
  const standalone = { id: "solo", participantIds: ["a"], location: { id: "place-a" } };
  assert.deepEqual(projectTimelineSelection(edge, [derived]).itemIds, ["derived-card"]);
  assert.deepEqual(projectTimelineSelection({ kind: "entity", id: "a" }, [standalone]).itemIds, [
    "solo",
  ]);
  const contextual = timelineSelection.selectionForTimelineItemEmphasis(standalone);
  assert.deepEqual(contextual, { kind: "entity", id: "a", itemId: "solo" });
  const selected = selection.createApplicationSelectionController();
  selected.select(contextual, "timeline");
  assert.deepEqual(projectTimelineSelection(selected.current, [standalone, ...items]).itemIds, [
    "solo",
  ]);
});

test("leaving a pointer preview restores an entry that still has keyboard focus", () => {
  const emphasis = selection.createApplicationEmphasisController();
  emphasis.preview(edge, "timeline-focus");
  emphasis.preview(sibling, "world");
  assert.equal(emphasis.clear("world"), true);
  assert.deepEqual(emphasis.current, { selection: edge, source: "timeline-focus" });
  assert.equal(emphasis.clear("timeline-focus"), true);
  assert.equal(emphasis.current, null);
});
