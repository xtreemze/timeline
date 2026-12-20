/**
 * Read-only query service over a canonical Lūm project.
 *
 * One object, used by the `lum-query` CLI and the stdio MCP server. All methods
 * return plain JSON, carry provenance (source ids, basis, classification), and never
 * mutate the project.
 */

import { type CypherOptions, type CypherResult, runCypher } from "./cypher-subset.ts";
import { type AuditKind, auditProjectFacts, summarizeAudit } from "./project-fact-audit.ts";
import {
  buildPropertyGraph,
  describeGraphVocabulary,
  type ProjectLike,
} from "./project-property-graph.ts";
import { buildOverview, buildSubgraph, type OverviewOptions } from "./project-query-overview.ts";
import { parseTemporalSpan } from "./temporal-notation.ts";

type Rec = Readonly<Record<string, unknown>>;

function list(value: unknown): readonly Rec[] {
  return Array.isArray(value) ? (value as readonly Rec[]) : [];
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function fold(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export const QUERY_CONVENTIONS = Object.freeze({
  dates:
    "Times are ISO 8601-1 / EDTF strings truncated to their recorded precision (`2010`, `2010-05`, `2010-05-06`, `2010-05-06T14:30`). `a/b` is an interval and `..` an open end. `weakPrecision` is true when the day is not recorded. A range is a period, not a point.",
  provenance:
    "`sourceIds` on an edge or occurrence point at Source nodes. `basis` says what the statement rests on (official, state-position, press, correspondence, own-words, family, owner, inference, country-information). `classification` carries the editor's reliability note. Family and owner accounts are accounts, not findings.",
  identity:
    "One node per entity. `identityResolution: unresolved` marks an unknown actor (for example unidentified gunmen) and is never a person. Names carry no verbs; actions are relationship types.",
  edges:
    "Each relationship is one directed action fact, typed by its predicate in UPPER_SNAKE_CASE (kidnaps -> KIDNAPS). Structural edges: INVOLVES, OCCURS_AT, CITES, IN_STORY, IN_CATEGORY.",
  silence:
    "Absence of a record is not evidence that something did not happen. Report what the record states, and what it does not state.",
});

export interface QueryService {
  describe(): Record<string, unknown>;
  cypher(query: string, options?: CypherOptions): CypherResult;
  get(id: string): Record<string, unknown> | null;
  search(text: string, limit?: number): readonly Record<string, unknown>[];
  timeline(options: TimelineQuery): readonly Record<string, unknown>[];
  factsForSource(sourceId: string): readonly Record<string, unknown>[];
  audit(kinds?: readonly AuditKind[]): Record<string, unknown>;
  overview(options?: OverviewOptions): Record<string, unknown>;
  subgraph(occurrenceIds: readonly string[]): Record<string, unknown>;
}

export interface TimelineRadius {
  readonly longitude: number;
  readonly latitude: number;
  readonly meters: number;
}

const MAX_RADIUS_METERS = 1_000_000;
const EARTH_RADIUS_METERS = 6_371_008.8;
const radians = (degrees: number): number => (degrees * Math.PI) / 180;

function coordinate(value: unknown, limit: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;
}

function isSourceRecordId(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim() || value.length > 512) return false;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) return false;
  }
  return true;
}

function readRadius(value: unknown): TimelineRadius | null {
  if (value === undefined) return null;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const radius = value as Rec;
    const longitude = radius["longitude"];
    const latitude = radius["latitude"];
    const meters = radius["meters"];
    if (
      Object.keys(radius).length === 3 &&
      ["longitude", "latitude", "meters"].every((key) => Object.hasOwn(radius, key)) &&
      coordinate(longitude, 180) &&
      coordinate(latitude, 90) &&
      typeof meters === "number" &&
      Number.isFinite(meters) &&
      meters > 0 &&
      meters <= MAX_RADIUS_METERS
    )
      return { longitude, latitude, meters };
  }
  throw new Error(
    "Timeline radius needs WGS84 longitude, latitude and positive meters (up to 1000000).",
  );
}

