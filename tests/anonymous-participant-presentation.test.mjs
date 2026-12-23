import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { presentAnonymousParticipants } from "../site/anonymous-participant-presentation.ts";

const cases = {
  observations: [
    { id: "appearance", text: "The desk report describes a blue folder.", evidenceIds: ["desk"] },
  ],
  assertions: [
    {
      id: "desk-count",
      text: "Desk report records at least three visitors.",
      citationIds: ["desk-count-cite"],
    },
    { id: "log-count", text: "Sign-in log records two entries.", citationIds: ["log-count-cite"] },
    {
      id: "appearance-text",
      text: "Desk report gives a folder description.",
      citationIds: ["appearance-cite"],
    },
  ],
  citations: [
    {
      id: "desk-count-cite",
      assertionId: "desk-count",
      evidenceId: "desk",
      relation: "supports",
      locator: { type: "paragraph", value: "2" },
      excerpt: "At least three visitors were present.",
    },
    {
      id: "log-count-cite",
      assertionId: "log-count",
      evidenceId: "log",
      relation: "supports",
      locator: { type: "page", page: 1 },
      excerpt: "Two entries recorded.",
    },
    {
      id: "appearance-cite",
      assertionId: "appearance-text",
      evidenceId: "desk",
      relation: "supports",
      locator: { type: "paragraph", value: "3" },
      excerpt: "Someone carried a blue folder.",
    },
    {
      id: "bad-cite",
      assertionId: "appearance-text",
      evidenceId: "other",
      relation: "mentions",
      locator: { type: "paragraph", value: "8" },
      excerpt: "Unrelated excerpt.",
    },
  ],
  hypotheses: [
    {
      id: "role",
      hypothesisKind: "general",
      alternativeGroupId: "desk-roles",
      observationIds: ["appearance"],
      assessment: "open",
      text: "Possibly a person delivering a file.",
    },
    {
      id: "alternate",
      hypothesisKind: "general",
      alternativeGroupId: "desk-roles",
      observationIds: ["appearance"],
      assessment: "challenged",
      text: "Possibly a person retrieving a file.",
    },
    {
      id: "identity",
      hypothesisKind: "identity",
      observationIds: ["appearance"],
      unknownEntityId: "unknown",
      candidateEntityId: "must-not-appear",
      text: "Do not project this identity.",
    },
    {
      id: "unanchored",
      hypothesisKind: "general",
      observationIds: ["other-observation"],
      text: "Unrelated.",
    },
  ],
};

const review = {
  scopeId: "restricted-archive-review",
  countReports: [
    { assertionId: "desk-count", citationId: "desk-count-cite", meaning: "at-least", count: 3 },
    { assertionId: "log-count", citationId: "log-count-cite", meaning: "exact-reported", count: 2 },
  ],
  unresolvedParticipants: [
    {
      slotId: "folder-description",
      observations: [{ observationId: "appearance", citationId: "appearance-cite" }],
      hypothesisIds: ["role", "alternate", "identity", "unanchored"],
    },
  ],
};

test("keeps conflicting-scope counts source-bound; slots and role alternatives remain provisional", () => {
  const snapshot = structuredClone(cases);
  const output = presentAnonymousParticipants(review, cases, ["desk", "log"]);
  assert.deepEqual(cases, snapshot);
  assert.equal(output.kind, "noncanonical-participant-review");
  assert.deepEqual(
    output.countReports.map(({ meaning, count, citation }) => [
      meaning,
      count,
      citation.evidenceId,
    ]),
    [
      ["at-least", 3, "desk"],
      ["exact-reported", 2, "log"],
    ],
  );
  assert.equal(output.participants.length, 1, "reported counts do not mint synthetic identities");
  const [slot] = output.participants;
  assert.equal(slot.identity, "unresolved");
  assert.equal(slot.observations[0].citation.excerpt, "Someone carried a blue folder.");
  assert.equal(slot.observations[0].citation.locator.value, "3");
  assert.deepEqual(
    slot.roleCandidates.map(({ hypothesisId, alternativeGroupId, assessment }) => [
      hypothesisId,
      alternativeGroupId,
      assessment,
    ]),
    [
      ["role", "desk-roles", "open"],
      ["alternate", "desk-roles", "challenged"],
    ],
  );
  assert.ok(!JSON.stringify(output).includes("must-not-appear"));
  assert.ok(output.diagnostics.some((issue) => issue.id === "identity"));
  assert.ok(output.diagnostics.some((issue) => issue.id === "unanchored"));
});

test("rejects unknown disclosure scope, mismatched citation, duplicate slots, and unsupported roles", () => {
  const bad = structuredClone(review);
  bad.countReports[0].citationId = "log-count-cite";
  bad.unresolvedParticipants[0].observations[0].citationId = "bad-cite";
  bad.unresolvedParticipants.push(structuredClone(bad.unresolvedParticipants[0]));
  const output = presentAnonymousParticipants(bad, cases, ["desk"]);
  assert.deepEqual(output.countReports, []);
  assert.deepEqual(output.participants, []);
  assert.ok(output.diagnostics.some((issue) => issue.code === "duplicate-slot"));
});

test("source boundaries fail closed: reported wording and roles disappear when source is not in the read scope", () => {
  const output = presentAnonymousParticipants(review, cases, ["log"]);
  assert.deepEqual(
    output.countReports.map(({ citation }) => citation.evidenceId),
    ["log"],
  );
  assert.deepEqual(output.participants, []);
  assert.ok(!JSON.stringify(output).includes("blue folder"));
});

test("reusing a description across multiple proposed slots cannot multiply anonymous people", () => {
  const ambiguous = structuredClone(review);
  ambiguous.unresolvedParticipants.push({
    ...structuredClone(ambiguous.unresolvedParticipants[0]),
    slotId: "duplicate-description",
  });
  const output = presentAnonymousParticipants(ambiguous, cases, ["desk", "log"]);
  assert.deepEqual(output.participants, []);
  assert.ok(output.diagnostics.some((issue) => issue.code === "shared-observation"));
  assert.equal(output.countReports.length, 2);
});

test("an observation mixing allowed and out-of-scope sources is not displayed", () => {
  const mixed = structuredClone(cases);
  mixed.observations[0].evidenceIds.push("restricted-addendum");
  const output = presentAnonymousParticipants(review, mixed, ["desk", "log"]);
  assert.deepEqual(output.participants, []);
  assert.ok(output.diagnostics.some((issue) => issue.code === "unavailable-observation"));
});
