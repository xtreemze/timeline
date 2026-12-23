import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

await import("../site/interchange-adapter-shim.ts");

const adapter = globalThis.TimelineInterchangeAdapter;

test("imports external interchange events, periods, and groups", () => {
  const imported = adapter.importData({
    title: "Imported history",
    groups: [{ id: 7, name: "Research", color: "#123456", description: "Vendor group metadata" }],
    events: [
      {
        id: 10,
        title: "Point event",
        date: "2026-09-19T10:30:45Z",
        group: 7,
        media: [{ type: "image", url: "https://example.test/image.jpg" }],
        vendorFlag: true,
      },
    ],
    periods: [
      {
        id: 11,
        name: "Period",
        start: "2026-09-20",
        end: "2026-09-22",
        groupId: 7,
        comments: [{ text: "kept" }],
      },
    ],
  });

  assert.equal(imported.timeline.title, "Imported history");
  assert.equal(imported.timeline.items.length, 2);
  assert.equal(imported.timeline.categories.length, 1);
  assert.equal(imported.timeline.items[0].kind, "event");
  assert.equal(imported.timeline.items[0].start, "2026-09-19T10:30");
  assert.equal(imported.timeline.items[1].kind, "range");
  assert.equal(imported.timeline.items[1].end, "2026-09-22");
  assert.equal(imported.timeline.items[0].extensions.externalInterchange.raw.vendorFlag, true);
  assert.equal(imported.timeline.items[1].extensions.externalInterchange.comments[0].text, "kept");
  assert.ok(imported.warnings.some((warning) => warning.includes("minute precision")));
});

test("recognizes common generic items and numeric timestamps", () => {
  const imported = adapter.importData({
    format: "external interchange",
    categories: [{ id: "a", name: "A" }],
    items: [
      { id: "x", title: "Instant", timestamp: 0, category: "a" },
      { id: "y", title: "Range", from: 60, to: 120, category: "a" },
    ],
  });

  assert.equal(imported.timeline.items[0].start, "1970-01-01T00:00");
  assert.equal(imported.timeline.items[1].kind, "range");
  assert.equal(imported.timeline.items[1].end, "1970-01-01T00:02");
});

