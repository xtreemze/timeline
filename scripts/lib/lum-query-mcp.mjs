import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import {
  LUM_BUNDLE_MANIFEST_FILE_EXTENSION,
  unbundleProject,
} from "../../src/application/project-bundle.ts";
import {
  assembleProjectModules,
  LUM_PROJECT_MODULE_FILE_EXTENSION,
} from "../../src/application/project-module.ts";
import { retrieveSourceFragments } from "./lum-source-fragments.mjs";
import { createToolRunner, QUERY_TOOLS } from "../../src/application/project-query-tools.ts";
import { QUERY_CONVENTIONS } from "../../src/application/project-query-service.ts";

export { createToolRunner, QUERY_TOOLS };

const SERVER_NAME = "lum-query";
const SERVER_VERSION = "0.1.0";
const PROTOCOL_VERSIONS = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"];

/**
 * Load a project from: a `.lum.json` project; a `.lum-manifest.json` bundle; a directory holding
 * one manifest or `.module.lum.json` modules; or several module files. Bundle checksums are
 * verified; media stays external and is not needed for queries.
 */
export async function loadProjectFile(...targets) {
  const files = [];
  for (const target of targets) {
    const absolute = path.resolve(target);
    if ((await stat(absolute)).isDirectory()) {
      for (const name of (await readdir(absolute)).sort()) files.push(path.join(absolute, name));
    } else files.push(absolute);
  }
  const manifest = files.find((file) => file.endsWith(LUM_BUNDLE_MANIFEST_FILE_EXTENSION));
  if (manifest) {
    const root = path.dirname(manifest);
    const name = path.basename(manifest);
    const parsed = JSON.parse(await readFile(manifest, "utf8"));
    const parts = new Map([[name, await readFile(manifest)]]);
    for (const part of parsed.parts ?? []) {
      const absolute = path.resolve(root, String(part.path));
      if (!absolute.startsWith(`${root}${path.sep}`)) {
        throw new Error(`Manifest part ${part.path} escapes the bundle directory.`);
      }
      if (part.role !== "media") parts.set(part.path, await readFile(absolute));
    }
    const serialized = await unbundleProject(parts, name);
    return fromEnvelope(JSON.parse(serialized), manifest);
  }
  const modules = files.filter((file) => file.endsWith(LUM_PROJECT_MODULE_FILE_EXTENSION));
  if (modules.length > 0) {
    const sources = await Promise.all(modules.map((file) => readFile(file, "utf8")));
    const assembled = assembleProjectModules(sources, { savedAt: new Date().toISOString() });
    return fromEnvelope(JSON.parse(assembled.serialized), modules[0]);
  }
  const [file] = files;
  if (!file || files.length !== 1) throw new Error("Pass one project file, a bundle manifest, or module files.");
  return fromEnvelope(JSON.parse(await readFile(file, "utf8")), file);
}

function fromEnvelope(parsed, file) {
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
          content: [{ type: "text", text: JSON.stringify(value) }],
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
export async function serveStdio(target, input = process.stdin, output = process.stdout, options = {}) {
  const { project, meta } = await loadProjectFile(...[target].flat());
  const verifiedFragments = options.sourcesDir
    ? await retrieveSourceFragments(options.sourcesDir, project.sources ?? [])
    : [];
  const runner = createToolRunner(project, meta, { verifiedFragments });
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
