import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { shouldOpenComposerForSelection } from "../site/occurrence-composer-selection.ts";
import { createApplicationSelectionController } from "../src/application/selection.ts";

const entity = (id) => ({ kind: "entity", id });
const relation = (id, itemId) => ({ kind: "relationship", id, ...(itemId ? { itemId } : {}) });

test("additive selection toggles tagged canonical entity and edge identities while preserving primary", () => {
  const selection = createApplicationSelectionController();
  const a = entity("a"),
    b = entity("b"),
    e = relation("a", "one");
  selection.select(a, "world");
  selection.select(b, "world", "toggle");
  selection.select(e, "world", "toggle");
  assert.deepEqual(selection.current, a);
  assert.deepEqual(selection.members, [a, b, e]);
  // Render instances and occurrence context do not create duplicate tagged members.
  selection.select(relation("a", "two"), "world", "toggle");
  assert.deepEqual(selection.members, [a, b]);
  selection.select(b, "world", "toggle");
  assert.deepEqual(selection.members, [a]);
  selection.select(b, "world", "toggle");
  selection.select(a, "world", "toggle");
  assert.deepEqual(selection.current, b);
  assert.deepEqual(selection.members, [b]);
});

test("plain selection replaces an entire set even when primary is unchanged; clear resets all", () => {
  const selection = createApplicationSelectionController();
  const changes = [];
  selection.subscribe((change) => changes.push(change));
  selection.select(entity("a"), "world");
  selection.select(entity("b"), "world", "toggle");
  assert.equal(selection.select(entity("a"), "world"), true);
  assert.deepEqual(selection.members, [entity("a")]);
  assert.equal(selection.select(entity("a"), "app"), false);
  assert.equal(selection.select(null, "world", "toggle"), false);
  assert.equal(selection.select({ kind: "place", id: "cluster" }, "world", "toggle"), false);
  assert.equal(changes.length, 3);
  assert.equal(selection.clear(), true);
  assert.equal(selection.current, null);
  assert.deepEqual(selection.members, []);
  assert.equal(selection.clear(), false);
});

test("retain removes only invalid tagged members and keeps exact primary item context", () => {
  const selection = createApplicationSelectionController();
  const a = relation("r", "item-a"),
    b = entity("r"),
    c = entity("c");
  selection.select(a, "world");
  selection.select(b, "world", "toggle");
  selection.select(c, "world", "toggle");
  assert.equal(
    selection.retain({ entity: new Set(["r"]), relationship: new Set(["r"]), place: new Set() }),
    true,
  );
  assert.deepEqual(selection.current, a);
  assert.deepEqual(selection.members, [a, b]);
  assert.equal(
    selection.retain({ entity: new Set(["r"]), relationship: new Set(), place: new Set() }),
    true,
  );
  assert.deepEqual(selection.current, b);
  assert.deepEqual(selection.members, [b]);
});

test("additive edge intent is exploratory, never an automatic composer request", () => {
  const selection = createApplicationSelectionController();
  const changes = [];
  selection.subscribe((change) => changes.push(change));
  selection.select(relation("r", "exact"), "world");
  selection.select(entity("a"), "world", "toggle");
  selection.select(relation("another"), "world", "toggle");
  assert.equal(shouldOpenComposerForSelection(changes[0]), true);
  assert.equal(shouldOpenComposerForSelection(changes[1]), false);
  assert.equal(shouldOpenComposerForSelection(changes[2]), false);
  assert.deepEqual(changes[2].members, [relation("r", "exact"), entity("a"), relation("another")]);
  assert.ok(Object.isFrozen(changes[2].members));
});

test("a previous singleton place is not silently included in a node-and-edge additive selection", () => {
  const selection = createApplicationSelectionController();
  selection.select({ kind: "place", id: "p" }, "world");
  selection.select(entity("a"), "world", "toggle");
  assert.deepEqual(selection.members, [entity("a")]);
  assert.deepEqual(selection.current, entity("a"));
});
