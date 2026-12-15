import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, vi } from "vite-plus/test";

vi.mock("../src/orb-graph-entry.js", () => ({ TimelineOrbGraph: {} }));
import { selectPrimarySpatialViewFactory } from "../site/world/world-view-selection.ts";

await import("../site/temporal-standards-shim.ts");
await import("../site/timeline-graph-shim.ts");

const graph = globalThis.TimelineGraph;

test("timeless edges remain active in every timeline window", () => {
  const relationship = { id: "r", subjectId: "a", objectId: "b", predicate: "knows", time: null };
  assert.equal(graph.relationshipWindowState(relationship, { start: 0, end: 10 }), "timeless");
});

test("timed edges activate only while their temporal extent intersects the timeline window", () => {
  const relationship = {
    id: "r",
    subjectId: "a",
    objectId: "b",
    predicate: "workedWith",
    time: {
      type: "interval",
      start: { value: "2026-09-01", precision: "day", certainty: "exact", calendar: "gregorian" },
      end: { value: "2026-09-30", precision: "day", certainty: "exact", calendar: "gregorian" },
    },
  };
  assert.equal(
    graph.relationshipWindowState(relationship, {
      start: Date.UTC(2026, 8, 10),
      end: Date.UTC(2026, 8, 20),
    }),
    "active",
  );
  assert.equal(
    graph.relationshipWindowState(relationship, {
      start: Date.UTC(2026, 9, 10),
      end: Date.UTC(2026, 9, 20),
    }),
    "inactive",
  );
});

test("graphForWindow retains structure while annotating edge temporal state", () => {
  const data = graph.graphForWindow(
    {
      entities: [
        { id: "a", type: "person", name: "A" },
        { id: "b", type: "person", name: "B" },
      ],
      relationships: [{ id: "r", subjectId: "a", objectId: "b", predicate: "knows" }],
      items: [],
      stories: [],
    },
    { start: 0, end: 10 },
  );
  assert.equal(data.nodes.length, 2);
  assert.equal(data.edges[0].temporalState, "timeless");
});

test("events can activate update and deactivate a relationship over time", () => {
  const input = {
    entities: [
      { id: "a", type: "person", name: "A" },
      { id: "b", type: "organization", name: "B" },
    ],
    relationships: [
      {
        id: "r",
        subjectId: "a",
        objectId: "b",
        predicate: "investigates",
        initialState: "inactive",
        attributes: { phase: "pending" },
      },
    ],
    items: [
      {
        id: "activate",
        title: "Investigation opened",
        start: "2026-06-01",
        relationChanges: [{ relationshipId: "r", operation: "activate" }],
      },
      {
        id: "update",
        title: "Authority expanded",
        start: "2026-07-01",
        relationChanges: [
          {
            relationshipId: "r",
            operation: "update",
            predicate: "examines",
            properties: { phase: "formal" },
          },
        ],
      },
      {
        id: "close",
        title: "Investigation closed",
        start: "2026-08-01",
        relationChanges: [{ relationshipId: "r", operation: "deactivate" }],
      },
    ],
    stories: [],
  };

  const june = graph.graphForWindow(input, {
    start: Date.UTC(2026, 5, 10),
    end: Date.UTC(2026, 5, 20),
  });
  assert.equal(june.edges[0].temporalState, "active");
  assert.equal(june.edges[0].label, "investigates");

  const july = graph.graphForWindow(input, {
    start: Date.UTC(2026, 6, 1),
    end: Date.UTC(2026, 6, 2),
  });
  assert.equal(july.edges[0].temporalState, "changed");
  assert.equal(july.edges[0].label, "examines");
  assert.equal(july.edges[0].properties.attributes.phase, "formal");

  const september = graph.graphForWindow(input, {
    start: Date.UTC(2026, 8, 1),
    end: Date.UTC(2026, 8, 2),
  });
  assert.equal(september.edges.length, 0);
  assert.equal(september.nodes.length, 0);
});

test("focused event neighborhood exposes the canonical relation it changes without creating an event node", () => {
  const input = {
    entities: [
      { id: "a", type: "person", name: "A" },
      { id: "b", type: "organization", name: "B" },
    ],
    relationships: [
      {
        id: "r",
        subjectId: "a",
        objectId: "b",
        predicate: "controls",
        initialState: "active",
      },
    ],
    items: [
      {
        id: "event-change",
        title: "Control transferred",
        start: "2026-09-19",
        relationChanges: [
          {
            relationshipId: "r",
            operation: "update",
            predicate: "transfersTo",
          },
        ],
      },
    ],
    stories: [],
  };
  const time = Date.UTC(2026, 8, 19);
  const neighborhood = graph.neighborhoodGraph(
    input,
    "event-change",
    { start: time, end: time },
    { depth: 1, limit: 12 },
  );
  assert.equal(
    neighborhood.nodes.some((node) => node.id === "event-change"),
    false,
  );
  assert.ok(neighborhood.nodes.some((node) => node.id === "a"));
  assert.ok(neighborhood.nodes.some((node) => node.id === "b"));
  assert.ok(neighborhood.edges.some((edge) => edge.id === "r" && edge.label === "transfersTo"));
  assert.equal(
    neighborhood.edges.some((edge) => edge.id.startsWith("change:")),
    false,
  );
});

