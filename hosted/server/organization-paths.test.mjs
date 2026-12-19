import assert from "node:assert/strict";
import { test } from "node:test";

import { findOrganizationPaths } from "./organization-paths.mjs";

const scope = { projectKey: "synthetic-organization", revision: 3, digest: "a".repeat(64) };
const month = (day) => "2026-03-" + String(day).padStart(2, "0");
const point = (day) => ({ value: month(day), precision: "day", certainty: "exact" });
const instant = (day) => ({ type: "instant", start: point(day) });
const interval = (from, through) => ({ type: "interval", start: point(from), end: point(through) });
const entity = (id, type = "organization") => ({ collection: "entities", id, fields: { type } });
const edge = (id, from, to, predicate, time, sourceIds = ["source-" + id]) => ({
  collection: "relationships",
  id,
  fields: { subjectId: from, objectId: to, predicate, time, sourceIds },
});
const page = (items, overrides = {}) => ({ ...scope, items, nextCursor: null, ...overrides });
const request = {
  ...scope,
  fromEntityId: "intake",
  toEntityId: "archive",
  fromDate: month(1),
  throughDate: month(30),
  steps: [["reports"], ["forwards"]],
  limit: 3,
};

test("a directed organization path preserves canonical per-edge sources and occurrence dates", () => {
  const edges = [
    edge("review-archive", "review", "archive", "forwards", instant(14)),
    edge("intake-review", "intake", "review", "reports", interval(4, 10), ["receipt-1", "memo-2"]),
  ];
  const first = page(
    [entity("intake"), entity("review"), edges[1]],
    { nextCursor: "synthetic-next" },
  );
  const second = page([entity("archive"), edges[0], entity("review")]);
  const result = findOrganizationPaths(request, [first, second]);

  assert.deepEqual(result.scope, scope);
  assert.equal(result.coverage, "provided-neighborhood-only");
  assert.deepEqual(result.paths, [{
    entityIds: ["intake", "review", "archive"],
    edges: [
      { edgeId: "intake-review", subjectId: "intake", objectId: "review", predicate: "reports",
        dateRange: { from: month(4), through: month(10) }, sourceIds: ["memo-2", "receipt-1"] },
      { edgeId: "review-archive", subjectId: "review", objectId: "archive", predicate: "forwards",
        dateRange: { from: month(14), through: month(14) }, sourceIds: ["source-review-archive"] },
    ],
  }]);
  assert.equal(result.searchLimited, false);
});

test("filters out wrong direction/type, missing source, person, and unresolved ordering", () => {
  const vertices = [
    entity("intake"), entity("archive"), entity("same-day"), entity("backwards"),
    entity("wrong-type"), entity("open"), entity("person", "person"), entity("unverified"),
    entity("uncertain"), entity("outside"), entity("wrong-predicate"),
  ];
  const decoys = [
    edge("same-in", "intake", "same-day", "reports", interval(3, 10)),
    edge("same-out", "same-day", "archive", "forwards", instant(10)),
    edge("back-in", "intake", "backwards", "reports", instant(15)),
    edge("back-out", "backwards", "archive", "forwards", instant(3)),
    edge("rev-in", "wrong-type", "intake", "reports", instant(2)),
    edge("rev-out", "wrong-type", "archive", "forwards", instant(10)),
    edge("open-in", "intake", "open", "reports", { ...interval(2, 4), openEnd: true }),
    edge("open-out", "open", "archive", "forwards", instant(10)),
    edge("person-in", "intake", "person", "reports", instant(2)),
    edge("person-out", "person", "archive", "forwards", instant(10)),
    edge("lost-in", "intake", "unverified", "reports", instant(2), []),
    edge("lost-out", "unverified", "archive", "forwards", instant(10)),
    edge("uncertain-in", "intake", "uncertain", "reports", {
      type: "instant", start: { ...point(2), certainty: "inferred" } }),
    edge("uncertain-out", "uncertain", "archive", "forwards", instant(6)),
    edge("outside-in", "intake", "outside", "reports", interval(1, 31)),
    edge("outside-out", "outside", "archive", "forwards", instant(30)),
    edge("verb-in", "intake", "wrong-predicate", "meets", instant(3)),
    edge("verb-out", "wrong-predicate", "archive", "forwards", instant(8)),
  ];
  const result = findOrganizationPaths(request, [page([...vertices, ...decoys])]);
  assert.deepEqual(result.paths, []);
  assert.equal(result.coverage, "provided-neighborhood-only");
});

test("fails closed on scope mismatch, conflicting rows, or unbounded or ambiguous inputs", () => {
  const vertices = [entity("intake"), entity("archive")];
  const sample = page(vertices);
  for (const mismatch of [{ projectKey: "other" }, { revision: 2 }, { digest: "b".repeat(64) }]) {
    assert.throws(() => findOrganizationPaths(request, [page(vertices, mismatch)]), /scope mismatch/i);
  }
  assert.throws(() => findOrganizationPaths(request, [sample, page([entity("archive", "person")])]), /conflicting graph row/i);
  assert.throws(() => findOrganizationPaths({ ...request, fromDate: "2026-02-31" }, [sample]), /date window/i);
  assert.throws(() => findOrganizationPaths({ ...request, steps: Array(5).fill(["reports"]) }, [sample]), /predicate steps/i);
  assert.throws(() => findOrganizationPaths(request, Array(9).fill(sample)), /page budget/i);
});

test("caps work on dense paths and marks bounded results instead of implying they are exhaustive", () => {
  const ids = Array.from({ length: 19 }, (_, i) => "candidate-" + i);
  const items = [entity("intake"), entity("archive"), ...ids.map((id) => entity(id))];
  for (const from of ["intake", ...ids]) {
    for (const to of ids) {
      if (from === to) continue;
      for (const [phase, verb] of ["reports", "forwards", "delivers", "receives"].entries()) {
        items.push(edge(from + "/" + to + "/" + verb, from, to, verb, instant(phase + 2)));
      }
    }
  }
  const compact = items.filter((item) =>
    item.collection === "entities" ||
    item.fields.subjectId === "intake" ||
    Number(item.fields.subjectId.split("-").at(-1)) < 4 ||
    item.fields.predicate === "receives" && Number(item.fields.objectId.split("-").at(-1)) < 2
  );
  const pages = Array.from({ length: Math.ceil(compact.length / 120) }, (_, index) =>
    page(compact.slice(index * 120, (index + 1) * 120)));
  const result = findOrganizationPaths({ ...request, steps: [["reports"], ["forwards"], ["delivers"], ["receives"]] }, pages);
  assert.deepEqual(result.paths, []);
  assert.equal(result.searchLimited, true);
});
