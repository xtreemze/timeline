import assert from "node:assert/strict";
import { test } from "node:test";
import { buildProjection, documentDigest } from "./service.mjs";
import { SurrealRepository } from "./surreal.mjs";

test("large graph uses set inserts inside a single guarded publication transaction", async () => {
  const projectKey = "synthetic";
  const document = {
    projectKey,
    project: {
      entities: [{ id: "one" }, { id: "two" }],
      relationships: Array.from({ length: 400 }, (_, i) => ({
        id: "r" + i,
        subjectId: "one",
        objectId: "two",
        predicate: "links",
      })),
      sources: [{ id: "source", note: "x".repeat(1100000) }],
    },
  };
  const projection = buildProjection(projectKey, 1, document);
  const statements = [];
  const store = new SurrealRepository({
    query: async (sql) => {
      statements.push(sql);
      return [[]];
    },
  });
  store.loadHead = async () => null;
  await store.save(
    { projectKey, revision: 1, digest: documentDigest(document), document },
    0,
    projection,
  );
  const writes = statements.filter((s) => s.includes("BEGIN TRANSACTION"));
  assert.equal(writes.length, 1);
  for (const fragment of [
    "LUM_REVISION_CONFLICT",
    "LUM_RANKED_NOT_READY",
    "LUM_GRAPH_SCOPE_MISMATCH",
    "INSERT INTO lum_index_record",
    "INSERT RELATION INTO lum_graph_action",
    "COMMIT TRANSACTION",
  ])
    assert.ok(writes[0].includes(fragment), fragment);
});

test("SDK binds typed graph rows without evaluating per-row closures in the database", async () => {
  const projectKey = "fixture";
  const document = {
    projectKey,
    project: {
      entities: [{ id: "a" }, { id: "b" }],
      relationships: [{ id: "r", subjectId: "a", objectId: "b", predicate: "links" }],
    },
  };
  const snapshot = { projectKey, revision: 1, digest: documentDigest(document), document };
  const projection = buildProjection(projectKey, 1, document);
  let writes = 0;
  const store = new SurrealRepository({
    indexId: (key) => ({ key }),
    query: async (sql, params) => {
      if (!sql.includes("BEGIN TRANSACTION")) return [[]];
      writes++;
      assert.ok(!sql.includes("$rows.map"));
      assert.deepEqual(params.relations[0].in, params.records[0].id);
      assert.ok(sql.includes("LUM_REVISION_CONFLICT"));
    },
  });
  await store.save(snapshot, 0, projection);
  projection.edges[0].to = projection.rows[2].key;
  await assert.rejects(store.save(snapshot, 0, projection), { kind: "database_query_failed" });
  assert.equal(writes, 1);
});