test("exports event/period/group structures and round-trips source extensions", () => {
  const imported = adapter.importData({
    title: "Round trip",
    groups: [{ id: "g1", name: "Group", color: "#abcdef", vendorGroup: 9 }],
    events: [{ id: "e1", title: "Event", date: "2026-01-02", group: "g1", vendorField: "keep" }],
    periods: [{ id: "p1", title: "Period", start: "2026-01-03", end: "2026-01-04", group: "g1" }],
  });

  imported.timeline.stories = [{ id: "s1", title: "Story", description: "", itemIds: ["ext-e1"] }];
  imported.timeline.entities = [
    { id: "person-a", type: "person", name: "A" },
    { id: "person-b", type: "person", name: "B" },
  ];
  imported.timeline.places = [
    {
      id: "place-a",
      name: "Example Place",
      geometry: { type: "Point", coordinates: [18.0686, 59.3293] },
      radiusMeters: 100,
      icon: "place",
      markerShape: "pin",
    },
  ];
  imported.timeline.relationships = [
    {
      id: "rel-a",
      subjectId: "person-a",
      objectId: "person-b",
      predicate: "witnessed",
      placeId: "place-a",
      itemIds: ["ext-e1"],
      initialState: "inactive",
    },
  ];
  imported.timeline.items[0].media = [
    {
      src: "https://example.test/photo.jpg",
      alt: "Example photo",
      caption: "Preserved media",
    },
  ];
  imported.timeline.items[0].tags = [
    {
      label: "Evidence",
      icon: "evidence",
      hue: 145,
    },
  ];
  imported.timeline.items[0].presentation = { variant: "evidence-dossier" };
  imported.timeline.items[0].relationChanges = [
    {
      relationshipId: "rel-a",
      operation: "update",
      predicate: "authorized",
      role: "approver",
      properties: { status: "approved" },
    },
  ];
  imported.timeline.items[0].evidenceIds = ["evidence-a"];
  imported.timeline.reasoning = {
    observations: [{ id: "obs-1", text: "Observed event", evidenceIds: ["evidence-a"] }],
    assertions: [{ id: "assert-1", text: "The event occurred.", inputIds: ["obs-1"] }],
    claims: [{ id: "claim-1", text: "Case claim", assertionIds: ["assert-1"] }],
    theses: [{ id: "thesis-1", text: "Case thesis", claimIds: ["claim-1"] }],
  };
  imported.timeline.evidence = [
    {
      id: "evidence-a",
      type: "pdf",
      title: "Exhibit A",
      sourceName: "Case file",
      url: "",
      note: "Supports the event.",
      publishedAt: "2026-01-02",
      file: {
        blobKey: "evidence:evidence-a",
        name: "exhibit-a.pdf",
        mimeType: "application/pdf",
        size: 4096,
      },
    },
  ];
  const exported = adapter.exportData(imported.timeline);

  assert.equal(exported.events.length, 1);
  assert.equal(exported.periods.length, 1);
  assert.equal(exported.groups.length, 1);
  assert.equal(exported.events[0].vendorField, "keep");
  assert.equal(exported.groups[0].vendorGroup, 9);
  assert.equal(exported._timeline.format, "timeline-interchange");
  assert.equal(exported._timeline.stories.length, 1);
  assert.equal(exported._timeline.entities.length, 2);
  assert.equal(exported._timeline.places.length, 1);
  assert.equal(exported._timeline.relationships.length, 1);
  assert.equal(exported._timeline.evidence.length, 1);
  assert.equal(exported._timeline.reasoning.theses[0].id, "thesis-1");
  assert.equal(exported.events[0].media[0].url, "https://example.test/photo.jpg");
  assert.equal(exported.events[0].tags[0].icon, "evidence");
  assert.equal(exported.events[0].presentation.variant, "evidence-dossier");
  assert.equal(exported.events[0].relationChanges[0].operation, "update");
  assert.equal(exported._timeline.relationships[0].initialState, "inactive");
  assert.deepEqual(exported._timeline.relationships[0].itemIds, ["ext-e1"]);
  assert.equal(exported._timeline.relationships[0].placeId, "place-a");
  assert.equal(exported._timeline.places[0].markerShape, "pin");
  assert.deepEqual(exported.events[0].evidenceIds, ["evidence-a"]);

  const reimported = adapter.importData(exported);
  assert.equal(reimported.timeline.entities.length, 2);
  assert.equal(reimported.timeline.places.length, 1);
  assert.equal(reimported.timeline.relationships.length, 1);
  assert.equal(reimported.timeline.evidence.length, 1);
  assert.equal(reimported.timeline.reasoning.claims[0].id, "claim-1");
  assert.equal(reimported.timeline.items[0].media[0].url, "https://example.test/photo.jpg");
  assert.equal(reimported.timeline.items[0].tags[0].hue, 145);
  assert.equal(reimported.timeline.items[0].presentation.variant, "evidence-dossier");
  assert.equal(reimported.timeline.items[0].relationChanges[0].relationshipId, "rel-a");
  assert.equal(reimported.timeline.relationships[0].initialState, "inactive");
  assert.equal(reimported.timeline.relationships[0].placeId, "place-a");
  assert.deepEqual(reimported.timeline.items[0].evidenceIds, ["evidence-a"]);
});

test("publishes a JSON Schema and documents the vendor-schema boundary", async () => {
  const [schemaText, docs] = await Promise.all([
    readFile(new URL("../schemas/interchange-v1.schema.json", import.meta.url), "utf8"),
    readFile(new URL("../docs/INTERCHANGE.md", import.meta.url), "utf8"),
  ]);
  const schema = JSON.parse(schemaText);
  assert.equal(schema.properties._timeline.properties.format.const, "timeline-interchange");
  assert.equal(schema.properties._timeline.properties.reasoning.type, "object");
  assert.equal(schema.properties._timeline.properties.places.type, "array");
  assert.match(docs, /vendor-neutral/i);
});

