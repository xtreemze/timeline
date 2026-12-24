import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  auditEventComposition,
  eventSignificance,
  planEventDisplay,
} from "../src/application/event-composition.ts";
import { auditProjectFacts, summarizeAudit } from "../src/application/project-fact-audit.ts";

const at = (value, precision = "day") => ({
  type: "instant",
  start: { value, precision },
  end: null,
});
const span = (from, to) => ({
  type: "range",
  start: { value: from, precision: "day" },
  end: { value: to, precision: "day" },
});
const occ = (id, time, extra = {}) => ({
  id,
  title: id,
  time,
  placeId: extra.placeId,
  participantContexts: (extra.people ?? []).map((entityId) => ({ entityId })),
  relationshipIds: [],
  sourceIds: extra.sourceIds ?? ["s1"],
  confidence: null,
  attributes: extra.attributes ?? {},
});
const kinds = (findings) => findings.map((finding) => finding.kind);

test("two cards on one day at one place are flagged as probably one event", () => {
  const findings = auditEventComposition([
    occ("a", at("2020-03-01"), { placeId: "p1" }),
    occ("b", at("2020-03-01"), { placeId: "p1" }),
    occ("c", at("2020-03-02"), { placeId: "p1" }),
  ]);
  assert.deepEqual(kinds(findings), ["same-day-cluster"]);
  assert.deepEqual([...findings[0].related].sort(), ["a", "b"]);
});

test("same-day cards that share a person are flagged even at different places", () => {
  const findings = auditEventComposition([
    occ("a", at("2020-03-01"), { placeId: "p1", people: ["x"] }),
    occ("b", at("2020-03-01"), { placeId: "p2", people: ["x"] }),
  ]);
  assert.deepEqual(kinds(findings), ["same-day-cluster"]);
});

test("same-day cards with nothing in common are not flagged", () => {
  const findings = auditEventComposition([
    occ("a", at("2020-03-01"), { placeId: "p1", people: ["x"] }),
    occ("b", at("2020-03-01"), { placeId: "p2", people: ["y"] }),
  ]);
  assert.deepEqual(findings, []);
});

test("a card inside a longer event at the same place is flagged as a nested event; its own moments are not", () => {
  const parent = occ("k", span("2020-03-01", "2020-03-03"), {
    placeId: "p1",
    attributes: { moments: [{ id: "m1", name: "Capture", time: at("2020-03-01") }] },
  });
  assert.deepEqual(auditEventComposition([parent]), []);
  const inside = auditEventComposition([parent, occ("b", at("2020-03-02"), { placeId: "p1" })]);
  assert.deepEqual(kinds(inside), ["nested-event"]);
  assert.deepEqual([...inside[0].related].sort(), ["b", "k"]);
  assert.deepEqual(
    auditEventComposition([parent, occ("b", at("2020-03-02"), { placeId: "p9" })]),
    [],
  );
  assert.deepEqual(
    auditEventComposition([parent, occ("b", at("2020-04-02"), { placeId: "p1" })]),
    [],
  );
});

test("moments must be named, dated, unique and inside the parent", () => {
  const parent = occ("k", span("2020-03-01", "2020-03-03"), {
    attributes: {
      moments: [
        { id: "m1", name: "Capture", time: at("2020-03-01") },
        { id: "m1", name: "Duplicate id", time: at("2020-03-02") },
        { id: "m3", name: "Too late", time: at("2020-03-09") },
        { id: "m4", name: "", time: at("2020-03-02") },
        { id: "m5", name: "Undated" },
      ],
    },
  });
  const findings = auditEventComposition([parent]).filter((f) => f.kind === "invalid-moment");
  assert.equal(findings.length, 4);
  assert.ok(findings.some((f) => /outside/.test(f.message)));
  assert.ok(findings.some((f) => /duplicate/i.test(f.message)));
});

