/**
 * Read-only reliability audit of a canonical project, for agents and editors.
 *
 * It reports where the record is weak, never what is true:
 *  - weak-precision: a date coarser than a day, or a range;
 *  - date-note: a record carries a note about a conflicting or uncertain date;
 *  - unsourced: an occurrence or relationship cites no source;
 *  - orphan-entity: an entity takes part in no relationship;
 *  - near-duplicate: two entities, places or sources have names that are probably one thing;
 *  - missing-reference: an id points at a record that does not exist.
 */

import { type ProjectLike } from "./project-property-graph.ts";
import { describeTemporalExtent } from "./temporal-notation.ts";

type Rec = Readonly<Record<string, unknown>>;

export type AuditKind =
  | "weak-precision"
  | "date-note"
  | "unsourced"
  | "orphan-entity"
  | "near-duplicate"
  | "missing-reference";

export interface AuditFinding {
  readonly kind: AuditKind;
  readonly severity: "info" | "warning" | "error";
  readonly recordKind: "entity" | "relationship" | "occurrence" | "place" | "source";
  readonly id: string;
  readonly message: string;
  readonly related?: readonly string[];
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

/** True when two normalized names are probably the same thing. */
export function namesProbablySame(left: string, right: string): boolean {
  const a = normalizeName(left);
  const b = normalizeName(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length <= b.length ? a : b;
  const longer = shorter === a ? b : a;
  if (shorter.length >= 8 && longer.includes(shorter)) return true;
  const longestLength = Math.max(a.length, b.length);
  if (longestLength >= 6 && editDistance(a, b) <= Math.max(1, Math.floor(longestLength / 8))) return true;
  const tokensA = new Set(a.split(" "));
  const tokensB = new Set(b.split(" "));
  const smaller = tokensA.size <= tokensB.size ? tokensA : tokensB;
  const larger = smaller === tokensA ? tokensB : tokensA;
  return smaller.size >= 2 && [...smaller].every((token) => larger.has(token));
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
      const matches = nameOf(left).some((a) => nameOf(right).some((b) => namesProbablySame(a, b)));
      if (!matches) continue;
      findings.push({
        kind: "near-duplicate",
        severity: "warning",
        recordKind: kind,
        id: str(left["id"]),
        message: `"${nameOf(left)[0]}" and "${nameOf(right)[0]}" look like one ${kind}; merge them or record why they differ.`,
        related: [str(right["id"])],
      });
    }
  }
  return findings;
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
      findings.push({ kind: "unsourced", severity: "warning", recordKind: "relationship", id, message: "Relationship cites no source." });
    }
    const time = describeTemporalExtent(relationship["time"] as never);
    if (time.weakPrecision || time.isRange) {
      findings.push({
        kind: "weak-precision",
        severity: "info",
        recordKind: "relationship",
        id,
        message: `Time ${time.edtf ?? "unknown"} is ${time.isRange ? "a range" : `only to the ${time.precision}`}.`,
      });
    }
  }

  for (const occurrence of occurrences) {
    const id = str(occurrence["id"]);
    const attributes = (occurrence["attributes"] ?? {}) as Rec;
    const time = describeTemporalExtent(occurrence["time"] as never);
    if (!time.edtf) {
      findings.push({ kind: "weak-precision", severity: "warning", recordKind: "occurrence", id, message: "Occurrence has no time." });
    } else if (time.weakPrecision || time.isRange) {
      findings.push({
        kind: "weak-precision",
        severity: "info",
        recordKind: "occurrence",
        id,
        message: `Time ${time.edtf} is ${time.isRange ? "a range" : `only to the ${time.precision}`}.`,
      });
    }
    const note = str(attributes["dateNote"]);
    if (note) {
      findings.push({ kind: "date-note", severity: "info", recordKind: "occurrence", id, message: note });
    }
    const cited = strings(occurrence["sourceIds"]);
    if (cited.length === 0) {
      findings.push({ kind: "unsourced", severity: "warning", recordKind: "occurrence", id, message: "Occurrence cites no source." });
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
  return findings;
}

export function summarizeAudit(findings: readonly AuditFinding[]): Record<AuditKind, number> {
  const summary: Record<AuditKind, number> = {
    "weak-precision": 0,
    "date-note": 0,
    unsourced: 0,
    "orphan-entity": 0,
    "near-duplicate": 0,
    "missing-reference": 0,
  };
  for (const finding of findings) summary[finding.kind] += 1;
  return summary;
}