test("legacy Timeline interchange can emit canonical Lūm interchange without re-keying graph-rich stories", () => {
  const legacy = {
    title: "Legacy story",
    groups: [{ id: "cat-a", name: "Category A", color: "#123456" }],
    events: [{ id: "occ-a", title: "Warning", date: "2026-01-02", group: "cat-a" }],
    _timeline: {
      format: "timeline-interchange",
      schemaVersion: 1,
      generatedBy: "fixture",
      canonicalVersion: 2,
      stories: [{ id: "story-a", title: "Story A", description: "", itemIds: ["ext-occ-a"] }],
      entities: [
        {
          id: "alice",
          type: "person",
          name: "Alice",
          alternateNames: [],
          sourceIds: [],
          attributes: {},
        },
        {
          id: "bob",
          type: "person",
          name: "Bob",
          alternateNames: [],
          sourceIds: [],
          attributes: {},
        },
      ],
      places: [],
      relationships: [
        {
          id: "rel-a",
          subjectId: "alice",
          objectId: "bob",
          predicate: "warns",
          itemIds: ["ext-occ-a"],
          sourceIds: [],
          confidence: 1,
          time: null,
          attributes: {},
        },
      ],
      evidence: [],
      reasoning: {},
    },
  };

  const converted = adapter.toLumInterchange(legacy, {
    projectKey: "legacy-story",
    savedAt: "2026-09-28T10:30:00.000Z",
  });
  const parsed = JSON.parse(converted.serialized);
  assert.equal(parsed.format, "lum-project");
  assert.equal(parsed.interchangeVersion, 1);
  assert.equal(parsed.projectKey, "legacy-story");
  assert.deepEqual(
    parsed.project.entities.map((entity) => entity.id),
    ["alice", "bob"],
  );
  assert.deepEqual(
    parsed.project.relationships.map((relationship) => relationship.id),
    ["rel-a"],
  );
  assert.deepEqual(
    parsed.project.occurrences.map((occurrence) => occurrence.id),
    ["ext-occ-a"],
  );
  assert.deepEqual(
    parsed.project.stories.map((story) => story.id),
    ["story-a"],
  );
  assert.equal(converted.validation.valid, true);
});

test("legacy canonical bridge merges multiple stories without duplicating shared canonical records", () => {
  const timeline = {
    version: 2,
    title: "Two stories",
    categories: [{ id: "cat-a", name: "A", color: "#123456" }],
    items: [
      {
        id: "occ-a",
        kind: "event",
        start: "2026-01-01",
        end: null,
        title: "A",
        description: "",
        categoryId: "cat-a",
        evidenceIds: [],
      },
      {
        id: "occ-b",
        kind: "event",
        start: "2026-01-02",
        end: null,
        title: "B",
        description: "",
        categoryId: "cat-a",
        evidenceIds: [],
      },
    ],
    stories: [
      { id: "story-a", title: "A", itemIds: ["occ-a"] },
      { id: "story-b", title: "B", itemIds: ["occ-b"] },
    ],
    entities: [
      {
        id: "alice",
        type: "person",
        name: "Alice",
        alternateNames: [],
        sourceIds: [],
        attributes: {},
      },
      { id: "bob", type: "person", name: "Bob", alternateNames: [], sourceIds: [], attributes: {} },
    ],
    places: [],
    relationships: [
      {
        id: "rel-a",
        subjectId: "alice",
        objectId: "bob",
        predicate: "warns",
        itemIds: ["occ-a"],
        sourceIds: [],
        confidence: 1,
        time: null,
        attributes: {},
      },
      {
        id: "rel-b",
        subjectId: "bob",
        objectId: "alice",
        predicate: "answers",
        itemIds: ["occ-b"],
        sourceIds: [],
        confidence: 1,
        time: null,
        attributes: {},
      },
    ],
    evidence: [],
    reasoning: {},
  };

  const converted = adapter.timelineToLumInterchange(timeline, {
    projectKey: "two-stories",
    savedAt: "2026-09-28T10:31:00.000Z",
  });
  const project = JSON.parse(converted.serialized).project;
  assert.deepEqual(
    project.entities.map((entity) => entity.id),
    ["alice", "bob"],
  );
  assert.deepEqual(
    project.stories.map((story) => story.id),
    ["story-a", "story-b"],
  );
  assert.deepEqual(
    project.occurrences.map((occurrence) => occurrence.id),
    ["occ-a", "occ-b"],
  );

  const duplicate = structuredClone(timeline);
  duplicate.stories[1].id = "story-a";
  // With no second relationship to trigger the dropped-relationship guard,
  // the old bridge compiled the first story twice and silently lost occ-b.
  duplicate.relationships.pop();
  assert.throws(
    () =>
      adapter.timelineToLumInterchange(duplicate, {
        projectKey: "duplicate-story",
        savedAt: "2026-09-28T10:31:00.000Z",
      }),
    /duplicate legacy story ID/i,
  );

  const malformed = structuredClone(timeline);
  malformed.stories[1].itemIds = ["occ-b", 42];
  assert.throws(
    () =>
      adapter.timelineToLumInterchange(malformed, {
        projectKey: "malformed-story",
        savedAt: "2026-09-28T10:31:00.000Z",
      }),
    /legacy story.*itemIds/i,
  );
});

