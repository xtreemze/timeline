/**
 * Case-file standards audit: the checkable part of docs/CASE-FILE-STANDARDS.md.
 *
 * Read-only. Each rule reports where a record departs from the standard, never what is true.
 *  - name-action: a node name carries a verb (verbs belong on edges);
 *  - name-ambiguous: a person named by one word, which cannot be told apart from another person;
 *  - predicate-form: an edge predicate is not one verb with at most one particle, or is generic;
 *  - date-order: a range ends before it starts;
 *  - long-span: an occurrence spans more than a year, so it clutters the timeline as a card;
 *  - uncorroborated: a defining event, or an event resting on accounts only, has fewer than two sources;
 *  - significance-coverage: a large project cannot be ordered from overview to detail;
 *  - source-incomplete: a source lacks the date or the origin needed to identify it;
 *  - unknown-occurrence-type: an occurrence type is not in the registry (kept as imported, never rejected);
 *  - type-roles-missing: a registered type's expected participant roles are not among the stated roles;
 *  - place-spec: a place with coordinates states no coordinate reference system or no uncertainty.
 */

import { occurrenceTypeDefinition } from "../domain/occurrence-type.ts";
import type { AuditFinding } from "./project-fact-audit.ts";
import { describeTemporalExtent, parseTemporalSpan } from "./temporal-notation.ts";

type Rec = Readonly<Record<string, unknown>>;

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): readonly Rec[] =>
  Array.isArray(value) ? (value as readonly Rec[]) : [];
const rec = (value: unknown): Rec => (value && typeof value === "object" ? (value as Rec) : {});
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

/** Finite verb forms that must not appear in a node name. Lower-case words only (proper names are capitalized). */
const VERB_WORDS = new Set([
  "is",
  "are",
  "was",
  "were",
  "has",
  "have",
  "had",
  "be",
  "been",
  "kidnaps",
  "kills",
  "attacks",
  "threatens",
  "arrests",
  "escorts",
  "reports",
  "charges",
  "founds",
  "owns",
  "manages",
  "controls",
  "leads",
  "orders",
  "demands",
  "extorts",
  "murders",
  "shoots",
  "abducts",
  "that",
  "who",
  "which",
  "fue",
  "fueron",
  "tiene",
  "tienen",
  "secuestra",
  "mata",
  "ataca",
  "amenaza",
  "detiene",
  "denuncia",
  "ordena",
  "exige",
  "extorsiona",
  "asesina",
  "dispara",
  "dirige",
  "controla",
  "que",
  "quien",
]);

/** Predicates that say nothing about what happened (docs/GRAPH-MODELING-RULES.md). */
const GENERIC_PREDICATES = new Set([
  "relatedto",
  "associatedwith",
  "connectedto",
  "partof",
  "memberof",
  "presentat",
  "locatedat",
  "linkedto",
  "involves",
  "has",
  "is",
]);

/** One verb, optionally followed by one grammatical particle: `kidnaps`, `searchesFor`, `transferredTo`. */
const PREDICATE_FORM = /^[a-z]{2,}(?:[A-Z][a-z]{1,})?$/;

const DAY_MS = 86_400_000;
const LONG_SPAN_DAYS = 366;
const UNOFFICIAL_BASIS = new Set(["family", "owner", "own-words", "press", "inference"]);
const SIGNIFICANCE_MIN_EVENTS = 20;
const SIGNIFICANCE_MIN_RATED = 0.25;
const SIGNIFICANCE_MAX_HIGH = 0.4;

