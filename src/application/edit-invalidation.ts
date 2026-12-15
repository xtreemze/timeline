/**
 * Edit invalidation for canonical relationships (#997).
 *
 * An in-place edit may change what a relationship asserts. Presentation fields
 * survive. Context bound to the old subject, object or predicate is cleared
 * unless the user confirms it. Evidence and confidence that supported the old
 * assertion are kept but marked for review, never silently carried as support
 * for the new one. The previous assertion is returned for the audit history.
 */
import type { CanonicalRelationship } from "../domain/relationship.ts";

export type FieldClass =
  | "invariant"
  | "fact"
  | "predicate-bound"
  | "subject-bound"
  | "object-bound"
  | "provenance-bound"
  | "structural"
  | "presentation";

export const FIELD_CLASSES = Object.freeze({
  id: "invariant",
  subjectId: "fact",
  objectId: "fact",
  predicate: "fact",
  placeId: "fact",
  time: "fact",
  role: "predicate-bound",
  occurrenceType: "predicate-bound",
  semanticMappings: "predicate-bound",
  subjectContext: "subject-bound",
  objectContext: "object-bound",
  // Links the relationship to its chronology items; evidence lives on those items, not here.
  itemIds: "structural",
  sourceIds: "provenance-bound",
  confidence: "provenance-bound",
  attributes: "presentation",
} satisfies Record<keyof CanonicalRelationship, FieldClass>);

export type EditDimension = "subject" | "object" | "predicate" | "role" | "place" | "time";
export type FieldAction = "keep" | "clear" | "reverify";

/** `attributes` is mixed: these keys carry evidence semantics and follow the support rules. */
export const EVIDENCE_ATTRIBUTE_KEYS: readonly string[] = [
  "basis",
  "sourceQuote",
  "sourceQuotes",
  "classification",
  "supportReview",
];

type Relationship = object;
type Fields = Readonly<Record<string, unknown>>;
const fieldsOf = (value: Relationship): Fields => value as Fields;
const attributesOf = (value: Relationship): Fields => {
  const attributes = fieldsOf(value)["attributes"];
  return attributes && typeof attributes === "object" ? (attributes as Fields) : {};
};

export interface FieldAssessment {
  readonly field: string;
  readonly class: FieldClass;
  readonly action: FieldAction;
}

export interface EditAssessment {
  readonly dimensions: EditDimension[];
  readonly reviewRequired: boolean;
  readonly fields: FieldAssessment[];
  /** Attribute keys that carried evidence semantics for the old assertion. */
  readonly attributeKeys: { readonly reverify: string[] };
}

const DIMENSION_FIELDS: readonly (readonly [EditDimension, string])[] = [
  ["subject", "subjectId"],
  ["object", "objectId"],
  ["predicate", "predicate"],
  ["role", "role"],
  ["place", "placeId"],
  ["time", "time"],
];

// Canonical records are JSON data; object member order has no semantic meaning.
function stableJson(value: unknown): string | undefined {
  return JSON.stringify(value ?? null, (_key, member: unknown) => {
    if (member === null || typeof member !== "object" || Array.isArray(member)) return member;
    const record = member as Readonly<Record<string, unknown>>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  });
}

const same = (left: unknown, right: unknown): boolean => stableJson(left) === stableJson(right);

function assertRelationshipIdentity(before: Relationship, after: Relationship): void {
  const id = fieldsOf(before)["id"];
  if (typeof id !== "string" || id.trim().length === 0 || id !== fieldsOf(after)["id"]) {
    throw new Error("An in-place edit must preserve the existing relationship identity.");
  }
}

const present = (value: unknown): boolean =>
  Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null;