test("a moment at the parent's day precision is inside a day parent", () => {
  const parent = occ("k", at("2020-03-01"), {
    attributes: {
      moments: [{ id: "m1", name: "Capture", time: at("2020-03-01T09:30", "minute") }],
    },
  });
  assert.deepEqual(auditEventComposition([parent]), []);
});

test("the project audit reports composition findings and summarizes them", () => {
  const project = {
    entities: [],
    relationships: [],
    places: [{ id: "p1", name: "Town", attributes: {} }],
    sources: [{ id: "s1", title: "Report", kind: "press", attributes: {} }],
    occurrences: [
      occ("a", at("2020-03-01"), { placeId: "p1" }),
      occ("b", at("2020-03-01"), { placeId: "p1" }),
    ],
  };
  const findings = auditProjectFacts(project);
  assert.ok(findings.some((f) => f.kind === "same-day-cluster"));
  assert.equal(summarizeAudit(findings)["same-day-cluster"], 1);
  assert.equal(summarizeAudit(findings)["invalid-moment"], 0);
});

test("significance: an explicit rating wins, otherwise moments and sources raise it", () => {
  assert.equal(
    eventSignificance(occ("a", at("2020-01-01"), { attributes: { significance: 5 } })),
    5,
  );
  const plain = eventSignificance(occ("a", at("2020-01-01")));
  const rich = eventSignificance(
    occ("b", at("2020-01-01"), {
      sourceIds: ["s1", "s2", "s3"],
      attributes: { moments: [{ id: "m", name: "x", time: at("2020-01-01") }] },
    }),
  );
  assert.ok(rich > plain);
  assert.equal(
    eventSignificance(occ("a", at("2020-01-01"), { attributes: { significance: 99 } })) <= 5,
    true,
  );
});

const DAY = 86_400_000;
const t0 = Date.UTC(2020, 0, 1);
const events = (n) =>
  Array.from({ length: n }, (_, index) =>
    occ(`e${index}`, at(new Date(t0 + index * DAY).toISOString().slice(0, 10)), {
      attributes: { significance: (index % 5) + 1 },
    }),
  );

test("zoomed out, every rated event is eligible for the cluster layout", () => {
  for (const widthPx of [400, 2000]) {
    const plan = planEventDisplay(events(100), { start: t0, end: t0 + 100 * DAY, widthPx });
    assert.equal(plan.entries.length, 100);
    assert.equal(plan.hiddenCount, 0);
  }
});

test("zoomed in, everything in the window shows and out-of-window events do not count", () => {
  const plan = planEventDisplay(events(100), {
    start: t0,
    end: t0 + 5 * DAY - 1,
    widthPx: 1000,
    minCardPx: 100,
  });
  assert.equal(plan.entries.length, 5);
  assert.equal(plan.hiddenCount, 0);
});

test("a compound event is one collapsed card until there is room or it is selected", () => {
  const kidnapping = occ("k", span("2020-03-01", "2020-03-04"), {
    attributes: {
      moments: [
        { id: "m1", name: "Capture", time: at("2020-03-01") },
        { id: "m2", name: "Ransom call", time: at("2020-03-02") },
        { id: "m3", name: "Release", time: at("2020-03-04") },
      ],
    },
  });
  const tMar = Date.UTC(2020, 2, 1);
  const wide = { start: tMar - 10 * DAY, end: tMar + 14 * DAY, minCardPx: 100 };
  const out = planEventDisplay([kidnapping], { ...wide, widthPx: 400 });
  assert.equal(out.entries[0].mode, "collapsed");
  assert.deepEqual(out.entries[0].moments, []);
  const near = planEventDisplay([kidnapping], {
    start: tMar - DAY,
    end: tMar + 5 * DAY,
    widthPx: 1200,
    minCardPx: 100,
  });
  assert.equal(near.entries[0].mode, "expanded");
  assert.equal(near.entries[0].moments.length, 3);
  const picked = planEventDisplay([kidnapping], { ...wide, widthPx: 400, selectedId: "k" });
  assert.equal(picked.entries[0].mode, "expanded");
});

