import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  reviewStoryDraft as reviewUntrustedDraft,
  STORY_DRAFT_GUIDANCE,
} from "../src/application/story-draft-review.ts";
import { validateLumChangeProposal } from "../scripts/lib/lum-agent-proposal.mjs";
import { createEmptyProjectInterchange } from "../src/application/project-interchange.ts";

const project = () => ({
  projectKey: "case-a",
  revision: 4,
  entities: [{ id: "alice", name: "Alice Moreno", kind: "person" }],
  places: [{ id: "tegucigalpa", name: "Tegucigalpa" }],
  sources: [{ id: "src-1", title: "Report" }],
  relationships: [{ id: "rel-c1" }],
});

const draft = () => ({
  format: "lum-story-draft",
  version: 1,
  title: "Warning and reply",
  generation: { provider: "test", model: "m1" },
  fragments: [
    { id: "f1", sourceId: "src-1", text: "On 28 September 2026 Alice Moreno warned Bob Reyes in Tegucigalpa." },
    { id: "f2", sourceId: "src-1", text: "Bob Reyes replied to Alice Moreno later." },
  ],
  claims: [
    {
      id: "c1", fragmentId: "f1",
      quote: "On 28 September 2026 Alice Moreno warned Bob Reyes in Tegucigalpa",
      subject: "Alice Moreno", predicate: "warns", object: "Bob Reyes",
      date: { value: "2026-09-28", precision: "day" }, place: "Tegucigalpa",
    },
    {
      id: "c2", fragmentId: "f2", quote: "Bob Reyes replied to Alice Moreno",
      subject: "Bob Reyes", predicate: "replies", object: "Alice Moreno",
    },
  ],
});

const reviewStoryDraft = (project, input) =>
  reviewUntrustedDraft(project, input, {
    verifiedFragments: draft().fragments.map((fragment) => ({ ...fragment, locator: "page 1" })),
  });

const claim = (review, id) => review.claims.find((c) => c.id === id);

test("quote-verified claims reconcile with existing records and become a proposal", () => {
  const review = reviewStoryDraft(project(), draft());
  assert.equal(review.ok, true);
  const c1 = claim(review, "c1");
  assert.equal(c1.verdict, "supported");
  assert.equal(c1.subject.existingId, "alice");
  assert.equal(c1.object.existingId, null);
  assert.equal(c1.place.existingId, "tegucigalpa");
  assert.equal(review.proposal.expectedRevision, 4);
  assert.equal(review.proposal.verificationRequired, true);
  const rel = review.proposal.operations.find((o) => o.record.id === "rel-c1-2");
  assert.ok(rel, "relationship ids never collide with existing ones");
  assert.equal(rel.record.confidence, null);
  assert.equal(rel.record.attributes.basis, "draft-quote-unverified");
  assert.equal(rel.record.time.start.precision, "day");
});

test("an undated claim is kept undated and listed as unresolved", () => {
  const review = reviewStoryDraft(project(), draft());
  assert.ok(claim(review, "c2").flags.includes("undated"));
  assert.ok(review.proposal.unresolvedFacts.some((f) => f.id === "draft-c2-undated"));
});

test("a quote that is not in its fragment is unsupported and excluded", () => {
  const d = draft();
  d.claims[0].quote = "Alice Moreno threatened Bob Reyes";
  const review = reviewStoryDraft(project(), d);
  assert.equal(claim(review, "c1").verdict, "unsupported");
  assert.ok(claim(review, "c1").flags.includes("quote-not-in-fragment"));
  assert.ok(!review.proposal.operations.some((o) => o.record.id?.startsWith("rel-c1")));
});

test("endpoints must be asserted by the quote itself, not just the fragment", () => {
  const d = draft();
  d.claims[1].quote = "Bob Reyes replied";
  const flags = claim(reviewStoryDraft(project(), d), "c2").flags;
  assert.ok(flags.includes("object-not-in-quote"));
});

test("date and place must be stated in the quote at the claimed precision", () => {
  const d = draft();
  d.claims[0].date = { value: "2026-10-02", precision: "day" };
  d.claims[0].place = "Stockholm";
  const flags = claim(reviewStoryDraft(project(), d), "c1").flags;
  assert.ok(flags.includes("date-not-in-fragment"));
  assert.ok(flags.includes("place-not-in-fragment"));
  const minute = draft();
  minute.claims[0].date = { value: "2026-09-28T14:30", precision: "minute" };
  assert.ok(claim(reviewStoryDraft(project(), minute), "c1").flags.includes("date-not-in-fragment"));
  const wrong = draft();
  wrong.claims[0].date = { value: "2026-09-28", precision: "year" };
  assert.ok(claim(reviewStoryDraft(project(), wrong), "c1").flags.includes("precision-mismatch"));
});

test("two years in one quote are ambiguous and fail closed", () => {
  const d = draft();
  d.fragments[0].text = "In 2025 and again on 28 September 2026 Alice Moreno warned Bob Reyes in Tegucigalpa.";
  d.claims[0].quote = "In 2025 and again on 28 September 2026 Alice Moreno warned Bob Reyes in Tegucigalpa";
  assert.ok(claim(reviewStoryDraft(project(), d), "c1").flags.includes("ambiguous-date"));
});

test("ambiguous names produce candidates instead of picking one", () => {
  const p = project();
  p.entities.push({ id: "alice-2", name: "Alice Moreno Ruiz" });
  const review = reviewStoryDraft(p, draft());
  const c1 = claim(review, "c1");
  assert.deepEqual(c1.subject.candidates.sort(), ["alice", "alice-2"]);
  assert.equal(c1.subject.existingId, null);
  assert.ok(c1.flags.includes("ambiguous-subject"));
  assert.equal(c1.verdict, "unsupported");
});

