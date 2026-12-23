/**
 * Reasoning vocabularies, analytic methods and the standards baseline.
 */

import { text } from "./values.ts";

export const STAGE_ORDER = Object.freeze([
  "observation",
  "citation",
  "assertion",
  "assumption",
  "question",
  "hypothesis",
  "proposition",
  "lineOfEnquiry",
  "indicator",
  "informationReview",
  "analysis",
  "legalIssue",
  "claim",
  "thesis",
  "review",
] as const);

export const COLLECTION_TYPES = Object.freeze({
  observations: "observation",
  citations: "citation",
  assertions: "assertion",
  assumptions: "assumption",
  questions: "question",
  hypotheses: "hypothesis",
  propositions: "proposition",
  linesOfEnquiry: "lineOfEnquiry",
  indicators: "indicator",
  informationReviews: "informationReview",
  analyses: "analysis",
  legalIssues: "legalIssue",
  claims: "claim",
  theses: "thesis",
  reviews: "review",
} as const);

export const EDGE_PREDICATES = Object.freeze([
  "producedObservation",
  "supports",
  "contradicts",
  "contextualizes",
  "impeaches",
  "mentions",
  "explains",
  "evaluates",
  "reliesOn",
  "appliesRule",
  "definesRule",
  "governs",
  "opposes",
  "supersedes",
] as const);

export const SUPPORT_PREDICATES = new Set([
  "supports",
  "reliesOn",
  "explains",
  "evaluates",
  "appliesRule",
  "definesRule",
  "governs",
  "producedObservation",
]);
export const CONTRADICTION_PREDICATES = new Set(["contradicts", "impeaches", "opposes"]);
export const CITATION_RELATIONS = Object.freeze([
  "supports",
  "contradicts",
  "contextualizes",
  "impeaches",
  "mentions",
] as const);
export const HYPOTHESIS_KINDS = Object.freeze([
  "general",
  "identity",
  "causal",
  "sequence",
  "source",
] as const);
export const IDENTITY_CANDIDATE_SCOPES = Object.freeze(["entity", "none-known"] as const);
export const ASSUMPTION_STATUSES = Object.freeze([
  "open",
  "supported",
  "challenged",
  "rejected",
] as const);
export const QUESTION_STATUSES = Object.freeze(["open", "answered", "deferred"] as const);
export const ENQUIRY_STATUSES = Object.freeze([
  "proposed",
  "active",
  "completed",
  "deferred",
  "not-pursued",
] as const);
export const ENQUIRY_TEST_TYPES = Object.freeze([
  "discover",
  "discriminate",
  "corroborate",
  "falsify",
] as const);
export const INDICATOR_STATES = Object.freeze(["unknown", "observed", "absent"] as const);
export const INFORMATION_FINDINGS = Object.freeze([
  "corroborated",
  "uncorroborated",
  "conflicted",
  "limited",
  "unknown",
] as const);

export const CITATION_LOCATOR_TYPES = Object.freeze([
  "page",
  "bates",
  "paragraph",
  "line",
  "time",
  "json-pointer",
  "record-key",
  "uri-fragment",
] as const);

