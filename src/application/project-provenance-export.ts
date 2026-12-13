/**
 * Exports a canonical Lūm project as JSON-LD using W3C PROV-O (provenance),
 * W3C OWL-Time (temporal extent) and ISO 8601 / EDTF literals.
 *
 * Mapping:
 *  Entity            -> prov:Agent (person, organization, group) or prov:Entity
 *  Source            -> prov:Entity
 *  Occurrence        -> prov:Activity, with time:hasTime and prov:atLocation
 *  Relationship      -> lum:Fact (a prov:Entity): subject, predicate, object,
 *                       prov:wasDerivedFrom each Source, prov:wasGeneratedBy the Occurrence
 *
 * The export asserts nothing beyond the project: each Fact records what a source says,
 * not that it is true. `lum:basis` and `lum:classification` travel with every Fact.
 */

import type { ProjectLike } from "./project-property-graph.ts";
import { describeTemporalExtent } from "./temporal-notation.ts";

type Rec = Readonly<Record<string, unknown>>;

export const LUM_NAMESPACE = "https://xtreemze.github.io/timeline/ns#";

function list(value: unknown): readonly Rec[] {
  return Array.isArray(value) ? (value as readonly Rec[]) : [];
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function temporal(time: unknown): Record<string, unknown> | undefined {
  const described = describeTemporalExtent(time as never);
  if (!described.edtf) return undefined;
  return {
    "@type": described.isRange ? "time:ProperInterval" : "time:Instant",
    "lum:edtf": described.edtf,
    "lum:precision": described.precision,
    ...(described.start ? { "time:hasBeginning": { "@type": "time:Instant", "lum:edtf": described.start } } : {}),
    ...(described.end ? { "time:hasEnd": { "@type": "time:Instant", "lum:edtf": described.end } } : {}),
  };
}

function iri(kind: string, id: string): string {
  return `lum:${kind}/${encodeURIComponent(id)}`;
}

export function exportProjectAsProvenanceJsonLd(
  project: ProjectLike,
  options: { readonly projectKey?: string } = {},
): Record<string, unknown> {
  const graph: Record<string, unknown>[] = [];
  for (const entity of list(project.entities)) {
    const id = str(entity["id"]);
    if (!id) continue;
    const type = str(entity["type"]) ?? "entity";
    graph.push({
      "@id": iri("entity", id),
      "@type": ["lum:Entity", ["person", "organization", "group"].includes(type) ? "prov:Agent" : "prov:Entity"],
      "lum:entityType": type,
      "rdfs:label": str(entity["name"]),
      "lum:alternateName": strings(entity["alternateNames"]),
      ...(((entity["attributes"] as Rec | undefined)?.["identityResolution"]) ? { "lum:identityResolution": (entity["attributes"] as Rec)["identityResolution"] } : {}),
    });
  }
  for (const source of list(project.sources)) {
    const id = str(source["id"]);
    if (!id) continue;
    graph.push({
      "@id": iri("source", id),
      "@type": ["lum:Source", "prov:Entity"],
      "rdfs:label": str(source["title"]),
      "lum:sourceKind": str(source["kind"]),
    });
  }
  for (const place of list(project.places)) {
    const id = str(place["id"]);
    if (!id) continue;
    graph.push({
      "@id": iri("place", id),
      "@type": ["lum:Place", "prov:Location"],
      "rdfs:label": str(place["name"]),
      "lum:geometry": place["geometry"],
    });
  }
  for (const occurrence of list(project.occurrences)) {
    const id = str(occurrence["id"]);
    if (!id) continue;
    const attributes = (occurrence["attributes"] ?? {}) as Rec;
    graph.push({
      "@id": iri("occurrence", id),
      "@type": ["lum:Occurrence", "prov:Activity"],
      "rdfs:label": str(occurrence["title"]),
      "time:hasTime": temporal(occurrence["time"]),
      ...(str(occurrence["placeId"]) ? { "prov:atLocation": { "@id": iri("place", str(occurrence["placeId"]) as string) } } : {}),
      "prov:used": strings(occurrence["sourceIds"]).map((sourceId) => ({ "@id": iri("source", sourceId) })),
      "lum:basis": strings(attributes["basis"]),
      "lum:classification": str(attributes["classification"]),
      "lum:dateNote": str(attributes["dateNote"]),
    });
  }
  for (const relationship of list(project.relationships)) {
    const id = str(relationship["id"]);
    const subject = str(relationship["subjectId"]);
    const object = str(relationship["objectId"]);
    if (!(id && subject && object)) continue;
    const attributes = (relationship["attributes"] ?? {}) as Rec;
    graph.push({
      "@id": iri("fact", id),
      "@type": ["lum:Fact", "prov:Entity"],
      "lum:subject": { "@id": iri("entity", subject) },
      "lum:predicate": str(relationship["predicate"]),
      "lum:object": { "@id": iri("entity", object) },
      "time:hasTime": temporal(relationship["time"]),
      ...(str(relationship["placeId"]) ? { "prov:atLocation": { "@id": iri("place", str(relationship["placeId"]) as string) } } : {}),
      "prov:wasDerivedFrom": strings(relationship["sourceIds"]).map((sourceId) => ({ "@id": iri("source", sourceId) })),
      "prov:wasGeneratedBy": strings(relationship["itemIds"]).map((occurrenceId) => ({ "@id": iri("occurrence", occurrenceId) })),
      "lum:basis": strings(attributes["basis"]),
      "lum:classification": str(attributes["classification"]),
    });
  }
  return {
    "@context": {
      prov: "http://www.w3.org/ns/prov#",
      time: "http://www.w3.org/2006/time#",
      rdfs: "http://www.w3.org/2000/01/rdf-schema#",
      lum: LUM_NAMESPACE,
    },
    "@id": `lum:project/${encodeURIComponent(options.projectKey ?? "project")}`,
    "@graph": graph,
  };
}
