import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { occurrenceDateLabel, occurrenceReaderModel } from "../site/occurrence-reader.ts";
import { readingModeEnabled, setEditingEnabled } from "../site/reading-mode.ts";

const state = {
  categories: [{ id: "violence", name: "Kidnappings, killings and attacks", color: "#B91C1C" }],
  places: [{ id: "teg", name: "Tegucigalpa" }],
  entities: [
    { id: "rsu", name: "RSU" },
    { id: "marta", name: "Marta Almeida Duarte" },
  ],
  relationships: [
    {
      id: "r1",
      subjectId: "rsu",
      objectId: "marta",
      predicate: "rescues",
      placeId: "teg",
      itemIds: ["e1"],
    },
  ],
};

const item = {
  id: "e1",
  kind: "event",
  start: "2012-05-04",
  time: { type: "instant", start: { value: "2012-05-04", precision: "day" }, end: null },
  title: "RSU releases Marta at Riverbend",
  description: "Released in a house search.\n\nDate note: verify.",
  categoryId: "violence",
  tags: [{ label: "Release", icon: "gate", hue: 0 }],
  evidenceIds: ["E-0017"],
  media: [
    {
      src: "data:image/png;base64,AAAA",
      alt: "Front page",
      caption: "The Daily Ledger, 6 May 2012",
    },
  ],
};

test("reader model gathers what a reader needs, with no editing affordance", () => {
  const model = occurrenceReaderModel(item, state);
  assert.equal(model.title, "RSU releases Marta at Riverbend");
  assert.equal(model.dateLabel, "4 May 2012");
  assert.equal(model.placeName, "Tegucigalpa");
  assert.deepEqual(model.category, { name: "Kidnappings, killings and attacks", color: "#B91C1C" });
  assert.deepEqual(model.tags, ["Release"]);
  assert.deepEqual(model.paragraphs, ["Released in a house search.", "Date note: verify."]);
  assert.deepEqual(model.facts, [
    { relationshipId: "r1", text: "RSU rescues Marta Almeida Duarte", sourceIds: [] },
  ]);
  assert.deepEqual(model.sources, ["E-0017"]);
  assert.equal(model.media.length, 1);
});

test("date labels follow the recorded precision and ranges", () => {
  assert.equal(
    occurrenceDateLabel({ start: "2012", time: { start: { value: "2012", precision: "year" } } }),
    "2012",
  );
  assert.equal(
    occurrenceDateLabel({
      start: "2022-09",
      time: { start: { value: "2022-09", precision: "month" } },
    }),
    "September 2022",
  );
  assert.equal(
    occurrenceDateLabel({
      kind: "range",
      start: "2025-06-30",
      end: "2025-08-02",
      time: {
        start: { value: "2025-06-30", precision: "day" },
        end: { value: "2025-08-02", precision: "day" },
      },
    }),
    "30 June 2025 – 2 August 2025",
  );
});

test("an occurrence with no place falls back to an item-level place", () => {
  const model = occurrenceReaderModel(
    { ...item, id: "lonely", placeId: "teg" },
    { ...state, relationships: [] },
  );
  assert.equal(model.placeName, "Tegucigalpa");
  assert.deepEqual(model.facts, []);
});

test("reading mode is on until editing is explicitly turned on", () => {
  const store = new Map();
  const storage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  };
  assert.equal(readingModeEnabled(storage), true);
  setEditingEnabled(storage, true);
  assert.equal(readingModeEnabled(storage), false);
  setEditingEnabled(storage, false);
  assert.equal(readingModeEnabled(storage), true);
  assert.equal(readingModeEnabled(null), true, "no storage still starts in reading mode");
});

test("reader preserves intraday chronology and recorded fractional precision", () => {
  assert.equal(
    occurrenceDateLabel({
      time: {
        start: { value: "2025-06-30T09:15", precision: "minute" },
        end: { value: "2025-06-30T11:31", precision: "minute" },
      },
    }),
    "30 June 2025, 09:15 – 30 June 2025, 11:31",
  );
  assert.equal(
    occurrenceDateLabel({
      time: { start: { value: "2025-06-30T11:31:42.123Z", precision: "millisecond" } },
    }),
    "30 June 2025, 11:31:42.123Z",
  );
});

