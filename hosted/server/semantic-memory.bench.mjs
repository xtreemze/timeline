// Synthetic CPU comparison. No database or credentials required.
import assert from "node:assert/strict";
import { createSurrealSemanticStore } from "./semantic.mjs";

const id = "g_" + "1".repeat(64),
  dimensions = 256;
const scope = {
  scopeId: "synthetic",
  projectKey: "demo",
  revision: 1,
  digest: "d",
  model: "test",
  modelDigest: "m",
  dimensions,
  textPolicy: "v1",
};
let seed = 42;
const vector = () =>
  Array.from(
    { length: dimensions },
    () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1,
  );
const rows = Array.from({ length: 1024 }, (_, i) => ({
  collection: "sources",
  scope_id: id,
  record_id: JSON.stringify(String(i).padStart(4, "0")),
  embedding: vector(),
}));
let pages = 0;
const store = createSurrealSemanticStore(
  {
    async query(sql, { offset }) {
      if (sql.includes("manifest"))
        return [
          [
            {
              scope_id: scope.scopeId,
              generation_id: id,
              project_key: '"demo"',
              revision: 1,
              document_digest: "d",
              model: '"test"',
              model_digest: "m",
              dimensions,
              text_policy: "v1",
              record_count: rows.length,
              vector_count: rows.length,
            },
          ],
        ];
      assert.ok(sql.includes("LIMIT 128"));
      pages++;
      return [rows.slice(offset, offset + 128)];
    },
  },
  { memory: true },
);
const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
const exact = [],
  warm = [];
let cold;
for (let i = 0; i < 32; i++) {
  const q = vector(),
    start = performance.now(),
    norm = Math.hypot(...q);
  const expected = rows
    .map(({ embedding: v, record_id }) => ({
      id: JSON.parse(record_id),
      score: v.reduce((s, x, j) => s + x * q[j], 0) / (norm * Math.hypot(...v)),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 20);
  const split = performance.now();
  const actual = await store.search(scope, q, 20, id);
  const elapsed = performance.now() - split;
  if (i === 0) cold = elapsed;
  else {
    warm.push(elapsed);
    exact.push(split - start);
  }
  assert.deepEqual(
    actual.map((r) => r.record_id),
    expected.map((r) => r.id),
  );
  actual.forEach((r, j) => assert.ok(Math.abs(r.score - expected[j].score) < 1e-12));
}
assert.equal(pages, 9);
console.log({
  queries: 32,
  recallAt20: 1,
  coldMs: cold,
  warmMedianMs: median(warm),
  referenceMedianMs: median(exact),
});
