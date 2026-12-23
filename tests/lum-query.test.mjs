import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "vite-plus/test";
import { CypherError, runCypher } from "../src/application/cypher-subset.ts";
import { auditProjectFacts, namesProbablySame } from "../src/application/project-fact-audit.ts";
import { exportProjectAsProvenanceJsonLd } from "../src/application/project-provenance-export.ts";
import { buildPropertyGraph } from "../src/application/project-property-graph.ts";
import { createQueryService } from "../src/application/project-query-service.ts";
import {
  describeTemporalExtent,
  formatTemporalPoint,
  parseTemporalSpan,
} from "../src/application/temporal-notation.ts";
import { createEmptyProjectInterchange } from "../src/application/project-interchange.ts";
import { createToolRunner, handleMessage, QUERY_TOOLS } from "../scripts/lib/lum-query-mcp.mjs";

const day = (value) => ({ type: "instant", start: { value, precision: "day" }, end: null });

function fixture() {
  return {
    entities: [
      {
        id: "ana",
        type: "person",
        name: "Ana Reyes",
        alternateNames: [],
        sourceIds: [],
        attributes: {},
      },
      {
        id: "luis",
        type: "person",
        name: "Luis Mora",
        alternateNames: [],
        sourceIds: [],
        attributes: {},
      },
      {
        id: "bank",
        type: "organization",
        name: "Banco Norte",
        alternateNames: [],
        sourceIds: [],
        attributes: {},
      },
      {
        id: "men",
        type: "group",
        name: "Unknown gunmen",
        alternateNames: [],
        sourceIds: [],
        attributes: { identityResolution: "unresolved" },
      },
    ],
    places: [
      {
        id: "pl-a",
        name: "Tegucigalpa",
        sourceIds: [],
        geometry: { type: "Point", coordinates: [-87.2, 14.1] },
        attributes: {},
      },
    ],
    sources: [
      { id: "S-1", title: "Court record", kind: "official", attributes: {} },
      { id: "S-2", title: "Newspaper report", kind: "press", attributes: {} },
    ],
    categories: [{ id: "cat", name: "Violence", color: "#B91C1C", attributes: {} }],
    relationships: [
      {
        id: "R-1",
        subjectId: "ana",
        predicate: "reportsTo",
        objectId: "bank",
        placeId: "pl-a",
        time: day("2010-05-06"),
        confidence: null,
        itemIds: ["O-1"],
        sourceIds: ["S-1"],
        attributes: { basis: ["official"], classification: "Court record" },
      },
      {
        id: "R-2",
        subjectId: "men",
        predicate: "threatens",
        objectId: "luis",
        time: { type: "instant", start: { value: "2010-07", precision: "month" }, end: null },
        confidence: null,
        itemIds: ["O-2"],
        sourceIds: [],
        attributes: { basis: ["press"] },
      },
      {
        id: "R-3",
        subjectId: "bank",
        predicate: "pays",
        objectId: "luis",
        time: day("2011-02-22"),
        confidence: null,
        itemIds: ["O-3"],
        sourceIds: ["S-2"],
        attributes: { basis: ["press"] },
      },
    ],
    occurrences: [
      {
        id: "O-1",
        title: "Report filed",
        time: day("2010-05-06"),
        placeId: "pl-a",
        sourceIds: ["S-1"],
        confidence: null,
        participantContexts: [{ entityId: "ana" }],
        relationshipIds: ["R-1"],
        attributes: { basis: ["official"], categoryId: "cat" },
      },
      {
        id: "O-2",
        title: "Threat received",
        time: { type: "instant", start: { value: "2010-07", precision: "month" }, end: null },
        sourceIds: [],
        confidence: null,
        participantContexts: [],
        relationshipIds: ["R-2"],
        attributes: { basis: ["press"], dateNote: "Source gives the month only." },
      },
      {
        id: "O-3",
        title: "Payment made",
        time: day("2011-02-22"),
        sourceIds: ["S-2"],
        confidence: null,
        participantContexts: [],
        relationshipIds: ["R-3"],
        attributes: { basis: ["press"] },
      },
    ],
    stories: [
      {
        id: "st",
        title: "Main",
        description: "",
        placeIds: [],
        attributes: {},
        occurrenceIds: ["O-1", "O-2"],
      },
    ],
  };
}

