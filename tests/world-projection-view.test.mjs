import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { WorldProjectionView } from "../site/world/world-projection-view.ts";
import { canonicalSemanticHueColor } from "../src/presentation/semantic-color.ts";

function harness() {
  const calls = [];
  let projection = null;
  const runtime = {
    setProjection(value) {
      projection = value;
      calls.push(["projection", value]);
    },
    setTemporalWindow(value) {
      calls.push(["window", value]);
    },
    setContextRelationships(ids) {
      calls.push(["context:relationships", [...ids]]);
    },
    focusEntity(id) {
      calls.push(["focus:entity", id]);
    },
    focusOccurrence(id) {
      calls.push(["focus:occurrence", id]);
    },
    focusPlace(id) {
      calls.push(["focus:place", id]);
    },
    fitToContent() {
      calls.push(["fit:content"]);
      return true;
    },
    zoomToContent() {
      calls.push(["zoom:content"]);
      return true;
    },
    refresh() {
      calls.push(["refresh"]);
    },
    getRenderProjection() {
      return projection;
    },
    destroy() {
      calls.push(["destroy"]);
    },
  };

  return {
    calls,
    runtime,
    view: new WorldProjectionView(runtime),
    getProjection: () => projection,
  };
}

const model = {
  entities: [
    { id: "alice", name: "Alice", type: "person" },
    { id: "bob", name: "Bob", type: "person" },
    { id: "charlie", name: "Charlie", type: "person" },
  ],
  places: [
    {
      id: "stockholm",
      name: "Stockholm",
      geometry: { type: "Point", coordinates: [18.0686, 59.3293] },
      accuracyMeters: 25,
      attributes: {
        icon: "note",
        markerShape: "circle",
        style: { marker: { fillColor: "#111111", color: "#222222", weight: 1 } },
      },
      marker: {
        icon: "home",
        shape: "circle",
        fillColor: "#333333",
        color: "#444444",
        weight: 2,
      },
      mapStyle: {
        marker: { fillColor: "#555555", color: "#666666", weight: 3 },
      },
      style: {
        marker: {
          fillColor: "#123456",
          color: "#abcdef",
          weight: 4,
          size: 32,
        },
      },
      icon: "crown",
      markerShape: "square",
    },
    {
      id: "unknown-place",
      geometry: null,
    },
  ],
  relationships: [
    {
      id: "meeting",
      subjectId: "alice",
      objectId: "bob",
      predicate: "met",
      placeId: "stockholm",
      time: {
        type: "instant",
        start: { value: "2026-09-23T10:00:00Z" },
      },
      confidence: 1,
      attributes: {},
    },
    {
      id: "timeless",
      subjectId: "alice",
      objectId: "charlie",
      predicate: "knows",
      placeId: "unknown-place",
      time: null,
      confidence: 0.9,
      attributes: {},
    },
  ],
};

test("application model projects timed and timeless relationships into one world scene", () => {
  const { view, getProjection } = harness();

  view.setModel(model);

  const projection = getProjection();
  assert.deepEqual(
    projection.edges.map((edge) => edge.id),
    ["meeting", "timeless"],
  );
  assert.equal(
    projection.instances.filter((instance) => instance.canonicalId === "alice").length,
    1,
  );

  const aliceInstance = projection.instances.find((instance) => instance.canonicalId === "alice");
  assert.ok(aliceInstance);
  assert.deepEqual([...aliceInstance.occurrenceIds].sort(), ["meeting", "timeless"]);

  const meetingInstances = projection.instances.filter(
    (instance) => instance.occurrenceId === "meeting",
  );
  assert.ok(
    meetingInstances.every((instance) => instance.geographicAnchors[0]?.placeId === "stockholm"),
  );
  assert.deepEqual(meetingInstances[0].geographicAnchors[0]?.style?.marker, {
    fillColor: "#123456",
    color: "#abcdef",
    weight: 4,
    size: 32,
    icon: "crown",
    shape: "square",
  });

  const timelessInstances = projection.instances.filter(
    (instance) => instance.occurrenceId === "timeless",
  );
  assert.ok(timelessInstances.every((instance) => instance.geographicAnchors.length === 0));
});

