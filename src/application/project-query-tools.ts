/**
 * Read-only query tools over a canonical Lūm project, shared by the stdio MCP
 * server (`scripts/lum-query.mjs`) and the in-page WebMCP surface.
 * Browser-safe: no file system or process access.
 */

import { AUDIT_KINDS } from "./project-fact-audit.ts";
import type { ProjectLike } from "./project-property-graph.ts";
import { exportProjectAsProvenanceJsonLd } from "./project-provenance-export.ts";
import { createQueryService } from "./project-query-service.ts";
import {
  reviewStoryDraft,
  STORY_DRAFT_GUIDANCE,
  type StoryDraftSourceContext,
} from "./story-draft-review.ts";

export interface QueryTool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly annotations: Readonly<Record<string, boolean>>;
}

export type QueryMeta = Readonly<{ projectKey?: string | null }> &
  Readonly<Record<string, unknown>>;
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
        compact: {
          type: "boolean",
          description: "Return rows as arrays in `columns` order: far fewer tokens.",
        },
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
      properties: {
        text: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100 },
      },
      required: ["text"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "lum_timeline",
    title: "List occurrences in time order",
    description:
      "Occurrences ordered by time, optionally restricted to an ISO 8601 / EDTF span (`2010`, `2010-05/2011-02`, `../2011-12`), an entity, a place, a story, a basis, a directly cited source or a WGS84 point radius. Supplied filters all apply together.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        span: { type: "string" },
        entityId: { type: "string" },
        placeId: { type: "string" },
        storyId: { type: "string" },
        sourceId: { type: "string", minLength: 1, maxLength: 512 },
        radius: {
          type: "object",
          additionalProperties: false,
          required: ["longitude", "latitude", "meters"],
          properties: {
            longitude: { type: "number", minimum: -180, maximum: 180 },
            latitude: { type: "number", minimum: -90, maximum: 90 },
            meters: { type: "number", exclusiveMinimum: 0, maximum: 1_000_000 },
          },
        },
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
    name: "lum_review_story_draft",
    title: "Review an LLM story draft against the project",
    description:
      "Check a lum-story-draft (claims with exact source quotes) without changing anything: quote and date grounding, reconciliation with existing entities and places, contradictions, and a lum-change-proposal for the supported claims. Pass guidance:true to get the rules to give an external model instead.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: { draft: { type: "object" }, guidance: { type: "boolean" } },
    },
    annotations: READ_ONLY,
  },
  {
    name: "lum_overview",
    title: "Tiered overview of the case file",
    description:
      "Cheapest way to grasp the whole project, then go deeper. level 0: span, counts, leading events (by authored or derived significance), most connected actors, common actions, weak-date and unsourced counts. level 1 adds every story with its leading events. level 2 adds every year. Rows are compact arrays; `columns` names them.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        level: { type: "integer", minimum: 0, maximum: 2 },
        top: { type: "integer", minimum: 1, maximum: 25 },
      },
    },
    annotations: READ_ONLY,
  },
  {
    name: "lum_subgraph",
    title: "Entities and facts of chosen events",
    description:
      "The people, groups, organizations and directed facts that belong to the given event ids and nothing else: what the map shows when only those events are selected. Compact rows with source ids.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        eventIds: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 200 },
      },
      required: ["eventIds"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "lum_batch",
    title: "Run several read-only calls in one request",
    description:
      "Run up to 25 of the other lum_* tools in one call and get every result back together. One failing call does not stop the rest. Use it to save round trips and context: for example describe + overview + audit + three Cypher queries in a single request. `maxChars` caps the total reply; later results are replaced by a truncation note rather than cut mid-record.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        calls: {
          type: "array",
          minItems: 1,
          maxItems: 25,
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              id: { type: "string", description: "Your label, echoed back." },
              tool: { type: "string", description: "A lum_* tool name other than lum_batch." },
              args: { type: "object" },
            },
            required: ["tool"],
          },
        },
        maxChars: { type: "integer", minimum: 2000, maximum: 200_000 },
      },
      required: ["calls"],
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

