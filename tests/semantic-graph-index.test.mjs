import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { createSemanticGraphIndex } from "../src/application/semantic-graph-index.ts";
import { entityId, occurrenceId, relationshipId } from "../src/domain/ids.ts";

function entity(id) {
  return {
    id: entityId(id),
    type: "person",
    name: id,
    alternateNames: [],
    sourceIds: [],
    attributes: { rendererPrivate: "must-not-leak" },
  };
}

function relationship(id, subjectId, objectId, predicate = "called") {
  return {
    id: relationshipId(id),
    subjectId: entityId(subjectId),
    objectId: entityId(objectId),
    predicate,
    itemIds: [],
    sourceIds: [],
    confidence: 1,
    time: null,
    attributes: { sigma: "must-not-leak" },
  };
}

function project(entities, relationships) {
  return { schemaVersion: 2, entities, relationships };
}

test("semantic graph index exposes deterministic incoming outgoing and incident relationships", () => {
  const index = createSemanticGraphIndex(
    project(
      [entity("b"), entity("a"), entity("c")],
      [
        relationship("r-3", "c", "a", "warned"),
        relationship("r-1", "a", "b", "called"),
        relationship("r-2", "b", "a", "met"),
      ],
    ),
  );

  assert.deepEqual(
    index.outgoing(entityId("a")).map((entry) => String(entry.id)),
    ["r-1"],
  );
  assert.deepEqual(
    index.incoming(entityId("a")).map((entry) => String(entry.id)),
    ["r-2", "r-3"],
  );
  assert.deepEqual(
    index.incident(entityId("a")).map((entry) => String(entry.id)),
    ["r-1", "r-2", "r-3"],
  );
  assert.deepEqual(index.degree(entityId("a")), { incoming: 2, outgoing: 1, total: 3 });
});

test("semantic graph index rejects self loops and duplicate canonical IDs deterministically", () => {
  assert.throws(
    () =>
      createSemanticGraphIndex(project([entity("a")], [relationship("loop", "a", "a", "called")])),
    /cannot target its source entity/i,
  );

  assert.throws(
    () => createSemanticGraphIndex(project([entity("a"), entity("a")], [])),
    /Duplicate entity ID "a"/,
  );

  assert.throws(
    () =>
      createSemanticGraphIndex(
        project(
          [entity("a"), entity("b")],
          [relationship("same", "a", "b", "called"), relationship("same", "b", "a", "warned")],
        ),
      ),
    /Duplicate relationship ID "same"/,
  );
});

test("bounded deterministic neighborhood traversal is independent of input ordering", () => {
  const entities = ["a", "b", "c", "d", "e"].map(entity);
  const relationships = [
    relationship("r-ab", "a", "b", "called"),
    relationship("r-ac", "a", "c", "warned"),
    relationship("r-bd", "b", "d", "met"),
    relationship("r-ce", "c", "e", "called"),
  ];

  const left = createSemanticGraphIndex(project(entities, relationships));
  const right = createSemanticGraphIndex(
    project([...entities].reverse(), [...relationships].reverse()),
  );

  const expected = {
    entityIds: ["a", "b", "c", "d"],
    relationshipIds: ["r-ab", "r-ac", "r-bd"],
  };
  assert.deepEqual(left.neighborhood(entityId("a"), { depth: 2, limit: 4 }), expected);
  assert.deepEqual(right.neighborhood(entityId("a"), { depth: 2, limit: 4 }), expected);
});

test("connected components are stable regardless of source array ordering", () => {
  const entities = ["a", "b", "c", "d", "e"].map(entity);
  const relationships = [relationship("r-ab", "a", "b"), relationship("r-cd", "c", "d")];

  const expected = [["a", "b"], ["c", "d"], ["e"]];
  assert.deepEqual(
    createSemanticGraphIndex(project(entities, relationships)).connectedComponents(),
    expected,
  );
  assert.deepEqual(
    createSemanticGraphIndex(
      project([...entities].reverse(), [...relationships].reverse()),
    ).connectedComponents(),
    expected,
  );
});

test("debug snapshot contains canonical topology only and no renderer/provider attributes", () => {
  const index = createSemanticGraphIndex(
    project([entity("a"), entity("b")], [relationship("r-ab", "a", "b", "called")]),
  );

  const snapshot = index.snapshot();
  assert.deepEqual(snapshot, {
    entityIds: ["a", "b"],
    relationships: [
      {
        id: "r-ab",
        subjectId: "a",
        objectId: "b",
        predicate: "called",
      },
    ],
  });
  const serialized = JSON.stringify(snapshot);
  assert.doesNotMatch(serialized, /Orb|Sigma|Leaflet|rendererPrivate|sigma/i);
});

