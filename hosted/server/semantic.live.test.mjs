import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import net from "node:net";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  createEmptyProjectInterchange,
  validateProjectInterchange,
} from "../../src/application/project-interchange.ts";
import {
  createRankedRetrieval,
  createSurrealLexicalIndex,
  RANKED_LEXICAL_SCHEMA,
} from "./ranked-retrieval.mjs";
import {
  createSemanticService,
  createSurrealSemanticSource,
  createSurrealSemanticStore,
  SEMANTIC_SCHEMA,
} from "./semantic.mjs";
import { buildProjection, documentDigest } from "./service.mjs";
import { createSurrealRpc, SurrealRepository } from "./surreal.mjs";

const binary = process.env.LUM_TEST_SURREAL_BINARY;
test("isolated live Surreal scoped exact-vector retrieval, atomic generations and revision isolation", {
  skip: !binary,
  timeout: 60000,
}, async (t) => {
  const listener = net.createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  const password = randomBytes(24).toString("hex");
  const child = spawn(binary, ["start", "--bind", "127.0.0.1:" + port, "memory"], {
    env: { ...process.env, SURREAL_USER: "root", SURREAL_PASS: password, SURREAL_LOG: "error" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let error = "";
  child.stderr.on("data", (chunk) => {
    if (error.length < 5000) error += chunk;
  });
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await once(child, "exit");
    }
  });
  const url = "http://127.0.0.1:" + port;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw Error(error);
    if (
      await fetch(url + "/health", { signal: AbortSignal.timeout(1000) })
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await delay(100);
    if (i === 99) throw Error("database startup timed out");
  }
  const rpc = createSurrealRpc({
    url,
    namespace: "lum",
    database: "projects",
    username: "root",
    password,
    root: true,
  });
  await rpc.query("DEFINE NAMESPACE IF NOT EXISTS lum; ", {}, "root");
  await rpc.query("DEFINE DATABASE IF NOT EXISTS projects; ", {}, "namespace");
  const schema = await readFile(new URL("./schema.surql", import.meta.url), "utf8");
  await rpc.query(schema);
  await rpc.query(SEMANTIC_SCHEMA);
  await rpc.query(RANKED_LEXICAL_SCHEMA);
  const repo = new SurrealRepository(rpc);
  async function seed(projectKey, revision, names, sourceId) {
    const document = JSON.parse(
      createEmptyProjectInterchange({ projectKey, savedAt: new Date().toISOString() }),
    );
    document.project.entities = names.map(([id, name]) => ({
      id,
      name,
      type: "organization",
      alternateNames: [],
      sourceIds: sourceId ? [sourceId] : [],
      attributes: {},
    }));
    if (sourceId)
      document.project.sources = [
        {
          id: sourceId,
          kind: "document",
          title: "Synthetic evidence",
          note: "Excluded secretword",
          attributes: {},
        },
      ];
    assert.equal(validateProjectInterchange(JSON.stringify(document)).valid, true);
    const digest = documentDigest(document);
    const projection = buildProjection(projectKey, revision, document);
    await repo.save(
      { projectKey, revision, digest, document, savedAt: new Date().toISOString() },
      revision - 1,
      projection,
      { issuer: "https://synthetic.invalid/realms/lum", subject: "synthetic-owner" },
    );
    return { projectKey, expectedRevision: revision, digest };
  }
  const a = await seed("synthetic-one", 1, [
    ["id-one", "Protección"],
    ["id-two", "Skydd"],
  ]);
  const b = await seed("synthetic-two", 1, [["id-three", "Protección"]]);
  const model = {
    model: "bge-m3:latest",
    modelDigest: "b".repeat(64),
    dimensions: 3,
    verify: async () => {},
    embed: async (inputs) => inputs.map((text) => (text.includes("Skydd") ? [0, 1, 0] : [1, 0, 0])),
  };
  const svc = createSemanticService({
    model,
    source: createSurrealSemanticSource(rpc, repo),
    store: createSurrealSemanticStore(rpc),
    enabledProjects: [a.projectKey, b.projectKey],
  });
  await svc.build(a);
  await svc.build(b);
  await svc.build(a); // replacement must be atomic, without duplicate embeddings
  const hits = await svc.query({ ...a, text: "Protección", limit: 10 });
  assert.deepEqual(hits.items, [
    { collection: "entities", id: "id-one", score: 1 },
    { collection: "entities", id: "id-two", score: 0 },
  ]);
  assert.deepEqual((await svc.query({ ...b, text: "Protección", limit: 10 })).items, [
    { collection: "entities", id: "id-three", score: 1 },
  ]);
  const scoped = await seed(
    "synthetic-ranked",
    1,
    [
      ["greater", "Protección"],
      ["lesser", "Protección protección archive inventory testimony chronological appendix"],
      ["vector-only", "Skydd"],
    ],
    "source-synthetic",
  );
  const source = createSurrealSemanticSource(rpc, repo);
  const vectors = createSemanticService({
    model,
    source,
    store: createSurrealSemanticStore(rpc),
    enabledProjects: [scoped.projectKey],
  });
  const lexical = createSurrealLexicalIndex({ rpc, source });
  const ranked = createRankedRetrieval({
    rpc,
    source,
    lexical,
    semantic: vectors,
    enabledProjects: [scoped.projectKey],
  });
  const request = { ...scoped, mode: "fulltext", text: "Protección", limit: 10 };
  await assert.rejects(ranked.query(request), /ranked_index_unavailable/);
  await lexical.build(scoped);
  await lexical.build(scoped);
  const initial = await ranked.query(request);
  assert.equal(initial.revision, 1);
  assert.equal(initial.digest, scoped.digest);
  assert.equal(initial.items.length, 2);
  assert.ok(initial.items[0].score >= initial.items[1].score);
  assert.deepEqual(initial.items[0].evidence, [{ sourceId: "source-synthetic" }]);
  assert.deepEqual((await ranked.query({ ...request, text: "secretword" })).items, []);
  const sourceMatch = await ranked.query({ ...request, text: "source-synthetic" });
  assert.equal(sourceMatch.items[0].id, "source-synthetic");
  assert.deepEqual(sourceMatch.items[0].evidence, [{ sourceId: "source-synthetic" }]);
  assert.equal(JSON.stringify(sourceMatch).includes("Excluded"), false);
  await lexical.build(b);
  assert.deepEqual(await ranked.query(request), initial);
  await assert.rejects(ranked.query({ ...request, mode: "hybrid" }), /semantic_index_unavailable/);
  await vectors.build(scoped);
  const semantic = await ranked.query({ ...request, text: "Skydd", mode: "semantic" });
  assert.equal(semantic.items[0].id, "vector-only");
  assert.deepEqual(semantic.items[0].evidence, [{ sourceId: "source-synthetic" }]);
  const hybrid = await ranked.query({ ...request, text: "Skydd", mode: "hybrid", limit: 1 });
  assert.equal(hybrid.items[0].id, "vector-only");
  assert.equal(hybrid.items.length, 1);
  await seed(scoped.projectKey, 2, [["new", "Skydd"]]);
  await assert.rejects(ranked.query(request), /ranked_revision_conflict/);
  const next = await seed(a.projectKey, 2, [["id-new", "Skydd"]]);
  await assert.rejects(
    svc.query({ ...a, text: "Protección", limit: 2 }),
    /semantic_revision_conflict/,
  );
  await assert.rejects(
    svc.query({ ...next, text: "Skydd", limit: 2 }),
    /semantic_index_unavailable/,
  );
  await svc.build(next);
  assert.deepEqual((await svc.query({ ...next, text: "Skydd", limit: 2 })).items, [
    { collection: "entities", id: "id-new", score: 1 },
  ]);
});
