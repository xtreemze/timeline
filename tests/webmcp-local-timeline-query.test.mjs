import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { toolDefinitions } from "../site/webmcp.ts";

const near = {
  id: "p-near",
  name: "Synthetic east",
  geometry: { type: "Point", coordinates: [-179.99, 0] },
};
const far = {
  id: "p-far",
  name: "Synthetic west",
  geometry: { type: "Point", coordinates: [170, 0] },
};
const nonpoint = {
  id: "p-shape",
  name: "Synthetic route",
  geometry: {
    type: "LineString",
    coordinates: [
      [-179.99, 0],
      [180, 0],
    ],
  },
};
const time = (value) => ({ type: "instant", start: { value, precision: "day" } });
const item = (id, placeId, evidenceIds, date = "2026-03-10") => ({
  id,
  title: id,
  placeId,
  evidenceIds,
  time: date ? time(date) : null,
});
const fixture = {
  title: "Synthetic local chronology",
  places: [near, far, nonpoint],
  entities: [
    { id: "entity", name: "Synthetic Person" },
    { id: "other", name: "Another Person" },
  ],
  evidence: [
    { id: "source-a", title: "Synthetic source A" },
    { id: "source-b", title: "Synthetic source B" },
  ],
  relationships: [
    {
      id: "edge",
      predicate: "meets",
      subjectId: "entity",
      objectId: "other",
      itemIds: ["near-b"],
      evidenceIds: ["source-a"],
    },
  ],
  stories: [{ id: "story", itemIds: ["near-z", "near-a", "near-b", "far-a"] }],
  items: [
    item("near-z", "p-near", ["source-a"]),
    item("near-a", "p-near", ["source-a"]),
    item("near-b", "p-near", ["source-b"]),
    item("far-a", "p-far", ["source-a"]),
    item("open-a", undefined, ["source-a"]),
    item("shape-a", "p-shape", ["source-a"]),
    item("other-date", "p-near", ["source-a"], "2026-03-11"),
    item("unknown-date", "p-near", ["source-a"], null),
  ],
};
const radius = { longitude: 179.99, latitude: 0, meters: 4000 };
const ids = (rows) => rows.map(({ id }) => id);
function entry(getProject) {
  return toolDefinitions({
    getGraphContract: () => ({ version: "fixture" }),
    getProject,
    auditGraph() {},
  }).find((definition) => definition.name === "timeline.query_timeline");
}

test("open-workspace WebMCP composes direct evidence, date, place proximity and story with stable ties", async () => {
  const snapshot = structuredClone(fixture);
  const tool = entry(() => fixture);
  const result = await tool.execute({
    sourceId: "source-a",
    span: "2026-03-10",
    radius,
    storyId: "story",
  });
  assert.deepEqual(ids(result), ["near-a", "near-z"]);
  assert.deepEqual(
    result.map((match) => match.sourceIds),
    [["source-a"], ["source-a"]],
  );
  assert.ok(result.every((match) => !("longitude" in match) && !("latitude" in match)));
  assert.deepEqual(fixture, snapshot);
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.annotations.openWorldHint, false);
  assert.equal(tool.inputSchema.properties.radius.additionalProperties, false);
  assert.equal(tool.inputSchema.properties.sourceId.type, "string");
});

test("one axis does not imply another; relation citations are not direct occurrence citations", async () => {
  const tool = entry(() => fixture);
  const timed = await tool.execute({ sourceId: "source-a", span: "2026-03-10" });
  assert.deepEqual(ids(timed), ["far-a", "near-a", "near-z", "open-a", "shape-a"]);
  assert.ok(ids(await tool.execute({ radius })).includes("unknown-date"));
  assert.deepEqual(await tool.execute({ sourceId: "SOURCE-A", radius }), []);
  assert.deepEqual(await tool.execute({ sourceId: "source-a", radius, entityId: "entity" }), []);
  assert.deepEqual(
    ids(await tool.execute({ sourceId: "source-a", radius, span: "2026-03-10", limit: 1 })),
    ["near-a"],
  );
});

test("invalid inputs do not turn into unfiltered local results", async () => {
  const tool = entry(() => fixture);
  for (const data of [
    { radius: null },
    { radius: { ...radius, longitude: 181 } },
    { radius: { ...radius, meters: Infinity } },
    { radius: { ...radius, meters: 0 } },
    { radius: { ...radius, SELECT: "unexpected" } },
    { sourceId: "" },
    { sourceId: 2 },
    { sourceId: "source-\u0001a" },
    { sourceId: "source-\u007fa" },
  ])
    await assert.rejects(tool.execute(data), /radius|sourceId/);
});

test("query stays pinned to the current workspace instead of a stale graph or a request-supplied project", async () => {
  let current = fixture;
  const tool = entry(() => current);
  assert.ok((await tool.execute({ radius })).length > 0);
  current = { ...fixture, evidence: [], items: [item("second", "p-far", ["source-a"])] };
  assert.deepEqual(await tool.execute({ radius }), []);
  assert.deepEqual(await tool.execute({ sourceId: "source-a" }), []);
});
