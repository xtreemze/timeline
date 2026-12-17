import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";
import { createSettledTemporalWindowSink } from "../site/world/settled-temporal-window.ts";
import { WorldProjectionView } from "../site/world/world-projection-view.ts";
import { activeOccurrenceIds } from "../src/projection/spatiotemporal-projection.ts";

function harness() {
  let projection = null;
  let previewProjection = null;
  const windows = [];
  const runtime = {
    setProjection(value) {
      projection = value;
      previewProjection = null;
    },
    previewProjection(value) {
      previewProjection = value;
    },
    setTemporalWindow(value) {
      windows.push(value);
    },
    focusEntity() {},
    focusOccurrence() {},
    focusPlace() {},
    refresh() {},
    getRenderProjection() {
      return projection;
    },
    destroy() {},
  };
  return {
    view: new WorldProjectionView(runtime),
    getProjection: () => previewProjection ?? projection,
    getCommittedProjection: () => projection,
    windows,
  };
}

const model = {
  entities: [{ id: "alice" }, { id: "bob" }, { id: "charlie" }],
  relationships: [
    {
      id: "meeting",
      subjectId: "alice",
      objectId: "bob",
      predicate: "met",
      time: { type: "instant", start: { value: "2026-09-23T10:00:00Z" } },
    },
    {
      id: "later",
      subjectId: "bob",
      objectId: "charlie",
      predicate: "called",
      time: { type: "instant", start: { value: "2026-09-24T10:00:00Z" } },
    },
    {
      id: "timeless",
      subjectId: "alice",
      objectId: "charlie",
      predicate: "knows",
      time: null,
    },
  ],
};

const window = Object.freeze({
  start: Date.parse("2026-09-23T09:00:00Z"),
  end: Date.parse("2026-09-23T11:00:00Z"),
});

function edgeIds(projection) {
  return projection.edges.map((edge) => String(edge.id));
}

test("WorldProjection consumes the exact active occurrence ids supplied by the logical timeline viewport", () => {
  const { view, getProjection } = harness();
  view.setModel(model);

  view.setWindow({ ...window, activeOccurrenceIds: ["meeting"] });

  assert.deepEqual(edgeIds(getProjection()), ["meeting"]);
});

test("shared activation preserves standalone occurrence identity while projecting child topology", () => {
  const { view, getProjection } = harness();
  view.setModel({
    ...model,
    occurrences: [
      {
        id: "ceremony",
        title: "Meeting ceremony",
        time: { type: "instant", start: { value: "2026-09-23T10:00:00Z" } },
        participantContexts: [{ entityId: "alice" }, { entityId: "bob" }],
        relationshipIds: ["meeting"],
        confidence: 1,
        attributes: {},
      },
    ],
  });

  view.setWindow({ ...window, activeOccurrenceIds: ["ceremony"] });

  assert.deepEqual(edgeIds(getProjection()), ["meeting"]);
  assert.ok(
    getProjection().instances.every((instance) =>
      instance.occurrenceIds?.some((id) => String(id) === "ceremony"),
    ),
  );
});

test("the supplied active set is authoritative even where an independent world re-query would differ", () => {
  const { view, getProjection } = harness();
  view.setModel(model);

  // The world's own temporal index would activate "meeting" (inside the
  // window) plus the timeless relationship; the shared logical set says only
  // "later" is active, and the world must not second-guess it.
  view.setWindow({ ...window, activeOccurrenceIds: ["later"] });

  assert.deepEqual(edgeIds(getProjection()), ["later"]);
});

test("an explicitly empty active occurrence set means no relationship is logically active", () => {
  const { view, getProjection } = harness();
  view.setModel(model);

  view.setWindow({ ...window, activeOccurrenceIds: [] });

  assert.deepEqual(getProjection().edges, []);
  assert.deepEqual(getProjection().instances, []);
});

test("active ids unknown to the canonical world model are ignored rather than invented", () => {
  const { view, getProjection } = harness();
  view.setModel(model);

  view.setWindow({ ...window, activeOccurrenceIds: ["meeting", "not-canonical"] });

  assert.deepEqual(edgeIds(getProjection()), ["meeting"]);
});

