import { normalizeReasoning } from "./case-reasoning.ts";

type CountMeaning = "at-least" | "exact-reported";
type Citation = {
  readonly citationId: string;
  readonly evidenceId: string;
  readonly locator: Readonly<Record<string, unknown>>;
  readonly excerpt: string;
};

/** A disclosure-approved caller's ephemeral selection, not serialized case data. */
export interface AnonymousParticipantReviewSelection {
  readonly scopeId: string;
  readonly countReports: readonly {
    readonly assertionId: string;
    readonly citationId: string;
    readonly meaning: CountMeaning;
    readonly count: number;
  }[];
  readonly unresolvedParticipants: readonly {
    readonly slotId: string;
    readonly observations: readonly {
      readonly observationId: string;
      readonly citationId: string;
    }[];
    readonly hypothesisIds: readonly string[];
  }[];
}

interface ReportedCount {
  readonly assertionId: string;
  readonly classification: "reported-count";
  readonly meaning: CountMeaning;
  readonly count: number;
  readonly citation: Citation;
}

interface ApparentObservation {
  readonly observationId: string;
  readonly classification: "recorded-description";
  readonly observationText: string;
  readonly citation: Citation;
}

interface ProposedRole {
  readonly hypothesisId: string;
  readonly classification: "proposed-role";
  readonly text: string;
  readonly assessment: string;
  readonly alternativeGroupId: string | null;
  readonly observationIds: readonly string[];
}

interface ParticipantSlot {
  readonly slotId: string;
  readonly label: string;
  readonly identity: "unresolved";
  readonly observations: readonly ApparentObservation[];
  readonly roleCandidates: readonly ProposedRole[];
}

interface Finding {
  readonly id: string;
  readonly code:
    | "invalid-scope"
    | "unavailable-count"
    | "duplicate-slot"
    | "invalid-slot"
    | "unavailable-observation"
    | "shared-observation"
    | "unavailable-role";
}

const identifier = (id: unknown): id is string =>
  typeof id === "string" && id.length > 0 && id.length <= 160 && id.trim() === id;
const text = (value: unknown) => (typeof value === "string" ? value : "");
const idList = (value: unknown): string[] => (Array.isArray(value) ? value.filter(identifier) : []);

/**
 * Build a review-only dossier input. It deliberately does not resolve identity,
 * merge reports/counts, generate canonical nodes/edges, or parse excerpts into claims.
 */
