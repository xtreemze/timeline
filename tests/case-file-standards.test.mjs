import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { auditCaseFileStandards } from "../src/application/case-file-standards.ts";
import {
  AUDIT_KINDS,
  auditProjectFacts,
  summarizeAudit,
} from "../src/application/project-fact-audit.ts";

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
const ent = (id, name, extra = {}) => ({
  id,
  type: "person",
  name,
  alternateNames: [],
  sourceIds: [],
  attributes: {},
  ...extra,
});
const occ = (id, time, extra = {}) => ({
  id,
  title: id,
  time,
  participantContexts: [],
  relationshipIds: [],
  sourceIds: extra.sourceIds ?? ["s1", "s2"],
  attributes: extra.attributes ?? {},
});
const project = (parts) => ({
  entities: [],
  relationships: [],
  occurrences: [],
  places: [],
  sources: [],
  ...parts,
});
const kinds = (findings) => findings.map((finding) => finding.kind);
const of = (findings, kind) => findings.filter((finding) => finding.kind === kind);

test("node names that contain a verb are flagged; plain nouns and proper names are not", () => {
  const found = auditCaseFileStandards(
    project({
      entities: [
        ent("a", "Ana Reyes"),
        ent("b", "Group that kidnaps Ana"),
        ent("c", "Banda que secuestra"),
        ent("d", "Ministerio Público", { type: "organization" }),
        ent("e", "Lico's son"),
      ],
    }),
  );
  assert.deepEqual(
    of(found, "name-action")
      .map((f) => f.id)
      .sort(),
    ["b", "c"],
  );
});

test("single-word person names are flagged as ambiguous unless identity is marked unresolved", () => {
  const found = auditCaseFileStandards(
    project({
      entities: [
        ent("a", "Vallejo"),
        ent("b", "Bonilla", { attributes: { identityResolution: "unresolved" } }),
        ent("c", "Ana Reyes"),
        ent("d", "Orchard Holdings", { type: "organization" }),
      ],
    }),
  );
  assert.deepEqual(
    of(found, "name-ambiguous").map((f) => f.id),
    ["a"],
  );
});

test("predicates must be one verb with at most one particle, in lowerCamel, and not generic", () => {
  const rel = (id, predicate) => ({
    id,
    subjectId: "a",
    predicate,
    objectId: "b",
    sourceIds: ["s1"],
    time: at("2020-01-01"),
  });
  const found = auditCaseFileStandards(
    project({
      relationships: [
        rel("ok1", "searchesFor"),
        rel("ok2", "kidnaps"),
        rel("bad1", "revivesAfterLaces"),
        rel("bad2", "relatedTo"),
        rel("bad3", "Kidnaps"),
        rel("bad4", "reports_to"),
      ],
    }),
  );
  assert.deepEqual(
    of(found, "predicate-form")
      .map((f) => f.id)
      .sort(),
    ["bad1", "bad2", "bad3", "bad4"],
  );
});

test("a range that ends before it starts is an error", () => {
  const found = auditCaseFileStandards(
    project({
      occurrences: [
        occ("x", span("2020-05-01", "2020-04-01")),
        occ("y", span("2020-04-01", "2020-05-01")),
      ],
    }),
  );
  assert.deepEqual(
    of(found, "date-order").map((f) => [f.id, f.severity]),
    [["x", "error"]],
  );
});

test("a span longer than a year is flagged so it can become a band or story instead of a card", () => {
  const found = auditCaseFileStandards(
    project({
      occurrences: [
        occ("long", span("2010-01-01", "2012-06-01")),
        occ("short", span("2010-01-01", "2010-03-01")),
      ],
    }),
  );
  assert.deepEqual(
    of(found, "long-span").map((f) => f.id),
    ["long"],
  );
});

