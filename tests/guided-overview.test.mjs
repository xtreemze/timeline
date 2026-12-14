import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { planGuidedOverview, guideNeighbour } from "../src/application/guided-overview.ts";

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
  assert.equal(guideNeighbour(plan, "a2", 1)?.chapterId, "late");
  assert.equal(guideNeighbour(plan, "b1", -1)?.eventId, "a2");
  assert.equal(guideNeighbour(plan, "a1", -1), null);
  assert.equal(guideNeighbour(plan, "b2", 1), null);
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

test("a chapter's years follow when its events start, so one long period does not stretch it", () => {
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
  assert.ok(plan.chapters[0].to < Date.UTC(2002, 0, 1));
});