function nameTokens(name: string): string[] {
  return name.split(/[\s,;:()"“”]+/).filter(Boolean);
}

function hasVerb(name: string): boolean {
  return nameTokens(name).some(
    (token) =>
      VERB_WORDS.has(token.normalize("NFD").replace(/[̀-ͯ]/g, "")) && token === token.toLowerCase(),
  );
}

function bounds(time: unknown): { from: number; to: number } | null {
  const edtf = describeTemporalExtent(time as never).edtf;
  if (!edtf) return null;
  const span = parseTemporalSpan(edtf);
  if (!span || span.from === null || span.to === null) return null;
  return { from: span.from, to: span.to };
}

function significanceOf(occurrence: Rec): number | null {
  const value = rec(occurrence["attributes"])["significance"];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function auditNames(entities: readonly Rec[], findings: AuditFinding[]): void {
  for (const entity of entities) {
    const id = str(entity["id"]);
    const name = str(entity["name"]);
    if (hasVerb(name)) {
      findings.push({
        kind: "name-action",
        severity: "warning",
        recordKind: "entity",
        id,
        message: `"${name}" contains a verb. A node is a noun; put the action on an edge.`,
      });
    }
    const unresolved = str(rec(entity["attributes"])["identityResolution"]) === "unresolved";
    if (str(entity["type"]) === "person" && nameTokens(name).length === 1 && !unresolved) {
      findings.push({
        kind: "name-ambiguous",
        severity: "info",
        recordKind: "entity",
        id,
        message: `"${name}" is one word and cannot be told from another person; give the full name from a source, or mark identityResolution as unresolved.`,
      });
    }
  }
}

function auditPredicates(relationships: readonly Rec[], findings: AuditFinding[]): void {
  for (const relationship of relationships) {
    const predicate = str(relationship["predicate"]);
    const generic = GENERIC_PREDICATES.has(predicate.toLowerCase());
    if (generic || !PREDICATE_FORM.test(predicate)) {
      findings.push({
        kind: "predicate-form",
        severity: "error",
        recordKind: "relationship",
        id: str(relationship["id"]),
        message: generic
          ? `Predicate "${predicate}" is generic; name the action.`
          : `Predicate "${predicate}" must be one lowerCamel verb with at most one particle (kidnaps, searchesFor); no entity, place, date or cause inside it.`,
      });
    }
  }
}

function auditOccurrenceType(occurrence: Rec, findings: AuditFinding[]): void {
  const id = str(occurrence["id"]);
  const type = str(occurrence["occurrenceType"]);
  if (!type) return;
  const definition = occurrenceTypeDefinition(type);
  if (!definition) {
    findings.push({
      kind: "unknown-occurrence-type",
      severity: "info",
      recordKind: "occurrence",
      id,
      message: `Occurrence type "${type}" is not in the registry; it is kept as imported. Use a registered type or register this one.`,
    });
    return;
  }
  const roles = list(occurrence["participantContexts"])
    .map((context) => str(context["roleType"]).toLowerCase())
    .filter(Boolean);
  if (
    definition.expectedParticipantRoles.length > 0 &&
    roles.length > 0 &&
    !roles.some((role) => definition.expectedParticipantRoles.includes(role))
  ) {
    findings.push({
      kind: "type-roles-missing",
      severity: "info",
      recordKind: "occurrence",
      id,
      message: `A ${definition.label.toLowerCase()} usually names ${definition.expectedParticipantRoles.join(" or ")}; the stated roles are ${roles.join(", ")}. Unusual evidence is allowed.`,
    });
  }
}

function auditOccurrences(occurrences: readonly Rec[], findings: AuditFinding[]): void {
  for (const occurrence of occurrences) {
    const id = str(occurrence["id"]);
    auditOccurrenceType(occurrence, findings);
    const time = rec(occurrence["time"]);
    const startValue = str(rec(time["start"])["value"]);
    const endValue = str(rec(time["end"])["value"]);
    const span = bounds(occurrence["time"]);
    if (startValue && endValue) {
      const start = parseTemporalSpan(startValue);
      const end = parseTemporalSpan(endValue);
      if (start?.from != null && end?.to != null && end.to < start.from) {
        findings.push({
          kind: "date-order",
          severity: "error",
          recordKind: "occurrence",
          id,
          message: `Ends (${endValue}) before it starts (${startValue}).`,
        });
        continue;
      }
    }
    if (span && span.to - span.from > LONG_SPAN_DAYS * DAY_MS) {
      findings.push({
        kind: "long-span",
        severity: "info",
        recordKind: "occurrence",
        id,
        message: `Spans ${Math.round((span.to - span.from) / DAY_MS)} days. A period this long hides other events on the timeline; date the event that began it and show the period as a context band or story.`,
      });
    }
    const sources = strings(occurrence["sourceIds"]).length;
    const basis = strings(rec(occurrence["attributes"])["basis"]);
    const defining = (significanceOf(occurrence) ?? 0) >= 4;
    const accountsOnly = basis.length > 0 && basis.every((entry) => UNOFFICIAL_BASIS.has(entry));
    if (sources < 2 && (defining || accountsOnly)) {
      findings.push({
        kind: "uncorroborated",
        severity: "info",
        recordKind: "occurrence",
        id,
        message: defining
          ? "A defining event (significance 4 or 5) rests on fewer than two sources."
          : `Rests on ${basis.join(", ")} alone with ${sources} source${sources === 1 ? "" : "s"}; find a second, independent record or keep it labelled as an account.`,
      });
    }
  }
  if (occurrences.length >= SIGNIFICANCE_MIN_EVENTS) {
    const rated = occurrences
      .map(significanceOf)
      .filter((value): value is number => value !== null);
    const high = rated.filter((value) => value >= 4).length;
    if (rated.length / occurrences.length < SIGNIFICANCE_MIN_RATED) {
      findings.push({
        kind: "significance-coverage",
        severity: "info",
        recordKind: "occurrence",
        id: "(project)",
        message: `${rated.length} of ${occurrences.length} events carry a significance. Rate at least a quarter so zooming out keeps the defining events.`,
      });
    } else if (high / rated.length > SIGNIFICANCE_MAX_HIGH) {
      findings.push({
        kind: "significance-coverage",
        severity: "info",
        recordKind: "occurrence",
        id: "(project)",
        message: `${high} of ${rated.length} rated events are 4 or 5. When most events are defining none is; keep 4 and 5 for the few that anchor the story.`,
      });
    }
  }
}

function auditSources(sources: readonly Rec[], findings: AuditFinding[]): void {
  for (const source of sources) {
    const attributes = rec(source["attributes"]);
    const pick = (...keys: string[]): string =>
      keys.map((key) => str(source[key]) || str(attributes[key])).find(Boolean) ?? "";
    const missing: string[] = [];
    if (!pick("publishedAt", "date", "retrievedAt", "createdAt", "issuedAt")) missing.push("date");
    if (!pick("url", "publisher", "sourceName", "custodian", "note", "origin"))
      missing.push("origin");
    if (missing.length > 0) {
      findings.push({
        kind: "source-incomplete",
        severity: "info",
        recordKind: "source",
        id: str(source["id"]),
        message: `Source "${str(source["title"])}" states no ${missing.join(" or ")}; a source must say what it is, when it was made and where it came from.`,
      });
    }
  }
}

function auditPlaces(places: readonly Rec[], findings: AuditFinding[]): void {
  for (const place of places) {
    const coordinates = rec(place["geometry"])["coordinates"];
    if (!Array.isArray(coordinates) || coordinates.length === 0) continue;
    const attributes = rec(place["attributes"]);
    const missing: string[] = [];
    if (!str(attributes["crs"])) missing.push("coordinate reference system (crs)");
    if (
      str(rec(place["geometry"])["type"]) === "Point" &&
      attributes["radiusMeters"] === undefined &&
      attributes["uncertaintyMeters"] === undefined
    )
      missing.push("positional uncertainty (radiusMeters)");
    if (missing.length > 0) {
      findings.push({
        kind: "place-spec",
        severity: "warning",
        recordKind: "place",
        id: str(place["id"]),
        message: `Place "${str(place["name"])}" has coordinates but no ${missing.join(" or ")}.`,
      });
    }
  }
}

export function auditCaseFileStandards(project: Rec): AuditFinding[] {
  const findings: AuditFinding[] = [];
  auditNames(list(project["entities"]), findings);
  auditPredicates(list(project["relationships"]), findings);
  auditOccurrences(list(project["occurrences"]), findings);
  auditSources(list(project["sources"]), findings);
  auditPlaces(list(project["places"]), findings);
  return findings;
}
