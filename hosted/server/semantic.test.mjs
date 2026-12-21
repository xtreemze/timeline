import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createOllamaEmbedder,
  createSemanticService,
  createSurrealSemanticStore,
  embeddingText,
  makeScope,
  normalizeVector,
  SEMANTIC_SCHEMA,
} from "./semantic.mjs";

const digest = "a".repeat(64),
  modelDigest = "b".repeat(64);
const config = { model: "bge-m3:latest", modelDigest, dimensions: 3 };
const head = { projectKey: "synthetic", revision: 1, digest, counts: { entities: 2 } };
const request = { projectKey: head.projectKey, expectedRevision: 1, digest };
const rows = [
  {
    project_key: head.projectKey,
    revision: 1,
    collection: "entities",
    record_id: "ent-1",
    field_json: JSON.stringify({
      name: "Protección",
      type: "organization",
      arbitrary: "PRIVATE",
      sourceIds: ["SOURCE-ID"],
    }),
  },
  {
    project_key: head.projectKey,
    revision: 1,
    collection: "entities",
    record_id: "ent-2",
    field_json: JSON.stringify({ name: "Skydd", type: "organization" }),
  },
];
function setup({
  sourceRows = rows,
  changeHead = false,
  failEmbed = false,
  searchRows,
  allowed = true,
} = {}) {
  const calls = [],
    published = [];
  let current = structuredClone(head);
  const model = {
    ...config,
    verify: async () => {},
    embed: async (inputs) => {
      calls.push(...inputs);
      if (failEmbed) throw Error("model failure");
      if (changeHead) current = { ...current, revision: 2 };
      return inputs.map(() => [1, 0, 0]);
    },
  };
  const source = {
    loadHead: async () => current,
    readRows: async (_, offset, limit) => sourceRows.slice(offset, offset + limit),
  };
  let manifest;
  const store = {
    publish: async (scope, vectors, recordCount) => {
      published.push({ scope, vectors, recordCount });
      manifest = { scopeId: scope.scopeId, recordCount, vectorCount: vectors.length };
    },
    manifest: async () => manifest,
    search: async (scope) =>
      searchRows ?? [
        { scope_id: scope.scopeId, collection: "entities", record_id: "ent-1", score: 0.98 },
      ],
  };
  const svc = createSemanticService({
    model,
    source,
    store,
    enabledProjects: allowed ? [head.projectKey] : [],
  });
  return { svc, calls, published };
}
test("strict projection field policy strips IDs, notes, arbitrary and caps Unicode text", () => {
  assert.equal(embeddingText(rows[0]), "organization\nProtección");
  const source = {
    collection: "sources",
    field_json: JSON.stringify({
      kind: "document",
      title: "Å".repeat(1000),
      sourceName: "Autor",
      note: "PRIVATE",
      url: "https://private.example",
    }),
  };
  const text = embeddingText(source);
  assert.match(text, /Autor/);
  assert.ok(!text.includes("PRIVATE") && !text.includes("https:"));
  assert.ok(Buffer.byteLength(text) < 900);
  assert.equal(embeddingText({ collection: "trajectories", field_json: "{}" }), "");
});
test("local endpoint excludes public, redirects, untrusted host, cloud tags", async () => {
  for (const endpoint of [
    "https://ollama.com",
    "http://8.8.8.8:11434",
    "http://10.1.1.1/api",
    "http://user:secret@127.0.0.1:11434",
    "http://example.test:11434",
    "http://0.0.0.0:11434",
    "http://127.0.0.1:11434/?x",
  ])
    assert.throws(() => createOllamaEmbedder({ endpoint, ...config }), /semantic_configuration/);
  assert.throws(() =>
    createOllamaEmbedder({ endpoint: "http://ollama:11434", ...config, model: "bge-m3:cloud" }),
  );
  const adapter = createOllamaEmbedder({
    endpoint: "http://ollama:11434",
    ...config,
    lookup: async () => [{ address: "8.8.8.8", family: 4 }],
    fetchImpl: async () => assert.fail("DNS failure must precede requests"),
  });
  await assert.rejects(adapter.verify(), /semantic_model_unavailable/);
});
test("fixed private endpoint, model digest, bounded API, normalized vectors", async () => {
  const requests = [];
  const adapter = createOllamaEmbedder({
    endpoint: "http://ollama:11434",
    ...config,
    lookup: async () => [{ address: "172.20.0.2", family: 4 }],
    fetchImpl: async (url, opts) => {
      requests.push({ url: String(url), opts });
      return new Response(
        JSON.stringify(
          String(url).endsWith("/api/tags")
            ? { models: [{ name: config.model, digest: modelDigest }] }
            : { model: config.model, embeddings: [[2, 0, 0]] },
        ),
      );
    },
  });
  await adapter.verify();
  assert.deepEqual(await adapter.embed(["synthetic"]), [[1, 0, 0]]);
  assert.ok(
    requests.every(
      (r) => r.url.startsWith("http://172.20.0.2:11434/") && r.opts.redirect === "error",
    ),
  );
  assert.deepEqual(JSON.parse(requests.at(-1).opts.body), {
    model: config.model,
    input: ["synthetic"],
    truncate: false,
  });
  assert.throws(() => normalizeVector([1, 0], 3));
  assert.throws(() => normalizeVector([Infinity, 0, 0], 3));
  assert.throws(() => normalizeVector([0, 0, 0], 3));
});
test("different tag digest and incorrect vector dimensions fail closed", async () => {
  const adapter = createOllamaEmbedder({
    endpoint: "http://127.0.0.1:11434",
    ...config,
    fetchImpl: async (url) =>
      new Response(
        JSON.stringify(
          String(url).endsWith("/api/tags")
            ? { models: [{ name: config.model, digest: "c".repeat(64) }] }
            : { model: config.model, embeddings: [[1, 0]] },
        ),
      ),
  });
  await assert.rejects(adapter.verify(), /semantic_model_mismatch/);
  await assert.rejects(adapter.embed(["test"]), /semantic_vector_invalid/);
});
test("scope fingerprints isolate revision, digest, project, model and dimensions", () => {
  const base = makeScope(head, config);
  for (const [h, c] of [
    [{ ...head, revision: 2 }, config],
    [{ ...head, digest: "c".repeat(64) }, config],
    [{ ...head, projectKey: "other" }, config],
    [head, { ...config, modelDigest: "c".repeat(64) }],
    [head, { ...config, dimensions: 4 }],
  ])
    assert.notEqual(makeScope(h, c).scopeId, base.scopeId);
});
test("index only approved texts and publish immutable revision; query only minimal references", async () => {
  const { svc, calls, published } = setup();
  await assert.rejects(
    svc.query({ ...request, text: "protection", limit: 2 }),
    /semantic_index_unavailable/,
  );
  const built = await svc.build(request);
  assert.equal(built.vectorCount, 2);
  assert.equal(published.length, 1);
  assert.deepEqual(calls, ["organization\nProtección", "organization\nSkydd"]);
  assert.ok(!JSON.stringify(published).includes("Protección"));
  const result = await svc.query({ ...request, text: "protection", limit: 2 });
  assert.deepEqual(result.items, [{ collection: "entities", id: "ent-1", score: 0.98 }]);
  assert.equal(result.revision, 1);
  assert.equal(result.digest, digest);
  assert.ok(!("embedding" in result.items[0]));
});
test("wrong projection project/revision, duplicate or incomplete records never embed/publish", async () => {
  for (const sourceRows of [
    [{ ...rows[0], project_key: "other" }, rows[1]],
    [rows[0], { ...rows[1], revision: 0 }],
    [rows[0], rows[0]],
    [rows[0]],
  ]) {
    const { svc, calls, published } = setup({ sourceRows });
    await assert.rejects(svc.build(request), /semantic_projection_integrity/);
    assert.equal(calls.length, 0);
    assert.equal(published.length, 0);
  }
});
test("stale revision, failed model, disabled project or cross-scope hit never succeed", async () => {
  for (const opts of [{ changeHead: true }, { failEmbed: true }, { allowed: false }]) {
    const { svc, published } = setup(opts);
    await assert.rejects(svc.build(request));
    assert.equal(published.length, 0);
  }
  const { svc } = setup({
    searchRows: [{ scope_id: "wrong", collection: "entities", record_id: "ent-1", score: 1 }],
  });
  await svc.build(request);
  await assert.rejects(
    svc.query({ ...request, text: "test", limit: 1 }),
    /semantic_index_integrity/,
  );
  await assert.rejects(
    svc.query({ ...request, text: "test", limit: 21 }),
    /semantic_request_invalid/,
  );
  await assert.rejects(
    svc.query({ ...request, text: "x".repeat(1025), limit: 1 }),
    /semantic_request_invalid/,
  );
  await assert.rejects(
    svc.query({ ...request, expectedRevision: 2, text: "test", limit: 1 }),
    /semantic_revision_conflict/,
  );
});
test("native adapter only parameterized scope filters and cosine, no raw snapshot scan", async () => {
  const calls = [];
  const fake = {
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [[]];
    },
  };
  const store = createSurrealSemanticStore(fake);
  const scope = makeScope(head, config);
  await store.search(scope, [1, 0, 0], 5);
  assert.match(calls[0].sql, /vector::similarity::cosine/);
  assert.match(calls[0].sql, /WHERE scope_id = \$scopeId/);
  assert.equal(calls[0].params.scopeId, scope.scopeId);
  assert.doesNotMatch(calls[0].sql, /lum_project_revision|document_json|<\|/);
});