export function presentAnonymousParticipants(
  selection: AnonymousParticipantReviewSelection,
  reasoning: unknown,
  approvedEvidenceIds: readonly string[],
) {
  const countReports: ReportedCount[] = [];
  const participants: ParticipantSlot[] = [];
  const diagnostics: Finding[] = [];
  const result = {
    kind: "noncanonical-participant-review" as const,
    scopeId: identifier(selection.scopeId) ? selection.scopeId : null,
    countReports,
    participants,
    diagnostics,
  };
  if (result.scopeId === null) {
    diagnostics.push({ code: "invalid-scope", id: "" });
    return result;
  }

  const model = normalizeReasoning(reasoning);
  const byId = <T extends { id: string }>(array: readonly T[]) =>
    new Map(array.map((record) => [record.id, record]));
  const citations = byId(model.citations);
  const assertions = byId(model.assertions);
  const observations = byId(model.observations);
  const hypotheses = byId(model.hypotheses);
  const allowedEvidence = new Set(approvedEvidenceIds);
  const assertionCitations = (id: string) => idList(assertions.get(id)?.citationIds);

  function availableCitation(citationId: string): Citation | null {
    if (!identifier(citationId)) return null;
    const c = citations.get(citationId);
    if (
      !c ||
      c.relation !== "supports" ||
      !identifier(c.assertionId) ||
      !assertionCitations(c.assertionId).includes(citationId) ||
      !identifier(c.evidenceId) ||
      !allowedEvidence.has(c.evidenceId) ||
      !c.locator ||
      typeof c.locator !== "object" ||
      !text(c.excerpt).trim()
    )
      return null;

    return {
      citationId,
      evidenceId: c.evidenceId,
      locator: structuredClone(c.locator) as Record<string, unknown>,
      excerpt: text(c.excerpt),
    };
  }

  const countCitationIds = new Set<string>();
  for (const row of selection.countReports) {
    const source = availableCitation(row.citationId);
    if (
      !source ||
      !identifier(row.assertionId) ||
      !assertionCitations(row.assertionId).includes(row.citationId) ||
      citations.get(row.citationId)?.assertionId !== row.assertionId ||
      (row.meaning !== "at-least" && row.meaning !== "exact-reported") ||
      !Number.isSafeInteger(row.count) ||
      row.count < 0 ||
      countCitationIds.has(row.citationId)
    ) {
      diagnostics.push({ code: "unavailable-count", id: row.citationId });
      continue;
    }
    countCitationIds.add(row.citationId);
    countReports.push({
      assertionId: row.assertionId,
      classification: "reported-count",
      count: row.count,
      meaning: row.meaning,
      citation: source,
    });
  }

  const slotCounts = new Map<string, number>();
  const observationSlots = new Map<string, Set<string>>();
  for (const { slotId, observations: selected } of selection.unresolvedParticipants) {
    slotCounts.set(slotId, (slotCounts.get(slotId) ?? 0) + 1);
    for (const { observationId } of selected) {
      const slots = observationSlots.get(observationId) ?? new Set<string>();
      slots.add(slotId);
      observationSlots.set(observationId, slots);
    }
  }
  const reportedDuplicates = new Set<string>();
  for (const row of selection.unresolvedParticipants) {
    if (!identifier(row.slotId)) {
      diagnostics.push({ code: "invalid-slot", id: "" });
      continue;
    }
    if ((slotCounts.get(row.slotId) ?? 0) > 1) {
      if (!reportedDuplicates.has(row.slotId)) {
        reportedDuplicates.add(row.slotId);
        diagnostics.push({ code: "duplicate-slot", id: row.slotId });
      }
      continue;
    }

    const slotObservations: ApparentObservation[] = [];
    const anchored = new Set<string>();
    for (const { observationId, citationId } of row.observations) {
      // The same description cannot stand for multiple distinct persons.
      if ((observationSlots.get(observationId)?.size ?? 0) > 1) {
        diagnostics.push({ code: "shared-observation", id: observationId });
        continue;
      }
      const o = observations.get(observationId);
      const citation = availableCitation(citationId);
      const evidenceIds = idList(o?.evidenceIds);
      // Do not leak an observation that combines approved and unapproved sources.
      if (
        !o ||
        !citation ||
        !text(o.text).trim() ||
        !evidenceIds.includes(citation.evidenceId) ||
        evidenceIds.some((id) => !allowedEvidence.has(id)) ||
        idList(o.entityIds).length > 0
      ) {
        diagnostics.push({ code: "unavailable-observation", id: observationId });
        continue;
      }
      if (anchored.has(observationId)) continue;
      anchored.add(observationId);
      slotObservations.push({
        observationId,
        classification: "recorded-description",
        observationText: text(o.text),
        citation,
      });
    }
    if (!slotObservations.length) continue;

    const roleCandidates: ProposedRole[] = [];
    for (const hypothesisId of new Set(row.hypothesisIds)) {
      const h = hypotheses.get(hypothesisId);
      const basis = idList(h?.observationIds);
      // This adapter accepts only direct observation-based general hypotheses.
      // An identity candidate, named entity, or additional basis follows another review path.
      if (
        !h ||
        h.hypothesisKind !== "general" ||
        h.unknownEntityId ||
        h.candidateEntityId ||
        !text(h.text).trim() ||
        !basis.length ||
        !basis.every((id) => anchored.has(id)) ||
        idList(h.assertionIds).length ||
        idList(h.inputIds).length ||
        idList(h.sourceIds).length
      ) {
        diagnostics.push({ code: "unavailable-role", id: hypothesisId });
        continue;
      }
      roleCandidates.push({
        hypothesisId,
        classification: "proposed-role",
        text: text(h.text),
        assessment: text(h.assessment) || "open",
        alternativeGroupId: text(h.alternativeGroupId) || null,
        observationIds: basis,
      });
    }
    participants.push({
      slotId: row.slotId,
      label: `Unresolved participant ${participants.length + 1}`,
      identity: "unresolved",
      observations: slotObservations,
      roleCandidates,
    });
  }

  return result;
}
