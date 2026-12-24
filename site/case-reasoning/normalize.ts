/**
 * Normalizes raw reasoning records, edges and citation locators.
 */

import {
  ASSUMPTION_STATUSES,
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
} from "./catalog.ts";
import { idList, normalizedStatus, text, wholeNumber } from "./values.ts";

export function normalizeCitationLocator(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const type = CITATION_LOCATOR_TYPES.find((value) => value === obj.type) ?? "";
  if (!type) return null;
  const locator: Record<string, unknown> = { type };
  const label = text(obj.label, 500);
  if (label) locator.label = label;

  if (type === "page") {
    const page = wholeNumber(obj.page ?? obj.start, 1);
    if (page === null) return null;
    locator.page = page;
    const pageEnd = wholeNumber(obj.pageEnd ?? obj.end, 1);
    if (pageEnd !== null && pageEnd >= page) locator.pageEnd = pageEnd;
  } else if (type === "bates") {
    const value = text(obj.value ?? obj.bates, 500);
    if (!value) return null;
    locator.value = value;
    const endValue = text(obj.endValue ?? obj.batesEnd, 500);
    if (endValue) locator.endValue = endValue;
  } else if (type === "paragraph") {
    const value = text(obj.value ?? obj.paragraph, 500);
    if (!value) return null;
    locator.value = value;
  } else if (type === "line") {
    const lineStart = wholeNumber(obj.lineStart ?? obj.start, 1);
    if (lineStart === null) return null;
    locator.lineStart = lineStart;
    const lineEnd = wholeNumber(obj.lineEnd ?? obj.end, 1);
    if (lineEnd !== null && lineEnd >= lineStart) locator.lineEnd = lineEnd;
  } else if (type === "time") {
    const startMs = wholeNumber(obj.startMs ?? obj.start, 0);
    if (startMs === null) return null;
    locator.startMs = startMs;
    const endMs = wholeNumber(obj.endMs ?? obj.end, 0);
    if (endMs !== null && endMs >= startMs) locator.endMs = endMs;
  } else {
    const value = text(obj.value ?? obj.pointer ?? obj.key ?? obj.fragment, 4000);
    if (!value) return null;
    locator.value = value;
  }
  return locator;
}

