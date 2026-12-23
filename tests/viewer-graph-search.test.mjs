import assert from "node:assert/strict";
import { test } from "vitest";
import { createViewerGraphSearch } from "../src/application/viewer-graph-search.ts";

test("search ranks exact labels above prefixes and typos, and caps suggestions", () => {
  const search = createViewerGraphSearch({
    entities: [
      ...Array.from({ length: 10 }, (_, n) => ({ id: `north-${n}`, name: `North ${n}` })),
      { id: "exact", name: "Nórth" },
      { id: "typo", name: "Nroth" },
    ],
    relationships: [],
  });
  const result = search("north");
  assert.equal(result.length, 8);
  assert.equal(result[0].id, "exact");
  assert.ok(result.slice(1).every(({ id }) => id.startsWith("north-")));
  assert.deepEqual(search("n"), []);
  assert.deepEqual(search("unrelated"), []);
});

test("relationship hits retain canonical edge identity without choosing a chronology item", () => {
  const search = createViewerGraphSearch({
    entities: [
      { id: "same", name: "Álvaro", alternateNames: ["Navigator"] },
      { id: "dock", name: "North Station" },
    ],
    relationships: [
      { id: "same", subjectId: "same", objectId: "dock", predicate: "contacts" },
      { id: "orphan", subjectId: "dock", objectId: "missing", predicate: "orphaned" },
    ],
  });
  assert.equal(search("alvrao")[0].kind, "entity");
  assert.deepEqual(
    search("navigtor contatcs stat").map(({ kind, id, label }) => ({ kind, id, label })),
    [{ kind: "relationship", id: "same", label: "Álvaro contacts North Station" }],
  );
  assert.deepEqual(search("orphaned"), []);
});
