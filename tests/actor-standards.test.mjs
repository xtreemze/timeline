import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";
import {
  auditActorStandards,
  isValidIsni,
  isValidLei,
} from "../src/application/actor-standards.ts";
import { AUDIT_KINDS, auditProjectFacts } from "../src/application/project-fact-audit.ts";

const ent = (id, name, extra = {}) => ({
  id,
  type: "person",
  name,
  alternateNames: [],
  sourceIds: [],
  attributes: {},
  ...extra,
});
const project = (parts) => ({
  entities: [],
  relationships: [],
  occurrences: [],
  places: [],
  sources: [],
  ...parts,
});
const of = (findings, kind) => findings.filter((finding) => finding.kind === kind);

test("ISNI and LEI check digits are verified, so a typo is caught", () => {
  assert.equal(isValidIsni("0000 0001 2281 955X"), true);
  assert.equal(isValidIsni("0000000122819550"), false);
  assert.equal(isValidIsni("123"), false);
  assert.equal(isValidLei("5493001KJTIIGC8Y1R12"), true);
  assert.equal(isValidLei("5493001KJTIIGC8Y1R13"), false);
  assert.equal(isValidLei("short"), false);
});

test("typed identifiers are checked by scheme and never required", () => {
  const found = auditActorStandards(
    project({
      entities: [
        ent("p", "Ana Reyes"),
        ent("a", "Banco Norte", {
          type: "organization",
          identifiers: [{ scheme: "LEI", value: "5493001KJTIIGC8Y1R12" }],
        }),
        ent("b", "Casa Sur", {
          type: "organization",
          identifiers: [{ scheme: "LEI", value: "5493001KJTIIGC8Y1R13" }],
        }),
        ent("c", "Sra. Mora", {
          identifiers: [
            { scheme: "ISNI", value: "0000 0001 2281 9551" },
            { scheme: "local-registry", value: "anything" },
          ],
        }),
      ],
    }),
  );
  assert.deepEqual(
    of(found, "identifier-invalid")
      .map((f) => f.id)
      .sort(),
    ["b", "c"],
  );
});

test("one identifier on two entities breaks strict uniqueness", () => {
  const same = { scheme: "ISNI", value: "0000 0001 2281 955X" };
  const found = auditActorStandards(
    project({
      entities: [
        ent("a", "Ana Reyes", { identifiers: [same] }),
        ent("b", "A. Reyes", { identifiers: [{ scheme: "isni", value: "000000012281955x" }] }),
      ],
    }),
  );
  const dup = of(found, "identifier-duplicate");
  assert.equal(dup.length, 1);
  assert.deepEqual([dup[0].id, ...dup[0].related].sort(), ["a", "b"]);
  assert.equal(dup[0].severity, "error");
});

test("a legal-form code must be a four-character ISO 20275 code when given", () => {
  const found = auditActorStandards(
    project({
      entities: [
        ent("a", "Alfa", { type: "organization", attributes: { legalFormCode: "8888" } }),
        ent("b", "Beta", { type: "organization", attributes: { legalFormCode: "SA" } }),
      ],
    }),
  );
  assert.deepEqual(
    of(found, "identifier-invalid").map((f) => f.id),
    ["b"],
  );
});

test("biographical facts held as scalar fields on a person are reported, since occurrences carry them", () => {
  const found = auditActorStandards(
    project({
      entities: [
        ent("a", "Ana Reyes", {
          attributes: { birthplace: "La Ceiba", employer: "Banco Norte", note: "ok" },
        }),
        ent("b", "Luis Mora", { attributes: { style: { icon: "person" } } }),
        ent("c", "Banco Norte", { type: "organization", attributes: { profession: "n/a" } }),
      ],
    }),
  );
  const flagged = of(found, "scalar-biographical-field");
  assert.deepEqual(
    flagged.map((f) => f.id),
    ["a"],
  );
  assert.match(flagged[0].message, /birthplace.*employer|employer.*birthplace/);
});

test("a representative cannot be recorded as representing themselves", () => {
  const found = auditActorStandards(
    project({
      occurrences: [
        {
          id: "o1",
          title: "Signing",
          participantContexts: [{ entityId: "a", roleType: "director", representedEntityId: "b" }],
          attributes: {},
        },
        {
          id: "o2",
          title: "Signing 2",
          participantContexts: [
            { entityId: "a", roleType: "representative", representedEntityId: "a" },
          ],
          attributes: {},
        },
      ],
    }),
  );
  assert.deepEqual(
    of(found, "representation-collapsed").map((f) => f.id),
    ["o2"],
  );
});

test("a person acting personally, in an organizational role and as representative are all expressible", () => {
  const personal = { entityId: "a" };
  const inRole = { entityId: "a", roleType: "director", organizationId: "org" };
  const representing = { entityId: "a", roleType: "representative", representedEntityId: "org" };
  const found = auditActorStandards(
    project({
      entities: [ent("a", "Ana Reyes"), ent("org", "Banco Norte", { type: "organization" })],
      occurrences: [
        {
          id: "o",
          title: "Meeting",
          participantContexts: [personal, inRole, representing],
          attributes: {},
        },
      ],
    }),
  );
  assert.equal(found.length, 0);
});

test("the shared audit runs the actor rules and the doc separates ISO standards from other classifications", async () => {
  for (const kind of [
    "identifier-invalid",
    "identifier-duplicate",
    "scalar-biographical-field",
    "representation-collapsed",
  ]) {
    assert.ok(AUDIT_KINDS.includes(kind), kind);
  }
  const findings = auditProjectFacts(
    project({ entities: [ent("a", "Ana", { attributes: { school: "X" } })] }),
  );
  assert.ok(findings.some((finding) => finding.kind === "scalar-biographical-field"));
  const text = await readFile(new URL("../docs/ACTOR-STANDARDS.md", import.meta.url), "utf8");
  for (const phrase of [
    "ISO/IEC 24760-1",
    "ISO 27729",
    "ISO 17442",
    "ISO 20275",
    "ISO 5009",
    "ISCED",
    "ISCO",
    "not ISO",
  ]) {
    assert.ok(text.includes(phrase), `doc mentions ${phrase}`);
  }
});
