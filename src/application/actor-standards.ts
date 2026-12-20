/**
 * Actor standards audit (docs/ACTOR-STANDARDS.md): the checkable part of the Person,
 * Organization and legal-entity semantics.
 *
 *  - identifier-invalid: an ISNI or LEI whose check digits fail, or a legal-form code that is not
 *    a four-character ISO 20275 code. Identifiers are optional and never required;
 *  - identifier-duplicate: one identifier on two entities (strict uniqueness);
 *  - scalar-biographical-field: a fact that occurrences carry (birthplace, employer, ...) held as
 *    a scalar field on an entity;
 *  - representation-collapsed: a participant recorded as representing themselves.
 *
 * Read-only. It reports weakness; it never decides what is true.
 */

import type { AuditFinding } from "./project-fact-audit.ts";

type Rec = Readonly<Record<string, unknown>>;

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const rec = (value: unknown): Rec => (value && typeof value === "object" ? (value as Rec) : {});
const list = (value: unknown): readonly Rec[] =>
  Array.isArray(value) ? (value as readonly Rec[]) : [];

/** ISO 27729: sixteen characters, the last a check character by ISO 7064 MOD 11-2. */
export function isValidIsni(value: string): boolean {
  const compact = value.replace(/[\s-]/gu, "").toUpperCase();
  if (!/^\d{15}[\dX]$/u.test(compact)) return false;
  let total = 0;
  for (const digit of compact.slice(0, 15)) total = (total + Number(digit)) * 2;
  const result = (12 - (total % 11)) % 11;
  return compact[15] === (result === 10 ? "X" : String(result));
}

/** ISO 17442-1: twenty alphanumeric characters whose letters-as-numbers value is 1 modulo 97. */
export function isValidLei(value: string): boolean {
  const compact = value.replace(/\s/gu, "").toUpperCase();
  if (!/^[A-Z0-9]{18}\d{2}$/u.test(compact)) return false;
  let remainder = 0;
  for (const char of compact) {
    for (const digit of String(Number.parseInt(char, 36)))
      remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** ISO 20275: an entity legal form code has four alphanumeric characters. */
const LEGAL_FORM_CODE = /^[A-Z0-9]{4}$/u;

/** Facts that belong on occurrences with time, place and evidence, not on the entity. */
const BIOGRAPHICAL_FIELDS = [
  "birthplace",
  "placeOfBirth",
  "school",
  "education",
  "employer",
  "workplace",
  "profession",
  "occupation",
  "residence",
  "nationality",
  "citizenship",
  "maritalStatus",
  "office",
];

const normalizeValue = (value: string): string => value.replace(/[\s-]/gu, "").toUpperCase();

function auditIdentifiers(entities: readonly Rec[], findings: AuditFinding[]): void {
  const seen = new Map<string, string>();
  for (const entity of entities) {
    const id = str(entity["id"]);
    for (const identifier of list(entity["identifiers"])) {
      const scheme = str(identifier["scheme"]).trim();
      const value = str(identifier["value"]).trim();
      const upper = scheme.toUpperCase();
      if ((upper === "ISNI" && !isValidIsni(value)) || (upper === "LEI" && !isValidLei(value))) {
        findings.push({
          kind: "identifier-invalid",
          severity: "warning",
          recordKind: "entity",
          id,
          message: `${scheme} "${value}" fails its check digits; correct it from the issuing register or remove it. An identifier is never required.`,
        });
      }
      const key = `${upper}:${normalizeValue(value)}`;
      const first = seen.get(key);
      if (first && first !== id) {
        findings.push({
          kind: "identifier-duplicate",
          severity: "error",
          recordKind: "entity",
          id: first,
          related: [id],
          message: `${scheme} "${value}" is on both ${first} and ${id}; one entity per thing, so merge them or correct the identifier.`,
        });
      } else if (!first) seen.set(key, id);
    }
    const form = str(rec(entity["attributes"])["legalFormCode"]);
    if (form && !LEGAL_FORM_CODE.test(form.toUpperCase())) {
      findings.push({
        kind: "identifier-invalid",
        severity: "warning",
        recordKind: "entity",
        id,
        message: `Legal-form code "${form}" is not a four-character ISO 20275 code.`,
      });
    }
  }
}

function auditScalarFacts(entities: readonly Rec[], findings: AuditFinding[]): void {
  for (const entity of entities) {
    if (str(entity["type"]) !== "person") continue;
    const attributes = rec(entity["attributes"]);
    const present = BIOGRAPHICAL_FIELDS.filter(
      (field) => attributes[field] !== undefined && attributes[field] !== "",
    );
    if (present.length > 0) {
      findings.push({
        kind: "scalar-biographical-field",
        severity: "info",
        recordKind: "entity",
        id: str(entity["id"]),
        message: `${present.join(", ")} held on the person; record each as an occurrence with time, place and evidence, and derive the summary.`,
      });
    }
  }
}

function auditRepresentation(occurrences: readonly Rec[], findings: AuditFinding[]): void {
  for (const occurrence of occurrences) {
    for (const context of list(occurrence["participantContexts"])) {
      const actor = str(context["entityId"]);
      if (actor && actor === str(context["representedEntityId"])) {
        findings.push({
          kind: "representation-collapsed",
          severity: "warning",
          recordKind: "occurrence",
          id: str(occurrence["id"]),
          message: `${actor} is recorded as representing themselves; keep the natural person and the represented entity as two nodes.`,
        });
      }
    }
  }
}

export function auditActorStandards(project: Rec): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const entities = list(project["entities"]);
  auditIdentifiers(entities, findings);
  auditScalarFacts(entities, findings);
  auditRepresentation(list(project["occurrences"]), findings);
  return findings;
}