export function normalizeRecord(raw: unknown, type: string, index: number = 0) {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const id = text(obj.id, 160) || `${type}-${index + 1}`;
  const base = {
    id,
    type,
    text: text(obj.text ?? obj.title ?? obj.description, 12000),
    status: normalizedStatus(obj.status),
    rationale: text(obj.rationale, 12000),
    limitations: text(obj.limitations, 12000),
    authorEntityId: text(obj.authorEntityId ?? obj.recordedByEntityId, 160),
    createdAt: text(obj.createdAt, 80),
    modifiedAt: text(obj.modifiedAt, 80),
    auditRefs: idList(obj.auditRefs),
    sourceIds: idList(obj.sourceIds),
    inputIds: idList(obj.inputIds),
    supersedesIds: idList(obj.supersedesIds ?? obj.supersedes),
    supersededByIds: idList(obj.supersededByIds ?? obj.supersededBy),
    questionIds: idList(obj.questionIds),
    assumptionIds: idList(obj.assumptionIds),
  };

  const record: typeof base & Record<string, unknown> = base;

  if (type === "assumption") {
    const status = text(obj.status, 80);
    record.status = ASSUMPTION_STATUSES.find((value) => value === status) ?? "open";
    record.hypothesisIds = idList(obj.hypothesisIds);
    record.propositionIds = idList(obj.propositionIds);
    record.basisIds = idList(obj.basisIds ?? obj.inputIds);
  } else if (type === "question") {
    const status = text(obj.status, 80);
    record.status = QUESTION_STATUSES.find((value) => value === status) ?? "open";
    record.hypothesisIds = idList(obj.hypothesisIds);
    record.propositionIds = idList(obj.propositionIds);
    record.answerAssertionIds = idList(obj.answerAssertionIds);
  } else if (type === "lineOfEnquiry") {
    const status = text(obj.status, 80);
    record.status = ENQUIRY_STATUSES.find((value) => value === status) ?? "proposed";
    const testType = text(obj.testType, 80);
    record.testType = ENQUIRY_TEST_TYPES.find((value) => value === testType) ?? "discover";
    record.questionIds = idList(obj.questionIds);
    record.hypothesisIds = idList(obj.hypothesisIds);
    record.propositionIds = idList(obj.propositionIds);
    record.targetIds = idList(obj.targetIds);
    record.resultIds = idList(obj.resultIds);
    record.expectedDiscriminator = text(obj.expectedDiscriminator ?? obj.expectedResult, 12000);
  } else if (type === "indicator") {
    const state = text(obj.state, 80);
    record.state = INDICATOR_STATES.find((value) => value === state) ?? "unknown";
    record.hypothesisIds = idList(obj.hypothesisIds);
    record.propositionIds = idList(obj.propositionIds);
    record.observationIds = idList(obj.observationIds);
    record.temporalScope =
      obj.temporalScope && typeof obj.temporalScope === "object"
        ? structuredClone(obj.temporalScope)
        : null;
  } else if (type === "informationReview") {
    const finding = text(obj.finding, 80);
    record.finding = INFORMATION_FINDINGS.find((value) => value === finding) ?? "unknown";
    record.targetIds = idList(obj.targetIds);
    record.methodId = text(obj.methodId, 160) || "quality-of-information-check";
  } else if (type === "citation") {
    record.assertionId = text(obj.assertionId, 160);
    record.evidenceId = text(obj.evidenceId, 160);
    record.evidenceIds = record.evidenceId ? [record.evidenceId] : [];
    record.relation =
      CITATION_RELATIONS.find((relation) => relation === obj.relation) ?? "mentions";
    record.locator = normalizeCitationLocator(obj.locator);
    record.excerpt = text(obj.excerpt, 24000);
    record.analystNote = text(obj.analystNote ?? obj.note, 12000);
    record.linkageConfidence = text(obj.linkageConfidence ?? obj.confidence, 80);
  } else if (type === "observation") {
    record.evidenceIds = idList(obj.evidenceIds);
    record.itemIds = idList(obj.itemIds ?? (obj.itemId ? [obj.itemId] : []));
    record.relationshipIds = idList(
      obj.relationshipIds ?? (obj.relationshipId ? [obj.relationshipId] : []),
    );
    record.placeIds = idList(obj.placeIds ?? (obj.placeId ? [obj.placeId] : []));
    record.entityIds = idList(obj.entityIds ?? (obj.entityId ? [obj.entityId] : []));
    record.trajectoryIds = idList(
      obj.trajectoryIds ?? (obj.trajectoryId ? [obj.trajectoryId] : []),
    );
    record.methodId = text(obj.methodId, 160);
    record.temporalScope =
      obj.temporalScope && typeof obj.temporalScope === "object"
        ? structuredClone(obj.temporalScope)
        : null;
  } else if (type === "assertion") {
    record.citationIds = idList(obj.citationIds);
    record.itemIds = idList(obj.itemIds ?? (obj.itemId ? [obj.itemId] : []));
    record.issueIds = idList(obj.issueIds);
  } else if (type === "hypothesis") {
    record.observationIds = idList(obj.observationIds);
    record.assertionIds = idList(obj.assertionIds);
    record.assessment = text(obj.assessment, 80) || "open";
    const hypothesisKind = text(obj.hypothesisKind ?? obj.kind, 80);
    record.hypothesisKind = HYPOTHESIS_KINDS.find((value) => value === hypothesisKind) ?? "general";
    record.alternativeGroupId = text(obj.alternativeGroupId, 160);
    record.unknownEntityId = text(obj.unknownEntityId, 160);
    record.candidateEntityId = text(obj.candidateEntityId, 160);
    const candidateScope = text(obj.candidateScope, 80);
    record.candidateScope =
      IDENTITY_CANDIDATE_SCOPES.find((value) => value === candidateScope) ??
      (record.candidateEntityId ? "entity" : "");
  } else if (type === "proposition") {
    record.assertionIds = idList(obj.assertionIds);
    record.level = text(obj.level, 80);
    record.alternativeGroupId = text(obj.alternativeGroupId, 160);
  } else if (type === "analysis") {
    record.mode = text(obj.mode, 80) || "investigative";
    record.observationIds = idList(obj.observationIds);
    record.assertionIds = idList(obj.assertionIds);
    record.hypothesisIds = idList(obj.hypothesisIds);
    record.propositionIds = idList(obj.propositionIds);
    record.methodId = text(obj.methodId, 160);
    record.methodVersion = text(obj.methodVersion, 160);
    record.conditioningInformation = text(obj.conditioningInformation, 12000);
    record.reviewStatus = text(obj.reviewStatus, 80) || "unreviewed";
  } else if (type === "legalIssue") {
    record.authorityIds = idList(obj.authorityIds);
    record.ruleIds = idList(obj.ruleIds);
    record.assertionIds = idList(obj.assertionIds);
    record.analysisIds = idList(obj.analysisIds);
  } else if (type === "claim") {
    record.assertionIds = idList(obj.assertionIds);
    record.analysisIds = idList(obj.analysisIds);
    record.ruleIds = idList(obj.ruleIds);
    record.counterclaimIds = idList(obj.counterclaimIds);
  } else if (type === "thesis") {
    record.claimIds = idList(obj.claimIds);
    record.counterclaimIds = idList(obj.counterclaimIds);
  } else if (type === "review") {
    record.targetIds = idList(obj.targetIds);
    record.reviewerEntityId = text(obj.reviewerEntityId, 160);
    record.decision = text(obj.decision, 80) || "pending";
    record.reviewedAt = text(obj.reviewedAt, 80);
  }

  return record;
}

