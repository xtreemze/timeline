import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { documentDigest } from "../hosted/server/service.mjs";
import { rankedContext } from "../scripts/lib/ranked-context.mjs";

const doc = {
  projectKey: "fixture",
  revision: 1,
  project: {
    occurrences: [
      { id: "A", sourceIds: ["S"], relationshipIds: ["R"] },
      { id: "B", sourceIds: ["S"] },
    ],
    relationships: [{ id: "R", itemIds: ["A"] }],
    sources: [{ id: "S" }],
    entities: [{ id: "A" }],
  },
};
const hit = (collection, id) => ({ collection, id });
const batch = (items, mode = "hybrid") => ({
  projectKey: "fixture",
  revision: 4,
  digest: documentDigest(doc),
  mode,
  items,
});
const first = batch([hit("entities", "A"), hit("relationships", "R"), hit("sources", "S")]);
const second = batch([hit("occurrences", "A")], "semantic");
test("keeps typed direct hits separate from graph expansion and repeated rankings", () => {
  const r = rankedContext(doc, [first, second]);
  assert.equal(r.events.length, 2);
  assert.deepEqual(r.events[0], {
    id: "A",
    sourceIds: ["S"],
    via: [
      [0, 2, "relationships"],
      [0, 3, "sources"],
      [1, 1, "occurrences"],
    ],
  });
  assert.equal(r.events[1].id, "B");
  assert.deepEqual(r.runs[0].direct, []);
  assert.deepEqual(r.runs[1].direct, ["A"]);
  assert.equal(r.truncated, false);
});
test("rejects stale snapshots, mixed heads, missing or duplicate hits and excessive limits", () => {
  for (const patch of [
    { revision: 3 },
    { projectKey: "other" },
    { digest: "bad" },
    { items: [hit("sources", "X")] },
    { items: [...second.items, ...second.items] },
  ])
    assert.throws(() => rankedContext(doc, [first, { ...second, ...patch }]));
  assert.throws(() => rankedContext(doc, [first], 0));
});
test("direct matches precede fanout and clipping is visible", () => {
  const r = rankedContext(doc, [first, batch([hit("occurrences", "B")])], 1);
  assert.equal(r.events[0].id, "B");
  assert.equal(r.truncated, true);
});