test("temporal notation renders ISO 8601 and EDTF at recorded precision", () => {
  assert.equal(
    formatTemporalPoint({ value: "2010-05-06T14:30:00", precision: "minute" }),
    "2010-05-06T14:30",
  );
  assert.equal(formatTemporalPoint({ value: "2010-05", precision: "month" }), "2010-05");
  assert.equal(
    formatTemporalPoint({ value: "2010-05-06", precision: "day", certainty: "approximate" }),
    "2010-05-06~",
  );
  const range = describeTemporalExtent({
    type: "interval",
    start: { value: "2010", precision: "year" },
    end: { value: "2011-03", precision: "month" },
  });
  assert.equal(range.edtf, "2010/2011-03");
  assert.equal(range.isRange, true);
  assert.equal(range.weakPrecision, true);
  assert.equal(describeTemporalExtent(day("2010-05-06")).weakPrecision, false);
  assert.equal(describeTemporalExtent({ type: "instant", start: null }).edtf, null);
});

test("temporal windows are inclusive and accept open ends", () => {
  const year = parseTemporalSpan("2010");
  assert.ok(year && year.from === Date.UTC(2010, 0, 1) && year.to === Date.UTC(2011, 0, 1) - 1);
  const open = parseTemporalSpan("../2011-12");
  assert.ok(open && open.from === null && open.to !== null);
  assert.equal(parseTemporalSpan("not a date"), null);
});

test("property graph keeps provenance and types actions in UPPER_SNAKE_CASE", () => {
  const graph = buildPropertyGraph(fixture());
  const reports = graph.edges.find((edge) => edge.props["id"] === "R-1");
  assert.equal(reports?.type, "REPORTS_TO");
  assert.deepEqual(reports?.props["sourceIds"], ["S-1"]);
  assert.equal(reports?.props["edtf"], "2010-05-06");
  assert.ok(graph.edges.some((edge) => edge.type === "CITES"));
});

test("cypher subset filters, aggregates, orders and follows paths", () => {
  const graph = buildPropertyGraph(fixture());
  const named = runCypher(
    graph,
    "MATCH (a:Entity)-[r:REPORTS_TO|PAYS]->(b) RETURN a.name AS who, type(r) AS act, b.name AS target ORDER BY r.start",
  );
  assert.deepEqual(
    named.rows.map((row) => [row["who"], row["act"], row["target"]]),
    [
      ["Ana Reyes", "REPORTS_TO", "Banco Norte"],
      ["Banco Norte", "PAYS", "Luis Mora"],
    ],
  );
  const weak = runCypher(graph, "MATCH (o:Occurrence) WHERE o.weakPrecision RETURN o.id AS id");
  assert.deepEqual(weak.rows, [{ id: "O-2" }]);
  const counted = runCypher(graph, "MATCH (e:Person) RETURN count(*) AS n");
  assert.deepEqual(counted.rows, [{ n: 2 }]);
  const hops = runCypher(
    graph,
    "MATCH (a:Entity {name: $name})-[*1..2]->(c:Entity) RETURN DISTINCT c.name AS name ORDER BY name",
    { params: { name: "Ana Reyes" } },
  );
  assert.deepEqual(
    hops.rows.map((row) => row["name"]),
    ["Banco Norte", "Luis Mora"],
  );
  const optional = runCypher(
    graph,
    "MATCH (o:Occurrence) OPTIONAL MATCH (o)-[:OCCURS_AT]->(p:Place) RETURN o.id AS id, p.name AS place ORDER BY id",
  );
  assert.deepEqual(
    optional.rows.map((row) => row["place"]),
    ["Tegucigalpa", null, null],
  );
  const grouped = runCypher(
    graph,
    "MATCH (o:Occurrence)-[:CITES]->(s:Source) WITH s, count(o) AS n RETURN s.id AS id, n ORDER BY id",
  );
  assert.deepEqual(grouped.rows, [
    { id: "S-1", n: 1 },
    { id: "S-2", n: 1 },
  ]);
  const limited = runCypher(graph, "MATCH (e:Entity) RETURN e.name AS n ORDER BY n LIMIT 2");
  assert.equal(limited.rows.length, 2);
});

