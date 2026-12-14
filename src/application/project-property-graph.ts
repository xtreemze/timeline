/**
 * Projects a canonical Lūm project into a labelled property graph for querying.
 *
 * Nodes:  Entity (+ Person | Organization | Group | ...), Place, Source,
 *         Occurrence, Story, Category.
 * Edges:  one per canonical action relationship, typed by the predicate in
 *         UPPER_SNAKE_CASE (`kidnaps` -> KIDNAPS), plus structural edges:
 *         (Occurrence)-[:INVOLVES]->(Entity), (Occurrence)-[:OCCURS_AT]->(Place),
 *         (Occurrence)-[:CITES]->(Source), (Occurrence)-[:IN_STORY]->(Story),
 *         (Occurrence)-[:IN_CATEGORY]->(Category), (Entity)-[:CITES]->(Source).
 *
 * Every fact keeps its provenance: `sourceIds`, `basis`, `classification`, and the
 * time in ISO 8601 / EDTF notation (`start`, `end`, `edtf`, `precision`,
 * `weakPrecision`). Nothing is inferred beyond what the project records.
 */

import type { GraphEdge, GraphNode, PropertyGraph } from "./cypher-subset.ts";
import { describeTemporalExtent } from "./temporal-notation.ts";

type Rec = Readonly<Record<string, unknown>>;

export interface ProjectLike {
  readonly entities?: readonly Rec[];
  readonly relationships?: readonly Rec[];
  readonly occurrences?: readonly Rec[];
  readonly places?: readonly Rec[];
  readonly sources?: readonly Rec[];
  readonly categories?: readonly Rec[];
  readonly stories?: readonly Rec[];
}