test("timeline category does not override relationship action hue; node semantic style remains supported", () => {
  const { view, getProjection } = harness();
  view.setModel({
    ...model,
    categories: [{ id: "meeting-category", color: "#b42318" }],
    items: [
      {
        id: "meeting-item",
        categoryId: "meeting-category",
        tags: [{ label: "kinship", color: "not-a-color", hue: 118 }],
      },
    ],
    relationships: model.relationships.map((relationship) =>
      relationship.id === "meeting" ? { ...relationship, itemIds: ["meeting-item"] } : relationship,
    ),
  });

  const projection = getProjection();
  const meeting = projection.edges.find((edge) => edge.id === "meeting");
  assert.equal(
    meeting.style?.categoryColor,
    undefined,
    "category must not recolor a relationship action",
  );

  const expectedBorder = canonicalSemanticHueColor(118);
  for (const entityId of ["alice", "bob"]) {
    const instance = projection.instances.find((candidate) => candidate.canonicalId === entityId);
    assert.equal(
      instance?.style?.fillColor,
      canonicalSemanticHueColor("#b42318"),
      `${entityId} inherits category fill`,
    );
    assert.equal(instance?.style?.borderColor, expectedBorder, `${entityId} inherits tag border`);
  }
});

test("authored entity fill and border remain authoritative over occurrence semantics", () => {
  const { view, getProjection } = harness();
  view.setModel({
    ...model,
    entities: model.entities.map((entity) =>
      entity.id === "alice"
        ? {
            ...entity,
            attributes: {
              style: {
                fillColor: "#112233",
                borderColor: "#445566",
              },
            },
          }
        : entity,
    ),
    categories: [{ id: "meeting-category", color: "#b42318" }],
    items: [
      {
        id: "meeting-item",
        categoryId: "meeting-category",
        tags: [{ label: "kinship", hue: 118 }],
      },
    ],
    relationships: model.relationships.map((relationship) =>
      relationship.id === "meeting" ? { ...relationship, itemIds: ["meeting-item"] } : relationship,
    ),
  });

  const projection = getProjection();
  const alice = projection.instances.find((candidate) => candidate.canonicalId === "alice");
  const bob = projection.instances.find((candidate) => candidate.canonicalId === "bob");

  assert.equal(alice?.style?.fillColor, "#112233");
  assert.equal(alice?.style?.borderColor, "#445566");
  assert.equal(bob?.style?.fillColor, canonicalSemanticHueColor("#b42318"));
  assert.equal(bob?.style?.borderColor, canonicalSemanticHueColor(118));
});

test("secondary category hue supplies a semantic border when no tag hue is present", () => {
  const { view, getProjection } = harness();
  view.setModel({
    ...model,
    categories: [
      { id: "primary", color: "#b42318" },
      { id: "secondary", color: "#287a42" },
    ],
    items: [
      {
        id: "meeting-item",
        categoryId: "primary",
        categoryIds: ["primary", "secondary"],
      },
    ],
    relationships: model.relationships.map((relationship) =>
      relationship.id === "meeting" ? { ...relationship, itemIds: ["meeting-item"] } : relationship,
    ),
  });

  const bob = getProjection().instances.find((candidate) => candidate.canonicalId === "bob");
  assert.equal(bob?.style?.fillColor, canonicalSemanticHueColor("#b42318"));
  assert.equal(bob?.style?.borderColor, canonicalSemanticHueColor("#287a42"));
});

test("conflicting ambient occurrence hues do not arbitrarily recolor a shared entity", () => {
  const { view, getProjection } = harness();
  view.setModel({
    ...model,
    categories: [
      { id: "meeting-category", color: "#b42318" },
      { id: "timeless-category", color: "hsl(145 64% 50%)" },
    ],
    items: [
      { id: "meeting-item", categoryId: "meeting-category" },
      { id: "timeless-item", categoryId: "timeless-category" },
    ],
    relationships: model.relationships.map((relationship) =>
      relationship.id === "meeting"
        ? { ...relationship, itemIds: ["meeting-item"] }
        : { ...relationship, itemIds: ["timeless-item"] },
    ),
  });

  let projection = getProjection();
  const alice = projection.instances.find((candidate) => candidate.canonicalId === "alice");
  const bob = projection.instances.find((candidate) => candidate.canonicalId === "bob");
  const charlie = projection.instances.find((candidate) => candidate.canonicalId === "charlie");

  assert.equal(
    alice?.style,
    undefined,
    "shared entity keeps authored/type fallback on semantic conflict",
  );
  assert.equal(bob?.style?.fillColor, canonicalSemanticHueColor("#b42318"));
  assert.equal(
    charlie?.style?.fillColor,
    canonicalSemanticHueColor("hsl(145 64% 50%)"),
    "portable HSL category hue reaches World node semantics",
  );

  view.setFocus("timeless-item");
  projection = getProjection();
  const focusedAlice = projection.instances.find((candidate) => candidate.canonicalId === "alice");
  assert.equal(
    focusedAlice?.style?.fillColor,
    canonicalSemanticHueColor("hsl(145 64% 50%)"),
    "focused occurrence semantics resolve the otherwise ambiguous shared node",
  );
});