test("cypher subset is read-only and rejects unsafe or unknown input", () => {
  const graph = buildPropertyGraph(fixture());
  for (const query of [
    "MATCH (n) DELETE n",
    "CREATE (n:Entity)",
    "MATCH (n) SET n.name = 'x' RETURN n",
    "CALL db.labels()",
  ]) {
    assert.throws(() => runCypher(graph, query), CypherError);
  }
  assert.throws(() => runCypher(graph, "MATCH (n) RETURN missing.name"), /Unknown variable/);
  assert.throws(() => runCypher(graph, "MATCH (n) RETURN n.name WHERE"), CypherError);
  assert.throws(() => runCypher(graph, "MATCH (a)-[*1..99]->(b) RETURN a"), /capped/);
  assert.throws(
    () => runCypher(graph, "MATCH (n) RETURN n.name LIMIT $missing"),
    /Missing parameter/,
  );
  assert.equal(runCypher(graph, "MATCH (n:Entity) RETURN n.name", { maxRows: 1 }).truncated, true);
});

test("audit reports weakness without deciding truth", () => {
  const project = fixture();
  project.entities.push({
    id: "ana2",
    type: "person",
    name: "Ana Reyes",
    alternateNames: [],
    sourceIds: [],
    attributes: {},
  });
  const findings = auditProjectFacts(project);
  const kinds = new Set(findings.map((finding) => finding.kind));
  assert.ok(kinds.has("weak-precision"));
  assert.ok(kinds.has("date-note"));
  assert.ok(kinds.has("unsourced"));
  assert.ok(kinds.has("near-duplicate"));
  assert.ok(findings.some((finding) => finding.kind === "orphan-entity" && finding.id === "ana2"));
  const dangling = fixture();
  dangling.relationships[0].sourceIds = ["S-404"];
  assert.ok(auditProjectFacts(dangling).some((finding) => finding.kind === "missing-reference"));
  assert.equal(namesProbablySame("Lèon Marcha", "Leon Marha"), true);
  assert.equal(namesProbablySame("Ana Reyes", "Luis Mora"), false);
  assert.equal(namesProbablySame("Armed group A", "Armed group B"), false);
  assert.equal(namesProbablySame("Yuri Melara", "Yuri Melera"), true);
});

test("query service answers time, entity and source questions", () => {
  const service = createQueryService(fixture());
  assert.deepEqual(
    service.timeline({ span: "2010" }).map((row) => row["id"]),
    ["O-1", "O-2"],
  );
  assert.deepEqual(
    service.timeline({ span: "2010-05/2010-06" }).map((row) => row["id"]),
    ["O-1"],
  );
  assert.deepEqual(
    service.timeline({ storyId: "st", basis: "press" }).map((row) => row["id"]),
    ["O-2"],
  );
  assert.deepEqual(
    service.timeline({ entityId: "luis" }).map((row) => row["id"]),
    ["O-2", "O-3"],
  );
  assert.throws(() => service.timeline({ span: "soon" }), /Cannot read span/);
  assert.equal(service.search("tegucigálpa")[0]?.["id"], "pl-a");
  assert.equal(service.get("ana")?.["kind"], "entity");
  assert.equal(service.get("nope"), null);
  assert.equal(service.factsForSource("S-2").length, 2);
  assert.equal(service.describe()["counts"]["entities"], 4);
});

test("provenance export maps to PROV-O with derived-from sources", () => {
  const doc = exportProjectAsProvenanceJsonLd(fixture(), { projectKey: "demo" });
  const graph = doc["@graph"];
  const fact = graph.find((node) => node["@id"] === "lum:fact/R-1");
  assert.deepEqual(fact["prov:wasDerivedFrom"], [{ "@id": "lum:source/S-1" }]);
  assert.equal(fact["time:hasTime"]["lum:edtf"], "2010-05-06");
  assert.ok(graph.some((node) => node["@type"].includes("prov:Activity")));
  assert.equal(
    graph.find((node) => node["@id"] === "lum:entity/men")["lum:identityResolution"],
    "unresolved",
  );
});