test("the selected lower-significance event stays available", () => {
  const plan = planEventDisplay(events(100), {
    start: t0,
    end: t0 + 100 * DAY,
    widthPx: 400,
    minCardPx: 100,
    selectedId: "e0",
  });
  assert.ok(plan.entries.some((entry) => entry.id === "e0"));
});

test("a long period is context, not a compound event: nothing is nested into it", () => {
  const period = occ("era", span("2010-01-01", "2012-12-31"), { placeId: "p1" });
  assert.deepEqual(
    auditEventComposition([period, occ("b", at("2011-03-02"), { placeId: "p1" })]),
    [],
  );
});

import { planItemDisplay } from "../src/application/event-composition.ts";

const flat = (id, day, extra = {}) => ({ id, start: t0 + day * DAY, end: null, ...extra });

test("flat items without any rating are all kept: nothing says which matter", () => {
  const items = Array.from({ length: 50 }, (_, i) => flat(`i${i}`, i));
  const plan = planItemDisplay(items, {
    start: t0,
    end: t0 + 50 * DAY,
    widthPx: 400,
    minCardPx: 100,
  });
  assert.equal(plan.hiddenCount, 0);
  assert.equal(plan.visibleIds.size, 50);
});

test("flat items stay available regardless of significance", () => {
  const items = Array.from({ length: 50 }, (_, i) =>
    flat(`i${i}`, i, i % 10 === 0 ? { significance: 5 } : { significance: 1 }),
  );
  for (const widthPx of [400, 2000]) {
    const plan = planItemDisplay(items, { start: t0, end: t0 + 50 * DAY, widthPx });
    assert.equal(plan.visibleIds.size, 50);
    assert.equal(plan.hiddenCount, 0);
  }
});

test("flat plan expands a compound item that has room and lists its moment positions", () => {
  const items = [
    flat("k", 0, {
      end: t0 + 4 * DAY,
      significance: 5,
      moments: [
        { id: "m1", name: "Capture", start: t0 },
        { id: "m2", name: "Release", start: t0 + 4 * DAY },
      ],
    }),
  ];
  const wide = planItemDisplay(items, {
    start: t0,
    end: t0 + 5 * DAY,
    widthPx: 1000,
    minCardPx: 100,
  });
  assert.equal(wide.expanded.get("k").length, 2);
  const narrow = planItemDisplay(items, {
    start: t0,
    end: t0 + 400 * DAY,
    widthPx: 400,
    minCardPx: 100,
  });
  assert.equal(narrow.expanded.has("k"), false);
});

import { splitClusterMembers } from "../src/application/event-composition.ts";

test("cluster members split into those that relate to the leader and the rest", () => {
  const leader = { id: "l", placeKey: "mill", participantIds: ["ana", "bo"] };
  const split = splitClusterMembers(leader, [
    { id: "samePlace", placeKey: "mill", participantIds: [] },
    { id: "sharedPerson", placeKey: "town", participantIds: ["bo"] },
    { id: "unrelated", placeKey: "town", participantIds: ["cy"] },
    { id: "noInfo" },
  ]);
  assert.deepEqual(
    split.related.map((m) => m.id),
    ["samePlace", "sharedPerson"],
  );
  assert.deepEqual(
    split.other.map((m) => m.id),
    ["unrelated", "noInfo"],
  );
});

test("members keep their significance order inside each group, and no leader info means all are other", () => {
  const split = splitClusterMembers({ id: "l" }, [{ id: "a", placeKey: "x" }, { id: "b" }]);
  assert.deepEqual(split.related, []);
  assert.deepEqual(
    split.other.map((m) => m.id),
    ["a", "b"],
  );
});

const authored = (id, attrs, time = at("2020-03-05"), extra = {}) =>
  occ(id, time, { attributes: attrs, ...extra });

