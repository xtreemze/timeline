import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  auditLegalProfile,
  canCompleteReview,
  projectAuthorityReport,
} from "../src/application/legal-evaluation.ts";

const point = (value, precision = "day") => ({ value, precision });
const at = (value, precision = "day") => ({
  type: "instant",
  start: point(value, precision),
  end: null,
});

/** Synthetic scenario: an international stop request during an escorted cross-border operation. */
function scenario() {
  const project = {
    sources: [
      { id: "S-request", title: "Interim-measures request (synthetic)" },
      { id: "S-order", title: "Removal order (synthetic)" },
      { id: "S-agency", title: "Agency record discontinuing inhibition (synthetic)" },
    ],
    occurrences: [
      {
        id: "O-issue",
        title: "Issue of the stop request",
        time: at("2030-03-01T09:00", "minute"),
        sourceIds: ["S-request"],
        attributes: {},
      },
      {
        id: "O-receipt",
        title: "Receipt of the stop request",
        time: at("2030-03-01"),
        sourceIds: ["S-request"],
        attributes: {},
      },
      {
        id: "O-operation",
        title: "Escorted cross-border operation",
        time: at("2030-03-01"),
        sourceIds: ["S-order"],
        attributes: {},
      },
      {
        id: "O-determination",
        title: "Agency determination",
        time: at("2030-03-02"),
        sourceIds: ["S-agency"],
        attributes: {},
      },
    ],
  };
  const profile = {
    authorities: [
      { id: "A-intl", name: "International body" },
      { id: "A-agency", name: "Border agency" },
      { id: "A-court", name: "Reviewing court" },
    ],
    provisions: [
      {
        id: "P-executed",
        title: "Order deemed executed on border exit",
        versions: [
          { id: "P-executed-v1", effectiveFrom: "2020-01-01", effectiveTo: "2029-12-31" },
          { id: "P-executed-v2", effectiveFrom: "2030-01-01", effectiveTo: null },
        ],
      },
      {
        id: "P-inhibit",
        title: "Inhibition of enforcement",
        versions: [{ id: "P-inhibit-v1", effectiveFrom: "2020-01-01", effectiveTo: null }],
      },
    ],
    issues: [
      {
        id: "I-1",
        question: "Did the order stay executable after the stop request?",
        authorityId: "A-court",
        competence: { authorityId: "A-court", remedy: "review" },
        provisionVersionIds: ["P-executed-v2", "P-inhibit-v1"],
        applicableDate: "2030-03-01",
        materialOccurrenceIds: ["O-issue", "O-receipt", "O-operation", "O-determination"],
        interpretations: [
          {
            id: "X-a",
            stance: "favorable",
            summary: "The inhibition applied.",
            assumptions: ["Receipt preceded exit"],
            citations: [
              {
                sourceId: "S-request",
                locator: { kind: "paragraph", value: "2" },
                relation: "supports",
              },
            ],
          },
          {
            id: "X-b",
            stance: "opposing",
            summary: "Execution was complete on exit.",
            assumptions: [],
            citations: [
              {
                sourceId: "S-request",
                locator: { kind: "paragraph", value: "2" },
                relation: "contradicts",
              },
            ],
          },
        ],
        decision: {
          occurrenceId: "O-determination",
          authorityId: "A-agency",
          timing: { createdAt: point("2030-03-02"), servedAt: null, receivedAt: null },
        },
        disposition: { kind: "procedural", authorityId: "A-agency" },
        limitations: ["Receipt time unknown"],
        review: { analyst: "analyst-1", reviewer: null, status: "draft" },
      },
      {
        id: "I-2",
        question: "Was the agency competent to discontinue?",
        authorityId: "A-intl",
        competence: { authorityId: "A-intl", remedy: "interim-measure" },
        provisionVersionIds: ["P-inhibit-v1"],
        applicableDate: "2030-03-02",
        materialOccurrenceIds: ["O-issue"],
        interpretations: [],
        review: { analyst: "analyst-1", reviewer: null, status: "draft" },
      },
    ],
  };
  return { project, profile };
}

const kinds = (findings) => findings.map((finding) => finding.kind);
const clone = (value) => JSON.parse(JSON.stringify(value));