test("MCP handler lists read-only tools and runs queries", () => {
  assert.ok(QUERY_TOOLS.every((tool) => tool.annotations.readOnlyHint === true));
  const run = createToolRunner(fixture(), {});
  const init = handleMessage(
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
    run,
    "x",
  );
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal(
    handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, run, "x"),
    null,
  );
  const call = handleMessage(
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "lum_cypher", arguments: { query: "MATCH (e:Entity) RETURN count(*) AS n" } },
    },
    run,
    "x",
  );
  assert.equal(call.result.isError, false);
  assert.deepEqual(call.result.structuredContent.rows, [{ n: 4 }]);
  const bad = handleMessage(
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "lum_cypher", arguments: { query: "MATCH (n) DELETE n" } },
    },
    run,
    "x",
  );
  assert.equal(bad.result.isError, true);
  assert.equal(
    handleMessage({ jsonrpc: "2.0", id: 4, method: "nope" }, run, "x").error.code,
    -32601,
  );
});

test("lum-query CLI answers from a project file", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "lum-query-"));
  try {
    const file = path.join(directory, "case.lum.json");
    await writeFile(
      file,
      JSON.stringify({ format: "lum-project", projectKey: "demo", project: fixture() }),
    );
    const script = path.resolve(new URL("../scripts/lum-query.mjs", import.meta.url).pathname);
    const result = spawnSync(
      process.execPath,
      [script, "cypher", file, "MATCH (e:Person) RETURN e.name AS n ORDER BY n"],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).rows, [{ n: "Ana Reyes" }, { n: "Luis Mora" }]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("audit shares the in-app precision vocabulary and honours distinctFrom", () => {
  const project = fixture();
  project.occurrences[0].time = {
    type: "interval",
    start: { value: "2010", precision: "year", certainty: "inferred" },
    end: { value: "2011", precision: "year" },
  };
  const finding = auditProjectFacts(project).find(
    (entry) => entry.kind === "weak-precision" && entry.id === "O-1",
  );
  assert.deepEqual(finding?.reasons, ["coarse-date", "range", "approximate"]);
  const twins = fixture();
  twins.entities.push({
    id: "ana2",
    type: "person",
    name: "Ana Reyes",
    alternateNames: [],
    sourceIds: [],
    attributes: {},
  });
  const flagged = auditProjectFacts(twins).find((entry) => entry.kind === "near-duplicate");
  assert.equal(flagged?.duplicateReason, "same-name");
  twins.entities[4].attributes = { distinctFrom: ["ana"] };
  assert.equal(
    auditProjectFacts(twins).some((entry) => entry.kind === "near-duplicate"),
    false,
  );
});

test("lum-query opens split modules and verified bundles", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "lum-query-bundle-"));
  try {
    const file = path.join(directory, "case.lum.json");
    const envelope = JSON.parse(
      createEmptyProjectInterchange({ projectKey: "demo", savedAt: "2026-12-13T10:00:00.000Z" }),
    );
    Object.assign(envelope.project, fixture());
    await writeFile(file, JSON.stringify(envelope));
    const lum = path.resolve(new URL("../scripts/lum.mjs", import.meta.url).pathname);
    const query = path.resolve(new URL("../scripts/lum-query.mjs", import.meta.url).pathname);
    const sql = "MATCH (e:Entity) RETURN count(*) AS n";
    for (const [command, flag] of [
      ["bundle", "bundle-out"],
      ["split", "split-out"],
    ]) {
      const out = path.join(directory, flag);
      const made = spawnSync(process.execPath, [lum, command, file, "--out", out], {
        encoding: "utf8",
      });
      assert.equal(made.status, 0, made.stderr);
      const result = spawnSync(process.execPath, [query, "cypher", out, sql], { encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout).rows, [{ n: 4 }]);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("overview goes from headline to stories to years with compact rows", () => {
  const service = createQueryService(fixture());
  const headline = service.overview({ level: 0, top: 2 });
  assert.equal(headline["counts"]["occurrences"], 3);
  assert.equal(headline["leadingEvents"].length, 2);
  assert.deepEqual(headline["columns"], ["id", "date", "title", "significance", "sources"]);
  assert.equal(headline["stories"], undefined);
  const stories = service.overview({ level: 1 });
  assert.equal(stories["stories"][0]["events"], 2);
  const years = service.overview({ level: 2 });
  assert.deepEqual(
    years["years"].map((entry) => entry.year),
    ["2010", "2011"],
  );
});

test("subgraph returns only the facts of the chosen events", () => {
  const service = createQueryService(fixture());
  const result = service.subgraph(["O-1", "nope"]);
  assert.deepEqual(result["unknownEvents"], ["nope"]);
  assert.deepEqual(
    result["facts"].map((fact) => fact[0]),
    ["R-1"],
  );
  assert.deepEqual(result["entities"].map((entity) => entity[0]).sort(), ["ana", "bank"]);
});

test("batch runs many calls in one request and isolates failures", () => {
  const run = createToolRunner(fixture(), {});
  const results = run("lum_batch", {
    calls: [
      { id: "a", tool: "lum_overview" },
      {
        id: "b",
        tool: "lum_cypher",
        args: { query: "MATCH (e:Person) RETURN e.name AS n ORDER BY n", compact: true },
      },
      { id: "c", tool: "lum_cypher", args: { query: "MATCH (n) DELETE n" } },
      { id: "d", tool: "lum_batch", args: { calls: [] } },
      { id: "e", tool: "lum_subgraph", args: { eventIds: ["O-3"] } },
    ],
  });
  assert.deepEqual(
    results.map((entry) => entry.ok),
    [true, true, false, false, true],
  );
  assert.deepEqual(results[1].result.rows, [["Ana Reyes"], ["Luis Mora"]]);
  assert.match(results[2].error, /read-only/);
  assert.throws(() => run("lum_batch", { calls: [] }), /at least one/);
  assert.throws(
    () => run("lum_batch", { calls: Array.from({ length: 26 }, () => ({ tool: "lum_describe" })) }),
    /at most 25/,
  );
  const capped = run("lum_batch", {
    maxChars: 2000,
    calls: [{ tool: "lum_describe" }, { tool: "lum_describe" }, { tool: "lum_describe" }],
  });
  assert.ok(capped.some((entry) => entry.truncated === true));
});

test("story draft review is a read-only query tool with guidance", async () => {
  const { createToolRunner } = await import("../src/application/project-query-tools.ts");
  const run = createToolRunner(fixture(), { projectKey: "case-a" });
  assert.ok(
    String(run("lum_review_story_draft", { guidance: true }).guidance).includes("lum-story-draft"),
  );
  const review = run("lum_review_story_draft", { draft: { format: "nope" } });
  assert.equal(review.ok, false);
  assert.equal(review.proposal, null);
});

test("story draft query is bound to the authoritative envelope revision", () => {
  const draft = { format: "lum-story-draft", version: 1, title: "Test", fragments: [], claims: [] };
  const reviewed = createToolRunner({}, { projectKey: "case-a", revision: 17 })(
    "lum_review_story_draft",
    { draft, revision: 99 },
  );
  assert.equal(reviewed.proposal?.projectKey, "case-a");
  assert.equal(reviewed.proposal?.expectedRevision, 17);
  for (const meta of [
    { projectKey: "case-a" },
    { projectKey: "case-a", revision: -1 },
    { revision: 17 },
  ]) {
    const rejected = createToolRunner({}, meta)("lum_review_story_draft", { draft, revision: 17 });
    assert.equal(rejected.proposal, null);
  }
  const spoofed = createToolRunner({ projectKey: "spoof", revision: 2 }, {})(
    "lum_review_story_draft",
    { draft },
  );
  assert.equal(spoofed.proposal, null);
});

test("story review query cannot elevate model-supplied fragment verification", () => {
  const fragment = { id: "f1", sourceId: "s1", text: "Ada greets Ben", locator: "page 1" };
  const draft = {
    format: "lum-story-draft",
    version: 1,
    title: "Test",
    fragments: [fragment],
    claims: [
      {
        id: "c1",
        fragmentId: "f1",
        quote: "Ada greets Ben",
        subject: "Ada",
        predicate: "greets",
        object: "Ben",
      },
    ],
  };
  const project = { sources: [{ id: "s1" }] };
  const meta = { projectKey: "test", revision: 3 };
  const untrusted = createToolRunner(project, meta)("lum_review_story_draft", {
    draft,
    verifiedFragments: [fragment],
  });
  assert.equal(untrusted.claims[0].verdict, "candidate");
  assert.equal(untrusted.proposal.operations.length, 0);
  const hostResolved = createToolRunner(project, meta, { verifiedFragments: [fragment] })(
    "lum_review_story_draft",
    { draft },
  );
  assert.equal(hostResolved.claims[0].verdict, "supported");
  assert.ok(
    hostResolved.proposal.operations.some((operation) => operation.collection === "relationships"),
  );
});