test("graph window removes out-of-window timed topology while retaining persistent relations", () => {
  const input = {
    entities: [
      { id: "a", type: "person", name: "A" },
      { id: "b", type: "person", name: "B" },
      { id: "c", type: "person", name: "C" },
    ],
    relationships: [
      {
        id: "timed",
        subjectId: "a",
        objectId: "b",
        predicate: "workedWith",
        time: {
          type: "interval",
          start: {
            value: "2026-09-01",
            precision: "day",
            certainty: "exact",
            calendar: "gregorian",
          },
          end: { value: "2026-09-30", precision: "day", certainty: "exact", calendar: "gregorian" },
        },
      },
      { id: "persistent", subjectId: "b", objectId: "c", predicate: "knows", time: null },
    ],
    items: [],
    stories: [],
  };

  const september = graph.graphForWindow(input, {
    start: Date.UTC(2026, 8, 10),
    end: Date.UTC(2026, 8, 20),
  });
  assert.deepEqual(
    new Set(september.edges.map((edge) => edge.id)),
    new Set(["timed", "persistent"]),
  );
  assert.deepEqual(new Set(september.nodes.map((node) => node.id)), new Set(["a", "b", "c"]));

  const october = graph.graphForWindow(input, {
    start: Date.UTC(2026, 9, 10),
    end: Date.UTC(2026, 9, 20),
  });
  assert.deepEqual(
    october.edges.map((edge) => edge.id),
    ["persistent"],
  );
  assert.deepEqual(new Set(october.nodes.map((node) => node.id)), new Set(["b", "c"]));
});

test("timed relation visibility uses viewport intersection rather than midpoint sampling", () => {
  const data = graph.graphForWindow(
    {
      entities: [
        { id: "a", type: "person", name: "A" },
        { id: "b", type: "person", name: "B" },
      ],
      relationships: [
        {
          id: "r",
          subjectId: "a",
          objectId: "b",
          predicate: "workedWith",
          time: {
            type: "interval",
            start: {
              value: "2026-09-01",
              precision: "day",
              certainty: "exact",
              calendar: "gregorian",
            },
            end: {
              value: "2026-09-03",
              precision: "day",
              certainty: "exact",
              calendar: "gregorian",
            },
          },
        },
      ],
      items: [],
      stories: [],
    },
    {
      start: Date.UTC(2026, 8, 3),
      end: Date.UTC(2026, 8, 30),
    },
  );

  assert.equal(data.edges.length, 1);
  assert.equal(data.edges[0].temporalState, "active");
});

test("graph clicks only select nodes or edges without invoking an inspector or navigation", async () => {
  const { readFile } = await import("node:fs/promises");
  const [view, bridge] = await Promise.all([
    readFile(new URL("../site/temporal-graph-view.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/orb-graph-entry.js", import.meta.url), "utf8"),
  ]);
  assert.match(view, /graphselectionchange/);
  assert.match(view, /kind:\s*"node"/);
  assert.match(view, /kind:\s*"edge"/);
  assert.doesNotMatch(
    view,
    /renderDetail|detailRows|fallbackEventId|graphnodefocus|graphentityfocus|graphedgefocus/,
  );
  assert.match(bridge, /function selectGraphObject\(object\)/);
  assert.match(bridge, /onNodeClick[\s\S]*selectGraphObject\(node\)/);
  assert.match(bridge, /onEdgeClick[\s\S]*selectGraphObject\(edge\)/);
  assert.match(bridge, /select\(kind, id\)/);
});

test("temporal graph stages topology deltas through GraphSurface after first render", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../site/temporal-graph-view.ts", import.meta.url), "utf8");

  assert.match(source, /hasRenderedData\s*=\s*false/);
  assert.match(source, /this\.surface\.transitionProjection\(projection\)/);
  assert.match(
    source,
    /this\.surface\.setProjection\(projection\)[\s\S]*this\.hasRenderedData\s*=\s*true/,
  );
});

test("open-ended relationship intervals intersect only the appropriate timeline side", () => {
  const afterStart = {
    id: "open-end",
    subjectId: "a",
    objectId: "b",
    predicate: "calls",
    time: {
      type: "interval",
      start: { value: "2026-09-20", certainty: "exact" },
      end: null,
      openEnd: true,
    },
  };
  assert.equal(
    graph.relationshipWindowState(afterStart, {
      start: Date.UTC(2026, 8, 21),
      end: Date.UTC(2026, 8, 22),
    }),
    "active",
  );
  assert.equal(
    graph.relationshipWindowState(afterStart, {
      start: Date.UTC(2026, 8, 1),
      end: Date.UTC(2026, 8, 2),
    }),
    "inactive",
  );

  const beforeEnd = {
    ...afterStart,
    id: "open-start",
    time: {
      type: "interval",
      start: null,
      openStart: true,
      end: { value: "2026-09-20", certainty: "exact" },
    },
  };
  assert.equal(
    graph.relationshipWindowState(beforeEnd, {
      start: Date.UTC(2026, 8, 1),
      end: Date.UTC(2026, 8, 2),
    }),
    "active",
  );
  assert.equal(
    graph.relationshipWindowState(beforeEnd, {
      start: Date.UTC(2026, 8, 21),
      end: Date.UTC(2026, 8, 22),
    }),
    "inactive",
  );
});