test("legacy canonical bridge fails closed instead of inventing actors for generic chronology", () => {
  assert.throws(
    () =>
      adapter.toLumInterchange(
        {
          title: "Generic chronology",
          events: [{ id: "e1", title: "Something happened", date: "2026-01-01" }],
        },
        {
          projectKey: "generic",
          savedAt: "2026-09-28T10:32:00.000Z",
        },
      ),
    /cannot become canonical Lūm|story|participant|relationship/i,
  );
});

test("legacy canonical bridge rejects timeline items omitted from every story instead of dropping them", () => {
  const timeline = {
    version: 2,
    title: "Uncovered item",
    categories: [{ id: "cat-a", name: "A", color: "#123456" }],
    items: [
      {
        id: "covered",
        kind: "event",
        start: "2026-01-01",
        end: null,
        title: "Covered",
        description: "",
        categoryId: "cat-a",
        evidenceIds: [],
      },
      {
        id: "orphan",
        kind: "event",
        start: "2026-01-02",
        end: null,
        title: "Orphan",
        description: "",
        categoryId: "cat-a",
        evidenceIds: [],
      },
    ],
    stories: [{ id: "story-a", title: "A", itemIds: ["covered"] }],
    entities: [
      {
        id: "alice",
        type: "person",
        name: "Alice",
        alternateNames: [],
        sourceIds: [],
        attributes: {},
      },
      { id: "bob", type: "person", name: "Bob", alternateNames: [], sourceIds: [], attributes: {} },
    ],
    relationships: [
      {
        id: "rel-a",
        subjectId: "alice",
        objectId: "bob",
        predicate: "warns",
        itemIds: ["covered"],
        sourceIds: [],
        confidence: 1,
        time: null,
        attributes: {},
      },
    ],
    places: [],
    evidence: [],
    reasoning: {},
  };
  assert.throws(
    () =>
      adapter.timelineToLumInterchange(timeline, {
        projectKey: "uncovered",
        savedAt: "2026-09-28T10:33:00.000Z",
      }),
    /not owned by any story/i,
  );
});

