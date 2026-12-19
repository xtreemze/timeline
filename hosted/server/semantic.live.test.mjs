import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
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
import { authorizeProject, createAuthenticator } from "../auth/index.mjs";
import { setGrant } from "./admin.mjs";
import { buildProjection, createHandler, documentDigest } from "./service.mjs";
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
  async function seed(projectKey, revision, names, sourceId, relationship) {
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
    if (relationship) {
      const [id, subjectId, objectId] = relationship;
      document.project.relationships = [{
        id, subjectId, objectId, predicate: "meets", itemIds: [],
        sourceIds: sourceId ? [sourceId] : [], confidence: null, time: null, attributes: {},
      }];
    }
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
  await t.test("ranked hit expands only in the same project and accepted revision", async () => {
    const key = "synthetic-graph-vector";
    const current = await seed(
      key, 1, [["shared", "Skydd"], ["neighbor", "Harbor"]], "graph-source",
      ["same-project-edge", "shared", "neighbor"],
    );
    await seed(
      "synthetic-other-vector-graph", 1,
      [["shared", "Skydd"], ["other-neighbor", "Forest"]], "other-source",
      ["other-project-edge", "shared", "other-neighbor"],
    );
    const scopedVectors = createSemanticService({
      model,
      source,
      store: createSurrealSemanticStore(rpc),
      enabledProjects: [key],
    });
    const graphRanked = createRankedRetrieval({
      rpc, source, lexical, semantic: scopedVectors, enabledProjects: [key],
    });
    await lexical.build(current);
    await scopedVectors.build(current);

    const issuer = "https://synthetic.invalid/realms/lum";
    const audience = "lum-api";
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = { ...publicKey.export({ format: "jwk" }), kid: "fixture", alg: "RS256", use: "sig" };
    const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
    function token(subject) {
      const now = Math.floor(Date.now() / 1000);
      const input = encode({ alg: "RS256", typ: "JWT", kid: "fixture" }) + "." +
        encode({ iss: issuer, aud: audience, typ: "Bearer", sub: subject, iat: now, exp: now + 300 });
      return input + "." + sign("RSA-SHA256", Buffer.from(input), privateKey).toString("base64url");
    }
    await setGrant(rpc, {
      issuer, subject: "synthetic-project-reader", projectKey: key, role: "service",
      visibility: "project-wide", actions: ["read", "ranked-read"],
    });
    await setGrant(rpc, {
      issuer, subject: "synthetic-task-reader", projectKey: key, role: "task", actions: [],
      taskScope: {
        revision: 1, digest: current.digest, expiresAt: new Date(Date.now() + 300000).toISOString(),
        records: [{ collection: "entities", id: "shared", fields: ["name"] }],
      },
    });
    const handler = createHandler({
      repository: repo,
      ranked: graphRanked,
      authenticate: createAuthenticator({
        issuer, audience,
        fetchImpl: async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }),
      }),
      authorize: (principal, project, action) =>
        authorizeProject(principal, project, action, (identity) => repo.resolveGrant(identity)),
    });
    const api = createServer(handler).listen(0, "127.0.0.1");
    await once(api, "listening");
    async function request(route, payload, subject = "synthetic-project-reader", project = key) {
      const response = await fetch(
        "http://127.0.0.1:" + api.address().port + "/v1/projects/" + project + "/" + route,
        {
          method: payload === undefined ? "GET" : "POST",
          headers: { authorization: "Bearer " + token(subject), "content-type": "application/json" },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(3000),
        },
      );
      return { status: response.status, body: await response.json() };
    }
    try {
      const { projectKey: _, expectedRevision, digest } = current;
      const search = { expectedRevision, digest, text: "Skydd", limit: 1, mode: "hybrid" };
      const found = await request("ranked", search);
      assert.equal(found.status, 200);
      assert.equal(found.body.projectKey, key);
      assert.deepEqual(found.body.items, [{
        collection: "entities", id: "shared", score: found.body.items[0]?.score,
        evidence: [{ sourceId: "graph-source" }], evidenceTruncated: false,
      }]);

      const lookup = {
        kind: "neighborhood", entityId: found.body.items[0].id, depth: 1, limit: 10,
        expectedRevision: found.body.revision,
        fields: ["id", "sourceIds", "subjectId", "objectId", "predicate"],
      };
      const graph = await request("query", lookup);
      assert.equal(graph.status, 200);
      for (const field of ["projectKey", "revision", "digest"])
        assert.equal(graph.body[field], found.body[field]);
      assert.deepEqual(graph.body.items.map(({ collection, id }) => [collection, id]), [
        ["entities", "neighbor"], ["entities", "shared"], ["relationships", "same-project-edge"],
      ]);
      assert.deepEqual(graph.body.items[2].fields, {
        subjectId: "shared", objectId: "neighbor", predicate: "meets", sourceIds: ["graph-source"],
      });
      assert.equal(graph.body.nextCursor, null);
      const fixed = await request("task", undefined, "synthetic-task-reader");
      assert.equal(fixed.status, 200);
      assert.deepEqual(fixed.body.items, [{
        collection: "entities", id: "shared", fields: { name: "Skydd" },
      }]);
      assert.equal((await request("ranked", search, "synthetic-task-reader")).status, 403);
      assert.equal((await request("query", lookup, "synthetic-task-reader")).status, 403);
      assert.equal((await request("query", lookup, "synthetic-project-reader",
        "synthetic-other-vector-graph")).status, 403);

      await seed(key, 2, [["shared", "Skydd"]]);
      assert.equal((await request("ranked", search)).status, 409);
      assert.equal((await request("query", lookup)).status, 409);
    } finally {
      await new Promise((resolve) => api.close(resolve));
    }
  });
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
