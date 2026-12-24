/**
 * Read-only reliability audit of a canonical project, for agents and editors.
 *
 * It reports where the record is weak, never what is true:
 *  - weak-precision: a date coarser than a day, or a range;
 *  - date-note: a record carries a note about a conflicting or uncertain date;
 *  - unsourced: an occurrence or relationship cites no source;
 *  - orphan-entity / participant-only-entity / orphan-edge: valid action topology, distinct from standalone occurrence participation;
 *  - duplicate-action, edge-link-mismatch, edge-time-missing, edge-time-mismatch, research-action: action-level authoring review;
 *  - invalid-story, invalid-guide, guide-priority, story-graph-isolate: story/guide structure review;
 *  - near-duplicate: two entities, places or sources have names that are probably one thing;
 *  - missing-reference: an id points at a record that does not exist;
 *  - same-day-cluster: cards on one day sharing a place or person, probably one event;
 *  - nested-event: a dated card lies inside a longer card at its place or with its people, and should be a moment of it;
 *  - invalid-moment: a moment of a compound event is unnamed, undated, duplicated or outside its parent;
 *  - moment-event-review: a long or media-backed moment may need a separate event;
 *  - invalid-structure: authored clustering (partOf, cluster, clusterLead) names a missing parent, nests deeper than one level or breaks the group rules;
 *  - crowded-region: many unrated, unstructured events in one stretch, flagged with a suggestion for an agent;
 *  - invalid-assessment, unattributed-finding, unsupported-assessment: see event-assessments.ts;
 *  - name-action, name-ambiguous, predicate-form, date-order, long-span, uncorroborated,
 *    significance-coverage, source-incomplete, place-spec: the case-file standards
 *    (docs/CASE-FILE-STANDARDS.md, src/application/case-file-standards.ts);
 *  - identifier-invalid, identifier-duplicate, scalar-biographical-field, representation-collapsed:
 *    the actor standards (docs/ACTOR-STANDARDS.md).
 */

import { entityId, placeId } from "../domain/ids.ts";
import { type CanonicalTemporalExtent, relationshipFactKey } from "../domain/relationship.ts";
import type { ActorParticipationContext } from "../domain/semantics.ts";
import { auditActorStandards } from "./actor-standards.ts";
import { auditCaseFileStandards } from "./case-file-standards.ts";
import { auditEventAssessments } from "./event-assessments.ts";
import { auditEventComposition, eventSignificance } from "./event-composition.ts";
import type { ProjectLike } from "./project-property-graph.ts";
import { describeTemporalExtent, parseTemporalSpan } from "./temporal-notation.ts";

type Rec = Readonly<Record<string, unknown>>;

export const AUDIT_KINDS = [
  "weak-precision",
  "date-note",
  "unsourced",
  "orphan-entity",
  "participant-only-entity",
  "orphan-edge",
  "duplicate-action",
  "edge-link-mismatch",
  "edge-time-missing",
  "edge-time-mismatch",
  "research-action",
  "invalid-guide",
  "guide-priority",
  "story-graph-isolate",
  "invalid-story",
  "near-duplicate",
  "missing-reference",
  "same-day-cluster",
  "nested-event",
  "invalid-moment",
  "moment-event-review",
  "invalid-structure",
  "crowded-region",
  "invalid-assessment",
  "unattributed-finding",
  "unsupported-assessment",
  "name-action",
  "name-ambiguous",
  "predicate-form",
  "date-order",
  "long-span",
  "uncorroborated",
  "significance-coverage",
  "source-incomplete",
  "place-spec",
  "unknown-occurrence-type",
  "type-roles-missing",
  "identifier-invalid",
  "identifier-duplicate",
  "scalar-biographical-field",
  "representation-collapsed",
] as const;

export type AuditKind = (typeof AUDIT_KINDS)[number];

/**
 * Shared vocabulary with the in-app precision audit (`src/domain/precision-audit.ts`,
 * PR #1247): the same reason names, so one finding reads the same in the editor and here.
 */