test("replace rebuilds topology atomically and updates the revision", () => {
  const index = createSemanticGraphIndex(
    project([entity("a"), entity("b")], [relationship("r-ab", "a", "b")]),
  );
  const before = index.revision();

  index.replace(
    project(
      [entity("a"), entity("b"), entity("c")],
      [relationship("r-ab", "a", "b"), relationship("r-bc", "b", "c", "warned")],
    ),
  );

  assert.equal(index.revision(), before + 1);
  assert.deepEqual(index.degree(entityId("b")), { incoming: 1, outgoing: 1, total: 2 });
  assert.equal(index.entity(entityId("c"))?.name, "c");
});

test("standalone occurrences never become SemanticGraphIndex nodes", () => {
  const entities = [entity("a"), entity("b")];
  const relationships = [relationship("r-ab", "a", "b", "called")];
  const index = createSemanticGraphIndex({
    ...project(entities, relationships),
    occurrences: [
      {
        id: occurrenceId("meeting"),
        occurrenceType: "meeting",
        time: null,
        participantContexts: [
          { entityId: entityId("a"), roleType: "participant" },
          { entityId: entityId("b"), roleType: "participant" },
        ],
        relationshipIds: [relationshipId("r-ab")],
        sourceIds: [],
        confidence: null,
        attributes: {},
      },
    ],
  });

  assert.deepEqual(index.snapshot().entityIds, ["a", "b"]);
  assert.deepEqual(
    index.snapshot().relationships.map((entry) => entry.id),
    ["r-ab"],
  );
});

test("off-view exploration ranks authored structures ahead of events and degree", () => {
  const entities = [
    "root",
    "family",
    "org",
    "event",
    "fallback",
    "visible",
    "far",
    "x",
    "y",
    "z",
  ].map(entity);
  const relationships = [
    relationship("r-family", "family", "root"),
    relationship("r-family2", "root", "family", "met"),
    relationship("r-org", "root", "org"),
    relationship("r-event", "root", "event"),
    relationship("r-fallback", "root", "fallback"),
    relationship("r-visible", "root", "visible"),
    relationship("r-x", "fallback", "x"),
    relationship("r-y", "fallback", "y"),
    relationship("r-z", "fallback", "z"),
    relationship("r-far", "family", "far"),
  ];
  const groups = {
    structures: [
      ["root", "family"],
      ["org", "far", "visible"],
    ],
    events: [["root", "event"]],
  };
  const input = { visibleEntityIds: new Set(["visible"]), groups };
  const index = createSemanticGraphIndex(project(entities, relationships));
  const results = index.explorationCandidates(entityId("root"), input);
  assert.deepEqual(
    results.map(({ entityId: id }) => id),
    ["family", "org", "event", "fallback"],
  );
  assert.deepEqual(results[0].relationshipIds, ["r-family", "r-family2"]);
  assert.equal(results[3].distinctNeighborCount, 4);
  assert.deepEqual(
    createSemanticGraphIndex(
      project([...entities].reverse(), [...relationships].reverse()),
    ).explorationCandidates(entityId("root"), input),
    results,
  );
});

test("off-view exploration returns at most eight unique direct neighbors with stable ties", () => {
  const ids = Array.from({ length: 12 }, (_, i) => `n-${String(i).padStart(2, "0")}`);
  const index = createSemanticGraphIndex(
    project(
      ["root", ...ids].map(entity),
      ids.map((id) => relationship(`r-${id}`, "root", id)),
    ),
  );
  const input = {
    visibleEntityIds: new Set(["n-00", "n-01"]),
    groups: { structures: [], events: [] },
  };
  assert.deepEqual(
    index.explorationCandidates(entityId("root"), input).map(({ entityId: id }) => id),
    ids.slice(2, 10),
  );
  assert.deepEqual(
    index
      .explorationCandidates(entityId("root"), { ...input, limit: 3 })
      .map(({ entityId: id }) => id),
    ids.slice(2, 5),
  );
  assert.equal(index.explorationCandidates(entityId("root"), { ...input, limit: 100 }).length, 8);
  assert.equal(index.explorationCandidates(entityId("root"), { ...input, limit: 0 }).length, 0);
  assert.deepEqual(index.explorationCandidates(entityId("missing"), input), []);
});