test("reader model names precision weaknesses so a reader can see them", async () => {
  const clean = occurrenceReaderModel(item, state);
  assert.equal(clean.precisionNote, "");
  const weak = occurrenceReaderModel(
    {
      ...item,
      time: {
        type: "instant",
        start: { value: "2011-08", precision: "month", certainty: "approximate" },
        end: null,
      },
      evidenceIds: [],
    },
    state,
  );
  assert.equal(
    weak.precisionNote,
    "Date coarser than a day; Approximate date; No event source attached",
  );
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../site/occurrence-reader.ts", import.meta.url), "utf8");
  assert.match(source, /occurrence-reader-precision/);
  assert.match(source, /createIcon\("search"/);
});

test("facts stay in the main body; assessments become labelled sections below", () => {
  const model = occurrenceReaderModel(
    {
      ...item,
      assessments: [
        {
          id: "h1",
          kind: "hypothesis",
          name: "Debt motive",
          text: "A debt dispute.",
          by: "Analyst",
          sourceIds: ["E-0017"],
        },
        {
          id: "f1",
          kind: "finding",
          name: "Court ruling",
          text: "Held responsible.",
          by: "Court",
          sourceIds: ["E-0017"],
        },
        {
          id: "o1",
          kind: "outcome",
          name: "Sentence",
          text: "10 years.",
          by: "Court",
          enforced: false,
          enforcement: "not carried out",
          sourceIds: [],
        },
      ],
    },
    state,
  );
  assert.deepEqual(
    model.assessmentSections.map((s) => s.title),
    ["Hypotheses and inferences", "Findings", "Outcomes"],
  );
  assert.deepEqual(model.paragraphs, ["Released in a house search.", "Date note: verify."]);
  const outcome = model.assessmentSections[2].items[0];
  assert.equal(outcome.statusLabel, "Authority finding");
  assert.equal(outcome.enforcementLabel, "Not carried out");
  assert.equal(model.assessmentSections[0].items[0].statusLabel, "Hypothesis");
});

test("an event without assessments has no assessment sections", () => {
  assert.deepEqual(occurrenceReaderModel(item, state).assessmentSections, []);
});

test("assessments render as labelled, text-only sections", async () => {
  const { renderOccurrenceReader } = await import("../site/occurrence-reader.ts");
  const children = [];
  const make = (tag) => {
    const node = {
      tag,
      className: "",
      textContent: "",
      children: [],
      attrs: {},
      append(...n) {
        this.children.push(...n);
      },
      replaceChildren(...n) {
        this.children = n;
      },
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      style: { setProperty() {} },
    };
    return node;
  };
  const body = {
    ownerDocument: { createElement: make },
    replaceChildren() {
      children.length = 0;
    },
    append(...n) {
      children.push(...n);
    },
  };
  const model = occurrenceReaderModel(
    {
      ...item,
      assessments: [
        {
          id: "h1",
          kind: "hypothesis",
          name: "Debt motive",
          text: "<b>x</b>",
          sourceIds: ["E-0017"],
        },
      ],
    },
    state,
  );
  renderOccurrenceReader(body, model);
  const section = children.find((c) => c.className === "occurrence-reader-assessments");
  assert.ok(section, "assessment section rendered");
  assert.equal(section.attrs["data-epistemic"], "reasoning");
  assert.ok(JSON.stringify(section).includes("<b>x</b>"), "markup is shown as text, not parsed");
});

test("reader retains relationship-scoped provenance without promoting it to event evidence", async () => {
  const occurrence = { id: "event-a", evidenceIds: ["event-source"] };
  const graph = {
    entities: [
      { id: "a", name: "Alice" },
      { id: "b", name: "Bob" },
    ],
    relationships: [
      {
        id: "r-a",
        subjectId: "a",
        predicate: "contacts",
        objectId: "b",
        itemIds: ["event-a"],
        sourceIds: ["source-a", "source-a", "missing-source"],
      },
      {
        id: "r-b",
        subjectId: "a",
        predicate: "meets",
        objectId: "b",
        itemIds: ["event-a"],
        sourceIds: ["source-b"],
      },
      { id: "r-c", subjectId: "b", predicate: "contacts", objectId: "a", itemIds: ["event-a"] },
      {
        id: "r-other",
        subjectId: "b",
        predicate: "meets",
        objectId: "a",
        itemIds: ["event-b"],
        sourceIds: ["unrelated-source"],
      },
    ],
  };
  const before = structuredClone(graph);
  const model = occurrenceReaderModel(occurrence, graph);
  assert.deepEqual(model.facts, [
    {
      relationshipId: "r-a",
      text: "Alice contacts Bob",
      sourceIds: ["source-a", "missing-source"],
    },
    { relationshipId: "r-b", text: "Alice meets Bob", sourceIds: ["source-b"] },
    { relationshipId: "r-c", text: "Bob contacts Alice", sourceIds: [] },
  ]);
  assert.deepEqual(model.sources, ["event-source"]);
  assert.equal(
    occurrenceReaderModel({ ...occurrence, evidenceIds: [] }, graph).precisionNote,
    "No event source attached",
  );
  assert.deepEqual(graph, before);

  const { renderOccurrenceReader } = await import("../site/occurrence-reader.ts");
  const make = (tag) => ({
    tag,
    className: "",
    textContent: "",
    children: [],
    attrs: {},
    append(...nodes) {
      this.children.push(...nodes);
    },
    replaceChildren(...nodes) {
      this.children = nodes;
    },
    setAttribute(key, value) {
      this.attrs[key] = value;
    },
  });
  const body = { ...make("body"), ownerDocument: { createElement: make } };
  renderOccurrenceReader(body, model);
  const facts = body.children.find((node) => node.className === "occurrence-reader-facts");
  assert.deepEqual(
    facts.children.map((row) => row.attrs["data-relationship-id"]),
    ["r-a", "r-b", "r-c"],
  );
  assert.deepEqual(
    facts.children.map((row) => row.children[1].textContent),
    [
      "Relationship sources: source-a, missing-source",
      "Relationship sources: source-b",
      "No relationship source attached",
    ],
  );
  assert.equal(
    body.children.find((node) => node.className === "occurrence-reader-sources").textContent,
    "Event sources: event-source",
  );
});

test("reader resolves safe links only for evidence cited in the occurrence", () => {
  const model = occurrenceReaderModel(
    { ...item, evidenceIds: ["pdf-a", "image-b", "unsafe", "missing"] },
    {
      ...state,
      evidence: [
        { id: "pdf-a", title: "Filed exhibit", url: "https://example.test/record.pdf#page=2" },
        { id: "image-b", title: "Original scan", url: "http://127.0.0.1:8754/image.jpg" },
        { id: "unsafe", title: "Unsafe link", url: "javascript:alert(1)" },
        { id: "unrelated", title: "Unrelated exhibit", url: "https://example.test/other.pdf" },
      ],
    },
  );
  assert.deepEqual(
    model.sourceLinks,
    new Map([
      ["pdf-a", { title: "Filed exhibit", url: "https://example.test/record.pdf#page=2" }],
      ["image-b", { title: "Original scan", url: "http://127.0.0.1:8754/image.jpg" }],
    ]),
  );
  assert.deepEqual(model.sources, ["pdf-a", "image-b", "unsafe", "missing"]);
});

test("explicit PDF and image evidence can use the media viewer without changing ordinary citation links", () => {
  const model = occurrenceReaderModel(
    {
      id: "event",
      title: "Document received",
      start: "2020-01-01",
      evidenceIds: ["pdf", "image", "website", "unsafe"],
    },
    {
      evidence: [
        { id: "pdf", type: "pdf", title: "Document", url: "https://example.test/record.pdf" },
        { id: "image", type: "image", title: "Image", url: "https://example.test/image.png" },
        { id: "website", type: "website", title: "Website", url: "https://example.test/" },
        { id: "unsafe", type: "pdf", title: "Unsafe", url: "javascript:alert(1)" },
      ],
    },
  );
  assert.equal(model.sourceLinks.get("pdf").preview, true);
  assert.equal(model.sourceLinks.get("image").preview, true);
  assert.equal(model.sourceLinks.get("website").preview, undefined);
  assert.equal(model.sourceLinks.has("unsafe"), false);
});

test("the reader model carries a date note and is empty when there is none", () => {
  const note = "Start date confirmed in two sources.";
  const model = occurrenceReaderModel({ ...item, dateNote: note }, state);
  assert.equal(model.dateNote, note);
  assert.equal(occurrenceReaderModel(item, state).dateNote, "");
});
