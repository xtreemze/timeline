import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import net from "node:net";
import os from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { runAcceptance } from "../../infra/local/acceptance.mjs";
import { createEmptyProjectInterchange } from "../../src/application/project-interchange.ts";
import { authorizeProject, createAuthenticator } from "../auth/index.mjs";
import { initialize, setGrant } from "./admin.mjs";
import { buildProjection, createHandler, documentDigest } from "./service.mjs";
import { createSurrealRpc, SurrealRepository } from "./surreal.mjs";
import { createSurrealSdk } from "./surreal-sdk.mjs";

const binary = process.env.LUM_TEST_SURREAL_BINARY;
const runtimeDriver =
  process.env.LUM_TEST_SURREAL_DRIVER === "sdk" ? createSurrealSdk : createSurrealRpc;
async function availablePort() {
  const s = net.createServer();
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  const port = s.address().port;
  await new Promise((resolve, reject) => s.close((error) => (error ? reject(error) : resolve())));
  return port;
}
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
test("SurrealDB 4 live schema, authenticated CAS, native graph, revocation and restart", {
  skip: !binary,
  timeout: 120000,
}, async (t) => {
  const dir = await mkdtemp(join(os.tmpdir(), "lum-synthetic-surreal-"));
  const port = await availablePort();
  const url = "http://127.0.0.1:" + port;
  const password = randomBytes(24).toString("hex"),
    backendPassword = randomBytes(24).toString("hex");
  let child, recovery;
  async function start() {
    child = spawn(
      binary,
      [
        "start",
        "--bind",
        "127.0.0.1:" + port,
        "--deny-guests",
        "--deny-net",
        "--deny-http=mcp",
        "--",
        "surrealkv:" + dir + "/db",
      ],
      {
        env: { ...process.env, SURREAL_USER: "root", SURREAL_PASS: password, SURREAL_LOG: "error" },
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    let out = "";
    child.stderr.on("data", (chunk) => {
      if (out.length < 16000) out += chunk.toString();
    });
    for (let i = 0; i < 120; i++) {
      if (child.exitCode !== null) throw new Error("Synthetic DB exited early: " + out);
      try {
        if ((await fetch(url + "/health", { signal: AbortSignal.timeout(1000) })).ok) return;
      } catch {}
      await delay(100);
    }
    throw new Error("Synthetic DB startup timed out: " + out);
  }
  async function stop() {
    if (child && child.exitCode === null) {
      child.kill("SIGTERM");
      await once(child, "exit");
    }
  }
  t.after(async () => {
    await stop();
    if (recovery && recovery.exitCode === null) {
      recovery.kill("SIGTERM");
      await once(recovery, "exit");
    }
    await rm(dir, { recursive: true, force: true });
  });
  await start();
  const native = promisify(execFile);
  await native(binary, ["validate", "hosted/server/schema.surql"], {
    cwd: new URL("../../", import.meta.url),
  });
  await native(binary, ["is-ready", "--endpoint", url]);
  const mcp = await fetch(url + "/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: "Basic " + Buffer.from("root:" + password).toString("base64"),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "synthetic", version: "1" },
      },
    }),
  });
  assert.equal(mcp.status, 403, "Native MCP route must be explicitly denied on canonical server");
  await mcp.body?.cancel();
  const cfg = { url, namespace: "lum", database: "projects" };
  const root = createSurrealRpc({ ...cfg, username: "root", password, root: true });
  const backend = runtimeDriver({ ...cfg, username: "lum_backend", password: backendPassword });
  t.after(() => backend.close?.());
  await initialize({
    root,
    backend,
    namespace: "lum",
    database: "projects",
    backendUsername: "lum_backend",
    backendPassword,
  });
  // Idempotent bootstrapping must not overwrite live backend credentials.
  await initialize({
    root,
    backend,
    namespace: "lum",
    database: "projects",
    backendUsername: "lum_backend",
    backendPassword,
  });
  const issuer = "https://synthetic.invalid/realms/lum",
    audience = "lum-api",
    key = "synthetic-live";
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "fixture", alg: "RS256", use: "sig" };
  const authenticate = createAuthenticator({
    issuer,
    audience,
    fetchImpl: async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }),
  });
  function token(sub) {
    const now = Math.floor(Date.now() / 1000);
    const input =
      encode({ alg: "RS256", typ: "JWT", kid: "fixture" }) +
      "." +
      encode({ iss: issuer, aud: audience, typ: "Bearer", sub, iat: now, exp: now + 300 });
    return input + "." + sign("RSA-SHA256", Buffer.from(input), privateKey).toString("base64url");
  }
  await setGrant(root, { issuer, subject: "owner", projectKey: key, role: "owner", actions: [] });
  await setGrant(root, {
    issuer,
    subject: "agent",
    projectKey: key,
    role: "service",
    visibility: "project-wide",
    actions: ["read", "review"],
  });
  let repository = new SurrealRepository(backend);
  const uuidSubject = "ca11ab1e-846f-4fa2-bb26-a55e0fe1366f";
  await setGrant(root, {
    issuer,
    subject: uuidSubject,
    projectKey: key,
    role: "reader",
    actions: [],
  });
  assert.equal(
    (await repository.resolveGrant({ issuer, subject: uuidSubject, projectKey: key })).role,
    "reader",
  );
  const api = createServer(
    createHandler({
      repository,
      authenticate,
      authorize: (principal, project, action) =>
        authorizeProject(principal, project, action, (identity) =>
          repository.resolveGrant(identity),
        ),
    }),
  );
  api.listen(0, "127.0.0.1");
  await once(api, "listening");
  t.after(() => api.close());
  const base = "http://127.0.0.1:" + api.address().port + "/v1/projects/";
  const acceptanceKey = "synthetic-acceptance-20261218-dbtest";
  await setGrant(root, {
    issuer,
    subject: "acceptance-owner",
    projectKey: acceptanceKey,
    role: "owner",
    actions: [],
  });
  await setGrant(root, {
    issuer,
    subject: "acceptance-reader",
    projectKey: acceptanceKey,
    role: "service",
    visibility: "project-wide",
    actions: ["read"],
  });
  const acceptance = await runAcceptance({
    origin: base.split("/v1/")[0],
    projectKey: acceptanceKey,
    ownerToken: token("acceptance-owner"),
    readerToken: token("acceptance-reader"),
    allowLoopbackHttp: true,
  });
  assert.equal(acceptance.finalRevision, 2);
  assert.equal((await repository.loadHead(acceptanceKey)).revision, 2);
  async function req(path, method = "GET", body, sub = "owner") {
    const response = await fetch(base + path, {
      method,
      headers: {
        authorization: "Bearer " + token(sub),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      status: response.status,
      body: response.status === 204 ? null : await response.json(),
    };
  }
  const catalogPath = "../projects";
  const acceptedOwner = "acceptance-owner";
  assert.deepEqual((await req(catalogPath, "GET", undefined, acceptedOwner)).body, {
    projects: [{ projectKey: acceptanceKey }],
    lastProjectKey: null,
  });
  assert.equal(
    (await req("last-opened", "PUT", { projectKey: acceptanceKey }, acceptedOwner)).status,
    204,
  );
  assert.deepEqual((await req(catalogPath, "GET", undefined, acceptedOwner)).body, {
    projects: [{ projectKey: acceptanceKey }],
    lastProjectKey: acceptanceKey,
  });
  assert.deepEqual((await req(catalogPath, "GET", undefined, "acceptance-reader")).body, {
    projects: [],
    lastProjectKey: null,
  });
  const revision = await req(acceptanceKey + "/revision", "GET", undefined, acceptedOwner);
  assert.equal(revision.status, 200);
  assert.equal(revision.body.projectKey, acceptanceKey);
  assert.equal(revision.body.revision, 2);
  assert.match(revision.body.digest, /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(revision.body, "document"), false);
  assert.equal(
    (await req(acceptanceKey + "/revision", "GET", undefined, "acceptance-reader")).status,
    404,
  );
  const doc = JSON.parse(
    createEmptyProjectInterchange({ projectKey: key, savedAt: "2026-12-18T12:00:00.000Z" }),
  );
  doc.project.entities = [
    {
      id: "first",
      type: "person",
      name: "First fictional character",
      alternateNames: [],
      sourceIds: [],
      attributes: {},
    },
    {
      id: "second",
      type: "person",
      name: "Second fictional character",
      alternateNames: [],
      sourceIds: [],
      attributes: {},
    },
  ];
  doc.project.relationships = [
    {
      id: "fixture-action",
      subjectId: "first",
      objectId: "second",
      predicate: "meets",
      itemIds: [],
      sourceIds: [],
      confidence: null,
      time: null,
      attributes: {},
    },
  ];
  doc.project.sources = [
    {
      id: "fixture-source",
      kind: "document",
      title: "Synthetic complaint",
      note: "Fictional source text",
      attributes: {},
    },
  ];
  assert.equal((await req(key + "/snapshot")).status, 404);
  const first = await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: doc });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.digest, documentDigest(doc));
  const next = {
    projectKey: key,
    revision: 2,
    savedAt: "2026-12-18T12:01:00.400Z",
    digest: documentDigest(doc),
    document: doc,
  };
  const draft = buildProjection(key, 2, doc);
  const old = buildProjection(key, 1, doc);
  const otherKey = "synthetic-other-graph";
  const otherDoc = { ...doc, projectKey: otherKey };
  const other = {
    ...next,
    projectKey: otherKey,
    digest: documentDigest(otherDoc),
    document: otherDoc,
  };
  await repository.save({ ...other, revision: 1 }, 0, buildProjection(otherKey, 1, otherDoc));
  const otherProjection = buildProjection(otherKey, 2, otherDoc);
  await repository.save(other, 1, otherProjection);
  assert.equal((await repository.loadHead(otherKey)).savedAt, other.savedAt);
  assert.equal((await repository.loadSnapshot(otherKey, 2)).savedAt, other.savedAt);

  const edge = draft.edges[0];
  const unrelated = draft.rows.find(({ data }) => data.collection === "sources");
  const invalidEdges = [
    ["other project", { ...edge, to: otherProjection.edges[0].to }],
    ["earlier revision", { ...edge, to: old.edges[0].to }],
    ["mismatched canonical ID", { ...edge, data: { ...edge.data, object_id: "first" } }],
    [
      "non-entity endpoint",
      { ...edge, to: unrelated.key, data: { ...edge.data, object_id: unrelated.data.record_id } },
    ],
    ["mismatched edge scope", { ...edge, data: { ...edge.data, revision: 1 } }],
  ];
  for (const [label, invalidEdge] of invalidEdges) {
    await assert.rejects(
      repository.save(next, 1, { ...draft, edges: [invalidEdge] }),
      { kind: "database_query_failed" },
      label,
    );
    assert.equal((await repository.loadHead(key)).revision, 1, label);
    assert.equal(await repository.loadSnapshot(key, 2), null, label);
    assert.deepEqual(await repository.listRows(key, 2, {}, 0, 10), [], label);
  }
  const taskScope = {
    revision: 1,
    digest: first.body.digest,
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    records: [
      { collection: "entities", id: "first", fields: ["name"] },
      { collection: "sources", id: "fixture-source", fields: ["title"] },
    ],
  };
  await setGrant(root, {
    issuer,
    subject: "task-agent",
    projectKey: key,
    role: "task",
    actions: [],
    taskScope,
  });
  const task = await req(key + "/task", "GET", undefined, "task-agent");
  assert.equal(task.status, 200, JSON.stringify(task.body));
  assert.deepEqual(task.body.items, [
    { collection: "entities", id: "first", fields: { name: "First fictional character" } },
    { collection: "sources", id: "fixture-source", fields: { title: "Synthetic complaint" } },
  ]);
  assert.equal(task.body.nextCursor, null);
  const scopeIdentity = { issuer, subject: "task-agent", projectKey: key };
  assert.deepEqual((await repository.resolveGrant(scopeIdentity)).taskScope, taskScope);
  assert.equal((await req(key + "/query", "POST", { kind: "metadata" }, "task-agent")).status, 403);
  assert.equal(
    (await req(key + "/query", "POST", { kind: "neighborhood", entityId: "first" }, "task-agent"))
      .status,
    403,
  );
  assert.equal((await req(key + "/snapshot", "GET", undefined, "task-agent")).status, 403);
  assert.equal((await req(key + "/proposal/base", "GET", undefined, "task-agent")).status, 403);
  assert.equal((await req(key + "/proposal/validate", "POST", {}, "task-agent")).status, 403);
  await setGrant(root, { ...scopeIdentity, role: "reader", actions: [] });
  assert.equal((await req(key + "/task", "GET", undefined, "task-agent")).status, 403);
  assert.equal((await repository.resolveGrant(scopeIdentity)).taskScope, undefined);
  await setGrant(root, { ...scopeIdentity, role: "task", actions: [], taskScope });
  const [edges] = await root.query(
    "SELECT predicate,subject_id,object_id FROM lum_graph_action WHERE project_key=$key;",
    { key: JSON.stringify(key) },
  );
  assert.equal(edges.length, 1);
  assert.equal(edges[0].predicate, "meets");
  assert.deepEqual((await req(key + "/snapshot")).body.document, doc);
  assert.equal((await req(key + "/snapshot", "GET", undefined, "agent")).status, 403);
  const meta = await req(key + "/query", "POST", { kind: "metadata" }, "agent");
  assert.equal(meta.status, 200);
  assert.equal(meta.body.items.find((i) => i.collection === "entities").count, 2);
  const found = await req(
    key + "/query",
    "POST",
    { kind: "search", text: "complaint", collection: "sources" },
    "agent",
  );
  assert.equal(found.status, 200, JSON.stringify(found.body));
  assert.equal(found.body.items[0].id, "fixture-source");
  const n = await req(
    key + "/query",
    "POST",
    { kind: "neighborhood", entityId: "first", depth: 1 },
    "agent",
  );
  assert.equal(n.status, 200, JSON.stringify(n.body));
  assert.equal(n.body.items.length, 3);
  assert.equal((await req("other/query", "POST", { kind: "metadata" }, "agent")).status, 403);
  const cli = await promisify(execFile)(
    process.execPath,
    [
      "tools/agent-hosted/lum-hosted.mjs",
      "--project",
      key,
      "search",
      "--revision",
      "1",
      "--collection",
      "sources",
      "--text",
      "complaint",
      "--fields",
      "id,title",
      "--limit",
      "2",
    ],
    {
      cwd: new URL("../../", import.meta.url),
      env: {
        ...process.env,
        LUM_API_URL: base.split("/v1/")[0],
        LUM_ACCESS_TOKEN: token("agent"),
        LUM_ALLOW_LOOPBACK_HTTP: "1",
      },
    },
  );
  const parsed = JSON.parse(cli.stdout);
  assert.equal(parsed.items[0].fields.title, "Synthetic complaint");
  const updated = structuredClone(doc);
  updated.project.entities[0].name = "Edited fictional character";
  const concurrent = await Promise.all([
    req(key + "/snapshot", "PUT", { expectedRevision: 1, document: doc }),
    req(key + "/snapshot", "PUT", { expectedRevision: 1, document: updated }),
  ]);
  assert.deepEqual(
    concurrent.map((x) => x.status).sort(),
    [200, 409],
    JSON.stringify(concurrent.map((x) => ({ status: x.status, error: x.body.error }))),
  );
  assert.equal((await repository.loadSnapshot(key, 1)).digest, documentDigest(doc));
  assert.equal((await req(key + "/task", "GET", undefined, "task-agent")).status, 409);
  await setGrant(root, scopeIdentity, true);
  assert.equal((await req(key + "/task", "GET", undefined, "task-agent")).status, 403);
  // One bounded delta is evaluated centrally against the existing canonical validator;
  // the service reader cannot export the source or approve its own proposal.
  const proposalBase = await req(key + "/proposal/base", "GET", undefined, "agent");
  assert.equal(proposalBase.status, 200);
  assert.equal(proposalBase.body.revision, 2);
  assert.equal(proposalBase.body.interchangeRevision, 1);
  const proposalBody = {
    expectedRevision: proposalBase.body.revision,
    expectedDigest: proposalBase.body.digest,
    proposal: {
      $schema: "https://xtreemze.github.io/timeline/schemas/lum-change-proposal-v1.schema.json",
      format: "lum-change-proposal",
      version: 1,
      projectKey: key,
      expectedRevision: proposalBase.body.interchangeRevision,
      verificationRequired: true,
      instruction: "Correct fictional source title",
      unresolvedFacts: [],
      operations: [
        {
          op: "replace",
          collection: "sources",
          record: {
            ...doc.project.sources[0],
            title: "Synthetic complaint corrected",
          },
        },
      ],
    },
  };
  assert.equal((await req(key + "/proposal/base", "GET", undefined, uuidSubject)).status, 200);
  assert.equal(
    (await req(key + "/proposal/validate", "POST", proposalBody, uuidSubject)).status,
    403,
  );
  const proposalPreview = await req(key + "/proposal/validate", "POST", proposalBody, "agent");
  assert.equal(proposalPreview.status, 200, JSON.stringify(proposalPreview.body));
  assert.equal("document" in proposalPreview.body, false);
  assert.equal((await repository.loadHead(key)).revision, 2);
  const approvalBody = {
    ...proposalBody,
    approvalReceipt: proposalPreview.body.approvalReceipt,
    approve: true,
  };
  assert.equal((await req(key + "/proposal/approve", "POST", approvalBody, "agent")).status, 403);
  const approvals = await Promise.all([
    req(key + "/proposal/approve", "POST", approvalBody),
    req(key + "/proposal/approve", "POST", approvalBody),
  ]);
  assert.deepEqual(approvals.map((approval) => approval.status).sort(), [200, 409]);
  const accepted = approvals.find((approval) => approval.status === 200).body;
  assert.equal(accepted.revision, 3);
  assert.equal(accepted.interchangeRevision, 2);
  assert.equal(accepted.digest, proposalPreview.body.candidateDigest);
  assert.equal((await repository.loadSnapshot(key, 2)).digest, proposalBase.body.digest);
  assert.equal(
    (await repository.loadSnapshot(key, 3)).document.project.sources[0].title,
    "Synthetic complaint corrected",
  );
  await setGrant(root, { issuer, subject: "agent", projectKey: key }, true);
  assert.equal((await req(key + "/query", "POST", { kind: "metadata" }, "agent")).status, 403);
  const volumeKey = "synthetic-volume";
  await setGrant(root, {
    issuer,
    subject: "owner",
    projectKey: volumeKey,
    role: "owner",
    actions: [],
  });
  const volume = JSON.parse(
    createEmptyProjectInterchange({ projectKey: volumeKey, savedAt: "2026-12-18T12:00:00.000Z" }),
  );
  volume.project.entities = Array.from({ length: 161 }, (_, i) => ({
    id: "person-" + i,
    type: "person",
    name: "Fictional entity " + i,
    alternateNames: [],
    sourceIds: [],
    attributes: { synthetic: "fictional 📚".repeat(2800) },
  }));
  volume.project.relationships = Array.from({ length: 346 }, (_, i) => ({
    id: "action-" + i,
    subjectId: "person-" + (i % 161),
    objectId: "person-" + (((i % 161) + 1 + Math.floor(i / 161)) % 161),
    predicate: "meets",
    itemIds: [],
    sourceIds: [],
    confidence: null,
    time: null,
    attributes: {},
  }));
  volume.project.sources = Array.from({ length: 165 }, (_, i) => ({
    id: "source-" + i,
    kind: "document",
    title: "Synthetic report " + i,
    note: "Fictional benchmark evidence. ".repeat(170) + " complaint marker",
    attributes: {},
  }));
  const size = Buffer.byteLength(JSON.stringify(volume));
  assert.ok(size > 4 * 1024 * 1024);
  const writeStart = performance.now();
  const written = await req(volumeKey + "/snapshot", "PUT", {
    expectedRevision: 0,
    document: volume,
  });
  const writeMs = performance.now() - writeStart;
  assert.equal(
    written.status,
    200,
    JSON.stringify({ error: written.body.error, diagnosticCodes: written.body.diagnosticCodes }),
  );
  const times = [];
  let resultBytes = 0;
  for (let i = 0; i < 12; i++) {
    const start = performance.now();
    const response = await req(volumeKey + "/query", "POST", {
      kind: "search",
      collection: "sources",
      text: "complaint marker",
      fields: ["id", "title", "note"],
      limit: 8,
      expectedRevision: 1,
    });
    times.push(performance.now() - start);
    assert.equal(response.status, 200);
    assert.equal(response.body.items.length, 8);
    resultBytes = Buffer.byteLength(JSON.stringify(response.body));
  }
  times.sort((a, b) => a - b);
  t.diagnostic(
    JSON.stringify({
      syntheticDocumentBytes: size,
      initialWriteMs: Math.round(writeMs),
      searchP50Ms: Math.round(times[5]),
      searchP95Ms: Math.round(times[11]),
      pageBytes: resultBytes,
      querySamples: times.length,
    }),
  );
  assert.ok(resultBytes < size / 10);
  await stop();
  await start();
  const restarted = runtimeDriver({ ...cfg, username: "lum_backend", password: backendPassword });
  t.after(() => restarted.close?.());
  repository = new SurrealRepository(restarted);
  assert.equal(await repository.loadLastProject({ issuer, subject: acceptedOwner }), acceptanceKey);
  assert.equal(
    await repository.loadLastProject({
      issuer: "https://another.synthetic.invalid/realms/lum",
      subject: acceptedOwner,
    }),
    null,
  );
  assert.equal((await repository.loadHead(key)).revision, 3);
  assert.equal((await repository.loadSnapshot(key, 1)).digest, documentDigest(doc));
  assert.equal((await req(key + "/task", "GET", undefined, "task-agent")).status, 403);
  assert.equal((await repository.loadSnapshot(key, 3)).digest, accepted.digest);
  const vectorRpc = createSurrealRpc({ ...cfg, username: "root", password, root: true });
  await vectorRpc.query(
    "DEFINE TABLE synthetic_vector SCHEMAFULL; DEFINE FIELD embedding ON synthetic_vector TYPE array<float>; DEFINE INDEX synthetic_hnsw ON synthetic_vector FIELDS embedding HNSW DIMENSION 4 DIST COSINE; CREATE synthetic_vector:near SET embedding=[1f,0f,0f,0f]; CREATE synthetic_vector:far SET embedding=[0f,0f,0f,1f];",
  );
  const [hits] = await vectorRpc.query(
    "SELECT VALUE id FROM synthetic_vector WHERE embedding <|1,40|> $vector;",
    { vector: [1, 0, 0, 0] },
  );
  assert.equal(String(hits[0]), "synthetic_vector:near");

  // Native logical export/import is separate from Lūm portable interchange.
  // Never run this against the owner's stack: source and target are both
  // disposable loopback servers with randomly generated credentials.
  const recoveryTask = {
    issuer,
    subject: "synthetic-recovery-task",
    projectKey: key,
    role: "task",
    actions: [],
    taskScope: {
      revision: 3,
      digest: accepted.digest,
      expiresAt: new Date(Date.now() + 600000).toISOString(),
      records: [{ collection: "entities", id: "first", fields: ["name"] }],
    },
  };
  await setGrant(root, recoveryTask);
  const backupPath = join(dir, "synthetic-recovery.surql");
  const sourceEnv = {
    ...process.env,
    SURREAL_USER: "root",
    SURREAL_PASS: password,
    SURREAL_LOG: "error",
  };
  const dbArgs = ["--namespace", cfg.namespace, "--database", cfg.database];
  await native(binary, ["export", "--endpoint", url, ...dbArgs, backupPath], { env: sourceEnv });
  const backupBytes = (await stat(backupPath)).size;
  assert.ok(backupBytes > 0);

  const recoveryPort = await availablePort();
  const recoveryUrl = "http://127.0.0.1:" + recoveryPort;
  const recoveryPassword = randomBytes(24).toString("hex");
  const recoveryEnv = {
    ...process.env,
    SURREAL_USER: "root",
    SURREAL_PASS: recoveryPassword,
    SURREAL_LOG: "error",
  };
  recovery = spawn(
    binary,
    [
      "start",
      "--bind",
      "127.0.0.1:" + recoveryPort,
      "--deny-guests",
      "--deny-net",
      "--deny-http=mcp",
      "--",
      "surrealkv:" + dir + "/recovery-db",
    ],
    {
      env: recoveryEnv,
      stdio: ["ignore", "ignore", "ignore"],
    },
  );
  const recoveryConfig = { ...cfg, url: recoveryUrl };
  for (let i = 0; i < 120; i++) {
    if (recovery.exitCode !== null) throw new Error("Synthetic recovery DB exited early");
    try {
      await native(binary, ["is-ready", "--endpoint", recoveryUrl], { timeout: 1000 });
      break;
    } catch {
      if (i === 119) throw new Error("Synthetic recovery DB not ready");
      await delay(50);
    }
  }
  const recoveryRoot = createSurrealRpc({
    ...recoveryConfig,
    username: "root",
    password: recoveryPassword,
    root: true,
  });
  await recoveryRoot.query("DEFINE NAMESPACE lum;", {}, "root");
  await recoveryRoot.query("DEFINE DATABASE projects;", {}, "namespace");
  const recoveryStart = performance.now();
  await native(binary, ["import", "--endpoint", recoveryUrl, ...dbArgs, backupPath], {
    env: recoveryEnv,
  });
  const restoreMs = Math.round(performance.now() - recoveryStart);
  // A fresh root account is not part of the database export; database user
  // credentials/grants are, and the scoped backend must authenticate again.
  const restored = new SurrealRepository(
    createSurrealRpc({ ...recoveryConfig, username: "lum_backend", password: backendPassword }),
  );
  for (const [k, revision] of [
    [key, 3],
    [volumeKey, 1],
    [acceptanceKey, 2],
  ]) {
    assert.deepEqual(await restored.loadHead(k), await repository.loadHead(k));
    assert.deepEqual(
      await restored.loadSnapshot(k, revision),
      await repository.loadSnapshot(k, revision),
    );
  }
  assert.deepEqual(await restored.loadSnapshot(key, 1), await repository.loadSnapshot(key, 1));
  assert.deepEqual(
    await restored.neighborhood(key, 3, { entityId: "first", depth: 1 }, 0, 10),
    await repository.neighborhood(key, 3, { entityId: "first", depth: 1 }, 0, 10),
  );
  assert.equal(
    await restored.resolveGrant({ issuer, subject: "task-agent", projectKey: key }),
    null,
  );
  assert.equal(await restored.resolveGrant({ issuer, subject: "agent", projectKey: key }), null);
  assert.deepEqual(
    await restored.resolveGrant({ issuer, subject: "owner", projectKey: key }),
    await repository.resolveGrant({ issuer, subject: "owner", projectKey: key }),
  );
  assert.deepEqual((await restored.resolveGrant(recoveryTask)).taskScope, recoveryTask.taskScope);
  const [restoredHits] = await recoveryRoot.query(
    "SELECT VALUE id FROM synthetic_vector WHERE embedding <|1,40|> $vector;",
    { vector: [1, 0, 0, 0] },
  );
  assert.equal(String(restoredHits[0]), "synthetic_vector:near");
  t.diagnostic(
    JSON.stringify({
      nativeExportBytes: backupBytes,
      nativeImportMs: restoreMs,
      checkedProjectCount: 3,
    }),
  );
  const bulkKey = "synthetic-bulk";
  const bulk = {
    projectKey: bulkKey,
    extraPayload: "x".repeat(1100000),
    project: {
      entities: Array.from({ length: 600 }, (_, i) => ({ id: "n" + i, name: "person " + i })),
      relationships: Array.from({ length: 500 }, (_, i) => ({
        id: "r" + i,
        subjectId: "n" + i,
        objectId: "n" + (i + 1),
        predicate: "links",
      })),
      sources: [{ id: "bulk-source", note: "synthetic" }],
    },
  };
  const bulkSnapshot = {
    ...next,
    projectKey: bulkKey,
    revision: 1,
    document: bulk,
    digest: documentDigest(bulk),
  };
  await repository.save(bulkSnapshot, 0, buildProjection(bulkKey, 1, bulk));
  assert.equal((await repository.loadSnapshot(bulkKey, 1)).digest, bulkSnapshot.digest);
  const [bulkEdges] = await restarted.query(
    "SELECT count() AS total FROM lum_graph_action WHERE project_key=$key GROUP ALL;",
    { key: JSON.stringify(bulkKey) },
  );
  assert.equal(bulkEdges[0].total, 500);
});

