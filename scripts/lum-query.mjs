#!/usr/bin/env node
import { readFileSync } from "node:fs";
import process from "node:process";
import { retrieveSourceFragments } from "./lib/lum-source-fragments.mjs";
import {
  createToolRunner,
  loadProjectFile,
  QUERY_TOOLS,
  serveStdio,
} from "./lib/lum-query-mcp.mjs";

function usage() {
  return `Lūm case-file query

Usage:
  lum-query describe <project>
  lum-query cypher <project> "<query>" [--param name=value ...] [--max-rows N]
  lum-query get <project> <id>
  lum-query search <project> "<text>"
  lum-query timeline <project> [--span 2010-05/2011-02] [--entity id] [--story id] [--basis b]
  lum-query source <project> <source-id>
  lum-query audit <project>
  lum-query fragments <project> --sources-dir <dir>   (host-stored source text, paragraph fragments)
  lum-query draft-review <project> [draft.json|-] [--sources-dir <dir>]   (no draft: print guidance)
  lum-query overview <project> [--level 0|1|2] [--top N]
  lum-query batch <project> '[{"tool":"lum_overview"},{"tool":"lum_cypher","args":{"query":"..."}}]'   (or - for stdin)
  lum-query prov <project>
  lum-query mcp <project...> [--sources-dir <dir>]   stdio MCP server (read-only)

<project> is a .lum.json file, a .lum-manifest.json bundle, a directory of modules or a bundle,
or (for mcp) several .module.lum.json files.
  lum-query tools                         list MCP tool names

Everything is read-only. Output is compact JSON (add --pretty to indent).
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

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function main(argv) {
  const [command, file, ...rest] = argv;
  // `lum-query mcp a.module.lum.json b.module.lum.json ...` takes every remaining path.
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
    const dir = option(rest, "--sources-dir");
    const targets = rest.filter((entry, index) => !entry.startsWith("--") && rest[index - 1] !== "--sources-dir");
    await serveStdio([file, ...targets], process.stdin, process.stdout, { sourcesDir: dir ?? undefined });
    return 0;
  }
  const { project, meta } = await loadProjectFile(file);
  const sourcesDir = option(rest, "--sources-dir");
  const verifiedFragments = sourcesDir
    ? await retrieveSourceFragments(sourcesDir, project.sources ?? [])
    : [];
  const run = createToolRunner(project, meta, { verifiedFragments });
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
    case "fragments":
      result = { fragments: verifiedFragments };
      break;
    case "draft-review": {
      const arg = rest[0] && !rest[0].startsWith("--") ? rest[0] : undefined;
      const raw = arg === "-" ? await readStdin() : arg ? readFileSync(arg, "utf8") : undefined;
      result = raw
        ? run("lum_review_story_draft", { draft: JSON.parse(raw) })
        : run("lum_review_story_draft", { guidance: true });
      break;
    }
    case "overview":
      result = run("lum_overview", {
        level: option(rest, "--level") ? Number(option(rest, "--level")) : undefined,
        top: option(rest, "--top") ? Number(option(rest, "--top")) : undefined,
      });
      break;
    case "batch": {
      const raw = rest[0] === "-" ? await readStdin() : rest[0];
      result = run("lum_batch", { calls: JSON.parse(raw ?? "[]") });
      break;
    }
    case "prov":
      result = run("lum_export_provenance");
      break;
    default:
      process.stderr.write(usage());
      return 2;
  }
  // Compact by default: fewer tokens for agents. --pretty (or a terminal) indents.
  const pretty = argv.includes("--pretty") || process.stdout.isTTY;
  process.stdout.write(`${JSON.stringify(result, null, pretty ? 2 : 0)}\n`);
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