export function createToolRunner(
  project: ProjectLike,
  meta: QueryMeta = {},
  storySourceContext: StoryDraftSourceContext = {},
) {
  const service = createQueryService(project, meta);
  const text = (value: unknown): string => (typeof value === "string" ? value : "");
  const count = (value: unknown): number | undefined =>
    typeof value === "number" ? value : undefined;
  const run = (name: string, args: QueryArgs = {}): unknown => {
    switch (name) {
      case "lum_describe":
        return service.describe();
      case "lum_cypher": {
        const params = args["params"];
        const result = service.cypher(text(args["query"]), {
          params: params && typeof params === "object" ? (params as Record<string, unknown>) : {},
          ...(count(args["maxRows"]) === undefined
            ? {}
            : { maxRows: count(args["maxRows"]) as number }),
        });
        if (args["compact"] !== true) return result;
        return {
          columns: result.columns,
          rows: result.rows.map((row) => result.columns.map((column) => row[column])),
          truncated: result.truncated,
        };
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
      case "lum_review_story_draft":
        return args["guidance"] === true
          ? { guidance: STORY_DRAFT_GUIDANCE }
          : reviewStoryDraft(
              {
                ...(project as object),
                // Revision and identity come from the host's canonical envelope, never the draft.
                projectKey: typeof meta.projectKey === "string" ? meta.projectKey : "",
                revision: typeof meta["revision"] === "number" ? meta["revision"] : Number.NaN,
              },
              args["draft"],
              storySourceContext,
            );
      case "lum_overview":
        return service.overview({
          ...(count(args["level"]) === undefined ? {} : { level: count(args["level"]) as number }),
          ...(count(args["top"]) === undefined ? {} : { top: count(args["top"]) as number }),
        });
      case "lum_subgraph":
        return service.subgraph(
          Array.isArray(args["eventIds"])
            ? args["eventIds"].filter((id): id is string => typeof id === "string")
            : [],
        );
      case "lum_batch":
        return runBatch(run, args);
      case "lum_export_provenance":
        return exportProjectAsProvenanceJsonLd(project, {
          ...(typeof meta.projectKey === "string" ? { projectKey: meta.projectKey } : {}),
        });
      default:
        throw new Error(`Unknown tool ${name}.`);
    }
  };
  return run;
}

const MAX_BATCH_CALLS = 25;

function runBatch(run: (name: string, args?: QueryArgs) => unknown, args: QueryArgs): unknown {
  const calls = Array.isArray(args["calls"]) ? (args["calls"] as unknown[]) : [];
  if (calls.length === 0) throw new Error("lum_batch needs at least one call.");
  if (calls.length > MAX_BATCH_CALLS)
    throw new Error(`lum_batch accepts at most ${MAX_BATCH_CALLS} calls.`);
  const cap =
    typeof args["maxChars"] === "number"
      ? Math.min(200_000, Math.max(2000, args["maxChars"]))
      : 60_000;
  let used = 0;
  return calls.map((call, index) => {
    const entry = (call && typeof call === "object" ? call : {}) as Record<string, unknown>;
    const id = typeof entry["id"] === "string" ? entry["id"] : String(index);
    const tool = typeof entry["tool"] === "string" ? entry["tool"] : "";
    if (!tool.startsWith("lum_") || tool === "lum_batch") {
      return { id, ok: false, error: `Cannot batch "${tool}". Use another lum_* tool.` };
    }
    try {
      const result = run(tool, (entry["args"] as QueryArgs | undefined) ?? {});
      const size = JSON.stringify(result).length;
      if (used + size > cap) {
        return {
          id,
          ok: false,
          truncated: true,
          error: `Skipped: reply would exceed ${cap} characters. Ask for it alone or narrow it.`,
        };
      }
      used += size;
      return { id, ok: true, result };
    } catch (error) {
      return { id, ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
}
