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
