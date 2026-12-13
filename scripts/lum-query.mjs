#!/usr/bin/env node
import process from "node:process";
import { createToolRunner, loadProjectFile, QUERY_TOOLS, serveStdio } from "./lib/lum-query-mcp.mjs";

function usage() {
  return `Lūm case-file query

Usage:
  lum-query describe <project.lum.json>
  lum-query cypher <project.lum.json> "<query>" [--param name=value ...] [--max-rows N]
  lum-query get <project.lum.json> <id>
  lum-query search <project.lum.json> "<text>"
  lum-query timeline <project.lum.json> [--span 2010-05/2011-02] [--entity id] [--story id] [--basis b]
  lum-query source <project.lum.json> <source-id>
  lum-query audit <project.lum.json>
  lum-query prov <project.lum.json>
  lum-query mcp <project.lum.json>        stdio MCP server (read-only)
  lum-query tools                         list MCP tool names

Everything is read-only. Output is JSON.
`;
}

function option(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? (args[index + 1] ?? null) : null;
}

function options(args, name) {
  const values = [];
  args.forEach((arg, index) => {
    if (arg === name && args[index + 1]) values.push(args[index + 1]);
  });
  return values;
}

async function main(argv) {
  const [command, file, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") {
    process.stdout.write(usage());
    return 0;
  }
  if (command === "tools") {
    process.stdout.write(`${QUERY_TOOLS.map((tool) => tool.name).join("\n")}\n`);
    return 0;
  }
  if (!file) {
    process.stderr.write(usage());
    return 2;
  }
  if (command === "mcp") {
    await serveStdio(file);
    return 0;
  }
  const { project, meta } = await loadProjectFile(file);
  const run = createToolRunner(project, meta);
  let result;
  switch (command) {
    case "describe":
      result = run("lum_describe");
      break;
    case "cypher": {
      const params = {};
      for (const pair of options(rest, "--param")) {
        const at = pair.indexOf("=");
        if (at > 0) params[pair.slice(0, at)] = pair.slice(at + 1);
      }
      const maxRows = option(rest, "--max-rows");
      result = run("lum_cypher", {
        query: rest[0],
        params,
        maxRows: maxRows ? Number(maxRows) : undefined,
      });
      break;
    }
    case "get":
      result = run("lum_get", { id: rest[0] });
      break;
    case "search":
      result = run("lum_search", { text: rest[0] });
      break;
    case "timeline":
      result = run("lum_timeline", {
        span: option(rest, "--span") ?? undefined,
        entityId: option(rest, "--entity") ?? undefined,
        storyId: option(rest, "--story") ?? undefined,
        placeId: option(rest, "--place") ?? undefined,
        basis: option(rest, "--basis") ?? undefined,
      });
      break;
    case "source":
      result = run("lum_facts_for_source", { sourceId: rest[0] });
      break;
    case "audit":
      result = run("lum_audit");
      break;
    case "prov":
      result = run("lum_export_provenance");
      break;
    default:
      process.stderr.write(usage());
      return 2;
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  },
);