test("the shared active set survives a model refresh until the timeline publishes a new one", () => {
  const { view, getProjection } = harness();
  view.setModel(model);
  view.setWindow({ ...window, activeOccurrenceIds: ["later"] });

  view.setModel(model);

  assert.deepEqual(edgeIds(getProjection()), ["later"]);
});

test("the temporal window forwarded to the renderer stays purely temporal", () => {
  const { view, windows } = harness();
  view.setModel(model);

  view.setWindow({ ...window, activeOccurrenceIds: ["meeting"] });

  assert.deepEqual(windows.at(-1), window);
});

test("world temporal previews activate the visible node/edge set without committing force state", () => {
  const { view, getProjection, getCommittedProjection, windows } = harness();
  view.setModel(model);
  view.setWindow({ ...window, activeOccurrenceIds: ["meeting"] });
  const committedProjection = getCommittedProjection();
  assert.deepEqual(edgeIds(committedProjection), ["meeting"]);
  const rendersBeforePreview = windows.length;

  const preview = {
    start: Date.parse("2026-09-24T09:00:00Z"),
    end: Date.parse("2026-09-24T11:00:00Z"),
    activeOccurrenceIds: ["later"],
  };
  view.previewWindow(preview);

  assert.deepEqual(
    edgeIds(getProjection()),
    ["later"],
    "transient timeline motion must immediately expose the logically active world topology",
  );
  assert.equal(
    getCommittedProjection(),
    committedProjection,
    "preview must not replace the committed force/projection epoch",
  );
  assert.equal(windows.length, rendersBeforePreview + 1);
  assert.deepEqual(windows.at(-1), { start: preview.start, end: preview.end });

  view.setWindow(preview);
  assert.deepEqual(edgeIds(getCommittedProjection()), ["later"]);
  assert.deepEqual(edgeIds(getProjection()), ["later"]);
});

test("empty transient timeline windows remove logical membership during the gesture", () => {
  const { view, getProjection, getCommittedProjection } = harness();
  view.setModel(model);
  view.setWindow({ ...window, activeOccurrenceIds: ["meeting"] });

  const later = {
    start: Date.parse("2026-09-24T09:00:00Z"),
    end: Date.parse("2026-09-24T11:00:00Z"),
    activeOccurrenceIds: ["later"],
  };
  view.previewWindow(later);
  assert.deepEqual(edgeIds(getProjection()), ["later"]);

  const gap = {
    start: Date.parse("2026-09-24T20:00:00Z"),
    end: Date.parse("2026-09-24T21:00:00Z"),
    activeOccurrenceIds: [],
  };
  view.previewWindow(gap);
  assert.deepEqual(
    edgeIds(getProjection()),
    [],
    "exiting rows belong to animation, not to the logical time window",
  );
  assert.deepEqual(edgeIds(getCommittedProjection()), ["meeting"]);

  view.setWindow(gap);
  assert.deepEqual(getCommittedProjection().edges, []);
  assert.deepEqual(getProjection().instances, []);
});

test("returning to the committed window still reconciles an intervening preview", () => {
  const { view, getProjection } = harness();
  view.setModel(model);
  const committed = { ...window, activeOccurrenceIds: ["meeting"] };
  view.setWindow(committed);
  view.previewWindow({ ...window, activeOccurrenceIds: ["later"] });
  assert.deepEqual(edgeIds(getProjection()), ["later"]);
  assert.equal(view.setWindow(committed), true);
  assert.deepEqual(edgeIds(getProjection()), ["meeting"]);
});