export type PrecisionReason = "coarse-date" | "range" | "approximate" | "unsourced";
export type DuplicateReason = "same-name" | "contained-name" | "similar-spelling";

export interface AuditFinding {
  readonly reasons?: readonly PrecisionReason[];
  readonly duplicateReason?: DuplicateReason;
  readonly kind: AuditKind;
  readonly severity: "info" | "warning" | "error";
  readonly recordKind: "entity" | "relationship" | "occurrence" | "place" | "source" | "story";
  readonly id: string;
  readonly message: string;
  readonly related?: readonly string[];
  /** For an agent: what restructuring would resolve the finding. */
  readonly suggestion?: string;
}

function list(value: unknown): readonly Rec[] {
  return Array.isArray(value) ? (value as readonly Rec[]) : [];
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function isRecord(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function factContext(value: unknown): ActorParticipationContext | undefined {
  if (!isRecord(value)) return undefined;
  const represented = str(value["representedEntityId"]).trim();
  const organization = str(value["organizationId"]).trim();
  return {
    roleType: str(value["roleType"]),
    ...(represented ? { representedEntityId: entityId(represented) } : {}),
    ...(organization ? { organizationId: entityId(organization) } : {}),
  };
}

// A malformed temporal record is not a suitable duplicate candidate. Let the
// canonical validator diagnose it instead of collapsing it into a timeless fact.
function factTime(value: unknown): CanonicalTemporalExtent | null | undefined {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) return undefined;
  const type = value["type"];
  const start = value["start"];
  const end = value["end"];
  if (
    (type !== "instant" && type !== "interval") ||
    (start !== null && !isRecord(start)) ||
    (end !== undefined && end !== null && !isRecord(end))
  )
    return undefined;
  return { ...value, type, start, ...(end === undefined ? {} : { end }) };
}

function auditRelationshipKey(relationship: Rec, subject: string, object: string): string | null {
  const predicate = str(relationship["predicate"]);
  const time = factTime(relationship["time"]);
  if (!(predicate.trim() && subject.trim() && object.trim()) || time === undefined) return null;
  const place = str(relationship["placeId"]).trim();
  return relationshipFactKey({
    subjectId: entityId(subject),
    objectId: entityId(object),
    predicate,
    time,
    role: str(relationship["role"]),
    occurrenceType: str(relationship["occurrenceType"]),
    subjectContext: factContext(relationship["subjectContext"]),
    objectContext: factContext(relationship["objectContext"]),
    ...(place ? { placeId: placeId(place) } : {}),
  });
}

/** Fold case, accents, punctuation and common honorifics so spelling variants collide. */
export function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/gu, "")
    .toLowerCase()
    .replace(/\b(dr|dra|sr|sra|lic|ing|don|dona)\b\.?/gu, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0] as number;
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const saved = previous[j] as number;
      previous[j] = Math.min(
        (previous[j] as number) + 1,
        (previous[j - 1] as number) + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = saved;
    }
  }
  return previous[b.length] as number;
}

/** Why two names are probably the same thing, or null when they are not. */
export function nameMatchReason(left: string, right: string): DuplicateReason | null {
  const a = normalizeName(left);
  const b = normalizeName(right);
  if (!(a && b)) return null;
  if (a === b) return "same-name";
  const shorter = a.length <= b.length ? a : b;
  const longer = shorter === a ? b : a;
  if (shorter.length >= 8 && longer.includes(shorter)) return "contained-name";
  const tokensA = new Set(a.split(" "));
  const tokensB = new Set(b.split(" "));
  const smaller = tokensA.size <= tokensB.size ? tokensA : tokensB;
  const larger = smaller === tokensA ? tokensB : tokensA;
  if (smaller.size >= 2 && [...smaller].every((token) => larger.has(token)))
    return "contained-name";
  // Same words except one, spelled one edit differently. Short labels such as "Group A" and
  // "Group B", and numbered labels, are distinct (the same rule as the in-app audit).
  const wordsA = a.split(" ");
  const wordsB = b.split(" ");
  if (wordsA.length === wordsB.length) {
    const differing = wordsA
      .map((word, index) => [word, wordsB[index] as string] as const)
      .filter(([x, y]) => x !== y);
    if (differing.length === 1) {
      const [x = "", y = ""] = differing[0] ?? [];
      if (
        !(/^\d+$/u.test(x) || /^\d+$/u.test(y)) &&
        x.length >= 4 &&
        y.length >= 4 &&
        editDistance(x, y) <= 1
      ) {
        return "similar-spelling";
      }
    }
  }
  return null;
}