test("authored structure is checked: parents exist, depth is one, groups have members and one lead", () => {
  const findings = auditEventComposition([
    authored("p", {}),
    authored("c1", { partOf: "p" }),
    authored("c2", { partOf: "ghost" }),
    authored("c3", { partOf: "c1" }),
    authored("self", { partOf: "self" }),
    authored("g1", { cluster: "grp", clusterLead: true }),
    authored("g2", { cluster: "grp", clusterLead: true }),
    authored("alone", { cluster: "solo" }),
    authored("both", { cluster: "grp", partOf: "p" }),
  ]).filter((f) => f.kind === "invalid-structure");
  const byId = Object.fromEntries(findings.map((f) => [f.id, f.message]));
  assert.match(byId.c2, /ghost/);
  assert.match(byId.c3, /one level/);
  assert.match(byId.self, /itself/);
  assert.match(byId.g1 + byId.g2, /two leads|more than one lead/i);
  assert.match(byId.alone, /one member/);
  assert.match(byId.both, /both/);
  assert.equal(byId.c1, undefined);
  assert.equal(byId.p, undefined);
});

test("a crowded stretch with no authored structure is flagged for an agent with a suggestion", () => {
  const crowd = Array.from({ length: 7 }, (_, i) =>
    occ(`e${i}`, at(`2020-04-0${i + 1}`), { placeId: `p${i}`, people: [`x${i}`] }),
  );
  const findings = auditEventComposition(crowd).filter((f) => f.kind === "crowded-region");
  assert.equal(findings.length, 1);
  assert.equal(findings[0].related.length, 7);
  assert.match(findings[0].suggestion, /cluster|partOf|significance/);
});

test("authored structure or ratings silence the crowded-region flag, and a sparse spread is fine", () => {
  const rated = Array.from({ length: 7 }, (_, i) =>
    occ(`e${i}`, at(`2020-04-0${i + 1}`), {
      placeId: `p${i}`,
      people: [`x${i}`],
      attributes: { significance: 2 },
    }),
  );
  assert.deepEqual(
    auditEventComposition(rated).filter((f) => f.kind === "crowded-region"),
    [],
  );
  const sparse = Array.from({ length: 7 }, (_, i) =>
    occ(`e${i}`, at(`2020-0${i + 1}-01`), { placeId: `p${i}`, people: [`x${i}`] }),
  );
  assert.deepEqual(
    auditEventComposition(sparse).filter((f) => f.kind === "crowded-region"),
    [],
  );
});

test("events that are already structured are not flagged as same-day clusters or nested events", () => {
  const parent = occ("k", span("2020-03-01", "2020-03-04"), { placeId: "p1" });
  const child = occ("c", at("2020-03-02"), { placeId: "p1", attributes: { partOf: "k" } });
  assert.deepEqual(
    auditEventComposition([parent, child]).filter((f) => f.kind === "nested-event"),
    [],
  );
  const a = occ("a", at("2020-03-01"), { placeId: "p1", attributes: { cluster: "g" } });
  const b = occ("b", at("2020-03-01"), { placeId: "p1", attributes: { cluster: "g" } });
  assert.deepEqual(
    auditEventComposition([a, b]).filter((f) => f.kind === "same-day-cluster"),
    [],
  );
});

test("auditing 50,000 authored occurrences stays linear", () => {
  const items = Array.from({ length: 50_000 }, (_, i) =>
    occ(`e${i}`, at("2020-01-01"), { attributes: { cluster: i % 2 ? "big" : "other" } }),
  );
  const started = performance.now();
  const findings = auditEventComposition(items);
  const elapsed = performance.now() - started;
  assert.ok(Array.isArray(findings));
  assert.ok(
    elapsed < 3000,
    `authored structure audit took ${Math.round(elapsed)} ms for 50k occurrences`,
  );
});

