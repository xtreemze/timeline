import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import * as facade from "../site/interchange-adapter.ts";

const PUBLIC_FUNCTIONS = [
  "exportData",
  "importData",
  "isLikelyInterchange",
  "isLumProjectInterchange",
  "lumInterchangeToTimeline",
  "relationshipItemId",
  "timelineToLumInterchange",
  "toLumInterchange",
];

test("interchange adapter facade exposes the public API and the frozen global object", () => {
  for (const name of PUBLIC_FUNCTIONS) {
    assert.equal(typeof facade[name], "function", `${name} is exported`);
  }
  const adapter = facade.TimelineInterchangeAdapter;
  assert.ok(Object.isFrozen(adapter));
  assert.equal(adapter.FORMAT, "timeline.interchange");
  assert.equal(adapter.SCHEMA_VERSION, 1);
  for (const name of PUBLIC_FUNCTIONS.filter((n) => n !== "relationshipItemId")) {
    assert.equal(adapter[name], facade[name], `${name} matches the global object`);
  }
});

test("interchange adapter facade keeps internal helpers private", () => {
  for (const name of ["cloneJson", "importObject", "parseXml", "sourceExtension"]) {
    assert.equal(name in facade, false, `${name} stays internal`);
  }
});