test("vector staging stays bounded and publishes only after all Earth requests succeed", async () => {
  const scope = makeScope(head, config);
  const vectors = Array.from({ length: 70 }, (_, i) => ({
    collection: "entities",
    recordId: "fixture-" + i,
    embedding: [1, 0, 0],
    textHash: digest,
  }));
  const tables = {
    lum_semantic_manifest:
      "DEFINE TABLE lum_semantic_manifest TYPE NORMAL SCHEMAFULL PERMISSIONS NONE",
    lum_semantic_embedding:
      "DEFINE TABLE lum_semantic_embedding TYPE NORMAL SCHEMAFULL PERMISSIONS NONE",
  };
  function fakeDatabase(queries, failSecondBatch = false) {
    return {
      async query(sql, params) {
        if (sql === "INFO FOR DB;") return [{ tables }];
        const table = /^INFO FOR TABLE (\w+);$/.exec(sql)?.[1];
        if (table) {
          const fields = {},
            indexes = {};
          for (const [definition, kind, name] of SEMANTIC_SCHEMA.matchAll(
            new RegExp(`^DEFINE (FIELD|INDEX) IF NOT EXISTS (\\S+) ON ${table} .+;$`, "gm"),
          )) {
            (kind === "FIELD" ? fields : indexes)[name] = definition;
          }
          return [{ fields, indexes }];
        }
        queries.push({ sql, params });
        if (
          failSecondBatch &&
          queries.filter((call) => call.params.batch).length === 2 &&
          params.batch
        )
          throw Error("synthetic transport failure");
      },
    };
  }
  const queries = [];
  const store = createSurrealSemanticStore(fakeDatabase(queries));
  await store.publish(scope, vectors, 70);
  const batches = queries.filter(({ params }) => params.batch);
  assert.deepEqual(
    batches.map(({ params }) => params.batch.length),
    [32, 32, 6],
  );
  const publication = queries.at(-1);
  assert.match(publication.sql, /LUM_SEMANTIC_GENERATION_INCOMPLETE/);
  assert.match(publication.sql, /LUM_REVISION_CONFLICT/);
  const generation = publication.params.manifest.generation_id;
  assert.notEqual(generation, scope.scopeId);
  assert.ok(
    batches.flatMap(({ params }) => params.batch).every(({ data }) => data.scope_id === generation),
  );

  const failed = [];
  const failingStore = createSurrealSemanticStore(fakeDatabase(failed, true));
  await assert.rejects(failingStore.publish(scope, vectors, 70), /synthetic transport failure/);
  assert.equal(failed.filter(({ params }) => params.batch).length, 2);
  assert.match(failed.at(-1).sql, /DELETE lum_semantic_embedding WHERE scope_id = /);
  assert.equal(failed.at(-1).params.generationId, failed[0].params.artifact);
  assert.ok(
    failed.every(({ sql }) => !sql.includes('UPSERT type::record("lum_semantic_manifest"')),
  );
});
