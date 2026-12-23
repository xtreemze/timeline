import assert from "node:assert/strict";
import { test } from "vite-plus/test";

await import("../site/timeline-graph-shim.ts");
const graph = globalThis.TimelineGraph;

const person = (id, name, extra = {}) => ({
  id,
  type: "person",
  name,
  alternateNames: [],
  sourceIds: [],
  attributes: {},
  ...extra,
});
const link = (id, a, b) => ({ id, subjectId: a, objectId: b, predicate: "knows" });

function audit(entities) {
  const relationships = entities
    .slice(1)
    .map((entity, index) => link(`r${index}`, entities[0].id, entity.id));
  return graph.auditGraphStructure({ entities, relationships });
}

test("a name contained in another name of the same type is one entity drawn twice", () => {
  const result = audit([
    person("a", "José Ricardo Almeida Duarte"),
    person("b", "Ricardo Almeida Duarte"),
    person("c", "Carlos Eduardo"),
  ]);
  assert.deepEqual(
    result.nearDuplicateEntityGroups.map((group) => [...group.entityIds].sort()),
    [["a", "b"]],
  );
  assert.equal(result.nearDuplicateEntityGroups[0].reason, "contained-name");
});

test("accents, case and punctuation do not make a second node", () => {
  const result = audit([person("a", "María Duarte"), person("b", "maria  duarte.")]);
  assert.equal(result.nearDuplicateEntityGroups.length, 1);
  assert.equal(result.nearDuplicateEntityGroups[0].reason, "same-name");
});

test("one-letter spelling differences are flagged, different people are not", () => {
  const typo = audit([person("a", "Riverbend Colonia"), person("b", "Riverbnd Colonia")]);
  assert.equal(typo.nearDuplicateEntityGroups[0].reason, "similar-spelling");
  const labelled = audit([person("a", "Armed group A"), person("b", "Armed group B")]);
  assert.deepEqual(
    labelled.nearDuplicateEntityGroups,
    [],
    "single-letter labels are distinct nodes",
  );
  const different = audit([
    person("a", "Gustavo Almeida Duarte"),
    person("b", "Gustavo Eduardo Almeida Costa"),
    person("c", "Caetano Almeida Duarte"),
  ]);
  assert.deepEqual(different.nearDuplicateEntityGroups, []);
});

test("a full name or alias stored on the same entity is never a duplicate of itself", () => {
  const result = audit([
    person("a", "Ricardo Pinto", { attributes: { fullName: "Ricardo Augusto Pinto Almeida" } }),
    person("b", "Carlos Eduardo"),
  ]);
  assert.deepEqual(result.nearDuplicateEntityGroups, []);
});

test("different types and declared distinct nodes are exempt", () => {
  const types = audit([
    person("a", "Arcadia"),
    { ...person("b", "Arcadia"), type: "organization" },
  ]);
  assert.deepEqual(types.nearDuplicateEntityGroups, []);
  const declared = audit([
    person("a", "Caetano Almeida", { attributes: { distinctFrom: ["b"] } }),
    person("b", "Caetano Almeida"),
  ]);
  assert.deepEqual(declared.nearDuplicateEntityGroups, []);
});

test("validation reports each near-duplicate group so it runs automatically", () => {
  const errors = graph.validateGraphInput({
    entities: [person("a", "José Ricardo Almeida Duarte"), person("b", "Ricardo Almeida Duarte")],
    relationships: [link("r", "a", "b")],
  });
  assert.ok(
    errors.some(
      (message) =>
        /look like one entity/.test(message) && /\ba\b/.test(message) && /\bb\b/.test(message),
    ),
    errors.join("; "),
  );
});

test("the bundled sample project has no unreviewed near-duplicate nodes", async () => {
  const { TimelineSampleCase } = await import("../site/sample-case.ts");
  await import("../site/sample-case-additions.ts");
  assert.deepEqual(graph.findNearDuplicateEntities(TimelineSampleCase.entities), []);
});

test("numbers and years are never one-letter spelling variants", () => {
  assert.deepEqual(
    graph.findNearDuplicateEntities([person("a", "Report 2011"), person("b", "Report 2012")]),
    [],
  );
});

test("a large project is checked in well under a second", () => {
  const entities = Array.from({ length: 4000 }, (_, index) =>
    person(`n${index}`, `Person ${index} Smith Jones`),
  );
  const started = performance.now();
  assert.deepEqual(graph.findNearDuplicateEntities(entities), []);
  assert.ok(performance.now() - started < 1000, "near-duplicate check stays near-linear");
});
