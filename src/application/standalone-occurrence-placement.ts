interface PlacementItem {
  readonly extensions?: unknown;
}

export interface StandaloneOccurrencePlacement {
  readonly placeId: string | undefined;
  readonly participantEntityIds: readonly string[];
}

/**
 * What the map can use for an event that has no relationship: the place and participants its
 * occurrence carried in, limited to entities and places the workspace still holds. Null when
 * nothing usable remains, so the event is simply not projected.
 */
export function standaloneOccurrencePlacement(
  item: PlacementItem,
  known: { readonly entityIds: ReadonlySet<string>; readonly placeIds: ReadonlySet<string> },
): StandaloneOccurrencePlacement | null {
  const extensions = item.extensions as { lumProject?: Record<string, unknown> } | undefined;
  const kept = extensions?.lumProject;
  if (!kept || typeof kept !== "object") return null;
  const placeId =
    typeof kept["placeId"] === "string" && known.placeIds.has(kept["placeId"]) ? kept["placeId"] : undefined;
  const participantEntityIds = (
    Array.isArray(kept["participantEntityIds"]) ? kept["participantEntityIds"] : []
  )
    .map(String)
    .filter((id) => known.entityIds.has(id));
  if (participantEntityIds.length === 0) return null;
  return { placeId, participantEntityIds };
}