function canonicalEnvelopeFixture() {
  return {
    $schema: "https://xtreemze.github.io/timeline/schemas/lum-project-v1.schema.json",
    format: "lum-project",
    interchangeVersion: 1,
    schemaVersion: 3,
    projectKey: "fixture-case",
    revision: 4,
    savedAt: "2026-12-12T10:00:00.000Z",
    project: {
      schemaVersion: 3,
      entities: [
        {
          id: "ent-a",
          type: "person",
          name: "Ana",
          alternateNames: [],
          sourceIds: [],
          attributes: {},
        },
        {
          id: "ent-b",
          type: "organization",
          name: "Agency",
          alternateNames: [],
          sourceIds: [],
          attributes: {},
        },
      ],
      relationships: [
        {
          id: "rel-notice",
          subjectId: "ent-b",
          predicate: "notified",
          objectId: "ent-a",
          time: { type: "instant", start: { value: "2026-03-02", precision: "day" }, end: null },
          itemIds: [],
          sourceIds: ["src-letter"],
          confidence: null,
          attributes: { description: "Agency sent a notice.", categoryId: "notice" },
        },
      ],
      occurrences: [
        {
          id: "occ-meeting",
          title: "Meeting held",
          time: {
            type: "interval",
            start: { value: "2026-03-01", precision: "day" },
            end: { value: "2026-03-03", precision: "day" },
          },
          participantContexts: [{ entityId: "ent-a" }, { entityId: "ent-b" }],
          relationshipIds: [],
          sourceIds: ["src-letter"],
          confidence: 0.5,
          attributes: { description: "Two-day meeting.", categoryId: "notice" },
        },
      ],
      places: [],
      sources: [
        {
          id: "src-letter",
          title: "Letter",
          kind: "official-record",
          sourceName: "Agency",
          attributes: {},
        },
      ],
      categories: [{ id: "notice", name: "Notices", color: "#2563EB", attributes: {} }],
      stories: [
        {
          id: "story-case",
          title: "Fixture case",
          description: "Synthetic fixture.",
          occurrenceIds: ["occ-meeting", "rel-notice"],
          placeIds: [],
          attributes: {},
        },
      ],
    },
  };
}

test("recognizes canonical Lūm project envelopes so Open project does not treat them as legacy timelines", () => {
  assert.equal(adapter.isLumProjectInterchange(canonicalEnvelopeFixture()), true);
  assert.equal(adapter.isLumProjectInterchange({ items: [], stories: [] }), false);
  assert.equal(adapter.isLumProjectInterchange(null), false);
});

test("opens a canonical Lūm project envelope as a workspace timeline without losing records", () => {
  const { timeline, warnings } = adapter.lumInterchangeToTimeline(canonicalEnvelopeFixture());
  assert.deepEqual(warnings, []);
  assert.equal(timeline.title, "Fixture case");
  assert.deepEqual(
    timeline.items.map((item) => item.id),
    ["occ-meeting", "rel-notice-occurrence"],
  );
  const meeting = timeline.items[0];
  assert.equal(meeting.kind, "range");
  assert.equal(meeting.start, "2026-03-01");
  assert.equal(meeting.end, "2026-03-03");
  assert.equal(meeting.description, "Two-day meeting.");
  assert.equal(meeting.categoryId, "notice");
  assert.deepEqual(meeting.evidenceIds, ["src-letter"]);
  assert.equal(meeting.confidence, 0.5);

  const notice = timeline.items[1];
  assert.equal(notice.kind, "event");
  assert.equal(notice.title, "Agency notified Ana");
  assert.equal(notice.start, "2026-03-02");

  const relationship = timeline.relationships.find((record) => record.id === "rel-notice");
  assert.deepEqual(relationship.itemIds, ["rel-notice-occurrence"]);
  assert.deepEqual(
    timeline.evidence.map((record) => [record.id, record.type, record.title]),
    [["src-letter", "official-record", "Letter"]],
  );
  assert.deepEqual(timeline.stories[0].itemIds, ["occ-meeting", "rel-notice-occurrence"]);
  assert.deepEqual(
    timeline.entities.map((entity) => entity.id),
    ["ent-a", "ent-b"],
  );
  assert.equal(timeline.categories[0].id, "notice");
});

test("rejects an invalid canonical Lūm envelope instead of producing an empty timeline", () => {
  const broken = canonicalEnvelopeFixture();
  broken.project.relationships[0].objectId = "ent-missing";
  assert.throws(() => adapter.lumInterchangeToTimeline(broken), /ent-missing|invalid|unknown/i);
});

