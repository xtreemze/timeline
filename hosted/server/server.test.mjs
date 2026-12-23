import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { test } from "node:test";
import {
  createEmptyProjectInterchange,
  validateProjectInterchange,
} from "../../src/application/project-interchange.ts";
import { MemoryRepository } from "./repository.mjs";
import { createHandler, documentDigest } from "./service.mjs";

const key = "synthetic-project";
const date = "2026-12-18T12:00:00.000Z";
function fixture(projectKey = key) {
  const doc = JSON.parse(createEmptyProjectInterchange({ projectKey, savedAt: date }));
  doc.project.entities = [
    {
      id: "alice",
      type: "person",
      name: "Alice",
      alternateNames: [],
      sourceIds: [],
      attributes: { confidential: "not in query" },
    },
    { id: "bob", type: "person", name: "Bob", alternateNames: [], sourceIds: [], attributes: {} },
  ];
  doc.project.relationships = [
    {
      id: "meeting",
      subjectId: "alice",
      objectId: "bob",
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
      id: "source-1",
      kind: "document",
      title: "Synthetic complaint",
      note: "The fictional institution received a complaint.",
      attributes: {},
    },
  ];
  assert.equal(validateProjectInterchange(JSON.stringify(doc)).valid, true);
  return doc;
}