test("opposing interpretations may cite the same source and neither is accepted automatically", () => {
  const { project, profile } = scenario();
  const findings = auditLegalProfile(profile, project);
  assert.equal(kinds(findings).includes("citation-invalid"), false);
  const [favorable, opposing] = profile.issues[0].interpretations;
  assert.equal(favorable.citations[0].sourceId, opposing.citations[0].sourceId);
  assert.equal("accepted" in favorable, false);
  assert.equal(kinds(findings).includes("conclusion-accepted"), false);
});

test("a citation to a missing source, or without a locator, is invalid", () => {
  const { project, profile } = scenario();
  profile.issues[0].interpretations[0].citations = [
    { sourceId: "S-missing", locator: { kind: "paragraph", value: "1" }, relation: "supports" },
    { sourceId: "S-order", locator: null, relation: "supports" },
    { sourceId: "S-order", locator: { kind: "page", value: "2" }, relation: "agrees" },
  ];
  const found = auditLegalProfile(profile, project).filter(
    (finding) => finding.kind === "citation-invalid",
  );
  assert.equal(found.length, 3);
});

test("a provision version not in force on the applicable date blocks an unqualified conclusion", () => {
  const { project, profile } = scenario();
  profile.issues[0].provisionVersionIds = ["P-executed-v1", "P-inhibit-v1"];
  const found = auditLegalProfile(profile, project).filter(
    (finding) => finding.kind === "rule-version-mismatch",
  );
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, "error");
  assert.equal(found[0].issueId, "I-1");
  assert.equal(found[0].blocksConclusion, true);
  assert.equal(
    auditLegalProfile(scenario().profile, scenario().project).some(
      (finding) => finding.kind === "rule-version-mismatch",
    ),
    false,
  );
});

test("an operational occurrence must not carry a legal characterization", () => {
  const { project, profile } = scenario();
  project.occurrences[3].attributes = { lawful: true };
  const found = auditLegalProfile(profile, project).filter(
    (finding) => finding.kind === "characterization-on-occurrence",
  );
  assert.deepEqual(
    found.map((finding) => finding.occurrenceId),
    ["O-determination"],
  );
});

test("a disposition must come from the competent authority, and a missing occurrence is reported", () => {
  const { project, profile } = scenario();
  const found = auditLegalProfile(profile, project).filter(
    (finding) => finding.kind === "competence-mismatch",
  );
  assert.deepEqual(
    found.map((finding) => finding.issueId),
    ["I-1"],
  );
  profile.issues[0].materialOccurrenceIds.push("O-nothing");
  assert.ok(kinds(auditLegalProfile(profile, project)).includes("missing-reference"));
});

test("unknown service and receipt times stay unknown and are listed, never filled in", () => {
  const { project, profile } = scenario();
  const found = auditLegalProfile(profile, project).filter(
    (finding) => finding.kind === "timing-unknown",
  );
  assert.deepEqual(found[0].unknown, ["servedAt", "receivedAt"]);
  assert.equal(profile.issues[0].decision.timing.servedAt, null);
});

test("review cannot be completed without a counterclaim, limitations and a reviewer", () => {
  const { profile } = scenario();
  const [first, second] = profile.issues;
  const blocked = canCompleteReview(first);
  assert.equal(blocked.ok, false);
  assert.deepEqual(blocked.missing, ["reviewer"]);
  assert.deepEqual(canCompleteReview(second).missing.sort(), [
    "counterclaim",
    "limitations",
    "reviewer",
  ]);
  first.review.reviewer = "reviewer-2";
  assert.equal(canCompleteReview(first).ok, true);
});

test("an authority report holds only that authority's issues and never rewrites the evidence", () => {
  const { project, profile } = scenario();
  const before = clone({ project, profile });
  const report = projectAuthorityReport(profile, project, "A-court");
  assert.deepEqual(
    report.issues.map((issue) => issue.id),
    ["I-1"],
  );
  assert.deepEqual(report.sources.map((source) => source.id).sort(), [
    "S-agency",
    "S-order",
    "S-request",
  ]);
  assert.ok(
    report.sources.every((source) =>
      project.sources.some((s) => s.id === source.id && s.title === source.title),
    ),
  );
  assert.ok(Object.isFrozen(report));
  assert.ok(Object.isFrozen(report.issues[0]));
  assert.deepEqual(clone({ project, profile }), before);
  assert.equal(report.issues[0].interpretations.length, 2);
  assert.equal(report.occurrences.find((o) => o.id === "O-issue").time.start.precision, "minute");
});
