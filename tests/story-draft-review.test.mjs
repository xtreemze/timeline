import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  reviewStoryDraft,
  STORY_DRAFT_GUIDANCE,
} from "../src/application/story-draft-review.ts";

const project = {
  projectKey: "case-a",
  revision: 4,
  entities: [{ id: "alice", name: "Alice Moreno", kind: "person" }],
  places: [{ id: "tegucigalpa", name: "Tegucigalpa" }],
  sources: [{ id: "src-1", title: "Report" }],
};

const draft = () => ({
  format: "lum-story-draft",
  version: 1,
  title: "Warning and reply",
  generation: { provider: "test", model: "m1" },
  fragments: [
    { id: "f1", sourceId: "src-1", text: "On 28 September 2026 Alice Moreno warned Bob Reyes in Tegucigalpa." },
    { id: "f2", sourceId: "src-1", text: "Bob Reyes replied later." },
  ],
  claims: [
    {
      id: "c1", fragmentId: "f1", quote: "Alice Moreno warned Bob Reyes",
      subject: "Alice Moreno", predicate: "warns", object: "Bob Reyes",
      date: { value: "2026-09-28", precision: "day" }, place: "Tegucigalpa",
    },
    {
      id: "c2", fragmentId: "f2", quote: "Bob Reyes replied later",
      subject: "Bob Reyes", predicate: "replies", object: "Alice Moreno",
    },
  ],
});

test("grounded claims reconcile with existing records and become a proposal", () => {
  const review = reviewStoryDraft(project, draft());
  assert.equal(review.ok, true);
  const c1 = review.claims.find((c) => c.id === "c1");
  assert.equal(c1.verdict, "supported");
  assert.equal(c1.subject.existingId, "alice");
  assert.equal(c1.object.existingId, null);
  assert.equal(c1.place.existingId, "tegucigalpa");
  assert.equal(review.proposal.format, "lum-change-proposal");
  assert.equal(review.proposal.expectedRevision, 4);
  assert.equal(review.proposal.verificationRequired, true);
  const created = review.proposal.operations.filter((o) => o.collection === "entities");
  assert.equal(created.length, 1);
  assert.equal(created[0].record.name, "Bob Reyes");
});

test("a claim without a date is kept undated and listed as unresolved", () => {
  const review = reviewStoryDraft(project, draft());
  const c2 = review.claims.find((c) => c.id === "c2");
  assert.ok(c2.flags.includes("undated"));
  assert.ok(review.proposal.unresolvedFacts.some((f) => f.claimId === "c2"));
});

test("a quote that is not in its fragment is unsupported and excluded", () => {
  const d = draft();
  d.claims[0].quote = "Alice Moreno threatened Bob Reyes";
  const review = reviewStoryDraft(project, d);
  const c1 = review.claims.find((c) => c.id === "c1");
  assert.equal(c1.verdict, "unsupported");
  assert.ok(c1.flags.includes("quote-not-in-fragment"));
  assert.equal(review.ok, false);
  assert.ok(!JSON.stringify(review.proposal.operations).includes("c1"));
});

test("a date or place absent from the fragment is not accepted", () => {
  const d = draft();
  d.claims[0].date = { value: "2026-10-02", precision: "day" };
  d.claims[0].place = "Stockholm";
  const review = reviewStoryDraft(project, d);
  const flags = review.claims.find((c) => c.id === "c1").flags;
  assert.ok(flags.includes("date-not-in-fragment"));
  assert.ok(flags.includes("place-not-in-fragment"));
});

test("contradictions stay visible and are never resolved", () => {
  const d = draft();
  d.claims.push({
    id: "c3", fragmentId: "f1", quote: "Alice Moreno warned Bob Reyes",
    subject: "Alice Moreno", predicate: "warns", object: "Bob Reyes",
    date: { value: "2026-09-29", precision: "day" }, contradicts: ["c1"],
  });
  const review = reviewStoryDraft(project, d);
  assert.deepEqual(review.contradictions, [{ claimIds: ["c1", "c3"] }]);
  assert.ok(review.claims.find((c) => c.id === "c3").flags.includes("contradicted"));
});

test("malformed drafts fail closed with located errors, never throw", () => {
  for (const bad of [null, "text", {}, { format: "lum-story-draft", version: 1, claims: "x" }]) {
    const review = reviewStoryDraft(project, bad);
    assert.equal(review.ok, false);
    assert.ok(review.errors.length > 0);
    assert.equal(review.proposal, null);
  }
  const partial = draft();
  partial.claims.push({ id: "c9" });
  const review = reviewStoryDraft(project, partial);
  assert.equal(review.claims.find((c) => c.id === "c9").verdict, "invalid");
  assert.equal(review.claims.find((c) => c.id === "c1").verdict, "supported");
});

test("guidance states the domain rules for any provider", () => {
  for (const rule of ["nouns", "directed", "do not invent", "exact quote"]) {
    assert.ok(STORY_DRAFT_GUIDANCE.toLowerCase().includes(rule), rule);
  }
});
