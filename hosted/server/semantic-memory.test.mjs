import assert from "node:assert/strict";
import test from "node:test";
import { createSurrealSemanticStore } from "./semantic.mjs";

const memoryStore = (rpc) => createSurrealSemanticStore(rpc, { memory: true });

const scope = {
  scopeId: "s_" + "a".repeat(64),
  projectKey: "demo",
  revision: 4,
  digest: "d",
  model: "test",
  modelDigest: "digest",
  dimensions: 2,
  textPolicy: "policy",
};
for (const broken of [false, true])
  test(
    broken ? "reject partial cache and fall back" : "reuse and rotate by generation",
    async () => {
      let id = "g_" + "a".repeat(64),
        loads = 0,
        fallback = 0;
      const rpc = {
        async query(sql) {
          if (sql.includes("manifest"))
            return [
              [
                {
                  scope_id: scope.scopeId,
                  generation_id: id,
                  project_key: '"demo"',
                  revision: 4,
                  document_digest: "d",
                  model: '"test"',
                  model_digest: "digest",
                  dimensions: 2,
                  text_policy: "policy",
                  record_count: 1,
                  vector_count: 1,
                },
              ],
            ];
          const row = { scope_id: id, collection: "sources", record_id: '"ref"' };
          if (sql.includes("cosine")) {
            fallback++;
            return [[{ ...row, score: 1 }]];
          }
          loads++;
          return [broken ? [] : [{ ...row, embedding: [1, 0] }]];
        },
      };
      const fast = memoryStore(rpc);
      const search = () => fast.search(scope, [1, 0], 1, id);
      assert.equal((await search())[0].record_id, "ref");
      await search();
      assert.equal(loads, broken ? 2 : 1);
      assert.equal(fallback, broken ? 2 : 0);
      id = "g_" + "b".repeat(64);
      await search();
      assert.equal(loads, broken ? 3 : 2);
    },
  );