test("a prepared destination has no effect until timeline navigation reaches it", () => {
  const { view, getProjection, getCommittedProjection, windows } = harness();
  view.setModel(model);
  view.setWindow({ ...window, activeOccurrenceIds: ["meeting"] });
  const destination = {
    start: Date.parse("2026-09-24T09:00:00Z"),
    end: Date.parse("2026-09-24T11:00:00Z"),
    activeOccurrenceIds: ["later"],
  };
  const current = getProjection();
  const windowCount = windows.length;
  view.prepareWindow(destination);
  assert.equal(getProjection(), current);
  assert.equal(windows.length, windowCount);
  view.previewWindow(destination);
  const prepared = getProjection();
  assert.deepEqual(edgeIds(prepared), ["later"]);
  view.previewWindow(destination);
  assert.equal(getProjection(), prepared, "repeated previews reuse the prepared projection");
  assert.equal(getCommittedProjection(), current);
  view.setWindow(destination);
  assert.equal(getCommittedProjection(), prepared);
});

test("without a shared active set the world keeps its standalone temporal query", () => {
  const { view, getProjection } = harness();
  view.setModel(model);

  view.setWindow(window);

  assert.deepEqual(edgeIds(getProjection()).sort(), ["meeting", "timeless"]);
});

test("activeOccurrenceIds is the deterministic logical set for a temporal extent", () => {
  const occurrences = [
    { id: "b", start: 10, end: 20 },
    { id: "a", start: 10, end: 20 },
    { id: "outside", start: 100, end: 120 },
    { id: "edge", start: 30, end: null },
    { id: "invalid", start: Number.NaN, end: 5 },
  ];

  const ids = activeOccurrenceIds(occurrences, { start: 15, end: 30 });

  assert.deepEqual(ids, ["a", "b", "edge"]);
  assert.ok(Object.isFrozen(ids));
  assert.deepEqual(activeOccurrenceIds(occurrences, { start: 40, end: 50 }), []);
  assert.deepEqual(activeOccurrenceIds([...occurrences].reverse(), { start: 15, end: 30 }), ids);
});

test("TimelineSurface publishes activation from the logical viewport, never from retention or render windows", async () => {
  const [view, app] = await Promise.all([
    readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/app.ts", import.meta.url), "utf8"),
  ]);

  const emit =
    /emitViewport\(committed: boolean\): void \{([\s\S]*?)\n {2}\}/.exec(view)?.[1] ?? "";
  const prepare =
    /spatialViewport\(window: TemporalWindow = this\.viewport\) \{([\s\S]*?)\n {2}\}/.exec(
      view,
    )?.[1] ?? "";
  assert.match(emit, /viewport: this\.spatialViewport\(\)/);
  assert.match(prepare, /isolatedViewportOccurrenceIds\(this\.occurrences, window\)/);
  assert.doesNotMatch(`${emit}\n${prepare}`, /OccurrenceIds\([^)]*(renderWindow|retention)/);
  assert.match(app, /createSettledTemporalWindowSink/);
  const listener =
    /addEventListener\("timelineviewportchange", \(event\) => \{([\s\S]*?)\n\}\);/.exec(app)?.[1] ??
    "";
  assert.match(listener, /const viewport = event\.detail\?\.viewport \|\| null;/);
  assert.match(
    listener,
    /settledSpatialWindow\.push\(viewport, Boolean\(event\.detail\?\.committed\)\);/,
  );
});

test("application composition supplies the same canonical occurrence model to Timeline and World", async () => {
  const app = await readFile(new URL("../site/app.ts", import.meta.url), "utf8");
  assert.match(app, /occurrences:\s*canonicalProjectionOccurrences\(\)/);
  assert.match(app, /occurrences:\s*canonicalActivationOccurrences/);
  assert.match(app, /groupedRelationshipIds/);

  const renderGraphEditorStart = app.indexOf("function renderGraphEditor()");
  const renderGraphEditorEnd = app.indexOf(
    "\n}\n\nif (els.presentationStage",
    renderGraphEditorStart,
  );
  assert.ok(renderGraphEditorStart >= 0 && renderGraphEditorEnd > renderGraphEditorStart);
  const renderGraphEditor = app.slice(renderGraphEditorStart, renderGraphEditorEnd);
  const spatialModel =
    /const spatialModel = \{([\s\S]*?)\n  \};/.exec(renderGraphEditor)?.[1] ?? "";
  assert.match(
    spatialModel,
    /occurrences:\s*canonicalProjectionOccurrences\(\)/,
    "every spatial model refresh must include standalone canonical occurrences used by Timeline activation",
  );
  assert.match(renderGraphEditor, /temporalGraphView\?\.setModel\(spatialModel\);/);
  assert.match(
    renderGraphEditor,
    /storyChartModel = spatialModel;\s*syncStoryChart\(\);/,
    "structure and geographic views consume the same canonical model",
  );
});

