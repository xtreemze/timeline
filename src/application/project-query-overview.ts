/**
 * Broad-to-deep views for agents: a tiered overview and an event-scoped subgraph.
 * Structural facts only (counts, dates, sources, degree); no judgement about merit.
 *
 * Importance here is the project's own `attributes.significance` when authors set it, else
 * the derived weight from `eventSignificance`; actors are ranked by how many facts they
 * take part in. These are navigation aids, not findings.
 */

import { eventSignificance } from "./event-composition.ts";
import type { ProjectLike } from "./project-property-graph.ts";
import { describeTemporalExtent } from "./temporal-notation.ts";

type Rec = Readonly<Record<string, unknown>>;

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

function when(occurrence: Rec): string {
  return describeTemporalExtent(occurrence["time"] as never).edtf ?? "";
}

/** Compact row for one event: [id, date, title, significance, sourceCount]. */
function eventRow(occurrence: Rec): [string, string, string, number, number] {
  return [
    str(occurrence["id"]),
    when(occurrence),
    str(occurrence["title"]),
    eventSignificance(occurrence),
    strings(occurrence["sourceIds"]).length,
  ];
}

function byImportance(a: Rec, b: Rec): number {
  return eventSignificance(b) - eventSignificance(a) || when(a).localeCompare(when(b));
}

export interface OverviewOptions {
  /** 0 = headline, 1 = stories with their leading events, 2 = every year with its leading events. */
  readonly level?: number;
  /** Events listed per story or year. Default 5, maximum 25. */
  readonly top?: number;
}

export function buildOverview(
  project: ProjectLike,
  options: OverviewOptions = {},
): Record<string, unknown> {
  const level = Math.min(2, Math.max(0, Math.trunc(options.level ?? 0)));
  const top = Math.min(25, Math.max(1, Math.trunc(options.top ?? 5)));
  const occurrences = list(project.occurrences);
  const relationships = list(project.relationships);
  const entities = list(project.entities);
  const stories = list(project.stories);
  const byId = new Map(occurrences.map((occurrence) => [str(occurrence["id"]), occurrence]));

  const degree = new Map<string, number>();
  const predicates = new Map<string, number>();
  for (const relationship of relationships) {
    for (const key of ["subjectId", "objectId"]) {
      const id = str(relationship[key]);
      degree.set(id, (degree.get(id) ?? 0) + 1);
    }
    const predicate = str(relationship["predicate"]);
    predicates.set(predicate, (predicates.get(predicate) ?? 0) + 1);
  }
  const nameOf = new Map(entities.map((entity) => [str(entity["id"]), str(entity["name"])]));
  const dated = occurrences.map(when).filter(Boolean).sort();

  const out: Record<string, unknown> = {
    level,
    columns: ["id", "date", "title", "significance", "sources"],
    span: { first: dated[0] ?? null, last: dated.at(-1) ?? null },
    counts: {
      occurrences: occurrences.length,
      entities: entities.length,
      relationships: relationships.length,
      sources: list(project.sources).length,
      places: list(project.places).length,
    },
    leadingEvents: [...occurrences].sort(byImportance).slice(0, top).map(eventRow),
    mostConnected: [...degree]
      .sort((a, b) => b[1] - a[1])
      .slice(0, top)
      .map(([id, count]) => [id, nameOf.get(id) ?? id, count]),
    commonActions: [...predicates].sort((a, b) => b[1] - a[1]).slice(0, top),
    weakDates: occurrences.filter(
      (occurrence) => describeTemporalExtent(occurrence["time"] as never).weakPrecision,
    ).length,
    unsourcedEvents: occurrences.filter(
      (occurrence) => strings(occurrence["sourceIds"]).length === 0,
    ).length,
  };

  if (level >= 1) {
    out["stories"] = stories.map((story) => {
      const members = strings(story["occurrenceIds"])
        .map((id) => byId.get(id))
        .filter((entry): entry is Rec => entry !== undefined);
      const dates = members.map(when).filter(Boolean).sort();
      return {
        id: story["id"],
        title: story["title"],
        events: members.length,
        first: dates[0] ?? null,
        last: dates.at(-1) ?? null,
        leading: [...members].sort(byImportance).slice(0, top).map(eventRow),
      };
    });
  }
  if (level >= 2) {
    const years = new Map<string, Rec[]>();
    for (const occurrence of occurrences) {
      const year = when(occurrence).slice(0, 4) || "undated";
      years.set(year, [...(years.get(year) ?? []), occurrence]);
    }
    out["years"] = [...years]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([year, members]) => ({
        year,
        events: members.length,
        leading: [...members].sort(byImportance).slice(0, top).map(eventRow),
      }));
  }
  return out;
}

/**
 * The entities and facts of chosen events and nothing else: what the map should show when
 * those events are selected. Compact rows, with entity names resolved once.
 */
export function buildSubgraph(
  project: ProjectLike,
  occurrenceIds: readonly string[],
): Record<string, unknown> {
  const wanted = new Set(occurrenceIds);
  const entities = new Map(list(project.entities).map((entity) => [str(entity["id"]), entity]));
  const places = new Map(
    list(project.places).map((place) => [str(place["id"]), str(place["name"])]),
  );
  const facts: unknown[][] = [];
  const touched = new Set<string>();
  for (const relationship of list(project.relationships)) {
    const itemIds = strings(relationship["itemIds"]);
    if (!itemIds.some((id) => wanted.has(id))) continue;
    const subject = str(relationship["subjectId"]);
    const object = str(relationship["objectId"]);
    touched.add(subject);
    touched.add(object);
    facts.push([
      str(relationship["id"]),
      subject,
      str(relationship["predicate"]),
      object,
      describeTemporalExtent(relationship["time"] as never).edtf,
      places.get(str(relationship["placeId"])) ?? null,
      strings(relationship["sourceIds"]),
      itemIds.filter((id) => wanted.has(id)),
    ]);
  }
  for (const occurrence of list(project.occurrences)) {
    if (!wanted.has(str(occurrence["id"]))) continue;
    for (const context of list(occurrence["participantContexts"]))
      touched.add(str(context["entityId"]));
  }
  const known = new Set(list(project.occurrences).map((occurrence) => str(occurrence["id"])));
  return {
    events: occurrenceIds.filter((id) => known.has(id)),
    unknownEvents: occurrenceIds.filter((id) => !known.has(id)),
    entityColumns: ["id", "name", "type"],
    entities: [...touched]
      .filter((id) => entities.has(id))
      .map((id) => [id, str(entities.get(id)?.["name"]), str(entities.get(id)?.["type"])]),
    factColumns: ["id", "subject", "action", "object", "when", "place", "sources", "events"],
    facts,
  };
}
