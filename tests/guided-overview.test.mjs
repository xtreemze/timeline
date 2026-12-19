import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  guideInputSignature,
  guideNeighbour,
  planGuidedOverview,
} from "../src/application/guided-overview.ts";

const at = (value) => ({ type: "instant", start: { value, precision: "day" }, end: null });
const occ = (id, date, extra = {}) => ({
  id,
  title: id,
  time: at(date),
  sourceIds: extra.sourceIds ?? [],
  attributes: extra.attributes ?? {},
});
const story = (id, occurrenceIds, attributes = {}) => ({
  id,
  title: id,
  occurrenceIds,
  attributes,
});

const occurrences = [
  occ("a1", "2001-01-01"),
  occ("a2", "2001-06-01", { attributes: { significance: 5 } }),
  occ("a3", "2001-09-01"),
  occ("b1", "2005-01-01"),
  occ("b2", "2006-01-01", { attributes: { significance: 4 } }),
  occ("c1", "2003-03-03"),
];

test("chapters are ordered by their first event, not by file order", () => {
  const plan = planGuidedOverview({
    occurrences,
    stories: [story("late", ["b1", "b2"]), story("early", ["a1", "a2", "a3"])],
  });
  assert.deepEqual(
    plan.chapters.map((c) => c.id),
    ["early", "late"],
  );
});

test("an explicit guide order wins over date order", () => {
  const plan = planGuidedOverview({
    occurrences,
    stories: [
      story("early", ["a1"], { guide: { order: 2 } }),
      story("late", ["b1"], { guide: { order: 1 } }),
    ],
  });
  assert.deepEqual(
    plan.chapters.map((c) => c.id),
    ["late", "early"],
  );
});

test("lead events are the most significant, shown in time order, capped", () => {
  const plan = planGuidedOverview({
    occurrences,
    stories: [story("early", ["a1", "a2", "a3"], { guide: { leads: 2 } })],
  });
  assert.deepEqual(plan.chapters[0].leadIds, ["a1", "a2"]);
});

test("curated lead ids replace the computed ones and unknown ids are dropped", () => {
  const plan = planGuidedOverview({
    occurrences,
    stories: [story("early", ["a1", "a2", "a3"], { guide: { leadIds: ["a3", "zzz", "a1"] } })],
  });
  assert.deepEqual(plan.chapters[0].leadIds, ["a3", "a1"]);
});

test("chart stories and empty stories are not chapters", () => {
  const plan = planGuidedOverview({
    occurrences,
    stories: [
      story("chart", ["a1"], { graph: { layout: "generations" } }),
      story("empty", []),
      story("real", ["b1"]),
    ],
  });
  assert.deepEqual(
    plan.chapters.map((c) => c.id),
    ["real"],
  );
});

test("a story marked guide.skip is left out", () => {
  const plan = planGuidedOverview({
    occurrences,
    stories: [story("hidden", ["a1"], { guide: { skip: true } }), story("real", ["b1"])],
  });
  assert.deepEqual(
    plan.chapters.map((c) => c.id),
    ["real"],
  );
});

test("totals and span cover every dated event, and chapters carry a share of the axis", () => {
  const plan = planGuidedOverview({ occurrences, stories: [story("early", ["a1", "a3"])] });
  assert.equal(plan.totals.events, 6);
  assert.ok(plan.span.from < plan.span.to);
  const [chapter] = plan.chapters;
  assert.ok(
    chapter.axis.start >= 0 && chapter.axis.end <= 1 && chapter.axis.start < chapter.axis.end,
  );
  assert.equal(chapter.eventCount, 2);
});

test("the path runs chapter by chapter and neighbours cross chapter boundaries", () => {
  const plan = planGuidedOverview({
    occurrences,
    stories: [
      story("early", ["a1", "a2"], { guide: { leadIds: ["a1", "a2"] } }),
      story("late", ["b1", "b2"], { guide: { leadIds: ["b1", "b2"] } }),
    ],
  });
  assert.deepEqual(
    plan.path.map((w) => w.eventId),
    ["a1", "a2", "b1", "b2"],
  );
  assert.equal(guideNeighbour(plan, 1, 1)?.chapterId, "late");
  assert.equal(guideNeighbour(plan, 2, -1)?.eventId, "a2");
  assert.equal(guideNeighbour(plan, 0, -1), null);
  assert.equal(guideNeighbour(plan, 3, 1), null);
});

test("summary text comes from the guide, then the description", () => {
  const plan = planGuidedOverview({
    occurrences,
    stories: [
      {
        ...story("early", ["a1"], { guide: { order: 1, summary: "Short." } }),
        description: "Long.",
      },
      { ...story("late", ["b1"], { guide: { order: 2 } }), description: "Long." },
    ],
  });
  assert.equal(plan.chapters[0].summary, "Short.");
  assert.equal(plan.chapters[1].summary, "Long.");
});