test("TimelineSurface keeps canonical occurrence activation distinct from relationship bands", async () => {
  const view = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  assert.match(view, /occurrences\?: TimelineOccurrenceIdentity\[\]/);
  assert.match(view, /this\.occurrences = Array\.isArray\(options\.occurrences\)/);
  assert.match(view, /isolatedViewportOccurrenceIds\(this\.occurrences, window\)/);
});

test("transient timeline viewport bursts preview cheaply and collapse to one settled spatial update", () => {
  const applied = [];
  const previews = [];
  const sink = createSettledTemporalWindowSink(
    (viewport) => applied.push(viewport),
    (viewport) => previews.push(viewport),
  );

  const first = { start: 0, end: 10 };
  const second = { start: 5, end: 15 };
  const third = { start: 10, end: 20 };
  assert.equal(sink.push(first, false), false);
  assert.equal(sink.push(second, false), false);
  assert.equal(sink.push(third, false), false);
  assert.deepEqual(previews, [first, second, third]);
  assert.deepEqual(applied, []);

  const settled = { start: 15, end: 25 };
  assert.equal(sink.push(settled, true), true);
  assert.deepEqual(applied, [settled]);
});

test("a new transient burst never replays a stale settled viewport", () => {
  const applied = [];
  const sink = createSettledTemporalWindowSink((viewport) => applied.push(viewport));

  const first = { start: 0, end: 10 };
  const second = { start: 100, end: 110 };
  sink.push(first, true);
  sink.push({ start: 50, end: 60 }, false);
  sink.push(second, true);

  assert.deepEqual(applied, [first, second]);
});

test("picked events replace the window's activation, even when they are not in the window", () => {
  const { view, getProjection } = harness();
  view.setModel(model);
  view.setWindow({ ...window, activeOccurrenceIds: ["meeting"] });
  assert.deepEqual(edgeIds(getProjection()), ["meeting"]);

  view.setPicked(["later"]);
  assert.deepEqual(edgeIds(getProjection()), ["later"]);

  view.setPicked(["meeting", "later"]);
  assert.deepEqual(edgeIds(getProjection()).sort(), ["later", "meeting"]);

  view.setPicked([]);
  assert.deepEqual(edgeIds(getProjection()), ["meeting"]);
});

test("picking something the model does not know leaves the window's activation alone", () => {
  const { view, getProjection } = harness();
  view.setModel(model);
  view.setWindow({ ...window, activeOccurrenceIds: ["meeting"] });
  view.setPicked(["not-in-the-model"]);
  assert.deepEqual(edgeIds(getProjection()), ["meeting"]);
});

test("refreshing the model removes deleted picked events and resumes window activation", () => {
  const { view, getProjection } = harness();
  view.setModel(model);
  view.setWindow({ ...window, activeOccurrenceIds: ["meeting"] });
  view.setPicked(["later"]);
  assert.deepEqual(edgeIds(getProjection()), ["later"]);
  view.setModel({ ...model, relationships: model.relationships.filter((r) => r.id !== "later") });
  assert.deepEqual(edgeIds(getProjection()), ["meeting"]);
});

test("focusing a standalone occurrence without relationships replaces the active window", () => {
  const { view, getProjection } = harness();
  view.setModel({ ...model, occurrences: [{ id: "solo", title: "Solo", time: { type: "instant", start: { value: "2026-09-23T10:00:00Z" } }, participantContexts: [{ entityId: "alice" }], relationshipIds: [], confidence: 1, attributes: {} }] });
  view.setWindow({ ...window, activeOccurrenceIds: ["meeting"] });
  view.setFocus("solo");
  assert.deepEqual(edgeIds(getProjection()), []);
  view.setFocus(null);
  assert.deepEqual(edgeIds(getProjection()), ["meeting"]);
});