/** True when two normalized names are probably the same thing. */
export function namesProbablySame(left: string, right: string): boolean {
  return nameMatchReason(left, right) !== null;
}

function pairwiseDuplicates(
  kind: "entity" | "place" | "source",
  records: readonly Rec[],
  nameOf: (record: Rec) => readonly string[],
): AuditFinding[] {
  const findings: AuditFinding[] = [];
  for (let i = 0; i < records.length; i += 1) {
    for (let j = i + 1; j < records.length; j += 1) {
      const left = records[i] as Rec;
      const right = records[j] as Rec;
      // `attributes.distinctFrom` lists ids a reviewer confirmed are different things.
      const distinct = (record: Rec): readonly string[] =>
        strings(((record["attributes"] ?? {}) as Rec)["distinctFrom"]);
      if (distinct(left).includes(str(right["id"])) || distinct(right).includes(str(left["id"])))
        continue;
      let reason: DuplicateReason | null = null;
      for (const a of nameOf(left))
        for (const b of nameOf(right)) reason = reason ?? nameMatchReason(a, b);
      if (!reason) continue;
      findings.push({
        kind: "near-duplicate",
        severity: "warning",
        recordKind: kind,
        id: str(left["id"]),
        duplicateReason: reason,
        message: `"${nameOf(left)[0]}" and "${nameOf(right)[0]}" look like one ${kind}; merge them or record why they differ.`,
        related: [str(right["id"])],
      });
    }
  }
  return findings;
}

function precisionReasons(time: unknown): PrecisionReason[] {
  const extent = (time ?? {}) as {
    start?: { certainty?: unknown } | null;
    end?: { certainty?: unknown } | null;
  };
  const described = describeTemporalExtent(time as never);
  const reasons: PrecisionReason[] = [];
  if (described.weakPrecision) reasons.push("coarse-date");
  if (described.isRange) reasons.push("range");
  const uncertain = (point: { certainty?: unknown } | null | undefined): boolean =>
    point?.certainty !== undefined && point.certainty !== null && point.certainty !== "exact";
  if (uncertain(extent.start) || uncertain(extent.end)) reasons.push("approximate");
  return reasons;
}

// These are review candidates, not a ban on genuinely material acts of identification.
const RESEARCH_PREDICATES = new Set([
  "identifies",
  "names",
  "mentions",
  "lists",
  "describes",
  "observes",
  "traces",
  "refersTo",
]);

function timeSpan(time: unknown): ReturnType<typeof parseTemporalSpan> {
  const date = describeTemporalExtent(time as never).edtf;
  return date ? parseTemporalSpan(date) : null;
}