function pointInRadius(place: Rec | undefined, radius: TimelineRadius): boolean {
  if (place?.["geometryType"] !== "Point") return false;
  const longitude = place["longitude"];
  const latitude = place["latitude"];
  if (!coordinate(longitude, 180) || !coordinate(latitude, 90)) return false;
  const deltaLatitude = radians(latitude - radius.latitude);
  const deltaLongitude = radians(longitude - radius.longitude);
  const haversine =
    Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(radians(latitude)) *
      Math.cos(radians(radius.latitude)) *
      Math.sin(deltaLongitude / 2) ** 2;
  const distance = 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, haversine)));
  return distance <= radius.meters;
}

export interface TimelineQuery {
  /** ISO 8601 / EDTF span: `2010`, `2010-05/2011-02`, `../2011-12`. */
  readonly span?: string;
  readonly entityId?: string;
  readonly placeId?: string;
  readonly storyId?: string;
  /** Exact source ID directly cited by the occurrence, not by a related record. */
  readonly sourceId?: string;
  /** Point-geometry anchors only; this does not assert an exact occurrence location. */
  readonly radius?: TimelineRadius;
  readonly basis?: string;
  readonly limit?: number;
}

export function createQueryService(project: ProjectLike, meta: Rec = {}): QueryService {
  const graph = buildPropertyGraph(project);
  const entities = list(project.entities);
  const occurrences = list(project.occurrences);
  const relationships = list(project.relationships);
  const places = list(project.places);
  const sources = list(project.sources);
  const stories = list(project.stories);

  const byId = new Map<string, { kind: string; record: Rec }>();
  for (const [kind, records] of [
    ["entity", entities],
    ["occurrence", occurrences],
    ["relationship", relationships],
    ["place", places],
    ["source", sources],
    ["story", stories],
    ["category", list(project.categories)],
  ] as const) {
    for (const record of records) {
      const id = str(record["id"]);
      if (id && !byId.has(id)) byId.set(id, { kind, record });
    }
  }

  const entityName = (id: string): string =>
    str(entities.find((entity) => str(entity["id"]) === id)?.["name"]) || id;

  const service: QueryService = {
    describe() {
      const vocabulary = describeGraphVocabulary(graph);
      const dates = occurrences
        .map((occurrence) =>
          str(
            occurrence["time"] &&
              (occurrence["time"] as Rec)["start"] &&
              ((occurrence["time"] as Rec)["start"] as Rec)["value"],
          ),
        )
        .filter(Boolean)
        .sort();
      return {
        ...meta,
        counts: {
          entities: entities.length,
          relationships: relationships.length,
          occurrences: occurrences.length,
          places: places.length,
          sources: sources.length,
          stories: stories.length,
        },
        span: { earliest: dates[0] ?? null, latest: dates.at(-1) ?? null },
        stories: stories.map((story) => ({
          id: story["id"],
          title: story["title"],
          occurrences: ((story["occurrenceIds"] as unknown[] | undefined) ?? []).length,
        })),
        graph: vocabulary,
        conventions: QUERY_CONVENTIONS,
        tools: "cypher (read-only openCypher subset), get, search, timeline, sources, audit",
        exampleQueries: [
          "MATCH (a:Entity)-[r]->(b:Entity) WHERE r.start >= '2010' AND r.start < '2011' RETURN a.name, type(r), b.name, r.edtf, r.sourceIds ORDER BY r.start",
          "MATCH (o:Occurrence) WHERE o.weakPrecision RETURN o.id, o.title, o.edtf",
          "MATCH (o:Occurrence)-[:CITES]->(s:Source {id: $source}) RETURN o.id, o.title, o.edtf",
        ],
      };
    },

    cypher(query, options) {
      return runCypher(graph, query, options);
    },

    get(id) {
      const found = byId.get(id);
      if (!found) return null;
      const record = found.record;
      const out: Record<string, unknown> = { kind: found.kind, record };
      if (found.kind === "entity") {
        out["facts"] = relationships
          .filter(
            (relationship) => relationship["subjectId"] === id || relationship["objectId"] === id,
          )
          .map((relationship) => ({
            id: relationship["id"],
            subject: entityName(str(relationship["subjectId"])),
            predicate: relationship["predicate"],
            object: entityName(str(relationship["objectId"])),
            time: relationship["time"],
            sourceIds: relationship["sourceIds"],
            occurrenceIds: relationship["itemIds"],
          }));
      }
      if (found.kind === "occurrence") {
        out["facts"] = relationships
          .filter((relationship) =>
            (relationship["itemIds"] as unknown[] | undefined)?.includes(id),
          )
          .map((relationship) => ({
            id: relationship["id"],
            subject: entityName(str(relationship["subjectId"])),
            predicate: relationship["predicate"],
            object: entityName(str(relationship["objectId"])),
            sourceIds: relationship["sourceIds"],
          }));
        out["sources"] = ((record["sourceIds"] as string[] | undefined) ?? []).map(
          (sourceId) => byId.get(sourceId)?.record ?? { id: sourceId, missing: true },
        );
      }
      return out;
    },

    search(text, limit = 25) {
      const needle = fold(text.trim());
      if (!needle) return [];
      const hits: Record<string, unknown>[] = [];
      const consider = (kind: string, record: Rec, haystacks: readonly string[]): void => {
        if (hits.length >= limit) return;
        if (haystacks.some((entry) => fold(entry).includes(needle))) {
          hits.push({
            kind,
            id: record["id"],
            label: record["name"] ?? record["title"],
            time:
              kind === "occurrence"
                ? ((record["time"] as Rec | undefined)?.["start"] as Rec | undefined)?.["value"]
                : undefined,
          });
        }
      };
      for (const entity of entities)
        consider("entity", entity, [
          str(entity["name"]),
          ...((entity["alternateNames"] as string[] | undefined) ?? []),
          str((entity["attributes"] as Rec | undefined)?.["fullName"]),
        ]);
      for (const occurrence of occurrences)
        consider("occurrence", occurrence, [
          str(occurrence["title"]),
          str((occurrence["attributes"] as Rec | undefined)?.["description"]),
        ]);
      for (const place of places) consider("place", place, [str(place["name"])]);
      for (const source of sources)
        consider("source", source, [str(source["title"]), str(source["id"])]);
      return hits;
    },

    timeline(query) {
      const radius = readRadius(query.radius);
      const sourceId = query.sourceId;
      if (sourceId !== undefined && !isSourceRecordId(sourceId))
        throw new Error("Timeline sourceId needs a non-empty source record ID.");
      const span = query.span ? parseTemporalSpan(query.span) : null;
      if (query.span && !span)
        throw new Error(
          `Cannot read span "${query.span}". Use ISO 8601 like 2010, 2010-05/2011-02 or ../2011.`,
        );
      const limit = Math.min(Math.max(query.limit ?? 100, 1), 1000);
      const story = query.storyId ? stories.find((entry) => entry["id"] === query.storyId) : null;
      if (query.storyId && !story) throw new Error(`No story "${query.storyId}".`);
      const inStory = story ? new Set((story["occurrenceIds"] as string[]) ?? []) : null;
      const involvedByEntity = query.entityId
        ? new Set(
            relationships
              .filter(
                (relationship) =>
                  relationship["subjectId"] === query.entityId ||
                  relationship["objectId"] === query.entityId,
              )
              .flatMap((relationship) => (relationship["itemIds"] as string[]) ?? []),
          )
        : null;
      if (sourceId !== undefined && !graph.nodes.has(`source:${sourceId}`)) return [];
      const radiusMatches = radius ? new Map<string, boolean>() : null;
      const rows = graph.nodes.values();
      const out: Record<string, unknown>[] = [];
      for (const node of rows) {
        if (!node.labels.includes("Occurrence")) continue;
        const id = str(node.props["id"]);
        if (inStory && !inStory.has(id)) continue;
        if (involvedByEntity && !involvedByEntity.has(id)) {
          const participants = list(
            occurrences.find((entry) => entry["id"] === id)?.["participantContexts"] as never,
          );
          if (!participants.some((context) => context["entityId"] === query.entityId)) continue;
        }
        if (query.placeId && node.props["placeId"] !== query.placeId) continue;
        if (
          sourceId !== undefined &&
          !(node.props["sourceIds"] as readonly string[]).includes(sourceId)
        )
          continue;
        if (radius && radiusMatches) {
          const key = str(node.props["placeId"]);
          let inside = radiusMatches.get(key);
          if (inside === undefined) {
            inside = pointInRadius(graph.nodes.get(`place:${key}`)?.props, radius);
            radiusMatches.set(key, inside);
          }
          if (!inside) continue;
        }
        if (query.basis && !((node.props["basis"] as string[]) ?? []).includes(query.basis))
          continue;
        if (span) {
          const start = typeof node.props["start"] === "string" ? node.props["start"] : null;
          const end = typeof node.props["end"] === "string" ? node.props["end"] : start;
          const lower = start ? parseTemporalSpan(start) : null;
          const upper = end ? parseTemporalSpan(end) : null;
          if (!(lower && upper)) continue;
          const lowerBound = lower.from ?? Number.NEGATIVE_INFINITY;
          const upperBound = upper.to ?? Number.POSITIVE_INFINITY;
          if (span.to !== null && lowerBound > span.to) continue;
          if (span.from !== null && upperBound < span.from) continue;
        }
        out.push({
          id,
          title: node.props["title"],
          edtf: node.props["edtf"],
          precision: node.props["precision"],
          weakPrecision: node.props["weakPrecision"],
          placeId: node.props["placeId"],
          basis: node.props["basis"],
          sourceIds: node.props["sourceIds"],
          dateNote: node.props["dateNote"],
        });
      }
      out.sort((a, b) => {
        const dateOrder = str(a["edtf"]).localeCompare(str(b["edtf"]));
        if (dateOrder) return dateOrder;
        const left = str(a["id"]);
        const right = str(b["id"]);
        return left < right ? -1 : left > right ? 1 : 0;
      });
      return out.slice(0, limit);
    },

    factsForSource(sourceId) {
      const rows: Record<string, unknown>[] = [];
      for (const occurrence of occurrences) {
        if (((occurrence["sourceIds"] as string[]) ?? []).includes(sourceId)) {
          rows.push({
            kind: "occurrence",
            id: occurrence["id"],
            title: occurrence["title"],
            time: ((occurrence["time"] as Rec | undefined)?.["start"] as Rec | undefined)?.[
              "value"
            ],
          });
        }
      }
      for (const relationship of relationships) {
        if (((relationship["sourceIds"] as string[]) ?? []).includes(sourceId)) {
          rows.push({
            kind: "relationship",
            id: relationship["id"],
            statement: `${entityName(str(relationship["subjectId"]))} ${str(relationship["predicate"])} ${entityName(str(relationship["objectId"]))}`,
          });
        }
      }
      return rows;
    },

    overview(options) {
      return buildOverview(project, options);
    },

    subgraph(occurrenceIds) {
      return buildSubgraph(project, occurrenceIds);
    },

    audit(kinds) {
      const findings = auditProjectFacts(project).filter(
        (finding) => !kinds || kinds.includes(finding.kind),
      );
      return {
        summary: summarizeAudit(findings),
        findings: findings.slice(0, 500),
        truncated: findings.length > 500,
      };
    },
  };
  return service;
}
