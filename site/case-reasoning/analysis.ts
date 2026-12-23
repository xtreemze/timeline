/**
 * Dependency tracing, support summaries and evidence assessment.
 */

import { CONTRADICTION_PREDICATES, SUPPORT_PREDICATES } from "./catalog.ts";
import { dependencyIds, normalizeReasoning, recordsOf } from "./normalize.ts";
import { idList, text } from "./values.ts";

export function indexReasoning(reasoning: unknown, externalIds: unknown[] = []) {
  const normalized = normalizeReasoning(reasoning);
  const records = recordsOf(normalized);
  const recordById = new Map(records.map((record) => [record.id, record]));
  const knownIds = new Set([...recordById.keys(), ...idList(externalIds)]);
  return { normalized, records, recordById, knownIds };
}

export function hypothesisCell(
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

export function evidenceReferenceIds(record: Record<string, any> | undefined): readonly string[] {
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

export function expandedEvidenceReferenceIds(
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

export function incomingEdges(id: string, normalized: Record<string, any>): Record<string, any>[] {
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

export function detectCycles(
  records: Record<string, any>[],
  normalized: Record<string, any>,
): string[][] {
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
