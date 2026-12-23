/**
 * Forensic case reasoning validation and dependency ordering
 * Normalizes reasoning records, validates integrity, traces dependencies.
 *
 * The implementation lives in `./case-reasoning/`; this module keeps the public API stable.
 */

import {
  collectAssertionCitations,
  competingHypothesisMatrix,
  identityCandidateEvidenceAssessments,
  summarizeSupport,
  traceDependencies,
} from "./case-reasoning/analysis.ts";
import {
  ANALYTIC_METHODS,
  ASSUMPTION_STATUSES,
  analyticMethod,
  CITATION_LOCATOR_TYPES,
  CITATION_RELATIONS,
  COLLECTION_TYPES,
  EDGE_PREDICATES,
  ENQUIRY_STATUSES,
  ENQUIRY_TEST_TYPES,
  HYPOTHESIS_KINDS,
  IDENTITY_CANDIDATE_SCOPES,
  INDICATOR_STATES,
  INFORMATION_FINDINGS,
  QUESTION_STATUSES,
  STAGE_ORDER,
  STANDARDS_BASELINE,
} from "./case-reasoning/catalog.ts";
import {
  dependencyIds,
  normalizeCitationLocator,
  normalizeEdge,
  normalizeReasoning,
  normalizeRecord,
  recordsOf,
} from "./case-reasoning/normalize.ts";
import {
  methodologyReview,
  orderedRecords,
  validateReasoning,
} from "./case-reasoning/validation.ts";

export {
  collectAssertionCitations,
  competingHypothesisMatrix,
  type IdentityCandidateEvidenceAssessment,
  identityCandidateEvidenceAssessments,
  summarizeSupport,
  traceDependencies,
} from "./case-reasoning/analysis.ts";
export { ANALYTIC_METHODS, analyticMethod, STANDARDS_BASELINE } from "./case-reasoning/catalog.ts";
export {
  dependencyIds,
  normalizeCitationLocator,
  normalizeEdge,
  normalizeReasoning,
  normalizeRecord,
  recordsOf,
} from "./case-reasoning/normalize.ts";
export {
  methodologyReview,
  orderedRecords,
  validateReasoning,
} from "./case-reasoning/validation.ts";

const TimelineCaseReasoningObj = {
  STAGE_ORDER,
  COLLECTION_TYPES,
  EDGE_PREDICATES,
  CITATION_RELATIONS,
  CITATION_LOCATOR_TYPES,
  HYPOTHESIS_KINDS,
  IDENTITY_CANDIDATE_SCOPES,
  ASSUMPTION_STATUSES,
  QUESTION_STATUSES,
  ENQUIRY_STATUSES,
  ENQUIRY_TEST_TYPES,
  INDICATOR_STATES,
  INFORMATION_FINDINGS,
  ANALYTIC_METHODS,
  STANDARDS_BASELINE,
  normalizeCitationLocator,
  normalizeRecord,
  normalizeEdge,
  normalizeReasoning,
  recordsOf,
  dependencyIds,
  traceDependencies,
  summarizeSupport,
  collectAssertionCitations,
  competingHypothesisMatrix,
  identityCandidateEvidenceAssessments,
  methodologyReview,
  analyticMethod,
  validateReasoning,
  orderedRecords,
} as const;

export const TimelineCaseReasoning = Object.freeze(TimelineCaseReasoningObj);
