/**
 * Read-only query tools over a canonical Lūm project, shared by the stdio MCP
 * server (`scripts/lum-query.mjs`) and the in-page WebMCP surface.
 * Browser-safe: no file system or process access.
 */

import { AUDIT_KINDS } from "./project-fact-audit.ts";
import type { ProjectLike } from "./project-property-graph.ts";
import { exportProjectAsProvenanceJsonLd } from "./project-provenance-export.ts";
import { createQueryService } from "./project-query-service.ts";

export interface QueryTool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly annotations: Readonly<Record<string, boolean>>;
}

export type QueryMeta = Readonly<{ projectKey?: string | null }> & Readonly<Record<string, unknown>>;
export type QueryArgs = Readonly<Record<string, unknown>>;

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export const QUERY_TOOLS: readonly QueryTool[] = Object.freeze([
  {
    name: "lum_describe",
    title: "Describe the case file",
    description:
      "Start here. Returns counts, date span, stories, the graph vocabulary (labels, relationship types, properties), reading conventions (ISO 8601/EDTF dates, provenance, identity) and example Cypher queries.",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
    annotations: READ_ONLY,
  },
  {
    name: "lum_cypher",
    title: "Run a read-only Cypher query",
    description:
      "Run a read-only openCypher-subset query (MATCH, OPTIONAL MATCH, WITH, RETURN, WHERE, ORDER BY, SKIP, LIMIT, aggregation, variable-length paths up to 8). Use $name parameters for values. Writes are rejected.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", maxLength: 4000 },
        params: { type: "object", description: "Values for $name parameters." },
        maxRows: { type: "integer", minimum: 1, maximum: 5000 },
      },
      required: ["query"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "lum_get",
    title: "Get one record with its facts",
    description:
      "Return an entity, occurrence, place, source, story or relationship by id. Entities include every fact they take part in; occurrences include their facts and cited sources.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: { id: { type: "string" } },
      required: ["id"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "lum_search",
    title: "Search names, titles and descriptions",
    description:
      "Accent- and case-insensitive text search across entities (names, aliases, full names), occurrences, places and sources.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: { text: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100 } },
      required: ["text"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "lum_timeline",
    title: "List occurrences in time order",
    description:
      "Occurrences ordered by time, optionally restricted to an ISO 8601 / EDTF span (`2010`, `2010-05/2011-02`, `../2011-12`), an entity, a place, a story or a basis.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        span: { type: "string" },
        entityId: { type: "string" },
        placeId: { type: "string" },
        storyId: { type: "string" },
        basis: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 1000 },
      },
    },
    annotations: READ_ONLY,
  },
  {
    name: "lum_facts_for_source",
    title: "What does this source support?",
    description: "List the occurrences and relationships that cite a given source id.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: { sourceId: { type: "string" } },
      required: ["sourceId"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "lum_audit",
    title: "Audit reliability of the record",
    description:
      "Report weak precision (year/month-only dates and ranges), date notes, unsourced facts, orphan entities, near-duplicate names, dangling references, event composition and case-file standards (docs/CASE-FILE-STANDARDS.md). Reports weakness only; it never decides what is true.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        kinds: {
          type: "array",
          items: {
            enum: [...AUDIT_KINDS],
          },
        },
      },
    },
    annotations: READ_ONLY,
  },
  {
    name: "lum_export_provenance",
    title: "Export as PROV-O JSON-LD",
    description:
      "Export the whole project as JSON-LD using W3C PROV-O and OWL-Time. Large; prefer the other tools for questions.",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
    annotations: READ_ONLY,
  },
]);

export function createToolRunner(project: ProjectLike, meta: QueryMeta = {}) {
  const service = createQueryService(project, meta);
  const text = (value: unknown): string => (typeof value === "string" ? value : "");
  const count = (value: unknown): number | undefined => (typeof value === "number" ? value : undefined);
  return (name: string, args: QueryArgs = {}): unknown => {
    switch (name) {
      case "lum_describe":
        return service.describe();
      case "lum_cypher": {
        const params = args["params"];
        return service.cypher(text(args["query"]), {
          params: params && typeof params === "object" ? (params as Record<string, unknown>) : {},
          ...(count(args["maxRows"]) === undefined ? {} : { maxRows: count(args["maxRows"]) as number }),
        });
      }
      case "lum_get": {
        const found = service.get(text(args["id"]));
        if (!found) throw new Error(`No record with id "${text(args["id"])}". Try lum_search.`);
        return found;
      }
      case "lum_search":
        return service.search(text(args["text"]), count(args["limit"]));
      case "lum_timeline":
        return service.timeline(args as Parameters<typeof service.timeline>[0]);
      case "lum_facts_for_source":
        return service.factsForSource(text(args["sourceId"]));
      case "lum_audit":
        return service.audit(Array.isArray(args["kinds"]) ? (args["kinds"] as never) : undefined);
      case "lum_export_provenance":
        return exportProjectAsProvenanceJsonLd(project, {
          ...(typeof meta.projectKey === "string" ? { projectKey: meta.projectKey } : {}),
        });
      default:
        throw new Error(`Unknown tool ${name}.`);
    }
  };
}