function list(value: unknown): readonly Rec[] {
  return Array.isArray(value) ? (value as readonly Rec[]) : [];
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function str(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function record(value: unknown): Rec {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Rec) : {};
}

export function relationshipTypeName(predicate: unknown): string {
  const text = typeof predicate === "string" ? predicate.trim() : "";
  const normalized = text
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();
  if (!normalized) return "ACTION";
  return /^[A-Z_]/.test(normalized) ? normalized : `ACTION_${normalized}`;
}

function titleCase(value: string): string {
  const clean = value.replace(/[^A-Za-z0-9]+/g, " ").trim();
  return clean
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function timeProps(time: unknown): Record<string, unknown> {
  const described = describeTemporalExtent(time as never);
  return {
    start: described.start,
    end: described.end,
    edtf: described.edtf,
    precision: described.precision,
    weakPrecision: described.weakPrecision,
    isRange: described.isRange,
  };
}

function flatten(source: Rec, skip: ReadonlySet<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (skip.has(key)) continue;
    out[key] = value;
  }
  return out;
}

export function buildPropertyGraph(project: ProjectLike): PropertyGraph {
  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  let sequence = 0;

  const addNode = (kind: string, id: string, labels: string[], props: Record<string, unknown>): void => {
    const key = `${kind}:${id}`;
    nodes.set(key, { id: key, labels, props: { ...props, id } });
  };
  const ref = (kind: string, id: string): string | null => {
    const key = `${kind}:${id}`;
    return nodes.has(key) ? key : null;
  };
  const addEdge = (type: string, fromKey: string | null, toKey: string | null, props: Record<string, unknown>): void => {
    if (!(fromKey && toKey)) return;
    sequence += 1;
    edges.push({ id: str(props["id"]) ?? `edge-${sequence}`, type, from: fromKey, to: toKey, props });
  };

  for (const entity of list(project.entities)) {
    const id = str(entity["id"]);
    if (!id) continue;
    const type = str(entity["type"]) ?? "entity";
    const attributes = record(entity["attributes"]);
    addNode("entity", id, ["Entity", titleCase(type)], {
      name: str(entity["name"]),
      type,
      alternateNames: strings(entity["alternateNames"]),
      sourceIds: strings(entity["sourceIds"]),
      attributes,
      identityResolution: str(attributes["identityResolution"]),
    });
  }
  for (const place of list(project.places)) {
    const id = str(place["id"]);
    if (!id) continue;
    const geometry = record(place["geometry"]);
    const coordinates = Array.isArray(geometry["coordinates"]) ? (geometry["coordinates"] as unknown[]) : [];
    addNode("place", id, ["Place"], {
      name: str(place["name"]),
      geographicIdentifier: str(place["geographicIdentifier"]),
      longitude: typeof coordinates[0] === "number" ? coordinates[0] : null,
      latitude: typeof coordinates[1] === "number" ? coordinates[1] : null,
      geometryType: str(geometry["type"]),
      attributes: record(place["attributes"]),
    });
  }
  for (const source of list(project.sources)) {
    const id = str(source["id"]);
    if (!id) continue;
    addNode("source", id, ["Source"], {
      title: str(source["title"]),
      kind: str(source["kind"]),
      note: str(source["note"]),
      attributes: record(source["attributes"]),
    });
  }
  for (const category of list(project.categories)) {
    const id = str(category["id"]);
    if (!id) continue;
    addNode("category", id, ["Category"], { name: str(category["name"]) });
  }
  for (const story of list(project.stories)) {
    const id = str(story["id"]);
    if (!id) continue;
    addNode("story", id, ["Story"], {
      title: str(story["title"]),
      description: str(story["description"]),
    });
  }

  const occurrenceRelationships = new Map<string, string[]>();
  for (const relationship of list(project.relationships)) {
    for (const occurrenceId of strings(relationship["itemIds"])) {
      const bucket = occurrenceRelationships.get(occurrenceId) ?? [];
      bucket.push(str(relationship["id"]) ?? "");
      occurrenceRelationships.set(occurrenceId, bucket);
    }
  }

  const storyOf = new Map<string, string[]>();
  for (const story of list(project.stories)) {
    const storyId = str(story["id"]);
    if (!storyId) continue;
    for (const occurrenceId of strings(story["occurrenceIds"])) {
      const bucket = storyOf.get(occurrenceId) ?? [];
      bucket.push(storyId);
      storyOf.set(occurrenceId, bucket);
    }
  }

  for (const occurrence of list(project.occurrences)) {
    const id = str(occurrence["id"]);
    if (!id) continue;
    const attributes = record(occurrence["attributes"]);
    const classification = str(attributes["classification"]);
    addNode("occurrence", id, ["Occurrence"], {
      title: str(occurrence["title"]),
      description: str(attributes["description"]),
      ...timeProps(occurrence["time"]),
      placeId: str(occurrence["placeId"]),
      sourceIds: strings(occurrence["sourceIds"]),
      basis: strings(attributes["basis"]),
      classification,
      dateNote: str(attributes["dateNote"]),
      categoryId: str(attributes["categoryId"]),
      relationshipIds: occurrenceRelationships.get(id) ?? strings(occurrence["relationshipIds"]),
      attributes,
    });
  }

  for (const relationship of list(project.relationships)) {
    const subject = str(relationship["subjectId"]);
    const object = str(relationship["objectId"]);
    const id = str(relationship["id"]);
    if (!(subject && object && id)) continue;
    const attributes = record(relationship["attributes"]);
    addEdge(relationshipTypeName(relationship["predicate"]), ref("entity", subject), ref("entity", object), {
      id,
      predicate: str(relationship["predicate"]),
      ...timeProps(relationship["time"]),
      placeId: str(relationship["placeId"]),
      occurrenceIds: strings(relationship["itemIds"]),
      sourceIds: strings(relationship["sourceIds"]),
      confidence: typeof relationship["confidence"] === "number" ? relationship["confidence"] : null,
      basis: strings(attributes["basis"]),
      classification: str(attributes["classification"]),
      ...flatten(attributes, new Set(["basis", "classification"])),
    });
  }

  for (const occurrence of list(project.occurrences)) {
    const id = str(occurrence["id"]);
    if (!id) continue;
    const from = ref("occurrence", id);
    const placeId = str(occurrence["placeId"]);
    if (placeId) addEdge("OCCURS_AT", from, ref("place", placeId), {});
    for (const sourceId of strings(occurrence["sourceIds"])) addEdge("CITES", from, ref("source", sourceId), {});
    for (const context of list(occurrence["participantContexts"])) {
      const entityId = str(context["entityId"]);
      if (entityId) addEdge("INVOLVES", from, ref("entity", entityId), {});
    }
    const categoryId = str(record(occurrence["attributes"])["categoryId"]);
    if (categoryId) addEdge("IN_CATEGORY", from, ref("category", categoryId), {});
    for (const storyId of storyOf.get(id) ?? []) addEdge("IN_STORY", from, ref("story", storyId), {});
  }
  for (const entity of list(project.entities)) {
    const id = str(entity["id"]);
    if (!id) continue;
    for (const sourceId of strings(entity["sourceIds"])) addEdge("CITES", ref("entity", id), ref("source", sourceId), {});
  }

  return { nodes, edges };
}

export interface GraphVocabulary {
  readonly labels: Readonly<Record<string, number>>;
  readonly relationshipTypes: Readonly<Record<string, number>>;
  readonly nodeProperties: Readonly<Record<string, readonly string[]>>;
  readonly relationshipProperties: readonly string[];
}

export function describeGraphVocabulary(graph: PropertyGraph): GraphVocabulary {
  const labels: Record<string, number> = {};
  const types: Record<string, number> = {};
  const nodeProps = new Map<string, Set<string>>();
  const edgeProps = new Set<string>();
  for (const node of graph.nodes.values()) {
    for (const label of node.labels) {
      labels[label] = (labels[label] ?? 0) + 1;
      const bucket = nodeProps.get(label) ?? new Set<string>();
      for (const key of Object.keys(node.props)) bucket.add(key);
      nodeProps.set(label, bucket);
    }
  }
  for (const edge of graph.edges) {
    types[edge.type] = (types[edge.type] ?? 0) + 1;
    if (edge.props["predicate"] !== undefined) for (const key of Object.keys(edge.props)) edgeProps.add(key);
  }
  return {
    labels,
    relationshipTypes: Object.fromEntries(Object.entries(types).sort((a, b) => b[1] - a[1])),
    nodeProperties: Object.fromEntries([...nodeProps].map(([label, keys]) => [label, [...keys].sort()])),
    relationshipProperties: [...edgeProps].sort(),
  };
}