export const ANALYTIC_METHODS = Object.freeze([
  Object.freeze({
    id: "ach",
    name: "Analysis of Competing Hypotheses",
    family: "diagnostic",
    source: "CIA Tradecraft Primer",
    sourceUrl: "https://www.cia.gov/resources/csi/books-monographs/a-tradecraft-primer/",
    purpose:
      "compare the same evidence across reasonable alternative hypotheses, emphasizing inconsistency and diagnostic evidence",
  }),
  Object.freeze({
    id: "key-assumptions-check",
    name: "Key Assumptions Check",
    family: "diagnostic",
    source: "CIA Tradecraft Primer",
    sourceUrl: "https://www.cia.gov/resources/csi/books-monographs/a-tradecraft-primer/",
    purpose:
      "make assumptions explicit and challenge whether they remain necessary and well founded",
  }),
  Object.freeze({
    id: "quality-of-information-check",
    name: "Quality of Information Check",
    family: "diagnostic",
    source: "CIA Tradecraft Primer",
    sourceUrl: "https://www.cia.gov/resources/csi/books-monographs/a-tradecraft-primer/",
    purpose:
      "review source strengths, weaknesses, corroboration, and information gaps without collapsing them to a truth score",
  }),
  Object.freeze({
    id: "indicators-signposts",
    name: "Indicators or Signposts",
    family: "diagnostic",
    source: "CIA Tradecraft Primer",
    sourceUrl: "https://www.cia.gov/resources/csi/books-monographs/a-tradecraft-primer/",
    purpose:
      "state observable developments that would support, contradict, or change an analytical hypothesis",
  }),
  Object.freeze({
    id: "devils-advocacy",
    name: "Devil's Advocacy",
    family: "contrarian",
    source: "CIA Tradecraft Primer",
    sourceUrl: "https://www.cia.gov/resources/csi/books-monographs/a-tradecraft-primer/",
    purpose: "construct a serious challenge to a prevailing analytical view",
  }),
  Object.freeze({
    id: "what-if",
    name: "What If? Analysis",
    family: "contrarian",
    source: "CIA Tradecraft Primer",
    sourceUrl: "https://www.cia.gov/resources/csi/books-monographs/a-tradecraft-primer/",
    purpose: "test consequences and warning signs for an outcome that may otherwise be dismissed",
  }),
  Object.freeze({
    id: "reasonable-lines-of-enquiry",
    name: "Reasonable lines of enquiry",
    family: "investigative",
    source: "College of Policing investigation guidance",
    sourceUrl: "https://www.college.police.uk/app/investigation/investigation-process",
    purpose:
      "record and pursue proportionate enquiries that gather material pointing both toward and away from a hypothesis or suspect",
  }),
  Object.freeze({
    id: "alternative-propositions",
    name: "Alternative propositions",
    family: "forensic-interpretation",
    source: "ISO 21043-4:2025",
    sourceUrl: "https://www.iso.org/standard/72039.html",
    purpose:
      "interpret observations against alternative propositions relevant to the decision question",
  }),
]);

export function analyticMethod(methodId: unknown) {
  const id = text(methodId, 160);
  return ANALYTIC_METHODS.find((method) => method.id === id) ?? null;
}

export const STANDARDS_BASELINE = Object.freeze([
  Object.freeze({
    id: "iso-21043-1",
    edition: "2025",
    status: "published",
    scope: "forensic vocabulary",
  }),
  Object.freeze({
    id: "iso-21043-2",
    edition: "2018",
    status: "published-revision-in-progress",
    scope: "recognition, recording, collection, transport and storage of items",
  }),
  Object.freeze({
    id: "iso-21043-3",
    edition: "2025",
    status: "published",
    scope: "forensic analysis",
  }),
  Object.freeze({
    id: "iso-21043-4",
    edition: "2025",
    status: "published",
    scope: "forensic interpretation",
  }),
  Object.freeze({
    id: "iso-21043-5",
    edition: "2025",
    status: "published",
    scope: "forensic reporting",
  }),
  Object.freeze({
    id: "iso-iec-27037",
    edition: "2012",
    status: "published",
    scope: "digital evidence identification, collection, acquisition and preservation",
  }),
  Object.freeze({
    id: "iso-iec-27041",
    edition: "2015",
    status: "published",
    scope: "suitability and adequacy of incident investigative methods",
  }),
  Object.freeze({
    id: "iso-iec-27042",
    edition: "2015",
    status: "published",
    scope: "digital evidence analysis and interpretation",
  }),
  Object.freeze({
    id: "iso-iec-27043",
    edition: "2015",
    status: "published-under-review",
    scope: "incident investigation principles and processes",
  }),
  Object.freeze({
    id: "case-uco",
    edition: "1.x",
    status: "community-standard",
    scope: "cyber-investigation representation and provenance",
  }),
  Object.freeze({
    id: "w3c-prov-o",
    edition: "2013",
    status: "recommendation",
    scope: "generic provenance",
  }),
]);
