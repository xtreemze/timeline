import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "vite-plus/test";
import { splitIntoFragments } from "../src/application/source-fragments.ts";
import { retrieveSourceFragments } from "../scripts/lib/lum-source-fragments.mjs";
import { createEmptyProjectInterchange } from "../src/application/project-interchange.ts";

const TEXT = "On 28 September 2026 Alice Moreno warned Bob Reyes in Tegucigalpa.\n\n\nBob Reyes replied to Alice Moreno later.\n";

test("fragments are numbered paragraphs with stable ids and locators", () => {
  const fragments = splitIntoFragments("src-1", TEXT);
  assert.deepEqual(fragments.map((f) => f.id), ["src-1#p1", "src-1#p2"]);
  assert.equal(fragments[1].text, "Bob Reyes replied to Alice Moreno later.");
  assert.equal(fragments[0].locator, "source:src-1#p1");
  assert.deepEqual(splitIntoFragments("src-1", TEXT), fragments);
  assert.deepEqual(splitIntoFragments("src-1", "  \n\n "), []);
});

test("the host retrieves fragments only for project sources with a stored text file", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "lum-frag-"));
  try {
    await writeFile(path.join(dir, "src-1.txt"), TEXT);
    await writeFile(path.join(dir, "ghost.txt"), "Not a project source.");
    const found = await retrieveSourceFragments(dir, [{ id: "src-1" }, { id: "src-2" }]);
    assert.deepEqual(found.map((f) => f.id), ["src-1#p1", "src-1#p2"]);
    await writeFile(path.join(dir, "..", "escape.txt"), "x").catch(() => {});
    const unsafe = await retrieveSourceFragments(dir, [{ id: "../escape" }]);
    assert.deepEqual(unsafe, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("CLI: fragments lists what the host can verify and draft-review promotes only those", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "lum-frag-cli-"));
  try {
    const emptyProject = createEmptyProjectInterchange({ projectKey: "case-a", savedAt: "2026-12-14T10:00:00.000Z" });
    const base = typeof emptyProject === "string" ? JSON.parse(emptyProject) : emptyProject;
    const project = {
      ...base,
      revision: 4,
      project: { ...base.project, sources: [{ id: "src-1", title: "Report", kind: "document", attributes: {} }] },
    };
    const file = path.join(dir, "case.lum.json");
    await writeFile(file, JSON.stringify(project));
    const sources = path.join(dir, "sources");
    await mkdir(sources);
    await writeFile(path.join(sources, "src-1.txt"), TEXT);
    const script = path.resolve(new URL("../scripts/lum-query.mjs", import.meta.url).pathname);
    const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });

    const listed = run("fragments", file, "--sources-dir", sources);
    assert.equal(listed.status, 0, listed.stderr);
    assert.deepEqual(JSON.parse(listed.stdout).fragments.map((f) => f.id), ["src-1#p1", "src-1#p2"]);

    const draft = (text) => ({
      format: "lum-story-draft", version: 1, title: "t",
      fragments: [{ id: "src-1#p1", sourceId: "src-1", text }],
      claims: [{
        id: "c1", fragmentId: "src-1#p1",
        quote: "On 28 September 2026 Alice Moreno warned Bob Reyes",
        subject: "Alice Moreno", predicate: "warns", object: "Bob Reyes",
        date: { value: "2026-09-28", precision: "day" },
      }],
    });
    const draftFile = path.join(dir, "d.json");
    await writeFile(draftFile, JSON.stringify(draft(TEXT.split("\n")[0])));
    const good = JSON.parse(run("draft-review", file, draftFile, "--sources-dir", sources).stdout);
    assert.equal(good.claims[0].verdict, "supported");
    assert.equal(good.proposal.operations.some((o) => o.collection === "relationships"), true);

    const none = JSON.parse(run("draft-review", file, draftFile).stdout);
    assert.equal(none.claims[0].verdict, "candidate");

    await writeFile(draftFile, JSON.stringify(draft("A fabricated paragraph that merely contains Alice Moreno warned Bob Reyes on 28 September 2026.")));
    const forged = JSON.parse(run("draft-review", file, draftFile, "--sources-dir", sources).stdout);
    assert.notEqual(forged.claims[0].verdict, "supported");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the stdio MCP server verifies against host-stored text when given a sources directory", async () => {
  const { serveStdio } = await import("../scripts/lib/lum-query-mcp.mjs");
  const { PassThrough } = await import("node:stream");
  const dir = await mkdtemp(path.join(os.tmpdir(), "lum-frag-mcp-"));
  try {
    const emptyProject = createEmptyProjectInterchange({ projectKey: "case-a", savedAt: "2026-12-14T10:00:00.000Z" });
    const base = typeof emptyProject === "string" ? JSON.parse(emptyProject) : emptyProject;
    const file = path.join(dir, "case.lum.json");
    await writeFile(file, JSON.stringify({ ...base, revision: 2, project: { ...base.project, sources: [{ id: "src-1", title: "R", kind: "document", attributes: {} }] } }));
    await writeFile(path.join(dir, "src-1.txt"), TEXT);
    const input = new PassThrough();
    const output = new PassThrough();
    const done = serveStdio(file, input, output, { sourcesDir: dir });
    const draft = {
      format: "lum-story-draft", version: 1, title: "t",
      fragments: [{ id: "src-1#p2", sourceId: "src-1", text: "Bob Reyes replied to Alice Moreno later." }],
      claims: [{ id: "c1", fragmentId: "src-1#p2", quote: "Bob Reyes replied to Alice Moreno", subject: "Bob Reyes", predicate: "replies", object: "Alice Moreno" }],
    };
    const reply = new Promise((resolve) => output.once("data", (chunk) => resolve(JSON.parse(String(chunk)))));
    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "lum_review_story_draft", arguments: { draft } } })}\n`);
    const response = await reply;
    input.end();
    await done;
    const result = JSON.parse(response.result.content[0].text);
    assert.equal(result.claims[0].verdict, "supported");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