test("native SurrealDB MCP tools work in isolated synthetic in-memory scope", {
  skip: !binary,
  timeout: 15000,
}, async (t) => {
  const agent = spawn(
    binary,
    ["mcp", "--ns", "synthetic", "--db", "pilot", "--log", "error", "--deny-net", "--", "memory"],
    {
      stdio: ["pipe", "pipe", "ignore"],
      // Do not inherit credentials, a persistent SURREAL_PATH, or operator settings.
      env: { PATH: process.env.PATH ?? "", HOME: os.tmpdir() },
    },
  );
  const reader = createInterface({ input: agent.stdout });
  const lines = reader[Symbol.asyncIterator]();
  t.after(async () => {
    reader.close();
    if (agent.exitCode === null) {
      agent.kill("SIGTERM");
      await once(agent, "exit");
    }
  });
  let id = 0;
  async function rpc(method, params) {
    const requestId = ++id;
    agent.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }) + "\n");
    const line = await lines.next();
    assert.equal(line.done, false);
    const response = JSON.parse(line.value);
    assert.equal(response.id, requestId);
    assert.equal(response.error, undefined);
    return response.result;
  }
  const init = await rpc("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "lum-synthetic-contract", version: "1" },
  });
  assert.equal(init.serverInfo.name, "surrealdb");
  agent.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  const list = await rpc("tools/list", {});
  const names = new Set(list.tools.map((tool) => tool.name));
  for (const name of ["query", "create", "select", "relate"]) assert.ok(names.has(name));
  async function call(name, args) {
    const result = await rpc("tools/call", { name, arguments: args });
    assert.equal(result.isError, false);
    return result.structuredContent;
  }
  await call("query", {
    query: "DEFINE NAMESPACE synthetic; USE NS synthetic; DEFINE DATABASE pilot; USE DB pilot;",
  });
  await call("create", { target: "person:alpha", data: { name: "Fictional Alpha" } });
  await call("create", { target: "person:beta", data: { name: "Fictional Beta" } });
  await call("relate", { from: "person:alpha", table: "meets", with: "person:beta" });
  const result = await call("query", {
    query: "SELECT VALUE ->meets->person.name FROM person:alpha;",
  });
  assert.deepEqual(result.value, [["Fictional Beta"]]);
});