test("authoring audit distinguishes unconnected entities, occurrence-only entities and dangling actions", () => {
  const entity = (id) => ({ id, name: "Person " + id, type: "person", attributes: {} });
  const edge = (id, subjectId, objectId, extra = {}) => ({
    id,
    subjectId,
    objectId,
    predicate: "contacts",
    time: null,
    itemIds: [],
    sourceIds: ["s1"],
    ...extra,
  });
  const p = {
    entities: ["a", "b", "unary", "context", "isolated", "invalid"].map(entity),
    relationships: [edge("valid", "a", "b"), edge("dangling", "invalid", "absent")],
    occurrences: [
      occ("standalone", at("2020-03-01"), { people: ["unary"] }),
      {
        ...occ("grouped", at("2020-04-01"), { people: ["a", "context"] }),
        relationshipIds: ["valid"],
      },
    ],
    sources: [{ id: "s1", title: "Record", kind: "document" }],
  };
  const f = auditProjectFacts(p);
  assert.deepEqual(
    f
      .filter((x) => x.kind === "orphan-entity")
      .map((x) => x.id)
      .sort(),
    ["invalid", "isolated"],
  );
  assert.deepEqual(
    f
      .filter((x) => x.kind === "participant-only-entity")
      .map((x) => x.id)
      .sort(),
    ["context", "unary"],
  );
  assert.ok(f.some((x) => x.kind === "orphan-edge" && x.id === "dangling"));
  assert.ok(!f.some((x) => x.kind === "orphan-edge" && x.id === "valid"));
});

test("authoring audit flags inherited-date risks without treating untimed structural relations as errors", () => {
  const ed = (id, predicate, time, itemIds) => ({
    id,
    subjectId: "a",
    objectId: "b",
    predicate,
    time,
    itemIds,
    sourceIds: ["s1"],
  });
  const p = {
    entities: [
      { id: "a", name: "Person A" },
      { id: "b", name: "Person B" },
    ],
    relationships: [
      ed("later", "identifies", at("2021-01-03"), ["event"]),
      ed("unknown", "reportsTo", null, ["event"]),
      ed("structure", "parents", null, []),
      ed("precise", "visits", at("2020-01-03"), ["event"]),
    ],
    occurrences: [
      {
        ...occ("event", span("2020-01-01", "2020-01-04")),
        relationshipIds: ["later", "unknown", "precise", "missing"],
      },
    ],
  };
  const f = auditProjectFacts(p);
  assert.ok(f.some((x) => x.kind === "research-action" && x.id === "later"));
  assert.ok(f.some((x) => x.kind === "edge-time-mismatch" && x.id === "later"));
  assert.ok(f.some((x) => x.kind === "edge-time-missing" && x.id === "unknown"));
  assert.ok(f.some((x) => x.kind === "missing-reference" && x.id === "event"));
  assert.ok(
    !f.some((x) => ["edge-time-missing", "orphan-edge"].includes(x.kind) && x.id === "structure"),
  );
  assert.ok(!f.some((x) => x.kind === "edge-time-mismatch" && x.id === "precise"));
});

test("authoring audit checks guide leads and chart members against actual references and relations", () => {
  const p = {
    entities: ["a", "b", "c"].map((id) => ({ id, name: "Person " + id })),
    occurrences: [
      occ("high", at("2020-01-01"), { attributes: { significance: 5 } }),
      occ("low", at("2020-01-02"), { attributes: { significance: 1 } }),
    ],
    relationships: [
      { id: "kin", subjectId: "a", objectId: "b", predicate: "parents", time: null, itemIds: [] },
    ],
    stories: [
      {
        id: "chapter",
        occurrenceIds: ["high", "low"],
        attributes: { guide: { leadIds: ["low", "absent"] } },
      },
      {
        id: "chart",
        occurrenceIds: [],
        attributes: {
          graph: { layout: "generations", entityIds: ["a", "b", "c"], descent: ["parents"] },
        },
      },
    ],
  };
  const f = auditProjectFacts(p);
  assert.ok(f.some((x) => x.kind === "invalid-guide" && x.id === "chapter"));
  assert.ok(f.some((x) => x.kind === "guide-priority" && x.id === "chapter"));
  assert.ok(
    f.some((x) => x.kind === "story-graph-isolate" && x.id === "chart" && x.related.includes("c")),
  );
  assert.ok(!f.some((x) => x.kind === "story-graph-isolate" && x.related.includes("a")));
});