test("timeline window controls world activation through the shared temporal index", () => {
  const { view, getProjection } = harness();
  view.setModel(model);

  const start = Date.parse("2026-09-23T09:00:00Z");
  const end = Date.parse("2026-09-23T11:00:00Z");
  view.setWindow({ start, end });

  assert.deepEqual(
    getProjection().edges.map((edge) => edge.id),
    ["meeting", "timeless"],
  );

  view.setWindow({
    start: Date.parse("2026-09-24T09:00:00Z"),
    end: Date.parse("2026-09-24T11:00:00Z"),
  });

  assert.deepEqual(
    getProjection().edges.map((edge) => edge.id),
    ["timeless"],
  );
});

test("re-publishing an unchanged window does not re-render the world", () => {
  const { calls, view } = harness();
  view.setModel(model);
  const window = {
    start: Date.parse("2026-09-23T09:00:00Z"),
    end: Date.parse("2026-09-23T11:00:00Z"),
    activeOccurrenceIds: ["meeting"],
  };
  assert.equal(view.setWindow(window), true);
  const rendered = calls.length;

  // The timeline commits the same viewport again after a stationary tap.
  assert.equal(view.setWindow({ ...window, activeOccurrenceIds: ["meeting"] }), false);
  assert.equal(calls.length, rendered, "no projection or window push");

  assert.equal(view.setWindow({ ...window, activeOccurrenceIds: [] }), true);
  assert.equal(view.setWindow({ ...window, end: window.end + 1, activeOccurrenceIds: [] }), true);
  assert.equal(view.setWindow(null), true);
  assert.equal(view.setWindow(null), false);
});

test("timed projection receives viewport weight while timeless relationships stay fully active", () => {
  const { view, getProjection } = harness();
  view.setModel(model);
  view.setWindow({
    start: Date.parse("2026-09-23T09:00:00Z"),
    end: Date.parse("2026-09-23T11:00:00Z"),
  });

  const meeting = getProjection().edges.find((edge) => edge.id === "meeting");
  const timeless = getProjection().edges.find((edge) => edge.id === "timeless");

  assert.ok(meeting.temporalWeight > 0);
  assert.ok(meeting.temporalWeight <= 1);
  assert.equal(timeless.temporalWeight, 1);
});

test("focus resolves canonical entity relationship and place IDs through the world runtime", () => {
  const { calls, view } = harness();
  view.setModel(model);

  view.setFocus("alice");
  view.setFocus("meeting");
  view.setFocus("stockholm");

  assert.deepEqual(
    calls.filter(([name]) => name.startsWith("focus:")),
    [
      ["focus:entity", "alice"],
      ["focus:occurrence", "meeting"],
      ["focus:place", "stockholm"],
    ],
  );
});

test("timeline occurrence focus scopes and frames its related world nodes", () => {
  const { calls, view, getProjection } = harness();
  view.setModel({
    ...model,
    items: [{ id: "meeting-item" }],
    relationships: model.relationships.map((relationship) =>
      relationship.id === "meeting" ? { ...relationship, itemIds: ["meeting-item"] } : relationship,
    ),
  });

  view.setFocus("meeting-item");
  assert.equal(view.hasContext(), true);
  assert.deepEqual(
    getProjection().edges.map((edge) => edge.id),
    ["meeting"],
  );
  assert.deepEqual(
    calls.filter(([name]) => name === "context:relationships").at(-1),
    ["context:relationships", ["meeting"]],
    "focused timeline event publishes its related edge as presentation context",
  );
  assert.equal(view.zoomContext(), true);
  assert.equal(view.fitContext(), true);
  assert.deepEqual(calls.slice(-2), [["zoom:content"], ["fit:content"]]);

  view.setFocus(null);
  assert.deepEqual(
    getProjection().edges.map((edge) => edge.id),
    ["meeting", "timeless"],
  );
  assert.deepEqual(
    calls.filter(([name]) => name === "context:relationships").at(-1),
    ["context:relationships", []],
    "closing event focus clears active relationship presentation context",
  );
});

test("focused standalone occurrence keeps parent identity while emphasizing child topology", () => {
  const { calls, view, getProjection } = harness();
  view.setModel({
    ...model,
    items: [{ id: "meeting-item" }],
    relationships: model.relationships.map((relationship) =>
      relationship.id === "meeting" ? { ...relationship, itemIds: ["meeting-item"] } : relationship,
    ),
    occurrences: [
      {
        id: "meeting-item",
        time: { type: "instant", start: { value: "2026-09-23T10:00:00Z" } },
        participantContexts: [{ entityId: "alice" }, { entityId: "bob" }, { entityId: "charlie" }],
        relationshipIds: ["meeting"],
        confidence: 1,
        attributes: {},
      },
    ],
  });

  view.setFocus("meeting-item");

  assert.deepEqual(
    calls.filter(([name]) => name === "focus:occurrence").at(-1),
    ["focus:occurrence", "meeting-item"],
    "focus keeps the standalone canonical occurrence identity",
  );
  assert.deepEqual(
    getProjection().edges.map((edge) => edge.id),
    ["meeting"],
  );
  assert.deepEqual(
    getProjection().instances.map((instance) => instance.canonicalId),
    ["alice", "bob"],
  );
  assert.ok(
    getProjection().instances.every((instance) =>
      instance.occurrenceIds?.some((id) => String(id) === "meeting-item"),
    ),
  );
});

