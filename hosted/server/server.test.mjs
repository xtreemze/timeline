import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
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

async function setup(t) {
  const repository = new MemoryRepository();
  const server = createServer(
    createHandler({
      repository,
      authenticate: async (authorization) => {
        if (!authorization?.startsWith("Bearer "))
          throw Object.assign(new Error("not authenticated"), {
            status: 401,
            code: "unauthenticated",
          });
        return authorization.slice(7);
      },
      authorize: async (identity, projectKey, action) => {
        if (
          projectKey !== key ||
          (identity !== "owner" && !(identity === "agent" && action === "read"))
        ) {
          throw Object.assign(new Error("not authorized"), { status: 403, code: "forbidden" });
        }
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
    return { status: res.status, body: await res.json(), cache: res.headers.get("cache-control") };
  }
  return { req, repository };
}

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