test("different strings resolving to one record are a self-edge", () => {
  const d = draft();
  d.fragments[0].text = "On 28 September 2026 Alice Moreno warned A. Moreno in Tegucigalpa.";
  d.claims[0].quote = "On 28 September 2026 Alice Moreno warned A. Moreno in Tegucigalpa";
  d.claims[0].object = "Alice Moreno";
  d.claims[0].quote = "On 28 September 2026 Alice Moreno warned Alice Moreno in Tegucigalpa";
  d.fragments[0].text = d.claims[0].quote;
  assert.ok(claim(reviewStoryDraft(project(), d), "c1").flags.includes("self-edge"));
});

test("a source the project does not hold keeps the claim a candidate", () => {
  const d = draft();
  d.fragments[0].sourceId = "invented";
  const review = reviewStoryDraft(project(), d);
  assert.equal(claim(review, "c1").verdict, "candidate");
  assert.ok(!review.proposal.operations.some((o) => o.record.id?.startsWith("rel-c1")));
  assert.ok(review.proposal.unresolvedFacts.some((f) => f.id === "draft-c1-candidate"));
  d.fragments[0].sourceId = undefined;
  assert.equal(claim(reviewStoryDraft(project(), d), "c1").verdict, "candidate");
});

test("duplicate ids and a missing revision fail closed", () => {
  const dup = draft();
  dup.claims.push({ ...dup.claims[0] });
  assert.equal(reviewStoryDraft(project(), dup).proposal, null);
  const dupFragment = draft();
  dupFragment.fragments.push({ ...dupFragment.fragments[0] });
  assert.equal(reviewStoryDraft(project(), dupFragment).proposal, null);
  const noRevision = project();
  delete noRevision.revision;
  const review = reviewStoryDraft(noRevision, draft());
  assert.equal(review.proposal, null);
  assert.ok(review.errors[0].includes("revision"));
});

test("contradictions are kept in the proposal diagnostics", () => {
  const d = draft();
  d.claims.push({ ...d.claims[0], id: "c3", date: { value: "2026-09-28", precision: "day" }, contradicts: ["c1"] });
  const review = reviewStoryDraft(project(), d);
  assert.deepEqual(review.contradictions, [{ claimIds: ["c1", "c3"] }]);
  assert.ok(review.proposal.unresolvedFacts.some((f) => f.id === "draft-contradiction-c1-c3"));
});

test("malformed drafts fail closed with located errors, never throw", () => {
  for (const bad of [null, "text", {}, { format: "lum-story-draft", version: 1, claims: "x" }]) {
    const review = reviewStoryDraft(project(), bad);
    assert.equal(review.ok, false);
    assert.ok(review.errors.length > 0);
    assert.equal(review.proposal, null);
  }
  const partial = draft();
  partial.claims.push({ id: "c9" });
  const review = reviewStoryDraft(project(), partial);
  assert.equal(claim(review, "c9").verdict, "invalid");
  assert.equal(claim(review, "c1").verdict, "supported");
});

test("the proposal passes the real proposal validator at a nonzero revision", () => {
  const emptyProject = createEmptyProjectInterchange({ projectKey: "case-a", savedAt: "2026-12-14T10:00:00.000Z" });
  const base = typeof emptyProject === "string" ? JSON.parse(emptyProject) : emptyProject;
  const loaded = {
    ...base,
    revision: 4,
    project: {
      ...base.project,
      sources: [{ id: "src-1", title: "Report", kind: "document", attributes: {} }],
    },
  };
  const review = reviewStoryDraft(
    { projectKey: "case-a", revision: 4, entities: [], places: [], sources: loaded.project.sources, relationships: [] },
    draft(),
  );
  const result = validateLumChangeProposal(JSON.stringify(review.proposal), JSON.stringify(loaded));
  assert.deepEqual(
    result.diagnostics.filter((d) => d.severity === "error").map((d) => d.code),
    [],
    JSON.stringify(result.diagnostics.slice(0, 3)),
  );
});

test("guidance states the domain rules for any provider", () => {
  for (const rule of ["nouns", "directed", "do not invent", "exact quote"]) {
    assert.ok(STORY_DRAFT_GUIDANCE.toLowerCase().includes(rule), rule);
  }
});


test("draft-supplied fragments cannot establish support merely by citing a known source ID", () => {
  const d = draft();
  const review = reviewUntrustedDraft(project(), d);
  assert.equal(claim(review, "c1").verdict, "candidate");
  assert.ok(claim(review, "c1").flags.includes("unverified-fragment"));
  assert.equal(review.proposal.operations.length, 0);
});

test("host-provided fragment text and source locator must independently match the draft", () => {
  const d = draft();
  const verifiedFragments = d.fragments.map((f) => ({ ...f, locator: "page 1" }));
  const reviewed = reviewUntrustedDraft(project(), d, { verifiedFragments });
  assert.equal(claim(reviewed, "c1").verdict, "supported");
  const rel = reviewed.proposal.operations.find((o) => o.record.id === "rel-c1-2");
  assert.equal(rel.record.attributes.sourceLocator, "page 1");

  d.fragments[0].text = d.fragments[0].text.replace("warned", "thanked");
  d.claims[0].quote = d.claims[0].quote.replace("warned", "thanked");
  d.claims[0].predicate = "thanks";
  const fabricated = reviewUntrustedDraft(project(), d, { verifiedFragments });
  assert.equal(claim(fabricated, "c1").verdict, "candidate");
  assert.ok(!fabricated.proposal.operations.some((o) => o.record.id?.startsWith("rel-c1")));
});