test("opening a canonical envelope keeps participant-only entities out of the relationship graph with a warning", () => {
  const fixture = canonicalEnvelopeFixture();
  fixture.project.entities.push({
    id: "ent-carrier",
    type: "organization",
    name: "Carrier",
    alternateNames: [],
    sourceIds: [],
    attributes: {},
  });
  fixture.project.occurrences[0].participantContexts.push({ entityId: "ent-carrier" });
  const { timeline, warnings } = adapter.lumInterchangeToTimeline(fixture);
  assert.deepEqual(
    timeline.entities.map((entity) => entity.id),
    ["ent-a", "ent-b"],
  );
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /ent-carrier/);
  assert.deepEqual(timeline.extensions.lumProject.participantOnlyEntities, [
    { id: "ent-carrier", name: "Carrier", occurrenceIds: ["occ-meeting"] },
  ]);
});

test("assessments on an occurrence survive import onto the timeline item", () => {
  const assessments = [
    {
      id: "h1",
      kind: "hypothesis",
      name: "Debt motive",
      text: "Possible debt dispute.",
      sourceIds: ["src-letter"],
    },
  ];
  const envelope = canonicalEnvelopeFixture();
  envelope.project.occurrences[0].attributes.assessments = assessments;
  const { timeline } = adapter.lumInterchangeToTimeline(envelope);
  assert.deepEqual(timeline.items[0].assessments, assessments);
});

test("a date note on an occurrence survives import onto the timeline item", () => {
  const envelope = canonicalEnvelopeFixture();
  envelope.project.occurrences[0].attributes.dateNote = "Start date confirmed in two sources.";
  const { timeline } = adapter.lumInterchangeToTimeline(envelope);
  assert.equal(timeline.items[0].dateNote, "Start date confirmed in two sources.");
});

test("opening a canonical envelope carries an event's significance and moments onto its timeline item", () => {
  const fixture = canonicalEnvelopeFixture();
  const moment = {
    id: "occ-meeting-m1",
    name: "Opening",
    time: { type: "instant", start: { value: "2026-03-01", precision: "day" }, end: null },
  };
  fixture.project.occurrences[0].attributes = {
    ...fixture.project.occurrences[0].attributes,
    significance: 4,
    moments: [moment],
  };
  const { timeline } = adapter.lumInterchangeToTimeline(fixture);
  const meeting = timeline.items.find((item) => item.id === "occ-meeting");
  assert.deepEqual(meeting.extensions.eventComposition, { significance: 4, moments: [moment] });
  const plain = timeline.items.find((item) => item.id === "rel-notice-occurrence");
  assert.equal(plain.extensions.eventComposition, undefined);
});

test("an occurrence with no relationship keeps its own place and participants so the map can still show it", () => {
  const fixture = canonicalEnvelopeFixture();
  fixture.project.places.push({
    id: "pl-hall",
    name: "Hall",
    geometry: { type: "Point", coordinates: [10, 20] },
    sourceIds: [],
    attributes: {},
  });
  fixture.project.occurrences[0].placeId = "pl-hall";
  const { timeline } = adapter.lumInterchangeToTimeline(fixture);
  const meeting = timeline.items.find((item) => item.id === "occ-meeting");
  assert.equal(meeting.extensions.lumProject.placeId, "pl-hall");
  assert.deepEqual(meeting.extensions.lumProject.participantEntityIds, ["ent-a", "ent-b"]);
  const notice = timeline.items.find((item) => item.id === "rel-notice-occurrence");
  assert.equal(notice.extensions.lumProject.placeId, undefined);
});

test("opening a canonical envelope carries authored clustering onto its timeline items", () => {
  const fixture = canonicalEnvelopeFixture();
  fixture.project.occurrences[0].attributes = {
    ...fixture.project.occurrences[0].attributes,
    cluster: "meeting-days",
    clusterLead: true,
    clusterLabel: "Meeting days",
    partOf: undefined,
  };
  fixture.project.occurrences.push({
    ...fixture.project.occurrences[0],
    id: "occ-meeting-two",
    attributes: { cluster: "meeting-days" },
  });
  const { timeline } = adapter.lumInterchangeToTimeline(fixture);
  const meeting = timeline.items.find((item) => item.id === "occ-meeting");
  assert.deepEqual(meeting.extensions.eventComposition, {
    cluster: "meeting-days",
    clusterLead: true,
    clusterLabel: "Meeting days",
  });
});
