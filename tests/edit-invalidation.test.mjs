import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  FIELD_CLASSES,
  applyReviewedEdit,
  assessRelationshipEdit,
} from "../src/application/edit-invalidation.ts";

const before = () => ({
  id: "r1",
  subjectId: "alice",
  predicate: "meets",
  objectId: "bob",
  role: "negotiator",
  occurrenceType: "meeting",
  subjectContext: { role: "chair", authoritySourceIds: ["s1"] },
  objectContext: { role: "delegate" },
  placeId: "city",
  itemIds: ["o1"],
  sourceIds: ["s1"],
  confidence: 0.9,
  time: { type: "instant", start: { value: "2020-05-01" } },
  attributes: { basis: "source-statement", customProse: "kept", classification: "x" },
});

test("every canonical relationship field has exactly one class", () => {
  for (const key of Object.keys(before())) {
    assert.ok(FIELD_CLASSES[key], `unclassified field ${key}`);
  }
});

test("presentation-only edits need no review and change nothing else", () => {
  const after = { ...before(), attributes: { ...before().attributes, customProse: "new prose" } };
  const result = assessRelationshipEdit(before(), after);
  assert.deepEqual(result.dimensions, []);
  assert.equal(result.reviewRequired, false);
});

test("changing the object invalidates endpoint context and flags support for review", () => {
  const after = { ...before(), objectId: "carol" };
  const result = assessRelationshipEdit(before(), after);
  assert.deepEqual(result.dimensions, ["object"]);
  assert.equal(result.reviewRequired, true);
  const byField = Object.fromEntries(result.fields.map((f) => [f.field, f.action]));
  assert.equal(byField.objectContext, "clear");
  assert.equal(byField.subjectContext, "keep");
  assert.equal(byField.sourceIds, "review");
  assert.equal(byField.confidence, "review");
  assert.equal(byField.itemIds, "review");
});

test("changing the predicate invalidates role, type and mappings but keeps endpoints", () => {
  const after = { ...before(), predicate: "accuses" };
  const result = assessRelationshipEdit(before(), after);
  assert.deepEqual(result.dimensions, ["predicate"]);
  const byField = Object.fromEntries(result.fields.map((f) => [f.field, f.action]));
  assert.equal(byField.role, "clear");
  assert.equal(byField.occurrenceType, "clear");
  assert.equal(byField.subjectContext, "keep");
  assert.equal(byField.sourceIds, "review");
});

test("time and place edits review provenance without clearing endpoint context", () => {
  const after = { ...before(), placeId: "town", time: { type: "instant", start: { value: "2021" } } };
  const result = assessRelationshipEdit(before(), after);
  assert.deepEqual(result.dimensions, ["place", "time"]);
  const byField = Object.fromEntries(result.fields.map((f) => [f.field, f.action]));
  assert.equal(byField.subjectContext, "keep");
  assert.equal(byField.sourceIds, "review");
});

test("a relationship with no support makes no false review claim", () => {
  const bare = { ...before(), sourceIds: [], itemIds: [], confidence: null };
  const result = assessRelationshipEdit(bare, { ...bare, predicate: "accuses" });
  assert.equal(result.reviewRequired, false);
});

test("applying an edit clears invalid context, marks review, and keeps history of the old fact", () => {
  const edited = { ...before(), objectId: "carol" };
  const out = applyReviewedEdit(before(), edited, { at: "2026-12-14T20:00:00Z" });
  assert.equal(out.relationship.objectContext, undefined);
  assert.deepEqual(out.relationship.subjectContext, before().subjectContext);
  assert.equal(out.relationship.attributes.supportReview, "required");
  assert.equal(out.relationship.attributes.customProse, "kept");
  assert.equal(out.history.length, 1);
  assert.equal(out.history[0].previous.objectId, "bob");
  assert.deepEqual(out.history[0].dimensions, ["object"]);
});

test("explicit confirmation keeps endpoint context and support", () => {
  const edited = { ...before(), objectId: "carol" };
  const out = applyReviewedEdit(before(), edited, {
    at: "2026-12-14T20:00:00Z",
    confirm: ["objectContext", "sourceIds", "confidence"],
  });
  assert.deepEqual(out.relationship.objectContext, before().objectContext);
  assert.equal(out.relationship.confidence, 0.9);
  assert.equal(out.relationship.attributes.supportReview, "required");
});

test("an in-place relationship edit rejects missing or changed IDs", () => {
  const original = before();
  for (const id of ["r2", "", undefined]) {
    const edited = { ...original, id };
    assert.throws(() => assessRelationshipEdit(original, edited), /relationship identity/i);
    assert.throws(
      () => applyReviewedEdit(original, edited, { at: "2026-12-14T20:00:00Z" }),
      /relationship identity/i,
    );
    assert.equal(original.id, "r1");
  }
  assert.throws(() => assessRelationshipEdit({ ...original, id: "" }, { ...original, id: "" }), /relationship identity/i);
});

test("reordering temporal record keys does not invalidate the assertion", () => {
  const original = before();
  const edited = { ...original, time: { start: { value: "2020-05-01" }, type: "instant" } };
  const result = applyReviewedEdit(original, edited, { at: "2026-12-14T20:00:00Z" });
  assert.deepEqual(result.assessment.dimensions, []);
  assert.equal(result.assessment.reviewRequired, false);
  assert.deepEqual(result.history, []);
});
