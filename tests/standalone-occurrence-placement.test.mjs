import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { standaloneOccurrencePlacement } from "../src/application/standalone-occurrence-placement.ts";

const known = { entityIds: new Set(["a", "b"]), placeIds: new Set(["pl-1"]) };

test("an item kept from an occurrence with no relationship places it by its own place and known participants", () => {
  const item = {
    extensions: { lumProject: { origin: "occurrence", placeId: "pl-1", participantEntityIds: ["a", "gone", "b"] } },
  };
  assert.deepEqual(standaloneOccurrencePlacement(item, known), {
    placeId: "pl-1",
    participantEntityIds: ["a", "b"],
  });
});

test("participants alone are enough, and an unknown place is dropped", () => {
  const item = { extensions: { lumProject: { placeId: "pl-x", participantEntityIds: ["a"] } } };
  assert.deepEqual(standaloneOccurrencePlacement(item, known), {
    placeId: undefined,
    participantEntityIds: ["a"],
  });
});

test("an item with nothing the map can use returns null", () => {
  assert.equal(standaloneOccurrencePlacement({}, known), null);
  assert.equal(
    standaloneOccurrencePlacement({ extensions: { lumProject: { participantEntityIds: ["gone"] } } }, known),
    null,
  );
});
