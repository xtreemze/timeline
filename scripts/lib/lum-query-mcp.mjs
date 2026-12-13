import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { exportProjectAsProvenanceJsonLd } from "../../src/application/project-provenance-export.ts";
import {
  createQueryService,
  QUERY_CONVENTIONS,
} from "../../src/application/project-query-service.ts";

const SERVER_NAME = "lum-query";
const SERVER_VERSION = "0.1.0";
const PROTOCOL_VERSIONS = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"];

/** Load a canonical `lum-project` envelope or a bare project body from disk. */
export async function loadProjectFile(file) {
  const parsed = JSON.parse(await readFile(file, "utf8"));
  if (parsed && typeof parsed === "object" && parsed.format === "lum-project" && parsed.project) {
    return {
      project: parsed.project,
      meta: {
        projectKey: parsed.projectKey ?? null,
        revision: parsed.revision ?? null,
        savedAt: parsed.savedAt ?? null,
        file,
      },
    };
  }
  if (parsed && typeof parsed === "object" && Array.isArray(parsed.entities)) {
    return { project: parsed, meta: { projectKey: null, file } };
  }
  throw new Error(`${file} is not a canonical lum-project file.`);
}

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export const QUERY_TOOLS = Object.freeze([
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
      "Report weak precision (year/month-only dates and ranges), date notes, unsourced facts, orphan entities, near-duplicate names and dangling references. Reports weakness only; it never decides what is true.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        kinds: {
          type: "array",
          items: {
            enum: ["weak-precision", "date-note", "unsourced", "orphan-entity", "near-duplicate", "missing-reference"],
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

export function createToolRunner(project, meta = {}) {
  const service = createQueryService(project, meta);
  return (name, args = {}) => {
    switch (name) {
      case "lum_describe":
        return service.describe();
      case "lum_cypher":
        return service.cypher(String(args.query ?? ""), {
          params: args.params ?? {},
          maxRows: args.maxRows,
        });
      case "lum_get": {
        const found = service.get(String(args.id ?? ""));
        if (!found) throw new Error(`No record with id "${args.id}". Try lum_search.`);
        return found;
      }
      case "lum_search":
        return service.search(String(args.text ?? ""), args.limit);
      case "lum_timeline":
        return service.timeline(args);
      case "lum_facts_for_source":
        return service.factsForSource(String(args.sourceId ?? ""));
      case "lum_audit":
        return service.audit(args.kinds);
      case "lum_export_provenance":
        return exportProjectAsProvenanceJsonLd(project, { projectKey: meta.projectKey ?? undefined });
      default:
        throw new Error(`Unknown tool ${name}.`);
    }
  };
}

function reply(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function failure(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

/** Handle one JSON-RPC message; returns a response object or null for notifications. */
export function handleMessage(message, runner, instructions) {
  const { id, method, params } = message;
  if (id === undefined) return null;
  switch (method) {
    case "initialize": {
      const requested = params?.protocolVersion;
      return reply(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        instructions,
      });
    }
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, { tools: QUERY_TOOLS });
    case "tools/call": {
      try {
        const value = runner(params?.name, params?.arguments ?? {});
        return reply(id, {
          content: [{ type: "text", text: JSON.stringify(value, null, 1) }],
          structuredContent: Array.isArray(value) ? { rows: value } : value,
          isError: false,
        });
      } catch (error) {
        return reply(id, {
          content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
          isError: true,
        });
      }
    }
    default:
      return failure(id, -32601, `Method not found: ${method}`);
  }
}

export const SERVER_INSTRUCTIONS =
  "Read-only access to one Lūm case file. Call lum_describe first. Dates are ISO 8601/EDTF at their recorded precision; " +
  "every fact carries sourceIds, basis and classification. State what the record says and where it comes from; " +
  "do not add opinion, and do not treat a missing record as proof that something did not happen. " +
  `Conventions: ${JSON.stringify(QUERY_CONVENTIONS)}`;

/** Serve the tools over stdio as newline-delimited JSON-RPC. */
export async function serveStdio(file, input = process.stdin, output = process.stdout) {
  const { project, meta } = await loadProjectFile(file);
  const runner = createToolRunner(project, meta);
  const lines = createInterface({ input });
  for await (const line of lines) {
    if (!line.trim()) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      output.write(`${JSON.stringify(failure(null, -32700, "Parse error"))}\n`);
      continue;
    }
    const response = handleMessage(message, runner, SERVER_INSTRUCTIONS);
    if (response) output.write(`${JSON.stringify(response)}\n`);
  }
}
