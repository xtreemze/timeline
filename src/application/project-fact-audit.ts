/**
 * Read-only reliability audit of a canonical project, for agents and editors.
 *
 * It reports where the record is weak, never what is true:
 *  - weak-precision: a date coarser than a day, or a range;
 *  - date-note: a record carries a note about a conflicting or uncertain date;
 *  - unsourced: an occurrence or relationship cites no source;
 *  - orphan-entity: an entity takes part in no relationship;
 *  - near-duplicate: two entities, places or sources have names that are probably one thing;
 *  - missing-reference: an id points at a record that does not exist;
 *  - same-day-cluster: cards on one day sharing a place or person, probably one event;
 *  - nested-event: a dated card lies inside a longer card at its place or with its people, and should be a moment of it;
 *  - invalid-moment: a moment of a compound event is unnamed, undated, duplicated or outside its parent;
 *  - invalid-structure: authored clustering (partOf, cluster, clusterLead) names a missing parent, nests deeper than one level or breaks the group rules;
 *  - crowded-region: many unrated, unstructured events in one stretch, flagged with a suggestion for an agent;
 *  - invalid-assessment, unattributed-finding, unsupported-assessment: see event-assessments.ts;
 *  - name-action, name-ambiguous, predicate-form, date-order, long-span, uncorroborated,
 *    significance-coverage, source-incomplete, place-spec: the case-file standards
 *    (docs/CASE-FILE-STANDARDS.md, src/application/case-file-standards.ts).
 */

import { type ProjectLike } from "./project-property-graph.ts";
import { auditCaseFileStandards } from "./case-file-standards.ts";
import { auditEventAssessments } from "./event-assessments.ts";
import { auditEventComposition } from "./event-composition.ts";
import { describeTemporalExtent } from "./temporal-notation.ts";

type Rec = Readonly<Record<string, unknown>>;