test("unknown relationship time stays explicit instead of becoming timeless or inactive", () => {
  const input = {
    entities: [
      { id: "a", type: "person", name: "A" },
      { id: "b", type: "person", name: "B" },
    ],
    relationships: [
      {
        id: "unknown-time",
        subjectId: "a",
        objectId: "b",
        predicate: "calls",
        time: {
          type: "instant",
          start: { value: null, certainty: "unknown", sourceText: "date not established" },
          end: null,
        },
      },
    ],
    items: [],
    stories: [],
  };
  assert.equal(
    graph.relationshipWindowState(input.relationships[0], {
      start: Date.UTC(2026, 8, 1),
      end: Date.UTC(2026, 8, 30),
    }),
    "unknown",
  );
  const data = graph.graphForWindow(input, {
    start: Date.UTC(2026, 8, 1),
    end: Date.UTC(2026, 8, 30),
  });
  assert.equal(data.edges.length, 1);
  assert.equal(data.edges[0].temporalState, "unknown");
  assert.equal(data.nodes.length, 2);
});

test("bounded unknown relationship time uses only its declared bounds for window filtering", () => {
  const relationship = {
    id: "bounded-unknown",
    subjectId: "a",
    objectId: "b",
    predicate: "calls",
    time: {
      type: "instant",
      start: {
        value: null,
        certainty: "unknown",
        earliest: "2026-09-10",
        latest: "2026-09-20",
      },
      end: null,
    },
  };
  assert.equal(
    graph.relationshipWindowState(relationship, {
      start: Date.UTC(2026, 8, 15),
      end: Date.UTC(2026, 8, 16),
    }),
    "active",
  );
  assert.equal(
    graph.relationshipWindowState(relationship, {
      start: Date.UTC(2026, 9, 1),
      end: Date.UTC(2026, 9, 2),
    }),
    "inactive",
  );
});

test("clearing all graph records bypasses topology transitions through GraphSurface", async () => {
  const source = await readFile(new URL("../site/temporal-graph-view.ts", import.meta.url), "utf8");

  assert.match(
    source,
    /const graphIsEmpty = data\.nodes\.length === 0 && data\.edges\.length === 0/,
  );
  assert.match(
    source,
    /if \(this\.hasRenderedData\) \{[\s\S]{0,500}if \(graphIsEmpty\) this\.surface\.setProjection\(projection\)[\s\S]{0,300}else this\.surface\.transitionProjection\(projection\)/,
  );
  assert.doesNotMatch(source, /this\.orb\./);
});

test("application spatial-view selection prefers the globe WorldView factory", () => {
  const world = {
    create() {
      return { kind: "world" };
    },
  };
  const legacy = {
    create() {
      return { kind: "legacy" };
    },
  };

  assert.equal(selectPrimarySpatialViewFactory(world, legacy), world);
});

test("application spatial-view selection retains Orb graph fallback during migration", () => {
  const legacy = {
    create() {
      return { kind: "legacy" };
    },
  };

  assert.equal(selectPrimarySpatialViewFactory(null, legacy), legacy);
});

test("application spatial-view selection fails explicitly when no compatible surface exists", () => {
  assert.throws(
    () => selectPrimarySpatialViewFactory(null, null),
    /WorldView or legacy TemporalGraphView/,
  );
});

test("story chart keeps an inverse relation oriented from ancestor to descendant in its fixed layout", async () => {
  const { create } = await import("../site/temporal-graph-view.ts");
  let projection;
  const canvas = {};
  const root = {
    querySelector(selector) {
      return selector.includes("canvas") ? canvas : null;
    },
    closest: () => null,
  };
  const view = create(root, {
    create: () => ({
      setProjection(value) { projection = value; },
      transitionProjection(value) { projection = value; },
      updateTemporalEdges() {},
    }),
  });
  view.setStoryGraph({
    layout: "generations",
    entityIds: ["parent", "child"],
    descent: [],
    descentInverse: ["reportsTo"],
    peer: [],
  });
  view.setModel({
    entities: [{ id: "parent", name: "Parent", type: "person" }, { id: "child", name: "Child", type: "person" }],
    relationships: [{ id: "rel", subjectId: "child", objectId: "parent", predicate: "reportsTo" }],
    items: [],
    stories: [],
  });
  assert.equal(projection.edges[0].sourceId, "parent");
  assert.equal(projection.edges[0].targetId, "child");
  assert.ok(projection.positions.get("parent").y < projection.positions.get("child").y);
});
