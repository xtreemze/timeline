import assert from "node:assert/strict";
import { test } from "node:test";

import { findOrganizationPaths } from "./organization-paths.mjs";
import { buildProjection } from "./service.mjs";
import { materialRelationshipPage, stageTypedRelationships } from "./typed-relationships.mjs";

const scope = { projectKey: "synthetic-typed-relationships", revision: 6, digest: "d".repeat(64) };
const endpoint = (value, precision = "day", extra = {}) => ({
  value,
  precision,
  certainty: "exact",
  calendar: "gregorian",
  ...extra,
});
const instant = (start) => ({ type: "instant", start });
const interval = (start, end, extra = {}) => ({ type: "interval", start, end, ...extra });
const sourceId = "synthetic-receipt";
const entity = (id) => ({ id, name: id, type: "organization" });
const action = (id, subjectId, objectId, predicate, time, extra = {}) => ({
  id,
  subjectId,
  objectId,
  predicate,
  time,
  sourceIds: [sourceId],
  ...extra,
});
const classifications = [
  { id: "action-first", kind: "material-event" },
  { id: "action-second", kind: "material-event" },
  { id: "structural-only", kind: "structural" },
];
function input(extraRelationships = []) {
  const projection = buildProjection(scope.projectKey, scope.revision, {
    project: {
      sources: [
        { id: sourceId, title: "Synthetic evidence", note: "Must not surface", kind: "document" },
      ],
      entities: ["intake", "review", "archive", "structural"].map(entity),
      places: [{ id: "office", name: "Synthetic office", geographicIdentifier: "LAB" }],
      relationships: [
        action("action-first", "intake", "review", "reports", instant(endpoint("2026-03-02")), {
          placeId: "office",
          role: "reporter",
          itemIds: ["context-only"],
        }),
        action("action-second", "review", "archive", "forwards", instant(endpoint("2026-03-09"))),
        action(
          "structural-only",
          "intake",
          "structural",
          "reports",
          instant(endpoint("2026-03-03")),
        ),
        action(
          "unclassified-by-default",
          "structural",
          "archive",
          "forwards",
          instant(endpoint("2026-03-10")),
        ),
        ...extraRelationships,
      ],
    },
  });
  return { scope, projection: { ...scope, rows: projection.rows }, classifications };
}
const dayBounds = (lower, upper) => ({ axis: "calendar", lower, upper });
const stampBounds = (lower, upper) => ({ axis: "utc-instant", lower, upper });

test("stage preserves direction, source references and independent canonical/time view fields", () => {
  const request = input();
  const prior = structuredClone(request);
  const staged = stageTypedRelationships(request);
  const [first, second, structural, unclassified] = staged.relationships;
  assert.deepEqual(staged.scope, scope);
  assert.deepEqual(first, {
    relationshipId: "action-first",
    subjectId: "intake",
    objectId: "review",
    predicate: "reports",
    role: "reporter",
    occurrenceType: null,
    classification: "material-event",
    placeId: "office",
    itemIds: ["context-only"],
    sourceIds: [sourceId],
    time: instant(endpoint("2026-03-02")),
    bounds: dayBounds("2026-03-02", "2026-03-02"),
  });
  assert.equal(second.classification, "material-event");
  assert.equal(structural.classification, "structural");
  assert.equal(unclassified.classification, "unclassified");
  assert.equal(JSON.stringify(staged).includes("Must not surface"), false);
  assert.deepEqual(request, prior);
});

test("bounds respect Gregorian precision, offsets and uncertainty without manufactured times", () => {
  const cases = [
    [
      "coarse",
      interval(endpoint("2024", "year"), endpoint("2024-02", "month")),
      dayBounds("2024-01-01", "2024-02-29"),
    ],
    [
      "open",
      interval(null, endpoint("2026-03-05"), { openStart: true }),
      dayBounds(null, "2026-03-05"),
    ],
    ["estimated", instant(endpoint("2026-03-05", "day", { certainty: "approximate" })), null],
    ["floating", instant(endpoint("2026-03-05T13:42", "minute")), null],
    [
      "anchored",
      instant(
        endpoint("2026-03-05T13:42+02:00", "minute", {
          utcOffset: "+02:00",
          timeZone: "Europe/Helsinki",
        }),
      ),
      stampBounds("2026-03-05T11:42:00.000Z", "2026-03-05T11:42:59.999Z"),
    ],
    ["mixed", interval(endpoint("2026-03-01"), endpoint("2026-03-05T13:42:32Z", "second")), null],
    ["reversed", interval(endpoint("2026-03-05"), endpoint("2026-03-01")), null],
    ["invalid", instant(endpoint("2025-02-29")), null],
    [
      "offset-conflict",
      instant(endpoint("2026-03-05T13:42+02:00", "minute", { utcOffset: "+03:00" })),
      null,
    ],
    ["unknown", null, null],
  ];
  const byId = new Map(
    stageTypedRelationships(
      input(cases.map(([id, time]) => action(id, "intake", "archive", "sends", time))),
    ).relationships.map((r) => [r.relationshipId, r]),
  );
  for (const [id, time, bounds] of cases) {
    assert.deepEqual(byId.get(id).time, time, id);
    assert.deepEqual(byId.get(id).bounds, bounds, id);
  }
});

test("staged material-only view works with the existing bounded organization path helper", () => {
  const staged = stageTypedRelationships(input());
  const page = materialRelationshipPage(staged);
  const result = findOrganizationPaths(
    {
      ...scope,
      fromEntityId: "intake",
      toEntityId: "archive",
      fromDate: "2026-03-01",
      throughDate: "2026-03-31",
      steps: [["reports"], ["forwards"]],
      limit: 3,
    },
    [page],
  );
  assert.deepEqual(
    result.paths.map((p) => p.edges.map((e) => e.edgeId)),
    [["action-first", "action-second"]],
  );
  assert.deepEqual(
    page.items.filter((item) => item.collection === "relationships").map((item) => item.id),
    ["action-first", "action-second"],
  );
});

test("fails closed for stale or foreign scope, invalid row identity and missing same-scope references", () => {
  const fresh = input();
  for (const changed of [
    { projectKey: "elsewhere" },
    { revision: 7 },
    { digest: "e".repeat(64) },
  ]) {
    assert.throws(
      () => stageTypedRelationships({ ...fresh, projection: { ...fresh.projection, ...changed } }),
      /scope mismatch/i,
    );
  }
  const bad = input();
  bad.projection.rows.find((row) => row.data.collection === "relationships").data.record_id =
    "forged";
  assert.throws(() => stageTypedRelationships(bad), /record identity/i);
  const noSource = input();
  noSource.projection.rows = noSource.projection.rows.filter(
    (row) => row.data.record_id !== sourceId,
  );
  assert.throws(() => stageTypedRelationships(noSource), /source reference/i);
  assert.throws(
    () =>
      stageTypedRelationships({ ...fresh, classifications: [{ id: "stray", kind: "structural" }] }),
    /classification/i,
  );
});
