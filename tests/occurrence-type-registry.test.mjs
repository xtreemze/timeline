import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";
import {
  OCCURRENCE_TYPE_DEFINITIONS,
  occurrenceTypeDefinition,
  occurrenceTypeIcon,
  occurrenceTypeLabel,
} from "../src/domain/occurrence-type.ts";
import { CORE_SEMANTIC_ICONS } from "../src/presentation/semantic-icons.ts";
import { auditProjectFacts } from "../src/application/project-fact-audit.ts";

const ids = OCCURRENCE_TYPE_DEFINITIONS.map((definition) => definition.id);

test("the registry covers every family named in the taxonomy, with unique ids", () => {
  assert.equal(new Set(ids).size, ids.length);
  for (const id of [
    "birth",
    "death",
    "adoption",
    "marriage",
    "separation",
    "residence",
    "migration",
    "education",
    "employment",
    "termination",
    "citizenship-change",
    "name-change",
    "joining",
    "leaving",
    "appointment",
    "assumption-of-office",
    "resignation",
    "representation",
    "formation",
    "merger",
    "reorganization",
    "legal-form-change",
    "dissolution",
    "creation",
    "acquisition",
    "transfer",
    "transfer-custody",
    "modification",
    "destruction",
    "meeting",
    "communication",
    "transaction",
    "movement",
    "decision",
    "publication",
    "incident",
    "activity",
    "event",
  ]) {
    assert.ok(ids.includes(id), `${id} is defined`);
  }
});

test("every type carries an ISO 21127 mapping or a documented broader one, and its parent exists", () => {
  for (const definition of OCCURRENCE_TYPE_DEFINITIONS) {
    assert.ok(definition.externalMappings.length > 0, `${definition.id} has a mapping`);
    for (const mapping of definition.externalMappings) {
      assert.equal(mapping.scheme, "ISO 21127");
      assert.match(mapping.identifier, /^E\d+$/);
    }
    if (definition.semanticParent)
      assert.ok(ids.includes(definition.semanticParent), `${definition.id} parent exists`);
  }
});

test("labels and icons come from the type, in English and Spanish, with icons from the core vocabulary", () => {
  for (const definition of OCCURRENCE_TYPE_DEFINITIONS) {
    assert.ok(
      CORE_SEMANTIC_ICONS.includes(occurrenceTypeIcon(definition.id)),
      `${definition.id} icon is core`,
    );
    assert.ok(occurrenceTypeLabel(definition.id).length > 0);
    assert.ok(occurrenceTypeLabel(definition.id, "es").length > 0);
  }
  assert.equal(occurrenceTypeLabel("birth", "es"), "Nacimiento");
  assert.equal(occurrenceTypeLabel("birth", "fr"), "Birth");
  assert.equal(occurrenceTypeLabel("not-a-type"), "not-a-type");
  assert.equal(occurrenceTypeIcon("not-a-type"), "milestone");
  assert.equal(occurrenceTypeDefinition("Death")?.id, "death");
});

const occ = (id, extra = {}) => ({
  id,
  title: id,
  time: { type: "instant", start: { value: "2020-01-01", precision: "day" }, end: null },
  participantContexts: extra.participants ?? [],
  relationshipIds: [],
  sourceIds: ["s1"],
  attributes: {},
  ...extra.rest,
});
const project = (occurrences) => ({
  entities: [],
  relationships: [],
  places: [],
  sources: [{ id: "s1", title: "s" }],
  occurrences,
});

test("an unknown type is reported, not rejected, and a registered type without its expected roles is reported", () => {
  const findings = auditProjectFacts(
    project([
      occ("known", {
        rest: { occurrenceType: "birth" },
        participants: [{ entityId: "a", roleType: "born-person" }],
      }),
      occ("unknown", { rest: { occurrenceType: "ritual-exchange" } }),
      occ("missing-roles", {
        rest: { occurrenceType: "death" },
        participants: [{ entityId: "a", roleType: "witness" }],
      }),
      occ("untyped"),
    ]),
  );
  const of = (kind) =>
    findings.filter((finding) => finding.kind === kind).map((finding) => finding.id);
  assert.deepEqual(of("unknown-occurrence-type"), ["unknown"]);
  assert.deepEqual(of("type-roles-missing"), ["missing-roles"]);
});

test("the taxonomy doc states mappings are interoperability semantics, not conformance", async () => {
  const text = await readFile(new URL("../docs/OCCURRENCE-TYPES.md", import.meta.url), "utf8");
  assert.match(text, /not a claim of (ISO )?(certification|conformance)/i);
  assert.match(text, /event type.*predicate|predicate.*event type/is);
});