function checkActionTime(edge: Rec, occurrence: Rec, findings: AuditFinding[]): void {
  const parent = timeSpan(occurrence["time"]);
  if (!parent) return;
  const action = timeSpan(edge["time"]);
  const id = str(edge["id"]);
  const related = [str(occurrence["id"])];
  if (action) {
    // EDTF comparison is calendar-based. Do not assert a conflict from clock/time-zone
    // ambiguity or declared approximation; human source review owns those decisions.
    const actionDate = describeTemporalExtent(edge["time"] as never).edtf ?? "";
    const parentDate = describeTemporalExtent(occurrence["time"] as never).edtf ?? "";
    if (/[T?~]/u.test(actionDate + parentDate)) return;
    if (
      (action.to !== null && parent.from !== null && action.to < parent.from) ||
      (parent.to !== null && action.from !== null && parent.to < action.from)
    ) {
      findings.push({
        kind: "edge-time-mismatch",
        severity: "warning",
        recordKind: "relationship",
        id,
        related,
        message: "The action's calendar extent does not overlap its grouped occurrence.",
        suggestion:
          "Move the action to the independently dated occurrence or correct the dates from evidence; do not backdate it.",
      });
    }
  } else {
    findings.push({
      kind: "edge-time-missing",
      severity: "warning",
      recordKind: "relationship",
      id,
      related,
      message: "An untimed action is grouped with a dated occurrence.",
      suggestion:
        "Do not inherit the card date. Verify the action's own timing or keep it untimed and ungrouped as context.",
    });
  }
}

function auditStoryStructure(
  project: ProjectLike,
  occurrences: ReadonlyMap<string, Rec>,
  entityIds: ReadonlySet<string>,
  placeIds: ReadonlySet<string>,
  edges: readonly Rec[],
  findings: AuditFinding[],
): void {
  for (const story of list(project.stories)) {
    const id = str(story["id"]);
    const attrs = (story["attributes"] ?? {}) as Rec;
    const members = strings(story["occurrenceIds"]);
    const graph = attrs["graph"] as Rec | undefined;
    const guide = attrs["guide"] as Rec | undefined;
    const report = (
      kind: AuditKind,
      message: string,
      related: string[],
      severity: AuditFinding["severity"] = "warning",
    ) => findings.push({ kind, severity, recordKind: "story", id, related, message });
    const invalidMembers = members.filter((member) => !occurrences.has(member));
    const invalidPlaces = strings(story["placeIds"]).filter((place) => !placeIds.has(place));
    if (invalidMembers.length || invalidPlaces.length)
      report(
        "invalid-story",
        "Story references unknown occurrences or places.",
        [...invalidMembers, ...invalidPlaces],
        "error",
      );
    if (new Set(members).size !== members.length)
      report("invalid-story", "Story repeats occurrence references.", members);
    if (graph && (graph["layout"] === "generations" || graph["layout"] === "radial")) {
      const scope = strings(graph["entityIds"]);
      const scoped = new Set(scope);
      const invalid = scope.filter((entity) => !entityIds.has(entity));
      const predicates = new Set([
        ...strings(graph["descent"]),
        ...strings(graph["descentInverse"]),
        ...strings(graph["peer"]),
      ]);
      if (invalid.length || !scope.length || scoped.size !== scope.length || !predicates.size) {
        report(
          "invalid-story",
          "Structure chart needs distinct existing entities and declared layout predicates.",
          invalid,
          "error",
        );
      }
      if (graph["layout"] === "radial" && !scoped.has(str(graph["centerId"]))) {
        report(
          "invalid-story",
          "Radial chart needs a center among its members.",
          [str(graph["centerId"])],
          "error",
        );
      }
      const linked = new Set<string>();
      for (const edge of edges) {
        const a = str(edge["subjectId"]);
        const b = str(edge["objectId"]);
        if (scoped.has(a) && scoped.has(b) && predicates.has(str(edge["predicate"]))) {
          linked.add(a);
          linked.add(b);
        }
      }
      const isolated = scope.filter((entity) => entityIds.has(entity) && !linked.has(entity));
      if (isolated.length)
        report(
          "story-graph-isolate",
          "Chart members have no in-scope relationship matching its declared layout predicates.",
          isolated,
        );
      if (guide && guide["skip"] !== true)
        report(
          "invalid-guide",
          "Chart stories are structure, not chronological guide chapters.",
          [],
        );
    } else if (guide && guide["skip"] !== true && Array.isArray(guide["leadIds"])) {
      const leads = strings(guide["leadIds"]);
      const valid = leads.filter(
        (lead) => members.includes(lead) && timeSpan(occurrences.get(lead)?.["time"]),
      );
      const invalid = leads.filter((lead) => !valid.includes(lead));
      if (invalid.length || leads.length !== new Set(leads).size || !valid.length) {
        report(
          "invalid-guide",
          "Guide leads must be distinct dated members of this chapter.",
          invalid,
        );
      }
      const selected = valid.map((lead) => eventSignificance(occurrences.get(lead) as Rec));
      const omitted = members.filter(
        (member) =>
          !leads.includes(member) &&
          occurrences.has(member) &&
          timeSpan(occurrences.get(member)?.["time"]),
      );
      if (selected.length) {
        const weak = Math.min(...selected);
        const stronger = omitted.filter(
          (member) => eventSignificance(occurrences.get(member) as Rec) >= weak + 2,
        );
        if (stronger.length)
          report(
            "guide-priority",
            "Curated guide omits substantially higher-rated chapter events; review the prioritization, not the facts.",
            stronger,
            "info",
          );
      }
    }
  }
}

