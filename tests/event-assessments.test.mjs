import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  assessmentSections,
  assessmentsOf,
  auditEventAssessments,
} from "../src/application/event-assessments.ts";
import { auditProjectFacts } from "../src/application/project-fact-audit.ts";

const at = (value) => ({ type: "instant", start: { value, precision: "day" }, end: null });
const occ = (id, assessments, extra = {}) => ({
  id,
  title: id,
  time: at("2020-03-01"),
  participantContexts: [],
  relationshipIds: [],
  sourceIds: ["s1"],
  confidence: null,
  attributes: { moments: extra.moments, assessments },
});
const good = [
  { id: "h1", kind: "hypothesis", name: "Motive: debt", text: "Debt dispute.", by: "Analyst", sourceIds: ["s1"] },
  { id: "i1", kind: "inference", name: "Link to suspect", text: "Same vehicle.", basedOn: ["h1"] },
  { id: "inv1", kind: "investigation", name: "Prosecutor file", text: "Opened.", by: "Prosecutor Office", caseRef: "F-1", sourceIds: ["s1"] },
  { id: "f1", kind: "finding", name: "Court ruling", text: "Responsible.", by: "Court", sourceIds: ["s1"] },
  { id: "o1", kind: "outcome", name: "Sentence", text: "10 years.", by: "Court", enforced: false, enforcement: "not carried out", sourceIds: ["s1"] },
];
const kinds = (findings) => findings.map((finding) => finding.kind);

test("status defaults follow the kind and assessments are never facts", () => {
  const list = assessmentsOf(occ("e", good));
  assert.deepEqual(list.map((a) => a.status), [
    "hypothesis",
    "inference",
    "authority-finding",
    "authority-finding",
    "authority-finding",
  ]);
});

test("sections separate why from what authorities found and outcomes", () => {
  const sections = assessmentSections(assessmentsOf(occ("e", good)));
  assert.deepEqual(sections.map((s) => s.key), ["investigations", "reasoning", "findings", "outcomes"]);
  assert.deepEqual(sections[1].items.map((a) => a.id), ["h1", "i1"]);
});

test("a card with no assessments yields no sections", () => {
  assert.deepEqual(assessmentSections(assessmentsOf(occ("e", undefined))), []);
});

test("a clean card passes the audit", () => {
  assert.deepEqual(auditEventAssessments([occ("e", good)], { sourceIds: ["s1"] }), []);
});

test("bad kind, missing name, duplicate id and inconsistent status are errors", () => {
  const findings = auditEventAssessments([
    occ("e", [
      { id: "a", kind: "rumour", name: "X", text: "t" },
      { id: "b", kind: "hypothesis", name: "", text: "t" },
      { id: "b", kind: "hypothesis", name: "Dup", text: "t" },
      { id: "c", kind: "finding", name: "Ruling", text: "t", status: "hypothesis", by: "Court", sourceIds: ["s1"] },
    ]),
  ]);
  assert.equal(findings.filter((f) => f.kind === "invalid-assessment").length, 4);
  assert.ok(findings.every((f) => f.severity === "error" || f.kind !== "invalid-assessment"));
});

test("enforced must be true, false or null and only belongs to outcomes", () => {
  const findings = auditEventAssessments([
    occ("e", [
      { id: "o", kind: "outcome", name: "Sentence", text: "t", by: "Court", enforced: "yes", sourceIds: ["s1"] },
      { id: "f", kind: "finding", name: "Ruling", text: "t", by: "Court", enforced: true, sourceIds: ["s1"] },
    ]),
  ]);
  assert.equal(findings.filter((f) => f.kind === "invalid-assessment").length, 2);
});

test("findings and outcomes need an authority, and every assessment needs support", () => {
  const findings = auditEventAssessments([
    occ("e", [
      { id: "f", kind: "finding", name: "Ruling", text: "t", sourceIds: ["s1"] },
      { id: "h", kind: "hypothesis", name: "Motive", text: "t" },
    ]),
  ]);
  assert.deepEqual(kinds(findings).sort(), ["unattributed-finding", "unsupported-assessment"]);
});

test("basedOn and sourceIds must point at something that exists", () => {
  const findings = auditEventAssessments(
    [
      occ("e", [
        { id: "h", kind: "hypothesis", name: "Motive", text: "t", basedOn: ["nope"], sourceIds: ["gone"] },
        { id: "i", kind: "inference", name: "Link", text: "t", basedOn: ["h"] },
      ]),
    ],
    { sourceIds: ["s1"] },
  );
  assert.equal(findings.filter((f) => f.kind === "invalid-assessment").length, 2);
});

test("a name that is a sentence, not a short noun phrase, is flagged", () => {
  const findings = auditEventAssessments([
    occ("e", [{ id: "h", kind: "hypothesis", name: "The debtor killed the victim.", text: "t", sourceIds: ["s1"] }]),
  ]);
  assert.deepEqual(kinds(findings), ["invalid-assessment"]);
});

test("the project audit runs the assessment rules", () => {
  const project = { occurrences: [occ("e", [{ id: "x", kind: "rumour", name: "X", text: "t" }])], entities: [], relationships: [], sources: [{ id: "s1", title: "S" }] };
  assert.ok(kinds(auditProjectFacts(project)).includes("invalid-assessment"));
});