export type NormalizedRecord = NonNullable<ReturnType<typeof normalizeRecord>>;

export function normalizeCollection(value: unknown, type: string): NormalizedRecord[] {
  const source = Array.isArray(value) ? value : [];
  const seen = new Set<string>();
  const records: NormalizedRecord[] = [];
  source.forEach((raw, index) => {
    const record = normalizeRecord(raw, type, index);
    if (!record || seen.has(record.id)) return;
    seen.add(record.id);
    records.push(record);
  });
  return records;
}

export function normalizeEdge(raw: unknown, index: number = 0) {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const fromId = text(obj.fromId, 160);
  const toId = text(obj.toId, 160);
  if (!fromId || !toId) return null;
  const predicate = EDGE_PREDICATES.find((value) => value === obj.predicate) ?? "reliesOn";
  return {
    id: text(obj.id, 160) || `reasoning-edge-${index + 1}`,
    fromId,
    toId,
    predicate,
    rationale: text(obj.rationale, 12000),
    authorEntityId: text(obj.authorEntityId, 160),
    createdAt: text(obj.createdAt, 80),
    temporalScope:
      obj.temporalScope && typeof obj.temporalScope === "object"
        ? structuredClone(obj.temporalScope)
        : null,
  };
}

export type NormalizedEdge = NonNullable<ReturnType<typeof normalizeEdge>>;
export type ReasoningCollection = keyof typeof COLLECTION_TYPES;
export type NormalizedReasoning = Record<ReasoningCollection, NormalizedRecord[]> & {
  edges: NormalizedEdge[];
};

export function normalizeReasoning(raw: unknown): NormalizedReasoning {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const result: NormalizedReasoning = {
    observations: normalizeCollection(source.observations, COLLECTION_TYPES.observations),
    citations: normalizeCollection(source.citations, COLLECTION_TYPES.citations),
    assertions: normalizeCollection(source.assertions, COLLECTION_TYPES.assertions),
    assumptions: normalizeCollection(source.assumptions, COLLECTION_TYPES.assumptions),
    questions: normalizeCollection(source.questions, COLLECTION_TYPES.questions),
    hypotheses: normalizeCollection(source.hypotheses, COLLECTION_TYPES.hypotheses),
    propositions: normalizeCollection(source.propositions, COLLECTION_TYPES.propositions),
    linesOfEnquiry: normalizeCollection(source.linesOfEnquiry, COLLECTION_TYPES.linesOfEnquiry),
    indicators: normalizeCollection(source.indicators, COLLECTION_TYPES.indicators),
    informationReviews: normalizeCollection(
      source.informationReviews,
      COLLECTION_TYPES.informationReviews,
    ),
    analyses: normalizeCollection(source.analyses, COLLECTION_TYPES.analyses),
    legalIssues: normalizeCollection(source.legalIssues, COLLECTION_TYPES.legalIssues),
    claims: normalizeCollection(source.claims, COLLECTION_TYPES.claims),
    theses: normalizeCollection(source.theses, COLLECTION_TYPES.theses),
    reviews: normalizeCollection(source.reviews, COLLECTION_TYPES.reviews),
    edges: [],
  };
  const seenEdges = new Set<string>();
  (Array.isArray(source.edges) ? source.edges : []).forEach((rawEdge, index) => {
    const edge = normalizeEdge(rawEdge, index);
    if (!edge || seenEdges.has(edge.id)) return;
    seenEdges.add(edge.id);
    result.edges.push(edge);
  });
  return result;
}

export function recordsOf(reasoning: unknown): NormalizedRecord[] {
  const normalized = normalizeReasoning(reasoning);
  const records: NormalizedRecord[] = [];
  for (const collection of Object.keys(COLLECTION_TYPES) as ReasoningCollection[]) {
    records.push(...normalized[collection]);
  }
  return records;
}

export function dependencyIds(record: Record<string, unknown>): string[] {
  const fields = [
    "sourceIds",
    "inputIds",
    "supersedesIds",
    "questionIds",
    "assumptionIds",
    "evidenceIds",
    "citationIds",
    "itemIds",
    "issueIds",
    "observationIds",
    "assertionIds",
    "hypothesisIds",
    "propositionIds",
    "authorityIds",
    "ruleIds",
    "analysisIds",
    "claimIds",
    "targetIds",
    "basisIds",
    "answerAssertionIds",
    "resultIds",
    "itemIds",
    "relationshipIds",
    "placeIds",
    "entityIds",
  ];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const field of fields) {
    for (const id of idList(record[field])) {
      if (id === record.id || seen.has(id)) continue;
      seen.add(id);
      result.push(id);
    }
  }
  for (const field of ["unknownEntityId", "candidateEntityId"]) {
    const id = text(record[field], 160);
    if (!id || id === record.id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}
