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
  itemIds: "provenance-bound",
  sourceIds: "provenance-bound",
  confidence: "provenance-bound",
  attributes: "presentation",
} satisfies Record<keyof CanonicalRelationship, FieldClass>);

export type EditDimension = "subject" | "object" | "predicate" | "place" | "time";
export type FieldAction = "keep" | "clear" | "review";

type Relationship = Readonly<Record<string, unknown>> & {
  readonly attributes?: Readonly<Record<string, unknown>>;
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
}

const DIMENSION_FIELDS: readonly (readonly [EditDimension, string])[] = [
  ["subject", "subjectId"],
  ["object", "objectId"],
  ["predicate", "predicate"],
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
  if (
    typeof before["id"] !== "string" ||
    before["id"].trim().length === 0 ||
    before["id"] !== after["id"]
  ) {
    throw new Error("An in-place edit must preserve the existing relationship identity.");
  }
}

const present = (value: unknown): boolean =>
  Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null;

export function assessRelationshipEdit(before: Relationship, after: Relationship): EditAssessment {
  assertRelationshipIdentity(before, after);
  const dimensions = DIMENSION_FIELDS.filter(
    ([, field]) => !same(before[field], after[field]),
  ).map(([dimension]) => dimension);
  const changed = new Set<EditDimension>(dimensions);
  const fields = Object.entries(FIELD_CLASSES).map(([field, fieldClass]): FieldAssessment => {
    let action: FieldAction = "keep";
    if (fieldClass === "subject-bound" && changed.has("subject") && present(before[field])) {
      action = "clear";
    } else if (fieldClass === "object-bound" && changed.has("object") && present(before[field])) {
      action = "clear";
    } else if (
      fieldClass === "predicate-bound" &&
      changed.has("predicate") &&
      present(before[field])
    ) {
      action = "clear";
    } else if (fieldClass === "provenance-bound" && dimensions.length > 0 && present(before[field])) {
      action = "review";
    }
    return { field, class: fieldClass, action };
  });
  return {
    dimensions,
    reviewRequired: fields.some((entry) => entry.action === "review"),
    fields,
  };
}

export interface EditOptions {
  readonly at: string;
  /** Fields the user explicitly confirmed should carry over to the new assertion. */
  readonly confirm?: readonly string[];
}

export interface EditHistoryEntry {
  readonly at: string;
  readonly dimensions: EditDimension[];
  readonly previous: Relationship;
}

export interface EditResult {
  readonly relationship: Relationship;
  readonly assessment: EditAssessment;
  readonly history: EditHistoryEntry[];
}

export function applyReviewedEdit(
  before: Relationship,
  after: Relationship,
  options: EditOptions,
): EditResult {
  const assessment = assessRelationshipEdit(before, after);
  const confirmed = new Set(options.confirm ?? []);
  const next: Record<string, unknown> = { ...after };
  for (const entry of assessment.fields) {
    if (entry.action === "clear" && !confirmed.has(entry.field)) delete next[entry.field];
  }
  if (assessment.reviewRequired) {
    next["attributes"] = { ...(after.attributes ?? {}), supportReview: "required" };
  }
  const history: EditHistoryEntry[] =
    assessment.dimensions.length > 0
      ? [{ at: options.at, dimensions: assessment.dimensions, previous: before }]
      : [];
  return { relationship: next, assessment, history };
}