test("once any story is curated, only curated stories are chapters", () => {
  const plan = planGuidedOverview({
    occurrences,
    stories: [
      story("plain", ["a1"]),
      story("curated", ["b1"], { guide: { order: 1 } }),
      story("also", ["b2"], { guide: { summary: "Yes." } }),
    ],
  });
  assert.deepEqual(plan.chapters.map((c) => c.id).sort(), ["also", "curated"]);
});

test("a chapter's extent is its events' actual extents, ranges included", () => {
  const long = {
    id: "long",
    title: "long",
    time: {
      type: "range",
      start: { value: "2001-01-01", precision: "day" },
      end: { value: "2030-01-01", precision: "day" },
    },
    sourceIds: [],
    attributes: {},
  };
  const plan = planGuidedOverview({
    occurrences: [...occurrences, long],
    stories: [story("early", ["a1", "a3", "long"])],
  });
  assert.ok(plan.chapters[0].to >= Date.UTC(2030, 0, 1));
});

test("curated leads are limited to the chapter's own members and de-duplicated", () => {
  const plan = planGuidedOverview({
    occurrences,
    stories: [story("early", ["a1", "a2"], { guide: { leadIds: ["a2", "b1", "a2", "a1"] } })],
  });
  assert.deepEqual(plan.chapters[0].leadIds, ["a2", "a1"]);
});

test("a shared event keeps one waypoint per chapter and never repeats back to back", () => {
  const plan = planGuidedOverview({
    occurrences,
    stories: [
      story("one", ["a1", "a2"], { guide: { order: 1, leadIds: ["a1", "a2"] } }),
      story("two", ["a2", "b1"], { guide: { order: 2, leadIds: ["a2", "b1"] } }),
    ],
  });
  assert.deepEqual(
    plan.path.map((w) => `${w.chapterId}:${w.eventId}`),
    ["one:a1", "one:a2", "two:b1"],
  );
  assert.deepEqual(
    plan.path.map((w) => w.index),
    [0, 1, 2],
  );
});

test("the input signature changes when titles, times, significance or guide data change, not otherwise", () => {
  const base = { occurrences, stories: [story("s", ["a1"], { guide: { order: 1 } })] };
  const same = guideInputSignature(structuredClone(base));
  assert.equal(guideInputSignature(base), same);
  const renamed = structuredClone(base);
  renamed.occurrences[0].title = "other";
  assert.notEqual(guideInputSignature(renamed), same);
  const moved = structuredClone(base);
  moved.occurrences[0].time = at("2001-02-02");
  assert.notEqual(guideInputSignature(moved), same);
  const weighed = structuredClone(base);
  weighed.occurrences[0].attributes = { significance: 5 };
  assert.notEqual(guideInputSignature(weighed), same);
  const regrouped = structuredClone(base);
  regrouped.stories[0].occurrenceIds = ["a2"];
  assert.notEqual(guideInputSignature(regrouped), same);
  const rewritten = structuredClone(base);
  rewritten.stories[0].attributes.guide.summary = "x";
  assert.notEqual(guideInputSignature(rewritten), same);
});

test("each waypoint carries the selected event's own precision-aware extent, not the chapter or adjacent events", () => {
  const phase = {
    id: "phase",
    title: "Short preparation",
    time: {
      type: "range",
      start: { value: "2001-02-01", precision: "day" },
      end: { value: "2001-02-20", precision: "day" },
    },
    attributes: {
      moments: [{ id: "m", name: "Review", time: at("2001-02-10") }],
    },
  };
  const plan = planGuidedOverview({
    occurrences: [...occurrences, phase],
    stories: [story("chapter", ["a1", "phase", "b2"], { guide: { leadIds: ["phase"] } })],
  });
  assert.deepEqual(plan.path[0].extent, {
    from: Date.UTC(2001, 1, 1),
    to: Date.UTC(2001, 1, 21) - 1,
  });
  assert.ok(plan.chapters[0].to > plan.path[0].extent.to);
});

test("authored walkthrough stops group related records without adding next steps", () => {
  const plan = planGuidedOverview({
    occurrences,
    stories: [
      story("chronology", ["a1", "a2", "a3"], { guide: { order: 1 } }),
      story("opening", ["a1", "a2"], {
        guide: {
          order: 1,
          leadIds: ["a1"],
          summary: "Compare the report and the response.",
          walkthrough: {
            records: [{ eventId: "a1" }, { eventId: "a2", label: "Read the response" }, { eventId: "missing" }],
            compareIds: ["a1", "a2"],
          },
        },
      }),
      story("conclusion", ["b1"], { guide: { order: 2, leadIds: ["b1"], walkthrough: {} } }),
    ],
  });
  assert.deepEqual(plan.path.map(({ eventId }) => eventId), ["a1", "b1"]);
  assert.deepEqual(plan.chapters[0].walkthrough.records.map(({ eventId }) => eventId), ["a1", "a2"]);
  assert.equal(plan.chapters[0].walkthrough.records[1].label, "Read the response");
  assert.deepEqual(plan.chapters[0].walkthrough.compareIds, ["a1", "a2"]);
});