export const AUDIT_KINDS = [
  "weak-precision",
  "date-note",
  "unsourced",
  "orphan-entity",
  "near-duplicate",
  "missing-reference",
  "same-day-cluster",
  "nested-event",
  "invalid-moment",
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
  readonly recordKind: "entity" | "relationship" | "occurrence" | "place" | "source";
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
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Fold case, accents, punctuation and common honorifics so spelling variants collide. */
export function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(dr|dra|sr|sra|lic|ing|don|dona)\b\.?/g, " ")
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
  if (!a || !b) return null;
  if (a === b) return "same-name";
  const shorter = a.length <= b.length ? a : b;
  const longer = shorter === a ? b : a;
  if (shorter.length >= 8 && longer.includes(shorter)) return "contained-name";
  const tokensA = new Set(a.split(" "));
  const tokensB = new Set(b.split(" "));
  const smaller = tokensA.size <= tokensB.size ? tokensA : tokensB;
  const larger = smaller === tokensA ? tokensB : tokensA;
  if (smaller.size >= 2 && [...smaller].every((token) => larger.has(token))) return "contained-name";
  // Same words except one, spelled one edit differently. Short labels such as "Group A" and
  // "Group B", and numbered labels, are distinct (the same rule as the in-app audit).
  const wordsA = a.split(" ");
  const wordsB = b.split(" ");
  if (wordsA.length === wordsB.length) {
    const differing = wordsA.map((word, index) => [word, wordsB[index] as string] as const).filter(([x, y]) => x !== y);
    if (differing.length === 1) {
      const [x = "", y = ""] = differing[0] ?? [];
      if (!(/^\d+$/.test(x) || /^\d+$/.test(y)) && x.length >= 4 && y.length >= 4 && editDistance(x, y) <= 1) {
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
      const distinct = (record: Rec): readonly string[] => strings(((record["attributes"] ?? {}) as Rec)["distinctFrom"]);
      if (distinct(left).includes(str(right["id"])) || distinct(right).includes(str(left["id"]))) continue;
      let reason: DuplicateReason | null = null;
      for (const a of nameOf(left)) for (const b of nameOf(right)) reason = reason ?? nameMatchReason(a, b);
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
  const extent = (time ?? {}) as { start?: { certainty?: unknown } | null; end?: { certainty?: unknown } | null };
  const described = describeTemporalExtent(time as never);
  const reasons: PrecisionReason[] = [];
  if (described.weakPrecision) reasons.push("coarse-date");
  if (described.isRange) reasons.push("range");
  const uncertain = (point: { certainty?: unknown } | null | undefined): boolean =>
    point?.certainty !== undefined && point.certainty !== null && point.certainty !== "exact";
  if (uncertain(extent.start) || uncertain(extent.end)) reasons.push("approximate");
  return reasons;
}

export interface AuditOptions {
  /** Skip the pairwise duplicate scan when the project is very large. Default 3000 records per kind. */
  readonly duplicateScanLimit?: number;
}

export function auditProjectFacts(project: ProjectLike, options: AuditOptions = {}): AuditFinding[] {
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
  for (const relationship of relationships) {
    const id = str(relationship["id"]);
    used.add(str(relationship["subjectId"]));
    used.add(str(relationship["objectId"]));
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
      findings.push({ kind: "missing-reference", severity: "error", recordKind: "relationship", id, message: `placeId "${place}" is not a place in this project.` });
    }
    for (const occurrenceId of strings(relationship["itemIds"])) {
      if (!occurrenceIds.has(occurrenceId)) {
        findings.push({ kind: "missing-reference", severity: "error", recordKind: "relationship", id, message: `itemIds names "${occurrenceId}", which is not an occurrence.` });
      }
    }
    const cited = strings(relationship["sourceIds"]);
    for (const sourceId of cited) {
      if (!sourceIds.has(sourceId)) {
        findings.push({ kind: "missing-reference", severity: "error", recordKind: "relationship", id, message: `sourceIds names "${sourceId}", which is not a source.` });
      }
    }
    if (cited.length === 0) {
      findings.push({ kind: "unsourced", severity: "warning", recordKind: "relationship", id, reasons: ["unsourced"], message: "Relationship cites no source." });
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
    if (!time.edtf) {
      findings.push({ kind: "weak-precision", severity: "warning", recordKind: "occurrence", id, message: "Occurrence has no time." });
    } else {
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
    }
    const note = str(attributes["dateNote"]);
    if (note) {
      findings.push({ kind: "date-note", severity: "info", recordKind: "occurrence", id, message: note });
    }
    const cited = strings(occurrence["sourceIds"]);
    if (cited.length === 0) {
      findings.push({ kind: "unsourced", severity: "warning", recordKind: "occurrence", id, reasons: ["unsourced"], message: "Occurrence cites no source." });
    }
    for (const sourceId of cited) {
      if (!sourceIds.has(sourceId)) {
        findings.push({ kind: "missing-reference", severity: "error", recordKind: "occurrence", id, message: `sourceIds names "${sourceId}", which is not a source.` });
      }
    }
    const place = str(occurrence["placeId"]);
    if (place && !placeIds.has(place)) {
      findings.push({ kind: "missing-reference", severity: "error", recordKind: "occurrence", id, message: `placeId "${place}" is not a place in this project.` });
    }
    for (const context of list(occurrence["participantContexts"])) {
      const entityId = str(context["entityId"]);
      if (entityId) used.add(entityId);
      if (entityId && !entityIds.has(entityId)) {
        findings.push({ kind: "missing-reference", severity: "error", recordKind: "occurrence", id, message: `participant "${entityId}" is not an entity.` });
      }
    }
  }

  for (const entity of entities) {
    const id = str(entity["id"]);
    if (!used.has(id)) {
      findings.push({ kind: "orphan-entity", severity: "warning", recordKind: "entity", id, message: `"${str(entity["name"])}" takes part in no relationship or occurrence.` });
    }
  }

  if (entities.length <= limit) {
    findings.push(
      ...pairwiseDuplicates("entity", entities, (entity) => [str(entity["name"]), ...strings(entity["alternateNames"])].filter(Boolean)),
    );
  }
  if (places.length <= limit) {
    findings.push(...pairwiseDuplicates("place", places, (place) => [str(place["name"])].filter(Boolean)));
  }
  if (sources.length <= limit) {
    findings.push(...pairwiseDuplicates("source", sources, (source) => [str(source["title"])].filter(Boolean)));
  }
  findings.push(...auditEventComposition(occurrences));
  findings.push(...auditCaseFileStandards(project as never));
  findings.push(...auditEventAssessments(occurrences, { sourceIds: [...sourceIds] }));
  return findings;
}

export function summarizeAudit(findings: readonly AuditFinding[]): Record<AuditKind, number> {
  const summary = Object.fromEntries(AUDIT_KINDS.map((kind) => [kind, 0])) as Record<AuditKind, number>;
  for (const finding of findings) summary[finding.kind] += 1;
  return summary;
}