export interface AuditOptions {
  /** Skip the pairwise duplicate scan when the project is very large. Default 3000 records per kind. */
  readonly duplicateScanLimit?: number;
}

export function auditProjectFacts(
  project: ProjectLike,
  options: AuditOptions = {},
): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const limit = options.duplicateScanLimit ?? 3000;
  const entities = list(project.entities);
  const relationships = list(project.relationships);
  const occurrences = list(project.occurrences);
  const places = list(project.places);
  const sources = list(project.sources);

  const entityIds = new Set(entities.map((entity) => str(entity["id"])));
  const placeIds = new Set(places.map((place) => str(place["id"])));
  const sourceIds = new Set(sources.map((source) => str(source["id"])));
  const occurrenceIds = new Set(occurrences.map((occurrence) => str(occurrence["id"])));

  const used = new Set<string>();
  const connected = new Set<string>();
  const participation = new Map<string, Set<string>>();
  const relationshipById = new Map(relationships.map((edge) => [str(edge["id"]), edge]));
  const occurrenceById = new Map(occurrences.map((event) => [str(event["id"]), event]));
  const validEdges: Rec[] = [];
  const factOwners = new Map<string, string>();
  for (const relationship of relationships) {
    const id = str(relationship["id"]);
    const subjectId = str(relationship["subjectId"]);
    const objectId = str(relationship["objectId"]);
    if (subjectId !== objectId && entityIds.has(subjectId) && entityIds.has(objectId)) {
      used.add(subjectId);
      used.add(objectId);
      connected.add(subjectId);
      connected.add(objectId);
      validEdges.push(relationship);
      const key = auditRelationshipKey(relationship, subjectId, objectId);
      if (key !== null) {
        const original = factOwners.get(key);
        if (original === undefined) factOwners.set(key, id);
        else {
          findings.push({
            kind: "duplicate-action",
            severity: "warning",
            recordKind: "relationship",
            id,
            related: [original],
            message: "Another edge records the same canonical action fact.",
            suggestion:
              "Reconcile the records and retain both sources on one stable relationship. Do not merge actions with different times or roles.",
          });
        }
      }
    } else {
      findings.push({
        kind: "orphan-edge",
        severity: "error",
        recordKind: "relationship",
        id,
        message: "Action lacks two distinct, existing entity endpoints.",
        suggestion:
          "Resolve the actual subject and object, or retain an independently supported standalone occurrence. Never invent an actor.",
      });
    }
    if (RESEARCH_PREDICATES.has(str(relationship["predicate"]))) {
      findings.push({
        kind: "research-action",
        severity: "warning",
        recordKind: "relationship",
        id,
        message:
          "Predicate may describe research or documentation rather than the historical action.",
        suggestion:
          "Keep it only if the act itself is material and independently dated; otherwise record source provenance, a participant role, or an assessment without inheriting the incident date.",
      });
    }
    for (const [field, known, label] of [
      ["subjectId", entityIds, "entity"],
      ["objectId", entityIds, "entity"],
    ] as const) {
      if (!known.has(str(relationship[field]))) {
        findings.push({
          kind: "missing-reference",
          severity: "error",
          recordKind: "relationship",
          id,
          message: `${field} "${str(relationship[field])}" is not an ${label} in this project.`,
        });
      }
    }
    const place = str(relationship["placeId"]);
    if (place && !placeIds.has(place)) {
      findings.push({
        kind: "missing-reference",
        severity: "error",
        recordKind: "relationship",
        id,
        message: `placeId "${place}" is not a place in this project.`,
      });
    }
    for (const occurrenceId of strings(relationship["itemIds"])) {
      if (occurrenceIds.has(occurrenceId)) {
        const occurrence = occurrenceById.get(occurrenceId) as Rec;
        if (!strings(occurrence["relationshipIds"]).includes(id)) {
          findings.push({
            kind: "edge-link-mismatch",
            severity: "warning",
            recordKind: "relationship",
            id,
            related: [occurrenceId],
            message: "The edge names an occurrence that does not reference it back.",
            suggestion:
              "Reconcile the occurrence grouping; leave a standalone relationship ungrouped when appropriate.",
          });
        }
        checkActionTime(relationship, occurrence, findings);
      } else {
        findings.push({
          kind: "missing-reference",
          severity: "error",
          recordKind: "relationship",
          id,
          message: `itemIds names "${occurrenceId}", which is not an occurrence.`,
        });
      }
    }
    const cited = strings(relationship["sourceIds"]);
    for (const sourceId of cited) {
      if (!sourceIds.has(sourceId)) {
        findings.push({
          kind: "missing-reference",
          severity: "error",
          recordKind: "relationship",
          id,
          message: `sourceIds names "${sourceId}", which is not a source.`,
        });
      }
    }
    if (cited.length === 0) {
      findings.push({
        kind: "unsourced",
        severity: "warning",
        recordKind: "relationship",
        id,
        reasons: ["unsourced"],
        message: "Relationship cites no source.",
      });
    }
    const time = describeTemporalExtent(relationship["time"] as never);
    const reasons = precisionReasons(relationship["time"]);
    if (reasons.length > 0) {
      findings.push({
        kind: "weak-precision",
        severity: "info",
        recordKind: "relationship",
        id,
        reasons,
        message: `Time ${time.edtf ?? "unknown"}: ${reasons.join(", ")}.`,
      });
    }
  }

  for (const occurrence of occurrences) {
    const id = str(occurrence["id"]);
    const attributes = (occurrence["attributes"] ?? {}) as Rec;
    const time = describeTemporalExtent(occurrence["time"] as never);
    if (time.edtf) {
      const reasons = precisionReasons(occurrence["time"]);
      if (reasons.length > 0) {
        findings.push({
          kind: "weak-precision",
          severity: "info",
          recordKind: "occurrence",
          id,
          reasons,
          message: `Time ${time.edtf}: ${reasons.join(", ")}.`,
        });
      }
    } else {
      findings.push({
        kind: "weak-precision",
        severity: "warning",
        recordKind: "occurrence",
        id,
        message: "Occurrence has no time.",
      });
    }
    const note = str(attributes["dateNote"]);
    if (note) {
      findings.push({
        kind: "date-note",
        severity: "info",
        recordKind: "occurrence",
        id,
        message: note,
      });
    }
    const cited = strings(occurrence["sourceIds"]);
    if (cited.length === 0) {
      findings.push({
        kind: "unsourced",
        severity: "warning",
        recordKind: "occurrence",
        id,
        reasons: ["unsourced"],
        message: "Occurrence cites no source.",
      });
    }
    for (const sourceId of cited) {
      if (!sourceIds.has(sourceId)) {
        findings.push({
          kind: "missing-reference",
          severity: "error",
          recordKind: "occurrence",
          id,
          message: `sourceIds names "${sourceId}", which is not a source.`,
        });
      }
    }
    const place = str(occurrence["placeId"]);
    if (place && !placeIds.has(place)) {
      findings.push({
        kind: "missing-reference",
        severity: "error",
        recordKind: "occurrence",
        id,
        message: `placeId "${place}" is not a place in this project.`,
      });
    }
    for (const relationshipId of strings(occurrence["relationshipIds"])) {
      const edge = relationshipById.get(relationshipId);
      if (!edge) {
        findings.push({
          kind: "missing-reference",
          severity: "error",
          recordKind: "occurrence",
          id,
          message: `relationshipIds names "${relationshipId}", which is not a relationship.`,
        });
      } else if (!strings(edge["itemIds"]).includes(id)) {
        findings.push({
          kind: "edge-link-mismatch",
          severity: "warning",
          recordKind: "relationship",
          id: relationshipId,
          related: [id],
          message: "The occurrence names an edge that does not reference it back.",
          suggestion:
            "Reconcile the occurrence grouping; do not require a card for every valid action.",
        });
        checkActionTime(edge, occurrence, findings);
      }
    }
    for (const context of list(occurrence["participantContexts"])) {
      for (const field of ["entityId", "representedEntityId", "organizationId"]) {
        const entityId = str(context[field]);
        if (!entityId) continue;
        if (entityIds.has(entityId)) {
          used.add(entityId);
          const occurrences = participation.get(entityId) ?? new Set<string>();
          occurrences.add(id);
          participation.set(entityId, occurrences);
        } else {
          findings.push({
            kind: "missing-reference",
            severity: "error",
            recordKind: "occurrence",
            id,
            message: `Participant ${field} "${entityId}" is not an entity.`,
          });
        }
      }
    }
  }

  for (const entity of entities) {
    const id = str(entity["id"]);
    if (!used.has(id)) {
      findings.push({
        kind: "orphan-entity",
        severity: "warning",
        recordKind: "entity",
        id,
        message: `"${str(entity["name"])}" takes part in no valid relationship or occurrence.`,
      });
    } else if (!connected.has(id)) {
      findings.push({
        kind: "participant-only-entity",
        severity: "warning",
        recordKind: "entity",
        id,
        related: [...(participation.get(id) ?? [])],
        message: `"${str(entity["name"])}" participates in occurrences but has no valid action edge.`,
        suggestion:
          "Retain a source-backed true unary occurrence where no second entity exists. Otherwise add only a supported concrete action or preserve the contextual mention outside graph topology.",
      });
    }
  }
  auditStoryStructure(project, occurrenceById, entityIds, placeIds, validEdges, findings);

  if (entities.length <= limit) {
    findings.push(
      ...pairwiseDuplicates("entity", entities, (entity) =>
        [str(entity["name"]), ...strings(entity["alternateNames"])].filter(Boolean),
      ),
    );
  }
  if (places.length <= limit) {
    findings.push(
      ...pairwiseDuplicates("place", places, (place) => [str(place["name"])].filter(Boolean)),
    );
  }
  if (sources.length <= limit) {
    findings.push(
      ...pairwiseDuplicates("source", sources, (source) => [str(source["title"])].filter(Boolean)),
    );
  }
  findings.push(...auditEventComposition(occurrences));
  findings.push(...auditCaseFileStandards(project as never));
  findings.push(...auditActorStandards(project as never));
  findings.push(...auditEventAssessments(occurrences, { sourceIds: [...sourceIds] }));
  return findings;
}

export function summarizeAudit(findings: readonly AuditFinding[]): Record<AuditKind, number> {
  const summary = Object.fromEntries(AUDIT_KINDS.map((kind) => [kind, 0])) as Record<
    AuditKind,
    number
  >;
  for (const finding of findings) summary[finding.kind] += 1;
  return summary;
}