test("a defining event with one source, and an account-only event with one source, lack corroboration", () => {
  const found = auditCaseFileStandards(
    project({
      occurrences: [
        occ("a", at("2020-01-01"), { sourceIds: ["s1"], attributes: { significance: 5 } }),
        occ("b", at("2020-01-02"), { sourceIds: ["s1"], attributes: { basis: ["family"] } }),
        occ("c", at("2020-01-03"), { sourceIds: ["s1"], attributes: { basis: ["official"] } }),
        occ("d", at("2020-01-04"), {
          sourceIds: ["s1", "s2"],
          attributes: { basis: ["family"], significance: 5 },
        }),
      ],
    }),
  );
  assert.deepEqual(
    of(found, "uncorroborated")
      .map((f) => f.id)
      .sort(),
    ["a", "b"],
  );
});

test("a large project with no significance ratings, or with most events rated 4 or 5, cannot be ordered", () => {
  const many = (rate) =>
    project({
      occurrences: Array.from({ length: 30 }, (_, i) =>
        occ(`e${i}`, at(`2020-02-${String(i + 1).padStart(2, "0")}`), { attributes: rate(i) }),
      ),
    });
  assert.equal(of(auditCaseFileStandards(many(() => ({}))), "significance-coverage").length, 1);
  assert.equal(
    of(auditCaseFileStandards(many(() => ({ significance: 5 }))), "significance-coverage").length,
    1,
  );
  assert.equal(
    of(
      auditCaseFileStandards(many((i) => ({ significance: (i % 5) + 1 }))),
      "significance-coverage",
    ).length,
    0,
  );
  assert.equal(
    of(
      auditCaseFileStandards(project({ occurrences: [occ("only", at("2020-01-01"))] })),
      "significance-coverage",
    ).length,
    0,
  );
});

test("sources are checked for the identification fields evidence handling needs", () => {
  const found = auditCaseFileStandards(
    project({
      sources: [
        {
          id: "full",
          title: "Autopsy report",
          kind: "evidence",
          attributes: { publishedAt: "2010-10-12", url: "https://example.org/a" },
        },
        { id: "bare", title: "Notes", kind: "evidence", attributes: {} },
        {
          id: "nodate",
          title: "Report",
          kind: "evidence",
          note: "Ministerio Público file",
          attributes: {},
        },
      ],
    }),
  );
  const incomplete = of(found, "source-incomplete");
  assert.deepEqual(incomplete.map((f) => f.id).sort(), ["bare", "nodate"]);
  assert.match(incomplete.find((f) => f.id === "bare").message, /date.*origin|origin.*date/);
  assert.doesNotMatch(incomplete.find((f) => f.id === "nodate").message, /origin/);
});

test("places with coordinates must state a coordinate reference system and a positional uncertainty", () => {
  const point = { type: "Point", coordinates: [-86.7, 15.7] };
  const found = auditCaseFileStandards(
    project({
      places: [
        {
          id: "ok",
          name: "A",
          geometry: point,
          attributes: { crs: "OGC:CRS84", radiusMeters: 6000 },
        },
        { id: "nocrs", name: "B", geometry: point, attributes: { radiusMeters: 6000 } },
        { id: "noradius", name: "C", geometry: point, attributes: { crs: "OGC:CRS84" } },
        {
          id: "route",
          name: "D",
          geometry: {
            type: "LineString",
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
          attributes: { crs: "OGC:CRS84" },
        },
      ],
    }),
  );
  assert.deepEqual(
    of(found, "place-spec")
      .map((f) => f.id)
      .sort(),
    ["nocrs", "noradius"],
  );
});

test("the new rules run inside the shared audit and its summary and kind list", () => {
  const findings = auditProjectFacts(
    project({
      entities: [ent("a", "Vallejo")],
      occurrences: [occ("x", span("2020-05-01", "2020-04-01"))],
    }),
  );
  assert.ok(kinds(findings).includes("name-ambiguous"));
  assert.ok(kinds(findings).includes("date-order"));
  const summary = summarizeAudit(findings);
  for (const kind of AUDIT_KINDS) assert.equal(typeof summary[kind], "number", kind);
  for (const kind of [
    "name-action",
    "predicate-form",
    "date-order",
    "long-span",
    "uncorroborated",
    "significance-coverage",
    "source-incomplete",
    "place-spec",
  ]) {
    assert.ok(AUDIT_KINDS.includes(kind), kind);
  }
});
