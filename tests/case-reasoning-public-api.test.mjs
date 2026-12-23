import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import * as facade from "../site/case-reasoning.ts";

const PUBLIC_FUNCTIONS = [
  "analyticMethod",
  "collectAssertionCitations",
  "competingHypothesisMatrix",
  "dependencyIds",
  "identityCandidateEvidenceAssessments",
  "methodologyReview",
  "normalizeCitationLocator",
  "normalizeEdge",
  "normalizeReasoning",
  "normalizeRecord",
  "orderedRecords",
  "recordsOf",
  "summarizeSupport",
  "traceDependencies",
  "validateReasoning",
];

test("case-reasoning facade exposes the same public API as the global object", () => {
  for (const name of PUBLIC_FUNCTIONS) {
    assert.equal(typeof facade[name], "function", `${name} is exported`);
    assert.equal(facade.TimelineCaseReasoning[name], facade[name], `${name} matches the global`);
  }
  assert.ok(Object.isFrozen(facade.TimelineCaseReasoning));
  assert.ok(facade.ANALYTIC_METHODS.length > 0);
  assert.ok(facade.STANDARDS_BASELINE.length > 0);
});

test("case-reasoning facade keeps internal helpers private", () => {
  for (const name of ["text", "idList", "indexReasoning", "detectCycles"]) {
    assert.equal(name in facade, false, `${name} stays internal`);
  }
});
