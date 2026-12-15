import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vite-plus/test";
import {
  EVIDENCE_ATTRIBUTE_KEYS,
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
  time: { type: "instant", start: { value: "2020-05-01", precision: "day" } },
  attributes: { basis: "source-statement", sourceQuote: "Alice met Bob", customProse: "kept" },
});
const actions = (result) => Object.fromEntries(result.fields.map((f) => [f.field, f.action]));

test("the field table covers exactly the live canonical relationship schema", () => {
  const schema = JSON.parse(readFileSync("schemas/lum-project-v1.schema.json", "utf8"));
  const live = Object.keys(schema.$defs.relationship.properties).sort();
  assert.deepEqual(Object.keys(FIELD_CLASSES).sort(), live);
});

test("presentation-only edits need no review and change nothing else", () => {
  const after = { ...before(), attributes: { ...before().attributes, customProse: "new prose" } };
  const result = assessRelationshipEdit(before(), after);
  assert.deepEqual(result.dimensions, []);
  assert.equal(result.reviewRequired, false);
});

test("property order in time does not count as an edit", () => {
  const after = { ...before(), time: { start: { precision: "day", value: "2020-05-01" }, type: "instant" } };
  assert.deepEqual(assessRelationshipEdit(before(), after).dimensions, []);
});

test("changing the object clears its context and re-verification applies to support and evidence attributes", () => {
  const result = assessRelationshipEdit(before(), { ...before(), objectId: "carol" });
  assert.deepEqual(result.dimensions, ["object"]);
  const a = actions(result);
  assert.equal(a.objectContext, "clear");
  assert.equal(a.subjectContext, "keep");
  for (const field of ["sourceIds", "confidence"]) assert.equal(a[field], "reverify", field);
  assert.equal(a.itemIds, "keep", "chronology links are structural, not support");
  assert.deepEqual(result.attributeKeys.reverify.sort(), ["basis", "sourceQuote"]);
  assert.ok(!result.attributeKeys.reverify.includes("customProse"));
});

test("changing the predicate clears role, type and mappings but keeps endpoints", () => {
  const a = actions(assessRelationshipEdit(before(), { ...before(), predicate: "accuses" }));
  assert.equal(a.role, "clear");
  assert.equal(a.occurrenceType, "clear");
  assert.equal(a.subjectContext, "keep");
  assert.equal(a.sourceIds, "reverify");
});

test("time and place edits re-verify support without clearing endpoint context", () => {
  const after = { ...before(), placeId: "town", time: { type: "instant", start: { value: "2021" } } };
  const result = assessRelationshipEdit(before(), after);
  assert.deepEqual(result.dimensions, ["place", "time"]);
  assert.equal(actions(result).subjectContext, "keep");
  assert.equal(actions(result).sourceIds, "reverify");
});

test("support edited by itself, with no fact change, is not a material edit", () => {
  const after = { ...before(), sourceIds: ["s1", "s2"] };
  const result = assessRelationshipEdit(before(), after);
  assert.deepEqual(result.dimensions, []);
});

test("a relationship with no support makes no false claim", () => {
  const bare = { ...before(), sourceIds: [], confidence: null, attributes: {} };
  assert.equal(assessRelationshipEdit(bare, { ...bare, predicate: "accuses" }).reviewRequired, false);
});

test("a changed id is rejected", () => {
  assert.throws(() => applyReviewedEdit(before(), { ...before(), id: "r2" }, { at: "t" }), /identity/);
});

test("applying an edit removes stale support from the current assertion and keeps it in history", () => {
  const out = applyReviewedEdit(before(), { ...before(), objectId: "carol" }, { at: "2026-12-14T20:00:00Z", revision: 7 });
  const current = out.relationship;
  assert.equal(current.objectContext, undefined);
  assert.deepEqual(current.subjectContext, before().subjectContext);
  assert.deepEqual(current.sourceIds, []);
  assert.deepEqual(current.itemIds, ["o1"]);
  assert.equal(current.confidence, null);
  assert.equal(current.attributes.basis, undefined);
  assert.equal(current.attributes.sourceQuote, undefined);
  assert.equal(current.attributes.customProse, "kept");
  assert.equal(out.history.length, 1);
  const entry = out.history[0];
  assert.equal(entry.revision, 7);
  assert.deepEqual(entry.dimensions, ["object"]);
  assert.equal(entry.previous.objectId, "bob");
  assert.deepEqual(entry.previous.sourceIds, ["s1"]);
  assert.equal(entry.previous.attributes.sourceQuote, "Alice met Bob");
  assert.ok(entry.reverifyFields.includes("sourceIds"));
});

test("explicit confirmation keeps named fields on the new assertion and records it", () => {
  const out = applyReviewedEdit(before(), { ...before(), objectId: "carol" }, {
    at: "t", revision: 1, confirm: ["objectContext", "sourceIds", "attributes.basis"],
  });
  assert.deepEqual(out.relationship.objectContext, before().objectContext);
  assert.deepEqual(out.relationship.sourceIds, ["s1"]);
  assert.equal(out.relationship.attributes.basis, "source-statement");
  assert.equal(out.relationship.confidence, null);
  assert.deepEqual(out.history[0].confirmed.sort(), ["attributes.basis", "objectContext", "sourceIds"]);
});

test("the evidence attribute keys are explicit", () => {
  for (const key of ["basis", "sourceQuote", "classification"]) assert.ok(EVIDENCE_ATTRIBUTE_KEYS.includes(key), key);
});

test("a missing or empty id is rejected too", () => {
  for (const id of ["", undefined]) {
    assert.throws(() => assessRelationshipEdit(before(), { ...before(), id }), /identity/);
  }
});