export function assessRelationshipEdit(before: Relationship, after: Relationship): EditAssessment {
  assertRelationshipIdentity(before, after);
  const dimensions = DIMENSION_FIELDS.filter(
    ([, field]) => !same(fieldsOf(before)[field], fieldsOf(after)[field]),
  ).map(([dimension]) => dimension);
  const changed = new Set<EditDimension>(dimensions);
  const fields = Object.entries(FIELD_CLASSES).map(([field, fieldClass]): FieldAssessment => {
    let action: FieldAction = "keep";
    if (fieldClass === "subject-bound" && changed.has("subject") && present(fieldsOf(before)[field])) {
      action = "clear";
    } else if (fieldClass === "object-bound" && changed.has("object") && present(fieldsOf(before)[field])) {
      action = "clear";
    } else if (
      fieldClass === "predicate-bound" &&
      changed.has("predicate") &&
      present(fieldsOf(before)[field])
    ) {
      action = "clear";
    } else if (fieldClass === "provenance-bound" && dimensions.length > 0 && present(fieldsOf(before)[field])) {
      action = "reverify";
    }
    return { field, class: fieldClass, action };
  });
  const reverifyAttributes =
    dimensions.length > 0
      ? Object.keys(attributesOf(before)).filter((key) => EVIDENCE_ATTRIBUTE_KEYS.includes(key))
      : [];
  return {
    dimensions,
    reviewRequired:
      fields.some((entry) => entry.action === "reverify") || reverifyAttributes.length > 0,
    fields,
    attributeKeys: { reverify: reverifyAttributes },
  };
}

export interface EditOptions {
  readonly at?: string;
  /** The project revision this edit is committed in; recorded on the history entry. */
  readonly revision?: number;
  /**
   * Fields the user explicitly re-confirmed for the new assertion: top-level names, or
   * `attributes.<key>` for evidence attributes.
   */
  readonly confirm?: readonly string[];
}

export interface EditHistoryEntry {
  readonly at: string | null;
  readonly revision: number | null;
  readonly dimensions: EditDimension[];
  /** The whole previous assertion, including the support that belonged to it. */
  readonly previous: Relationship;
  /** Fields and attribute keys removed from the current assertion pending re-verification. */
  readonly reverifyFields: string[];
  readonly confirmed: string[];
}

export interface EditResult<T extends Relationship = Relationship> {
  readonly relationship: T;
  readonly assessment: EditAssessment;
  readonly history: EditHistoryEntry[];
}

const EMPTY_SUPPORT: Readonly<Record<string, unknown>> = {
  sourceIds: [],
  itemIds: [],
  confidence: null,
};

/**
 * Applies an edit. Support (sources, evidence items, confidence, evidence attributes) and
 * context bound to the old assertion are removed from the current relationship unless the
 * caller confirms them, so existing audits (`unsourced`) and exports see only support that
 * was re-verified. The old assertion and its support stay in the history entry. A changed
 * identity throws.
 */
export function applyReviewedEdit<T extends Relationship>(
  before: T,
  after: T,
  options: EditOptions,
): EditResult<T> {
  const assessment = assessRelationshipEdit(before, after);
  const confirmed = new Set(options.confirm ?? []);
  const next: T = { ...after };
  const mutable = next as Record<string, unknown>;
  const removed: string[] = [];
  for (const entry of assessment.fields) {
    if (entry.action === "keep" || confirmed.has(entry.field)) continue;
    removed.push(entry.field);
    if (entry.action === "clear") delete mutable[entry.field];
    else if (entry.field in EMPTY_SUPPORT) mutable[entry.field] = EMPTY_SUPPORT[entry.field];
  }
  if (assessment.attributeKeys.reverify.length > 0) {
    const attributes = { ...attributesOf(after) };
    for (const key of assessment.attributeKeys.reverify) {
      if (confirmed.has(`attributes.${key}`)) continue;
      delete attributes[key];
      removed.push(`attributes.${key}`);
    }
    mutable["attributes"] = attributes;
  }
  const history: EditHistoryEntry[] =
    assessment.dimensions.length > 0
      ? [
          {
            at: options.at ?? null,
            revision: options.revision ?? null,
            dimensions: assessment.dimensions,
            previous: before,
            reverifyFields: removed,
            confirmed: [...confirmed],
          },
        ]
      : [];
  return { relationship: next, assessment, history };
}