test("the project fact audit requires the radial center to belong to the structure", () => {
  const project = {
    entities: [{ id: "a" }, { id: "b" }],
    relationships: [{ id: "edge", subjectId: "a", objectId: "b", predicate: "records" }],
    stories: [
      {
        id: "radial",
        attributes: {
          graph: {
            layout: "radial",
            entityIds: ["a", "b"],
            centerId: "missing",
            descent: ["records"],
          },
        },
      },
    ],
  };
  assert.ok(
    auditProjectFacts(project).some(
      (finding) => finding.kind === "invalid-story" && finding.related.includes("missing"),
    ),
  );
  project.stories[0].attributes.graph.centerId = "a";
  assert.ok(!auditProjectFacts(project).some((finding) => finding.kind === "invalid-story"));
});

test("duplicate action facts are reported without treating different dates as duplicates", () => {
  const edge = (id, time, sourceIds) => ({
    id,
    subjectId: "a",
    objectId: "b",
    predicate: "contacts",
    time,
    itemIds: [],
    sourceIds,
  });
  const result = auditProjectFacts({
    entities: [
      { id: "a", name: "Person A" },
      { id: "b", name: "Person B" },
    ],
    relationships: [
      edge("first", at("2020-01-01"), ["s1"]),
      edge("copy", at("2020-01-01"), ["s2"]),
      edge("later", at("2020-02-01"), ["s1"]),
    ],
  });
  assert.deepEqual(
    result.filter((f) => f.kind === "duplicate-action").map((f) => f.id),
    ["copy"],
  );
});

test("duplicate review preserves distinct participation capacities and does not collapse malformed time", () => {
  const historical = at("2020-01-01");
  const edge = (id, time, roleType) => ({
    id,
    subjectId: "a",
    objectId: "b",
    predicate: "contacts",
    time,
    subjectContext: { roleType },
    itemIds: [],
    sourceIds: [],
  });
  const result = auditProjectFacts({
    entities: [
      { id: "a", name: "Person A" },
      { id: "b", name: "Person B" },
    ],
    relationships: [
      edge("first", historical, "personal"),
      edge("copy", historical, "personal"),
      edge("representative", historical, "representative"),
      edge("timeless", null, "personal"),
      edge("malformed", { type: "invalid" }, "personal"),
    ],
  });
  assert.deepEqual(
    result.filter((f) => f.kind === "duplicate-action").map((f) => f.id),
    ["copy"],
  );
});

test("detailed and media-backed moments are flagged for editorial review without losing evidence", () => {
  const parent = occ("parent", span("2020-03-01", "2020-03-03"), {
    attributes: {
      moments: [
        { id: "plain", name: "First visit", time: at("2020-03-01"), sourceIds: ["s1"] },
        { id: "long", name: "A substantially longer archival entry title", time: at("2020-03-02") },
        {
          id: "detail",
          name: "Follow-up",
          description: "The complete details need their own card.",
          time: at("2020-03-02"),
        },
        { id: "photo", name: "Photograph", time: at("2020-03-03") },
      ],
      media: [{ src: "https://example.test/recording.jpg", momentId: "photo" }],
    },
  });
  const before = structuredClone(parent);
  const findings = auditEventComposition([parent]).filter((f) => f.kind === "moment-event-review");
  assert.deepEqual(
    findings.map(({ related }) => related),
    [["long"], ["detail"], ["photo"]],
  );
  assert.ok(findings.every(({ severity, id }) => severity === "warning" && id === "parent"));
  assert.deepEqual(parent, before);
});