async function setup(
  t,
  {
    onAuthorize = () => {},
    repository = new MemoryRepository(),
    taskGrant = () => null,
    authorizeAccount,
    defaultProjectKey,
    ranked,
    preparePublication,
  } = {},
) {
  const server = createServer(
    createHandler({
      repository,
      defaultProjectKey,
      ranked,
      preparePublication,
      authenticate: async (authorization) => {
        if (!authorization?.startsWith("Bearer "))
          throw Object.assign(new Error("not authenticated"), {
            status: 401,
            code: "unauthenticated",
          });
        return authorizeAccount
          ? { issuer: "https://identity.example/realm", subject: authorization.slice(7) }
          : authorization.slice(7);
      },
      authorize: async (identity, projectKey, action) => {
        if (authorizeAccount) return authorizeAccount(identity, projectKey, action);
        if (identity === "task-agent" && projectKey === key && action === "task-read") {
          return { role: "task", taskScope: taskGrant() };
        }
        if (
          projectKey !== key ||
          (identity !== "owner" && !(identity === "agent" && action === "read"))
        ) {
          throw Object.assign(new Error("not authorized"), { status: 403, code: "forbidden" });
        }
        await onAuthorize(identity, projectKey, action);
      },
      now: () => date,
    }),
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/v1/projects/`;
  async function req(path, method = "GET", data, token = "owner") {
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(token ? { authorization: "Bearer " + token } : {}),
        ...(data !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const raw = await res.text();
    return {
      status: res.status,
      body: raw && JSON.parse(raw),
      cache: res.headers.get("cache-control"),
      bytes: Buffer.byteLength(raw),
    };
  }
  return { req, repository, base };
}

test("the optional default project is disclosed only with a fresh export grant", async (t) => {
  const calls = [];
  let revoked = false;
  const { req } = await setup(t, {
    defaultProjectKey: key,
    onAuthorize(...args) {
      calls.push(args);
      if (revoked) throw Object.assign(new Error("revoked"), { status: 403, code: "forbidden" });
    },
  });
  const path = "../default-project";
  assert.equal((await req(path, "GET", undefined, "")).status, 401);
  assert.equal((await req(path, "POST")).status, 405);
  assert.equal((await req(path + "?project=other")).status, 404);
  const unavailable = await (await setup(t)).req(path);
  assert.equal(unavailable.status, 404);
  assert.deepEqual(unavailable.body, { error: "not_found" });
  for (const token of ["agent", "task-agent", "stranger"]) {
    assert.deepEqual(await req(path, "GET", undefined, token), unavailable);
  }
  assert.deepEqual(calls, []);
  const available = await req(path);
  assert.equal(available.status, 200);
  assert.equal(available.cache, "no-store");
  assert.deepEqual(available.body, { projectKey: key });
  assert.deepEqual(calls, [["owner", key, "export"]]);
  revoked = true;
  assert.deepEqual(await req(path), unavailable);
  assert.equal(calls.length, 2);
});

test("reject malformed default project settings at startup", () => {
  assert.throws(() => createHandler({ defaultProjectKey: "bad/key" }), /invalid default project/i);
});

test("ranked route is opt-in, requires both grants and rechecks revocation before disclosure", async (t) => {
  const inactive = await setup(t);
  assert.equal((await inactive.req(key + "/ranked", "POST", {})).status, 404);
  const calls = [];
  let revoke = false;
  const { req } = await setup(t, {
    onAuthorize: async (_identity, _project, action) => {
      if (revoke && action === "ranked-read") {
        throw Object.assign(new Error("revoked"), { status: 403, code: "forbidden" });
      }
    },
    ranked: {
      async query(body) {
        calls.push(body);
        revoke = body.text === "revoked";
        return { items: [{ id: "synthetic", evidence: [{ sourceId: "source-1" }] }] };
      },
    },
  });
  const body = {
    mode: "hybrid",
    text: "test",
    expectedRevision: 1,
    digest: "a".repeat(64),
    limit: 5,
  };
  assert.equal((await req(key + "/ranked", "POST", body, "agent")).status, 403);
  assert.equal((await req(key + "/ranked", "POST", { ...body, projectKey: "other" })).status, 400);
  assert.equal(calls.length, 0);
  assert.equal((await req(key + "/ranked", "POST", body)).status, 200);
  assert.deepEqual(calls, [{ ...body, projectKey: key }]);
  assert.deepEqual((await req(key + "/ranked", "POST", { ...body, text: "revoked" })).body, {
    error: "forbidden",
  });
});

test("the snapshot route prepares the candidate and rechecks the grant before promotion", async (t) => {
  const repository = new MemoryRepository();
  let revoke = false;
  const { req } = await setup(t, {
    repository,
    onAuthorize: (_subject, _key, action) => {
      if (revoke && action === "write")
        throw Object.assign(new Error("revoked"), { status: 403, code: "forbidden" });
    },
    preparePublication: async (candidate, previous) => {
      assert.equal((await repository.loadHead(key))?.revision ?? 0, previous);
      assert.equal(candidate.revision, previous + 1);
      revoke = candidate.revision === 2;
      return [];
    },
  });
  const doc = fixture();
  assert.equal(
    (await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: doc })).status,
    200,
  );
  assert.equal(
    (await req(key + "/snapshot", "PUT", { expectedRevision: 1, document: doc })).status,
    403,
  );
  assert.equal((await repository.loadHead(key)).revision, 1);
});

test("canonical digest ignores object order but retains array order", () => {
  assert.equal(documentDigest({ b: [1, 2], a: "x" }), documentDigest({ a: "x", b: [1, 2] }));
  assert.notEqual(documentDigest({ b: [1, 2] }), documentDigest({ b: [2, 1] }));
  assert.match(documentDigest({ a: 1 }), /^[0-9a-f]{64}$/);
});

test("valid whole document is stored unchanged; stale, wrong-project and invalid writes fail closed", async (t) => {
  const { req, repository } = await setup(t);
  const doc = fixture();
  const missing = await req(key + "/snapshot");
  assert.equal(missing.status, 404);
  const first = await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: doc });
  assert.equal(first.status, 200);
  assert.equal(first.body.revision, 1);
  assert.equal(first.body.digest, documentDigest(doc));
  assert.deepEqual(first.body.document, doc);
  assert.equal(first.cache, "no-store");
  assert.equal((await req(key + "/snapshot")).body.revision, 1);
  const stale = await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: doc });
  assert.equal(stale.status, 409);
  const invalid = structuredClone(doc);
  invalid.project.relationships[0].objectId = "missing";
  assert.equal(
    (await req(key + "/snapshot", "PUT", { expectedRevision: 1, document: invalid })).status,
    422,
  );
  assert.equal(
    (await req(key + "/snapshot", "PUT", { expectedRevision: 1, document: fixture("another") }))
      .status,
    422,
  );
  const updated = structuredClone(doc);
  updated.project.entities[0].name = "Alice updated";
  const concurrent = await Promise.all([
    req(key + "/snapshot", "PUT", { expectedRevision: 1, document: updated }),
    req(key + "/snapshot", "PUT", { expectedRevision: 1, document: doc }),
  ]);
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await repository.loadSnapshot(key, 1)).digest, documentDigest(doc));
});

test("agent scope cannot export or write and project isolation applies before metadata", async (t) => {
  const { req } = await setup(t);
  await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: fixture() });
  assert.equal((await req(key + "/snapshot", "GET", undefined, "")).status, 401);
  assert.equal((await req(key + "/snapshot", "GET", undefined, "agent")).status, 403);
  assert.equal(
    (await req(key + "/snapshot", "PUT", { expectedRevision: 1, document: fixture() }, "agent"))
      .status,
    403,
  );
  assert.equal((await req("another/query", "POST", { kind: "metadata" }, "agent")).status, 403);
  const meta = await req(key + "/query", "POST", { kind: "metadata" }, "agent");
  assert.equal(meta.status, 200);
  assert.equal(meta.body.revision, 1);
  assert.equal(meta.body.items.find((i) => i.collection === "entities").count, 2);
  assert.equal(Object.hasOwn(meta.body, "document"), false);
});

test("bounded queries preserve revision, paginate, find sources and never return arbitrary attributes", async (t) => {
  const { req } = await setup(t);
  await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: fixture() });
  const base = { kind: "search", collection: "entities", text: "", limit: 1 };
  assert.equal((await req(key + "/query", "POST", base, "agent")).status, 400);
  const a = await req(
    key + "/query",
    "POST",
    { kind: "record", collection: "entities", ids: ["alice", "bob"], limit: 1 },
    "agent",
  );
  assert.equal(a.status, 200);
  assert.equal(a.body.items.length, 1);
  assert.equal(a.body.items[0].id, "alice");
  assert.equal(typeof a.body.nextCursor, "string");
  const b = await req(
    key + "/query",
    "POST",
    {
      kind: "record",
      collection: "entities",
      ids: ["alice", "bob"],
      limit: 1,
      cursor: a.body.nextCursor,
    },
    "agent",
  );
  assert.equal(b.body.items[0].id, "bob");
  assert.equal(b.body.nextCursor, null);
  assert.equal(
    (
      await req(
        key + "/query",
        "POST",
        { kind: "search", text: "complaint", expectedRevision: 0 },
        "agent",
      )
    ).status,
    409,
  );
  const found = await req(
    key + "/query",
    "POST",
    { kind: "search", text: "complaint", collection: "sources" },
    "agent",
  );
  assert.equal(found.body.items[0].id, "source-1");
  const restricted = await req(
    key + "/query",
    "POST",
    { kind: "record", collection: "entities", ids: ["alice"], fields: ["id", "name"] },
    "agent",
  );
  assert.deepEqual(restricted.body.items[0].fields, { name: "Alice" });
  const tampered = JSON.parse(Buffer.from(a.body.nextCursor, "base64url"));
  tampered.offset = 2;
  assert.equal(
    (
      await req(
        key + "/query",
        "POST",
        {
          kind: "record",
          collection: "entities",
          ids: ["alice", "bob"],
          limit: 1,
          cursor: Buffer.from(JSON.stringify(tampered)).toString("base64url"),
        },
        "agent",
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await req(
        key + "/query",
        "POST",
        {
          kind: "record",
          collection: "entities",
          ids: ["alice", "bob"],
          limit: 1,
          cursor: a.body.nextCursor,
        },
        "owner",
      )
    ).status,
    400,
  );
  const metadata = await req(key + "/query", "POST", { kind: "metadata", limit: 1 }, "agent");
  assert.equal(metadata.body.items.length, 1);
  assert.ok(metadata.body.nextCursor);
  const invalid = await req(
    key + "/query",
    "POST",
    { kind: "record", collection: "entities", ids: ["alice"], fields: ["attributes"] },
    "agent",
  );
  assert.equal(invalid.status, 400);
  assert.equal(JSON.stringify(a.body).includes("not in query"), false);
  const n = await req(
    key + "/query",
    "POST",
    { kind: "neighborhood", entityId: "alice", depth: 1 },
    "agent",
  );
  assert.equal(n.status, 200);
  assert.ok(n.body.items.some((i) => i.id === "meeting"));
  assert.ok(n.body.items.some((i) => i.id === "bob"));
  assert.equal(n.body.items.length, 3);
  assert.equal(
    (
      await req(
        key + "/query",
        "POST",
        { kind: "record", collection: "entities", ids: ["alice"], cursor: a.body.nextCursor },
        "agent",
      )
    ).status,
    400,
  );
});

function denied() {
  return Object.assign(new Error("not authorized"), { status: 403, code: "forbidden" });
}

test("query authorization is checked after the request body arrives and before reading", async (t) => {
  let allowed = true;
  let entered;
  const firstAuthorized = new Promise((resolve) => {
    entered = resolve;
  });
  const repository = new MemoryRepository();
  const { req, base } = await setup(t, {
    repository,
    onAuthorize(identity, _projectKey, action) {
      if (identity === "agent" && action === "read") {
        if (!allowed) throw denied();
        entered();
      }
    },
  });
  await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: fixture() });
  let loaded = false;
  const loadHead = repository.loadHead.bind(repository);
  repository.loadHead = async (...args) => {
    loaded = true;
    return loadHead(...args);
  };
  const raw = JSON.stringify({ kind: "metadata" });
  const incoming = request(base + key + "/query", {
    method: "POST",
    headers: {
      authorization: "Bearer agent",
      "content-type": "application/json",
      "content-length": Buffer.byteLength(raw),
    },
  });
  t.after(() => incoming.destroy());
  const responsePromise = once(incoming, "response");
  incoming.flushHeaders();
  await firstAuthorized;
  allowed = false;
  incoming.end(raw);
  const [response] = await responsePromise;
  const chunks = [];
  for await (const chunk of response) chunks.push(chunk);
  assert.equal(response.statusCode, 403);
  assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString("utf8")), { error: "forbidden" });
  assert.equal(loaded, false);
});

test("query fails closed when project grant is revoked during an in-flight read", async (t) => {
  let deniedAction;
  const repository = new MemoryRepository();
  const { req } = await setup(t, {
    repository,
    onAuthorize(_identity, _projectKey, action) {
      if (action === deniedAction) throw denied();
    },
  });
  await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: fixture() });
  const listRows = repository.listRows.bind(repository);
  repository.listRows = async (...args) => {
    const rows = await listRows(...args);
    deniedAction = "read";
    return rows;
  };
  const query = await req(
    key + "/query",
    "POST",
    { kind: "search", text: "complaint", collection: "sources" },
    "agent",
  );
  assert.equal(query.status, 403);
  assert.deepEqual(query.body, { error: "forbidden" });
});

test("export fails closed when project grant is revoked during an in-flight snapshot read", async (t) => {
  let deniedAction;
  const repository = new MemoryRepository();
  const { req } = await setup(t, {
    repository,
    onAuthorize(_identity, _projectKey, action) {
      if (action === deniedAction) throw denied();
    },
  });
  await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: fixture() });
  const loadSnapshot = repository.loadSnapshot.bind(repository);
  repository.loadSnapshot = async (...args) => {
    const snapshot = await loadSnapshot(...args);
    deniedAction = "export";
    return snapshot;
  };
  const snapshot = await req(key + "/snapshot");
  assert.equal(snapshot.status, 403);
  assert.deepEqual(snapshot.body, { error: "forbidden" });
});

test("serialized query page respects 20 KiB including multibyte IDs, fields, envelope and cursor", async (t) => {
  const { req } = await setup(t);
  const doc = fixture();
  doc.project.relationships = [];
  doc.project.entities = Array.from({ length: 50 }, (_, i) => ({
    ...doc.project.entities[0],
    id: String(i).padStart(3, "0") + "-" + "é".repeat(300),
    name: "page-marker-" + "\\".repeat(108) + "é".repeat(100),
  }));
  assert.equal(validateProjectInterchange(JSON.stringify(doc)).valid, true);
  assert.equal(
    (await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: doc })).status,
    200,
  );
  const query = { kind: "search", collection: "entities", text: "page-marker", limit: 50 };
  let cursor;
  const ids = [];
  let pages = 0;
  do {
    const page = await req(
      key + "/query",
      "POST",
      { ...query, ...(cursor ? { cursor } : {}) },
      "agent",
    );
    assert.equal(page.status, 200);
    assert.ok(page.bytes <= 20 * 1024, `serialized response has ${page.bytes} bytes`);
    ids.push(...page.body.items.map((row) => row.id));
    cursor = page.body.nextCursor;
    assert.ok(++pages <= 50);
  } while (cursor);
  assert.ok(pages > 1);
  assert.deepEqual(
    ids,
    doc.project.entities.map((row) => row.id),
  );
});

test("validator-legal oversized record ID fails with bounded explicit diagnostic rather than over-cap page", async (t) => {
  const { req } = await setup(t);
  const doc = fixture();
  doc.project.relationships = [];
  doc.project.entities = [
    { ...doc.project.entities[0], id: "a-normal", name: "oversized-marker" },
    { ...doc.project.entities[0], id: "z-" + "x".repeat(23_000), name: "oversized-marker" },
  ];
  assert.equal(validateProjectInterchange(JSON.stringify(doc)).valid, true);
  assert.equal(
    (await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: doc })).status,
    200,
  );
  const query = { kind: "search", collection: "entities", text: "oversized-marker", limit: 50 };
  const page = await req(key + "/query", "POST", query, "agent");
  assert.equal(page.status, 200);
  assert.deepEqual(
    page.body.items.map((i) => i.id),
    ["a-normal"],
  );
  assert.ok(page.body.nextCursor);
  assert.ok(page.bytes <= 20 * 1024);
  const oversized = await req(
    key + "/query",
    "POST",
    { ...query, cursor: page.body.nextCursor },
    "agent",
  );
  assert.equal(oversized.status, 422);
  assert.deepEqual(oversized.body, { error: "query_row_too_large" });
  assert.ok(oversized.bytes <= 20 * 1024);
});

test("task reader receives only the explicitly approved revision-bound records and fields", async (t) => {
  const repository = new MemoryRepository();
  const doc = fixture();
  const scope = {
    revision: 1,
    digest: documentDigest(doc),
    expiresAt: "2026-12-19T12:00:00.000Z",
    records: [
      { collection: "entities", id: "alice", fields: ["name"] },
      { collection: "sources", id: "source-1", fields: ["title"] },
    ],
  };
  let activeScope = scope;
  const { req } = await setup(t, {
    repository,
    taskGrant: () => activeScope,
  });
  assert.equal(
    (await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: doc })).status,
    200,
  );
  const result = await req(key + "/task", "GET", undefined, "task-agent");
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    projectKey: key,
    revision: 1,
    digest: scope.digest,
    nextCursor: null,
    items: [
      { collection: "entities", id: "alice", fields: { name: "Alice" } },
      { collection: "sources", id: "source-1", fields: { title: "Synthetic complaint" } },
    ],
  });
  for (const [path, method, data] of [
    ["snapshot", "GET", undefined],
    ["query", "POST", { kind: "metadata" }],
    ["query", "POST", { kind: "search", text: "Bob" }],
    ["proposal/base", "GET", undefined],
    ["proposal/validate", "POST", {}],
    ["snapshot", "PUT", {}],
  ])
    assert.equal((await req(key + "/" + path, method, data, "task-agent")).status, 403);
  assert.equal((await req("other/task", "GET", undefined, "task-agent")).status, 403);
  assert.equal((await req(key + "/task?record=bob", "GET", undefined, "task-agent")).status, 404);
  activeScope = {
    ...scope,
    records: [{ collection: "entities", id: "alice", fields: ["attributes"] }],
  };
  assert.equal((await req(key + "/task", "GET", undefined, "task-agent")).status, 403);
  activeScope = { ...scope, expiresAt: "2020-01-01T00:00:00.000Z" };
  assert.equal((await req(key + "/task", "GET", undefined, "task-agent")).status, 403);
  activeScope = scope;
  assert.equal(
    (await req(key + "/snapshot", "PUT", { expectedRevision: 1, document: doc })).status,
    200,
  );
  assert.equal((await req(key + "/task", "GET", undefined, "task-agent")).status, 409);
});

test("task scope replacement during retrieval fails closed, without returning partial results", async (t) => {
  class ChangingRepository extends MemoryRepository {
    async listRows(...args) {
      const result = await super.listRows(...args);
      changed = true;
      return result;
    }
  }
  let changed = false;
  const doc = fixture();
  const scope = {
    revision: 1,
    digest: documentDigest(doc),
    expiresAt: "2026-12-19T12:00:00.000Z",
    records: [{ collection: "entities", id: "alice", fields: ["name"] }],
  };
  const { req } = await setup(t, {
    repository: new ChangingRepository(),
    taskGrant: () =>
      changed
        ? { ...scope, records: [{ collection: "entities", id: "bob", fields: ["name"] }] }
        : scope,
  });
  await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: doc });
  const result = await req(key + "/task", "GET", undefined, "task-agent");
  assert.equal(result.status, 403);
  assert.deepEqual(result.body, { error: "task_scope_changed" });
});

test("task manifests reject invalid identity, missing records, mismatched digest and excessive output", async (t) => {
  const doc = fixture();
  doc.project.entities = Array.from({ length: 16 }, (_, i) => ({
    ...doc.project.entities[0],
    id: "p" + i,
    name: "x".repeat(900),
    alternateNames: ["y".repeat(900)],
  }));
  doc.project.relationships = [];
  const scope = {
    revision: 1,
    digest: documentDigest(doc),
    expiresAt: "2026-12-19T12:00:00.000Z",
    records: doc.project.entities.map((entity) => ({
      collection: "entities",
      id: entity.id,
      fields: ["name", "alternateNames"],
    })),
  };
  let activeScope = scope;
  const { req } = await setup(t, { taskGrant: () => activeScope });
  assert.equal(
    (await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: doc })).status,
    200,
  );
  assert.deepEqual((await req(key + "/task", "GET", undefined, "task-agent")).body, {
    error: "task_view_too_large",
  });
  activeScope = {
    ...scope,
    records: [{ collection: "entities", id: "unknown", fields: ["name"] }],
  };
  assert.deepEqual((await req(key + "/task", "GET", undefined, "task-agent")).body, {
    error: "task_record_unavailable",
  });
  activeScope = { ...scope, digest: "a".repeat(64), records: [scope.records[0]] };
  assert.equal((await req(key + "/task", "GET", undefined, "task-agent")).status, 409);
  activeScope = { ...scope, records: [scope.records[0], scope.records[0]] };
  assert.equal((await req(key + "/task", "GET", undefined, "task-agent")).status, 403);
});

test("account catalog remembers only accepted projects with current export grants", async (t) => {
  const other = "other-project";
  const unpublished = "unpublished";
  const repository = new MemoryRepository();
  const grants = new Map([
    [
      "alpha",
      new Map([
        [key, "export"],
        [other, "read"],
        [unpublished, "export"],
      ]),
    ],
    ["beta", new Map([[other, "export"]])],
  ]);
  repository.listProjectGrantKeys = async ({ subject }) => [...(grants.get(subject)?.keys() ?? [])];
  const { req } = await setup(t, {
    repository,
    authorizeAccount({ subject }, projectKey, mode) {
      if (mode === "write" && subject === "alpha") return;
      if (grants.get(subject)?.get(projectKey) === mode) return;
      throw Object.assign(new Error("not authorized"), { status: 403, code: "forbidden" });
    },
  });
  const catalog = "../projects";
  const preference = "last-opened";
  assert.equal((await req(catalog, "GET", undefined, "")).status, 401);
  assert.equal((await req(preference, "PUT", { projectKey: key }, "")).status, 401);
  const a = await req(
    key + "/snapshot",
    "PUT",
    { expectedRevision: 0, document: fixture() },
    "alpha",
  );
  const b = await req(
    other + "/snapshot",
    "PUT",
    { expectedRevision: 0, document: fixture(other) },
    "alpha",
  );
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const initial = await req(catalog, "GET", undefined, "alpha");
  assert.equal(initial.cache, "no-store");
  assert.deepEqual(initial.body, { projects: [{ projectKey: key }], lastProjectKey: null });
  const saved = await req(preference, "PUT", { projectKey: key }, "alpha");
  assert.equal(saved.status, 204);
  assert.equal(saved.bytes, 0);
  assert.equal(saved.cache, "no-store");
  const metadata = await req(key + "/revision", "GET", undefined, "alpha");
  assert.equal(metadata.status, 200);
  assert.equal(metadata.cache, "no-store");
  assert.deepEqual(metadata.body, {
    projectKey: key,
    revision: 1,
    savedAt: date,
    digest: a.body.digest,
  });
  assert.equal(
    (await req(preference, "PUT", { projectKey: key, subject: "beta" }, "alpha")).status,
    400,
  );
  const unavailable = await req(preference, "PUT", { projectKey: unpublished }, "alpha");
  assert.equal(unavailable.status, 404);
  assert.deepEqual(await req(preference, "PUT", { projectKey: other }, "alpha"), unavailable);
  assert.deepEqual(
    await req(unpublished + "/revision", "GET", undefined, "alpha"),
    await req(other + "/revision", "GET", undefined, "alpha"),
  );
  assert.equal((await req(other + "/revision", "GET", undefined, "alpha")).status, 404);
  assert.deepEqual((await req(catalog, "GET", undefined, "alpha")).body, {
    projects: [{ projectKey: key }],
    lastProjectKey: key,
  });
  assert.deepEqual((await req(catalog, "GET", undefined, "beta")).body, {
    projects: [{ projectKey: other }],
    lastProjectKey: null,
  });
  grants.get("alpha").delete(key);
  assert.deepEqual((await req(catalog, "GET", undefined, "alpha")).body, {
    projects: [],
    lastProjectKey: null,
  });
});

test("catalog and metadata recheck export grants after the head lookup", async (t) => {
  const repository = new MemoryRepository();
  repository.listProjectGrantKeys = async () => [key];
  let allow = true;
  const { req } = await setup(t, {
    repository,
    authorizeAccount(_principal, _projectKey, action) {
      if (action === "write" || allow) return;
      throw Object.assign(new Error("revoked"), { status: 403, code: "forbidden" });
    },
  });
  const doc = fixture();
  assert.equal(
    (await req(key + "/snapshot", "PUT", { expectedRevision: 0, document: doc })).status,
    200,
  );
  assert.equal((await req("last-opened", "PUT", { projectKey: key })).status, 204);
  const loadHead = repository.loadHead.bind(repository);
  repository.loadHead = async (projectKey) => {
    const head = await loadHead(projectKey);
    allow = false;
    return head;
  };
  assert.deepEqual((await req("../projects")).body, { projects: [], lastProjectKey: null });
  allow = true;
  const metadata = await req(key + "/revision");
  assert.equal(metadata.status, 404);
  assert.deepEqual(metadata.body, { error: "not_found" });
});
