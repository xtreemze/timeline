/**
 * Maps the in-app workspace project (`items`, `evidence`, stories by `itemIds`) onto the
 * canonical query shape (`occurrences`, `sources`, stories by `occurrenceIds`), so the same
 * read-only tools answer questions about the project open in the page. Nothing is invented:
 * ids, times, evidence links and relationships are carried across unchanged.
 */

import type { ProjectLike } from "./project-property-graph.ts";

type Rec = Readonly<Record<string, unknown>>;

function list(value: unknown): readonly Rec[] {
  return Array.isArray(value) ? (value as readonly Rec[]) : [];
}

function ids(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

export function legacyTimelineToQueryProject(timeline: Rec): ProjectLike {
  const hasCanonical = Array.isArray(timeline["occurrences"]);
  if (hasCanonical) return timeline as ProjectLike;
  return {
    entities: list(timeline["entities"]),
    places: list(timeline["places"]),
    categories: list(timeline["categories"]),
    relationships: list(timeline["relationships"]).map((relationship) => ({
      ...relationship,
      sourceIds: ids(relationship["sourceIds"]).length
        ? ids(relationship["sourceIds"])
        : ids(relationship["evidenceIds"]),
    })),
    sources: list(timeline["evidence"]).map((evidence) => ({
      id: evidence["id"],
      title: evidence["title"] ?? evidence["sourceName"],
      kind: evidence["type"],
      note: evidence["note"],
      attributes: {},
    })),
    occurrences: list(timeline["items"]).map((item) => ({
      id: item["id"],
      title: item["title"],
      time: item["time"],
      placeId: item["placeId"],
      sourceIds: ids(item["evidenceIds"]),
      participantContexts: [],
      relationshipIds: [],
      attributes: {
        description: item["description"],
        categoryId: item["categoryId"],
        ...((item["extensions"] as Rec | undefined)?.["dateNote"] ? { dateNote: (item["extensions"] as Rec)["dateNote"] } : {}),
      },
    })),
    stories: list(timeline["stories"]).map((story) => ({
      id: story["id"],
      title: story["title"],
      description: story["description"],
      occurrenceIds: ids(story["itemIds"]),
    })),
  };
}
