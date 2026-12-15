/**
 * Forensic case reasoning validation and dependency ordering
 * Normalizes reasoning records, validates integrity, traces dependencies
 */

const STAGE_ORDER = Object.freeze([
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

const COLLECTION_TYPES = Object.freeze({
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

const EDGE_PREDICATES = Object.freeze([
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

const SUPPORT_PREDICATES = new Set([
  "supports",
  "reliesOn",
  "explains",
  "evaluates",
  "appliesRule",
  "definesRule",
  "governs",
  "producedObservation",
]);
const CONTRADICTION_PREDICATES = new Set(["contradicts", "impeaches", "opposes"]);
const CITATION_RELATIONS = Object.freeze([
  "supports",
  "contradicts",
  "contextualizes",
  "impeaches",
  "mentions",
] as const);
const HYPOTHESIS_KINDS = Object.freeze([
  "general",
  "identity",
  "causal",
  "sequence",
  "source",
] as const);
const IDENTITY_CANDIDATE_SCOPES = Object.freeze(["entity", "none-known"] as const);
const ASSUMPTION_STATUSES = Object.freeze(["open", "supported", "challenged", "rejected"] as const);
const QUESTION_STATUSES = Object.freeze(["open", "answered", "deferred"] as const);
const ENQUIRY_STATUSES = Object.freeze([
  "proposed",
  "active",
  "completed",
  "deferred",
  "not-pursued",
] as const);
const ENQUIRY_TEST_TYPES = Object.freeze([
  "discover",
  "discriminate",
  "corroborate",
  "falsify",
] as const);
const INDICATOR_STATES = Object.freeze(["unknown", "observed", "absent"] as const);
const INFORMATION_FINDINGS = Object.freeze([
  "corroborated",
  "uncorroborated",
  "conflicted",
  "limited",
  "unknown",
] as const);

const CITATION_LOCATOR_TYPES = Object.freeze([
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

function text(value: unknown, max: number = 5000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function idList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    const id = text(item, 160);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

function normalizedStatus(value: unknown): string {
  return text(value, 80) || "unassessed";
}

function wholeNumber(value: unknown, minimum: number = 0): number | null {
  if (value === "" || value === null || value === undefined) return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number >= minimum ? number : null;
}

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

type NormalizedRecord = NonNullable<ReturnType<typeof normalizeRecord>>;

function normalizeCollection(value: unknown, type: string): NormalizedRecord[] {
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

type NormalizedEdge = NonNullable<ReturnType<typeof normalizeEdge>>;
type ReasoningCollection = keyof typeof COLLECTION_TYPES;
type NormalizedReasoning = Record<ReasoningCollection, NormalizedRecord[]> & {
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

function indexReasoning(reasoning: unknown, externalIds: unknown[] = []) {
  const normalized = normalizeReasoning(reasoning);
  const records = recordsOf(normalized);
  const recordById = new Map(records.map((record) => [record.id, record]));
  const knownIds = new Set([...recordById.keys(), ...idList(externalIds)]);
  return { normalized, records, recordById, knownIds };
}

function hypothesisCell(
  evidenceId: string,
  hypothesis: Record<string, unknown>,
  normalized: Record<string, unknown>,
) {
  const edges = (normalized.edges as Record<string, unknown>[]).filter(
    (edge) => edge.fromId === evidenceId && edge.toId === hypothesis.id,
  );
  const predicates = new Set<string>(edges.map((edge) => String(edge.predicate ?? "")));
  const supports = [...predicates].some((predicate) => SUPPORT_PREDICATES.has(predicate));
  const contradicts = [...predicates].some((predicate) => CONTRADICTION_PREDICATES.has(predicate));
  const explicitlyLinked =
    (hypothesis.observationIds as string[] | undefined)?.includes(evidenceId) ||
    (hypothesis.assertionIds as string[] | undefined)?.includes(evidenceId) ||
    (hypothesis.inputIds as string[] | undefined)?.includes(evidenceId);
  let assessment = "unknown";
  if (supports && contradicts) assessment = "mixed";
  else if (contradicts) assessment = "contradicts";
  else if (supports) assessment = "supports";
  else if (predicates.size > 0 || explicitlyLinked) assessment = "contextual";

  return {
    hypothesisId: hypothesis.id,
    assessment,
    edgeIds: edges.map((edge) => edge.id).sort(),
  };
}

export interface IdentityCandidateEvidenceAssessment {
  readonly unknownEntityId: string;
  readonly candidateEntityId: string;
  readonly hypothesisId: string;
  readonly alternativeGroupId: string;
  readonly assessment: "consistent" | "contradicts";
  readonly reason: string;
  readonly recordIds: readonly string[];
}

function evidenceReferenceIds(record: Record<string, any> | undefined): readonly string[] {
  if (!record) return Object.freeze([]);
  return Object.freeze(
    [
      record.id,
      ...(record.sourceIds ?? []),
      ...(record.inputIds ?? []),
      ...(record.evidenceIds ?? []),
      ...(record.citationIds ?? []),
      ...(record.assertionId ? [record.assertionId] : []),
      ...(record.evidenceId ? [record.evidenceId] : []),
    ]
      .map((id) => text(id, 160))
      .filter(Boolean),
  );
}

function expandedEvidenceReferenceIds(
  record: Record<string, any> | undefined,
  recordsById: ReadonlyMap<string, Record<string, any>>,
): readonly string[] {
  const direct = evidenceReferenceIds(record);
  return Object.freeze(
    [
      ...new Set([...direct, ...direct.flatMap((id) => evidenceReferenceIds(recordsById.get(id)))]),
    ].sort(),
  );
}

export function competingHypothesisMatrix(reasoning: any, alternativeGroupId: unknown) {
  const normalized = normalizeReasoning(reasoning);
  const groupId = text(alternativeGroupId, 160);
  const hypotheses = normalized.hypotheses
    .filter((hypothesis: any) => hypothesis.alternativeGroupId === groupId)
    .sort((left: any, right: any) => left.id.localeCompare(right.id));
  const hypothesisIds = new Set(hypotheses.map((hypothesis: any) => hypothesis.id));

  const evidenceCandidates = [
    ...normalized.observations,
    ...normalized.assertions,
    ...normalized.citations,
  ];
  const evidence = evidenceCandidates
    .filter((record: any) => {
      if (
        hypotheses.some(
          (hypothesis: any) =>
            hypothesis.observationIds?.includes(record.id) ||
            hypothesis.assertionIds?.includes(record.id) ||
            hypothesis.inputIds?.includes(record.id),
        )
      ) {
        return true;
      }
      return normalized.edges.some(
        (edge: any) => edge.fromId === record.id && hypothesisIds.has(edge.toId),
      );
    })
    .sort((left: any, right: any) => left.id.localeCompare(right.id));

  return {
    alternativeGroupId: groupId,
    hypotheses,
    evidenceRows: evidence.map((record: any) => ({
      evidenceId: record.id,
      evidenceType: record.type,
      cells: hypotheses.map((hypothesis: any) => hypothesisCell(record.id, hypothesis, normalized)),
    })),
  };
}

export function identityCandidateEvidenceAssessments(
  reasoning: any,
): readonly IdentityCandidateEvidenceAssessment[] {
  const normalized = normalizeReasoning(reasoning);
  const evidenceById = new Map<string, Record<string, any>>(
    [...normalized.observations, ...normalized.assertions, ...normalized.citations].map(
      (record: Record<string, any>) => [record.id, record],
    ),
  );
  const groups = new Map<string, ReturnType<typeof competingHypothesisMatrix>>();
  const assessments: IdentityCandidateEvidenceAssessment[] = [];

  for (const hypothesis of normalized.hypotheses) {
    if (
      hypothesis.hypothesisKind !== "identity" ||
      typeof hypothesis.unknownEntityId !== "string" ||
      !hypothesis.unknownEntityId ||
      typeof hypothesis.candidateEntityId !== "string" ||
      !hypothesis.candidateEntityId ||
      typeof hypothesis.alternativeGroupId !== "string" ||
      !hypothesis.alternativeGroupId
    ) {
      continue;
    }
    let matrix = groups.get(hypothesis.alternativeGroupId);
    if (!matrix) {
      matrix = competingHypothesisMatrix(normalized, hypothesis.alternativeGroupId);
      groups.set(hypothesis.alternativeGroupId, matrix);
    }
    const evidence = matrix.evidenceRows
      .map((row: any) => ({
        row,
        cell: row.cells.find((cell: any) => cell.hypothesisId === hypothesis.id),
      }))
      .filter(
        ({ cell }: any) =>
          cell && ["supports", "contradicts", "mixed"].includes(String(cell.assessment)),
      );
    if (!evidence.length) continue;

    const contradicting = evidence.filter(({ cell }: any) =>
      ["contradicts", "mixed"].includes(String(cell.assessment)),
    );
    const supporting = evidence.filter(({ cell }: any) =>
      ["supports", "mixed"].includes(String(cell.assessment)),
    );
    const recordIds = [
      ...new Set(
        evidence.flatMap(({ row, cell }: any) => [
          ...expandedEvidenceReferenceIds(evidenceById.get(row.evidenceId), evidenceById),
          ...(cell.edgeIds ?? []),
        ]),
      ),
    ].sort();
    const assessment = contradicting.length ? "contradicts" : "consistent";
    const reason = contradicting.length
      ? supporting.length
        ? `Explicit reasoning records both supporting and contradicting evidence for ${hypothesis.text || hypothesis.id}; contradiction is retained in the categorical comparison.`
        : `Explicit reasoning records contradicting evidence for ${hypothesis.text || hypothesis.id}.`
      : `Explicit reasoning records supporting evidence for ${hypothesis.text || hypothesis.id}.`;
    assessments.push(
      Object.freeze({
        unknownEntityId: hypothesis.unknownEntityId,
        candidateEntityId: hypothesis.candidateEntityId,
        hypothesisId: hypothesis.id,
        alternativeGroupId: hypothesis.alternativeGroupId,
        assessment,
        reason,
        recordIds: Object.freeze(recordIds),
      }),
    );
  }

  return Object.freeze(
    assessments.sort(
      (left, right) =>
        left.unknownEntityId.localeCompare(right.unknownEntityId) ||
        left.candidateEntityId.localeCompare(right.candidateEntityId) ||
        left.hypothesisId.localeCompare(right.hypothesisId),
    ),
  );
}

function incomingEdges(id: string, normalized: Record<string, any>): Record<string, any>[] {
  return normalized.edges.filter((edge: any) => edge.toId === id);
}

export function traceDependencies(id: unknown, reasoning: any, options: any = {}) {
  const { normalized, recordById, knownIds } = indexReasoning(reasoning, [
    ...idList(options.externalIds),
    ...idList(options.entityIds),
  ]);
  if (!knownIds.has(String(id)))
    return { rootId: id, records: [], externalIds: [], edges: [], missingIds: [id] };

  const visited = new Set<string>();
  const tracedRecords: Record<string, any>[] = [];
  const tracedExternalIds = new Set<string>();
  const tracedEdges: Record<string, any>[] = [];
  const missingIds = new Set<string>();

  function visit(currentId: string) {
    if (visited.has(currentId)) return;
    visited.add(currentId);
    const record = recordById.get(currentId);
    if (!record) {
      if (knownIds.has(currentId)) tracedExternalIds.add(currentId);
      else missingIds.add(currentId);
      return;
    }

    tracedRecords.push(record);
    const deps = dependencyIds(record);
    for (const depId of deps) visit(depId);
    for (const edge of incomingEdges(currentId, normalized)) {
      tracedEdges.push(edge);
      visit(edge.fromId);
    }
  }

  visit(String(id));
  return {
    rootId: id,
    records: tracedRecords,
    externalIds: [...tracedExternalIds].sort(),
    edges: tracedEdges.sort((a, b) => a.id.localeCompare(b.id)),
    missingIds: [...missingIds].sort(),
  };
}

export function summarizeSupport(id: string, reasoning: any) {
  const normalized = normalizeReasoning(reasoning);
  const relevant = incomingEdges(id, normalized);
  return {
    supports: relevant.filter((edge) => SUPPORT_PREDICATES.has(edge.predicate)),
    contradicts: relevant.filter((edge) => CONTRADICTION_PREDICATES.has(edge.predicate)),
    contextual: relevant.filter(
      (edge) =>
        !SUPPORT_PREDICATES.has(edge.predicate) && !CONTRADICTION_PREDICATES.has(edge.predicate),
    ),
  };
}

export function collectAssertionCitations(id: string, reasoning: any) {
  const normalized = normalizeReasoning(reasoning);
  const assertion = normalized.assertions.find((record: any) => record.id === id);
  const linkedIds = new Set(idList(assertion?.citationIds));
  const citations = normalized.citations.filter(
    (citation: any) => citation.assertionId === id || linkedIds.has(citation.id),
  );
  return {
    supports: citations.filter((citation: any) => citation.relation === "supports"),
    contradicts: citations.filter((citation: any) =>
      ["contradicts", "impeaches"].includes(citation.relation),
    ),
    contextual: citations.filter((citation: any) =>
      ["contextualizes", "mentions"].includes(citation.relation),
    ),
  };
}

function detectCycles(records: Record<string, any>[], normalized: Record<string, any>): string[][] {
  const internal = new Set(records.map((record) => record.id));
  const graph = new Map(records.map((record) => [record.id, [] as string[]]));
  for (const record of records) {
    graph.get(record.id)!.push(...dependencyIds(record).filter((id) => internal.has(id)));
  }
  for (const edge of normalized.edges) {
    if (edge.predicate === "opposes") continue;
    if (internal.has(edge.fromId) && internal.has(edge.toId))
      graph.get(edge.toId)!.push(edge.fromId);
  }

  const active = new Set<string>();
  const complete = new Set<string>();
  const cycles: string[][] = [];

  function walk(id: string, path: string[]) {
    if (active.has(id)) {
      const start = path.indexOf(id);
      cycles.push([...path.slice(start), id]);
      return;
    }
    if (complete.has(id)) return;
    active.add(id);
    path.push(id);
    for (const dep of graph.get(id) || []) walk(dep, path);
    path.pop();
    active.delete(id);
    complete.add(id);
  }

  for (const id of graph.keys()) walk(id, []);
  return cycles;
}

interface ValidationFinding {
  severity: string;
  code: string;
  recordId: string;
  message: string;
}

export function validateReasoning(reasoning: any, options: any = {}): ValidationFinding[] {
  const { normalized, records, recordById, knownIds } = indexReasoning(reasoning, [
    ...idList(options.externalIds),
    ...idList(options.entityIds),
  ]);
  const findings: ValidationFinding[] = [];

  const add = (severity: string, code: string, recordId: string | undefined, message: string) =>
    findings.push({ severity, code, recordId: recordId || "", message });

  for (const record of records) {
    for (const depId of dependencyIds(record)) {
      if (!knownIds.has(depId))
        add("error", "broken-reference", record.id, `Reference ${depId} does not resolve.`);
    }

    if (record.type === "citation") {
      const assertion = recordById.get(text(record.assertionId, 160));
      if (!record.assertionId) {
        add(
          "error",
          "citation-assertion-missing",
          record.id,
          "Citation does not identify an assertion.",
        );
      } else if (!assertion) {
        add(
          "error",
          "citation-assertion-broken",
          record.id,
          `Citation assertion ${record.assertionId} does not resolve.`,
        );
      } else if (assertion.type !== "assertion") {
        add(
          "error",
          "citation-assertion-type",
          record.id,
          "Citation target is not a factual assertion.",
        );
      } else if (!idList(assertion.citationIds).includes(record.id)) {
        add(
          "warning",
          "citation-backlink-missing",
          record.id,
          "Assertion does not include this citation in citationIds.",
        );
      }
      if (!record.evidenceId)
        add(
          "error",
          "citation-evidence-missing",
          record.id,
          "Citation does not identify evidence.",
        );
      if (!record.locator)
        add(
          "warning",
          "citation-locator-missing",
          record.id,
          "Citation has no valid pinpoint locator.",
        );
    }
    if (record.type === "assertion") {
      for (const citationId of idList(record.citationIds)) {
        const citation = recordById.get(citationId);
        if (citation && citation.type !== "citation") {
          add(
            "error",
            "assertion-citation-type",
            record.id,
            `Reference ${citationId} is not a citation.`,
          );
        } else if (citation?.assertionId && citation.assertionId !== record.id) {
          add(
            "error",
            "citation-assertion-mismatch",
            record.id,
            `Citation ${citationId} points to assertion ${citation.assertionId}.`,
          );
        }
      }
    }

    if (record.type === "assumption") {
      if (idList(record.basisIds).length === 0 && record.inputIds.length === 0) {
        add(
          "warning",
          "assumption-basis-missing",
          record.id,
          "Assumption has no linked basis, evidence, or input record.",
        );
      }
      if (
        ["challenged", "rejected"].includes(record.status) &&
        !record.rationale &&
        !record.limitations
      ) {
        add(
          "warning",
          "assumption-challenge-rationale-missing",
          record.id,
          "Challenged or rejected assumptions should record rationale or limitations.",
        );
      }
    }
    if (record.type === "question") {
      if (record.status === "answered" && idList(record.answerAssertionIds).length === 0) {
        add(
          "warning",
          "answered-question-without-assertion",
          record.id,
          "Answered question has no linked answer assertion.",
        );
      }
      if (record.status === "deferred" && !record.rationale) {
        add(
          "warning",
          "deferred-question-rationale-missing",
          record.id,
          "Deferred question should record why it is not currently pursued.",
        );
      }
    }
    if (record.type === "lineOfEnquiry") {
      if (["deferred", "not-pursued"].includes(record.status) && !record.rationale) {
        add(
          "error",
          "enquiry-rationale-required",
          record.id,
          "Deferred or not-pursued line of enquiry requires a recorded rationale.",
        );
      }
      if (record.status === "completed" && idList(record.resultIds).length === 0) {
        add(
          "warning",
          "completed-enquiry-result-missing",
          record.id,
          "Completed line of enquiry has no linked result, observation, or assertion.",
        );
      }
      if (
        ["discriminate", "falsify"].includes(text(record.testType, 80)) &&
        idList(record.hypothesisIds).length === 0 &&
        idList(record.propositionIds).length === 0
      ) {
        add(
          "warning",
          "enquiry-alternative-target-missing",
          record.id,
          "Discriminating or falsification enquiry should identify the hypothesis or proposition it tests.",
        );
      }
    }
    if (record.type === "indicator") {
      if (
        ["observed", "absent"].includes(text(record.state, 80)) &&
        idList(record.observationIds).length === 0
      ) {
        add(
          "warning",
          "indicator-observation-missing",
          record.id,
          "Observed or absent indicator should link the observation establishing that state.",
        );
      }
    }
    if (record.type === "informationReview") {
      if (idList(record.targetIds).length === 0) {
        add(
          "error",
          "information-review-target-missing",
          record.id,
          "Information-quality review requires at least one target source, evidence, observation, or assertion.",
        );
      }
      if (
        ["conflicted", "limited"].includes(text(record.finding, 80)) &&
        !record.rationale &&
        !record.limitations
      ) {
        add(
          "warning",
          "information-review-limitation-missing",
          record.id,
          "Conflicted or limited information should record the reason or limitation.",
        );
      }
    }

    if (
      record.type === "hypothesis" &&
      [
        ...idList(record.observationIds),
        ...idList(record.assertionIds),
        ...idList(record.sourceIds),
        ...idList(record.inputIds),
      ].length === 0 &&
      incomingEdges(record.id, normalized).length === 0
    ) {
      add(
        "warning",
        "unsupported-hypothesis",
        record.id,
        "Hypothesis has no linked observations, assertions, sources, inputs, or analytical support edges.",
      );
    }
    if (record.type === "hypothesis" && record.hypothesisKind === "identity") {
      if (!record.unknownEntityId) {
        add(
          "error",
          "identity-unknown-missing",
          record.id,
          "Identity hypothesis must identify the unresolved entity being tested.",
        );
      }
      if (!record.alternativeGroupId) {
        add(
          "error",
          "identity-alternative-group-missing",
          record.id,
          "Identity hypothesis must belong to an alternative group.",
        );
      }
      if (record.candidateScope === "none-known") {
        if (record.candidateEntityId) {
          add(
            "error",
            "identity-none-known-has-candidate",
            record.id,
            "A none-known alternative must not identify a candidate entity.",
          );
        }
      } else if (!record.candidateEntityId) {
        add(
          "error",
          "identity-candidate-missing",
          record.id,
          "Identity hypothesis must identify a candidate entity or use candidateScope none-known.",
        );
      }
      if (
        record.unknownEntityId &&
        record.candidateEntityId &&
        record.unknownEntityId === record.candidateEntityId
      ) {
        add(
          "error",
          "identity-self-candidate",
          record.id,
          "An unresolved entity cannot be its own candidate identity hypothesis.",
        );
      }
    }
    if (
      record.type === "analysis" &&
      record.mode === "evaluative" &&
      idList(record.propositionIds).length < 2
    ) {
      add(
        "warning",
        "evaluative-alternatives-required",
        record.id,
        "Evaluative analysis should identify at least two alternative propositions.",
      );
    }
    if (record.type === "claim" && dependencyIds(record).length === 0) {
      add(
        "warning",
        "unsupported-claim",
        record.id,
        "Claim has no linked factual, analytical, rule, or source support.",
      );
    }
    if (record.type === "thesis" && idList(record.claimIds).length === 0) {
      add("warning", "unsupported-thesis", record.id, "Thesis has no linked claims.");
    }
    if (record.type === "legalIssue" && idList(record.ruleIds).length === 0) {
      add(
        "warning",
        "legal-rule-gap",
        record.id,
        "Legal issue has no linked rule or authority-derived rule.",
      );
    }
  }

  const identityGroups = new Map<string, Record<string, any>[]>();
  for (const hypothesis of normalized.hypotheses) {
    if (
      hypothesis.hypothesisKind !== "identity" ||
      typeof hypothesis.alternativeGroupId !== "string" ||
      !hypothesis.alternativeGroupId
    )
      continue;
    const group = identityGroups.get(hypothesis.alternativeGroupId) ?? [];
    group.push(hypothesis);
    identityGroups.set(hypothesis.alternativeGroupId, group);
  }
  for (const [groupId, hypotheses] of identityGroups) {
    const unknownIds = new Set(
      hypotheses.map((hypothesis) => hypothesis.unknownEntityId).filter(Boolean),
    );
    if (unknownIds.size > 1) {
      add(
        "error",
        "identity-group-mixed-unknowns",
        groupId,
        "Identity alternative group mixes hypotheses about different unresolved entities.",
      );
    }
    if (hypotheses.length < 2) {
      add(
        "warning",
        "identity-alternatives-required",
        groupId,
        "Identity analysis should retain at least two competing alternatives.",
      );
    }
    if (!hypotheses.some((hypothesis) => hypothesis.candidateScope === "none-known")) {
      add(
        "warning",
        "identity-open-world-alternative-missing",
        groupId,
        "Identity analysis has no explicit none-of-the-known-candidates alternative.",
      );
    }
  }

  for (const edge of normalized.edges) {
    if (!knownIds.has(edge.fromId))
      add("error", "broken-edge-source", edge.id, `Edge source ${edge.fromId} does not resolve.`);
    if (!knownIds.has(edge.toId))
      add("error", "broken-edge-target", edge.id, `Edge target ${edge.toId} does not resolve.`);
    if (edge.fromId === edge.toId)
      add("error", "self-edge", edge.id, "Analytical edge cannot point to itself.");
  }

  for (const cycle of detectCycles(records, normalized)) {
    add(
      "error",
      "provenance-cycle",
      cycle[0],
      `Analytical dependency cycle detected: ${cycle.join(" -> ")}`,
    );
  }

  return findings.sort(
    (a, b) =>
      a.severity.localeCompare(b.severity) ||
      a.recordId.localeCompare(b.recordId) ||
      a.code.localeCompare(b.code),
  );
}

export function methodologyReview(reasoning: any, options: any = {}) {
  const normalized = normalizeReasoning(reasoning);
  const findings = validateReasoning(reasoning, options);
  const alternativeGroups = new Map<string, Record<string, any>[]>();

  for (const hypothesis of normalized.hypotheses) {
    if (typeof hypothesis.alternativeGroupId !== "string" || !hypothesis.alternativeGroupId)
      continue;
    const group = alternativeGroups.get(hypothesis.alternativeGroupId) ?? [];
    group.push(hypothesis);
    alternativeGroups.set(hypothesis.alternativeGroupId, group);
  }

  const disconfirmingCoverage = [...alternativeGroups.entries()].map(
    ([alternativeGroupId, hypotheses]) => {
      const hypothesisIds = new Set(hypotheses.map((hypothesis) => hypothesis.id));
      const enquiries = normalized.linesOfEnquiry.filter(
        (enquiry) =>
          enquiry.status !== "deferred" &&
          enquiry.status !== "not-pursued" &&
          ["discriminate", "falsify"].includes(text(enquiry.testType, 80)) &&
          idList(enquiry.hypothesisIds).some((id) => hypothesisIds.has(id)),
      );
      const coveredHypothesisIds = new Set<string>();
      for (const enquiry of enquiries) {
        for (const hypothesisId of idList(enquiry.hypothesisIds)) {
          if (hypothesisIds.has(hypothesisId)) coveredHypothesisIds.add(hypothesisId);
        }
      }
      const missingHypothesisIds = [...hypothesisIds]
        .filter((hypothesisId) => !coveredHypothesisIds.has(hypothesisId))
        .sort();
      return {
        alternativeGroupId,
        hypothesisIds: [...hypothesisIds].sort(),
        enquiryIds: enquiries.map((enquiry: any) => enquiry.id).sort(),
        coveredHypothesisIds: [...coveredHypothesisIds].sort(),
        missingHypothesisIds,
        hasDisconfirmingTest: missingHypothesisIds.length === 0,
      };
    },
  );

  return {
    openQuestionIds: normalized.questions
      .filter((record: any) => record.status === "open")
      .map((record: any) => record.id)
      .sort(),
    assumptionIdsNeedingReview: normalized.assumptions
      .filter((record: any) => ["open", "challenged"].includes(record.status))
      .map((record: any) => record.id)
      .sort(),
    activeEnquiryIds: normalized.linesOfEnquiry
      .filter((record: any) => ["proposed", "active"].includes(record.status))
      .map((record: any) => record.id)
      .sort(),
    deferredEnquiryIds: normalized.linesOfEnquiry
      .filter((record: any) => ["deferred", "not-pursued"].includes(record.status))
      .map((record: any) => record.id)
      .sort(),
    unresolvedInformationReviewIds: normalized.informationReviews
      .filter((record: any) =>
        ["conflicted", "limited", "unknown"].includes(text(record.finding, 80)),
      )
      .map((record: any) => record.id)
      .sort(),
    unknownIndicatorIds: normalized.indicators
      .filter((record: any) => record.state === "unknown")
      .map((record: any) => record.id)
      .sort(),
    alternativeGroupsWithoutDisconfirmingTest: disconfirmingCoverage
      .filter((entry) => !entry.hasDisconfirmingTest)
      .map((entry) => entry.alternativeGroupId)
      .sort(),
    disconfirmingCoverage,
    validationFindings: findings,
  };
}

export function orderedRecords(reasoning: any): Record<string, any>[] {
  const normalized = normalizeReasoning(reasoning);
  const records = recordsOf(normalized);
  const rank = new Map(STAGE_ORDER.map((type, index) => [type, index]));
  const recordById = new Map(records.map((record) => [record.id, record]));
  const outgoing = new Map(records.map((record) => [record.id, new Set<string>()]));
  const indegree = new Map(records.map((record) => [record.id, 0]));

  const compare = (a: Record<string, any>, b: Record<string, any>) =>
    (rank.get(a.type) ?? 999) - (rank.get(b.type) ?? 999) || a.id.localeCompare(b.id);

  function link(prerequisiteId: string, dependentId: string) {
    if (
      prerequisiteId === dependentId ||
      !recordById.has(prerequisiteId) ||
      !recordById.has(dependentId)
    )
      return;
    const dependents = outgoing.get(prerequisiteId);
    if (dependents!.has(dependentId)) return;
    dependents!.add(dependentId);
    indegree.set(dependentId, indegree.get(dependentId)! + 1);
  }

  for (const record of records) {
    for (const dependencyId of dependencyIds(record)) link(dependencyId, record.id);
  }

  for (const edge of normalized.edges) {
    if (edge.predicate === "opposes") continue;
    if (edge.predicate === "supersedes") {
      link(edge.toId, edge.fromId);
    } else {
      link(edge.fromId, edge.toId);
    }
  }

  const ready = records.filter((record) => indegree.get(record.id) === 0).sort(compare);
  const ordered: Record<string, any>[] = [];

  while (ready.length) {
    const record = ready.shift()!;
    ordered.push(record);
    const dependents = [...outgoing.get(record.id)!].map((id) => recordById.get(id)!).sort(compare);
    for (const dependent of dependents) {
      const next = indegree.get(dependent.id)! - 1;
      indegree.set(dependent.id, next);
      if (next === 0) {
        ready.push(dependent);
        ready.sort(compare);
      }
    }
  }

  if (ordered.length !== records.length) {
    const emitted = new Set(ordered.map((record) => record.id));
    ordered.push(...records.filter((record) => !emitted.has(record.id)).sort(compare));
  }

  return ordered;
}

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
