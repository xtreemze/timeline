import type { ApplicationSelection } from "./selection.ts";

interface TimelineSelectionRelation {
  readonly id?: unknown;
  readonly subjectId?: unknown;
  readonly objectId?: unknown;
}

interface TimelineSelectionLocation {
  readonly id?: unknown;
}

export interface TimelineSelectionItem {
  readonly id: string;
  readonly relationshipId?: unknown;
  readonly location?: unknown;
  readonly participantIds?: readonly string[];
  readonly relations?: unknown;
}

export interface TimelineSelectionProjection {
  readonly itemIds: readonly string[];
  readonly relationshipId: string | null;
}

function text(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function relations(item: TimelineSelectionItem): readonly TimelineSelectionRelation[] {
  return Array.isArray(item.relations)
    ? item.relations.filter(
        (value): value is TimelineSelectionRelation =>
          typeof value === "object" && value !== null && !Array.isArray(value),
      )
    : [];
}

function locationId(item: TimelineSelectionItem): string {
  const location = item.location;
  return typeof location === "object" && location !== null && !Array.isArray(location)
    ? text((location as TimelineSelectionLocation).id)
    : "";
}

function matchesSelection(item: TimelineSelectionItem, selection: ApplicationSelection): boolean {
  const { kind, id } = selection;
  if (kind === "place") return locationId(item) === id;
  if (kind === "entity") {
    return (
      item.participantIds?.includes(id) === true ||
      relations(item).some(
        (relation) => text(relation.subjectId) === id || text(relation.objectId) === id,
      )
    );
  }
  return (
    item.id === id ||
    text(item.relationshipId) === id ||
    relations(item).some((relation) => text(relation.id) === id)
  );
}

/**
 * Project canonical application selection onto existing chronology presentation.
 *
 * This is intentionally one-way and read-only. It never chooses canonical
 * selection from timeline state and never opens focus/detail UI.
 */
export function projectTimelineSelection(
  selection: ApplicationSelection | null,
  items: readonly TimelineSelectionItem[],
): TimelineSelectionProjection {
  if (!selection) {
    return Object.freeze({ itemIds: Object.freeze([]), relationshipId: null });
  }

  const relationshipId = selection.kind === "relationship" ? selection.id : null;
  const requestedItemId = text(selection.itemId);
  const requestedItem = requestedItemId ? items.find((item) => item.id === requestedItemId) : null;
  if (requestedItem && matchesSelection(requestedItem, selection)) {
    return Object.freeze({ itemIds: Object.freeze([requestedItem.id]), relationshipId });
  }

  const selected = new Set<string>();
  for (const item of items) {
    if (matchesSelection(item, selection)) selected.add(item.id);
  }
  return Object.freeze({ itemIds: Object.freeze([...selected].sort()), relationshipId });
}

/** An occurrence with several edge owners has no unique reverse hover target. */
export function selectionForTimelineItemEmphasis(item: TimelineSelectionItem): ApplicationSelection | null {
  const owners = [...new Set(relations(item).map((relation) => text(relation.id)).filter(Boolean))];
  const id = owners.length === 1 ? owners[0] : owners.length === 0 ? text(item.relationshipId) : "";
  if (id) return Object.freeze({ kind: "relationship", id, itemId: item.id });
  if (owners.length > 1) return null;
  const participants = [...new Set(item.participantIds ?? [])];
  if (participants.length === 1 && participants[0]) {
    return Object.freeze({ kind: "entity", id: participants[0], itemId: item.id });
  }
  const placeId = locationId(item);
  return placeId ? Object.freeze({ kind: "place", id: placeId, itemId: item.id }) : null;
}