test("an event without edges keeps its recorded place without adding isolated entity nodes", () => {
  const { calls, view, getProjection } = harness();
  view.setModel({
    ...model,
    occurrences: [
      {
        id: "status",
        time: null,
        placeId: "stockholm",
        participantContexts: [{ entityId: "alice" }, { entityId: "charlie" }],
        relationshipIds: [],
      },
    ],
  });

  view.setFocus("status");
  assert.deepEqual(getProjection().edges, []);
  assert.deepEqual(getProjection().instances, []);
  assert.deepEqual(
    getProjection().placeAnchors.map((anchor) => anchor.placeId),
    ["stockholm"],
  );
  assert.deepEqual(calls.at(-1), ["focus:place", "stockholm"]);

  view.setFocus(null);
  assert.deepEqual(
    getProjection().edges.map((edge) => edge.id),
    ["meeting", "timeless"],
  );
  assert.deepEqual(
    getProjection().placeAnchors.map((anchor) => anchor.placeId),
    ["stockholm"],
  );
});

test("overview nodes inherit the highest authored significance of their active relationships", () => {
  const { view, getProjection } = harness();
  view.setModel({
    ...model,
    occurrences: [
      { id: "ordinary", relationshipIds: ["meeting"], attributes: { significance: 2 } },
      { id: "key", relationshipIds: ["timeless"], attributes: { significance: 5 } },
    ],
  });
  const weights = () =>
    Object.fromEntries(
      getProjection().instances.map((instance) => [instance.canonicalId, instance.visualWeight]),
    );

  assert.deepEqual(weights(), { alice: 1, bob: 0.4, charlie: 1 });
  view.setFocus("ordinary");
  assert.deepEqual(weights(), { alice: 1, bob: 1 });
});

test("one active timeline event can emphasize every related relationship without inventing selection", () => {
  const { calls, view, getProjection } = harness();
  view.setModel({
    ...model,
    items: [{ id: "shared-event" }],
    relationships: model.relationships.map((relationship) => ({
      ...relationship,
      itemIds: ["shared-event"],
    })),
  });

  view.setFocus("shared-event");

  assert.deepEqual(
    getProjection().edges.map((edge) => edge.id),
    ["meeting", "timeless"],
  );
  assert.deepEqual(
    calls.filter(([name]) => name === "context:relationships").at(-1),
    ["context:relationships", ["meeting", "timeless"]],
    "multi-edge events publish the full related edge set as presentation context",
  );
});

test("unlocated canonical places do not gain invented coordinates", () => {
  const { view, getProjection } = harness();
  view.setModel(model);

  const timeless = getProjection().instances.filter(
    (instance) => instance.occurrenceId === "timeless",
  );

  assert.ok(timeless.every((instance) => instance.geographicAnchors.length === 0));
});

test("presentation and refresh compatibility methods preserve the current app-facing surface", () => {
  const { calls, view } = harness();

  view.setPresentationMode(true);
  assert.equal(view.isPresentationMode(), true);

  view.refreshLayout();
  assert.deepEqual(calls.at(-1), ["refresh"]);

  view.destroy();
  assert.deepEqual(calls.at(-1), ["destroy"]);
});

test("application presentation names survive into renderer-neutral world records", () => {
  const { view, getProjection } = harness();
  view.setModel(model);

  const projection = getProjection();
  const alice = projection.instances.find((instance) => instance.canonicalId === "alice");
  const meeting = projection.edges.find((edge) => edge.id === "meeting");
  const stockholm = projection.instances.find((instance) => instance.occurrenceId === "meeting")
    ?.geographicAnchors[0];

  assert.equal(alice.label, "Alice");
  assert.equal(alice.kind, "person");
  assert.equal(meeting.label, "met");
  assert.equal(stockholm.label, "Stockholm");
});

test("model revisions prune retained relationship identities using full canonical membership", () => {
  const { view, runtime } = harness();
  const memberships = [];
  runtime.pruneRelationshipRows = (ids) => memberships.push([...ids].sort());
  view.setModel(model);
  assert.deepEqual(memberships.at(-1), ["meeting", "timeless"]);
  view.setModel({ ...model, relationships: [model.relationships[0]] });
  assert.deepEqual(memberships.at(-1), ["meeting"]);
  view.destroy();
});
