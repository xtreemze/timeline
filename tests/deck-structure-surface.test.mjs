import assert from "node:assert/strict";
import { test, vi } from "vite-plus/test";
import { DeckStructureSurface, fitStructureCamera } from "../site/world/deck-structure-surface.ts";
import { DECK_WORLD_LAYER_IDS } from "../site/world/deck-world-surface.ts";
import {
  planarEdgeArrowhead,
  WORLD_EDGE_ARROW_LENGTH_PX,
} from "../src/layout/world-semantic-presentation.ts";
import { structureHarness } from "./support/deck-structure-harness.mjs";

test("short landscape structure fits reserve most of the canvas for generation rows", () => {
  const camera = fitStructureCamera(
    [
      { x: 0, y: 0 },
      { x: 0, y: 170 },
    ],
    800,
    110,
  );
  const separation = 170 * 2 ** camera.zoom;
  assert.deepEqual(camera.target, [0, 85, 0]);
  assert.ok(separation >= 60, `generation separation: ${separation}px`);
  assert.ok(separation <= 110);
});

test("Cartesian hierarchy directions use the same fixed pixel head size across zooms", () => {
  for (const zoom of [-1, 0, 2]) {
    const path = planarEdgeArrowhead([0, 0, 0], [0, 200, 0], zoom, 20);
    assert.ok(path);
    const [wingA, apex, wingB] = path;
    assert.ok(apex[1] > wingA[1]);
    assert.equal(wingA[1], wingB[1]);
    assert.ok(Math.abs((apex[1] - wingA[1]) * 2 ** zoom - WORLD_EDGE_ARROW_LENGTH_PX) < 1e-8);
    assert.ok((200 - apex[1]) * 2 ** zoom >= 20);
  }
  assert.equal(planarEdgeArrowhead([0, 0, 0], [0, 0, 0], 0, 20), null);
});

test("long authored edge labels wrap and selection prioritizes their collision without hiding entity identities", () => {
  const container = Object.assign(new EventTarget(), { dataset: {}, clientWidth: 450, clientHeight: 300 });
  let layers = [];
  const runtime = {
    createDeck: () => ({ setProps(props) { if (props.layers) layers = props.layers; }, finalize() {} }),
    createOrthographicView: (props) => props,
    createPathLayer: (props) => props,
    createIconLayer: (props) => props,
    createTextLayer: (props) => props,
  };
  const surface = new DeckStructureSurface(container, runtime, () => {});
  const labelsOfKind = (labelKind) => layers.find(({ id }) => id === DECK_WORLD_LAYER_IDS.labels).data
    .filter(({ kind }) => kind === labelKind);
  const labels = () => labelsOfKind("relationship-label");
  try {
    surface.setProjection({
      nodes: [
        { id: "source", label: "Review board" },
        { id: "first", label: "First applicant" },
        { id: "second", label: "Second graduate applicant" },
      ],
      positions: new Map([["source", { x: 0, y: 0 }], ["first", { x: -25, y: 165 }], ["second", { x: 25, y: 165 }]]),
      edges: [
        { id: "one", sourceId: "source", targetId: "first", predicate: "reviews", label: "reviews the application for departmental funding" },
        { id: "two", sourceId: "source", targetId: "second", predicate: "reviews", label: "reviews the application for graduate admission" },
      ],
    });
    assert.equal(labels().length, 1);
    assert.match(labels()[0].text, /\n/);
    assert.equal(labels()[0].position[1], 165);
    const expectedEntities = ["Review board", "First applicant", "Second graduate\napplicant"];
    assert.deepEqual(labelsOfKind("entity-label").map(({ text }) => text), expectedEntities);
    surface.setSelection({ kind: "relationship", id: "two" });
    assert.equal(labels().length, 1);
    assert.match(labels()[0].text, /graduate admission/);
    assert.ok(labels()[0].position[0] > 0);
    assert.deepEqual(labelsOfKind("entity-label").map(({ text }) => text), expectedEntities);
  } finally {
    surface.destroy();
  }
});


test("a stationary hold can claim a node after its selected marker becomes pickable", () => {
  vi.useFakeTimers();
  vi.stubGlobal("Element", class {});
  const container = Object.assign(new EventTarget(), {
    dataset: {},
    clientWidth: 400,
    clientHeight: 300,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  });
  const events = [];
  let markerReady = false;
  const deck = {
    setProps() {},
    redraw() {},
    finalize() {},
    getViewports: () => [],
    pickObject: () => (markerReady ? { object: { kind: "entity", id: "parent" } } : null),
  };
  const runtime = {
    createDeck: () => deck,
    createOrthographicView: (props) => props,
    createPathLayer: (props) => props,
    createIconLayer: (props) => props,
    createTextLayer: (props) => props,
  };
  const surface = new DeckStructureSurface(container, runtime, (event) => events.push(event));
  try {
    surface.setProjection({
      nodes: [{ id: "parent", label: "Parent", kind: "organization" }],
      edges: [],
      positions: new Map([["parent", { x: 0, y: 0 }]]),
    });
    container.dispatchEvent(
      Object.assign(new Event("pointerdown"), {
        button: 0,
        pointerId: 1,
        clientX: 200,
        clientY: 150,
      }),
    );
    vi.advanceTimersByTime(100);
    markerReady = true;
    vi.advanceTimersByTime(350);
    assert.equal(container.dataset.worldTouchDrag, "active");
    assert.deepEqual(events.at(-1), {
      kind: "interaction-start",
      selection: { kind: "entity", id: "parent" },
      interaction: "long-press-drag",
    });
    container.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 1 }));
    assert.equal(container.dataset.worldTouchDrag, undefined);
  } finally {
    surface.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

test("claimed structure node stays at the held pointer across layout changes and release", () => {
  vi.useFakeTimers();
  vi.stubGlobal("Element", class {});
  const container = Object.assign(new EventTarget(), {
    dataset: {},
    clientWidth: 400,
    clientHeight: 300,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  });
  let layers = [];
  const deck = {
    setProps(props) {
      if (props.layers) layers = props.layers;
    },
    redraw() {},
    finalize() {},
    getViewports: () => [],
    pickObject: () => ({ object: { kind: "entity", id: "parent" } }),
  };
  const runtime = {
    createDeck: () => deck,
    createOrthographicView: (props) => props,
    createPathLayer: (props) => props,
    createIconLayer: (props) => props,
    createTextLayer: (props) => props,
  };
  const surface = new DeckStructureSurface(container, runtime, () => {});
  const projection = (x, y) => ({
    nodes: [{ id: "parent", label: "Parent", kind: "organization" }],
    edges: [],
    positions: new Map([["parent", { x, y }]]),
  });
  const position = () =>
    layers.find((layer) => layer.id === "lum-world-entity-icons").data[0].position;
  const pointer = (type, x, y) =>
    container.dispatchEvent(
      Object.assign(new Event(type), {
        button: 0,
        pointerId: 1,
        clientX: x,
        clientY: y,
      }),
    );
  try {
    surface.setProjection(projection(0, 0));
    const camera = container.dataset.structureCamera;
    const scale = 2 ** JSON.parse(camera).zoom;
    pointer("pointerdown", 200, 150);
    vi.advanceTimersByTime(450);
    assert.equal(container.dataset.worldTouchDrag, "active");
    pointer("pointermove", 240, 170);
    assert.deepEqual(position(), [40 / scale, 20 / scale, 0]);
    surface.transitionProjection(projection(90, -100));
    assert.deepEqual(position(), [40 / scale, 20 / scale, 0], "layout must not move held node");
    pointer("pointermove", 265, 160);
    assert.deepEqual(position(), [65 / scale, 10 / scale, 0]);
    surface.recenter();
    surface.zoomIn();
    assert.equal(container.dataset.structureCamera, camera, "camera must stay fixed during drag");
    pointer("pointerup", 265, 160);
    assert.deepEqual(
      position(),
      [65 / scale, 10 / scale, 0],
      "drop must not jump to hierarchy slot",
    );
  } finally {
    surface.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

test("a ring drag clears collisions and returns camera ownership after release", () => {
  vi.useFakeTimers();
  vi.stubGlobal("Element", class {});
  const { surface, container, camera, layer, props } = structureHarness();
  try {
    const positions = new Map([
      ["hub", { x: 0, y: 0 }],
      ["outer", { x: 220, y: 0 }],
    ]);
    surface.setProjection({
      nodes: [
        { id: "hub", label: "Hub", kind: "organization" },
        { id: "outer", label: "Outer", kind: "person" },
      ],
      edges: [],
      positions,
      radialOrigins: new Map([...positions.keys()].map((id) => [id, positions.get("hub")])),
    });
    const { target, zoom } = camera();
    const scale = 2 ** zoom;
    const x = (worldX) => 250 + (worldX - target[0]) * scale;
    const send = (type, clientX) =>
      container.dispatchEvent(
        Object.assign(new Event(type), {
          button: 0,
          pointerId: 1,
          clientX,
          clientY: 200,
        }),
      );
    send("pointerdown", x(220));
    vi.advanceTimersByTime(450);
    assert.equal(container.dataset.worldTouchDrag, "active");
    assert.equal(props().controller, false);
    send("pointermove", x(-1));
    const read = () => layer("lum-world-entity-icons").data.map((node) => node.position[0]);
    const [hub, held] = read();
    assert.equal(held, -1);
    assert.ok((hub - held) * scale > 22);
    send("pointerup", x(-1));
    assert.deepEqual(read(), [hub, held]);
    vi.advanceTimersByTime(1);
    assert.equal(props().controller.dragPan, true);
  } finally {
    surface.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

test("a short touch selects a structure marker on release without waiting for a renderer click", () => {
  vi.useFakeTimers();
  vi.stubGlobal("Element", class {});
  const { surface, container, events } = structureHarness();
  try {
    surface.setProjection({
      nodes: [{ id: "parent", label: "Parent", kind: "organization" }],
      positions: new Map([["parent", { x: 0, y: 0 }]]),
      edges: [],
    });
    const pointer = { button: 0, pointerId: 1, pointerType: "touch", clientX: 250, clientY: 200 };
    container.dispatchEvent(Object.assign(new Event("pointerdown"), pointer));
    container.dispatchEvent(Object.assign(new Event("pointerup"), pointer));
    assert.deepEqual(events.at(-1), {
      kind: "selection-changed",
      selection: { kind: "entity", id: "parent" },
    });
    assert.equal(container.dataset.worldTouchDrag, undefined);
  } finally {
    surface.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

test("ring captions leave room for the label of a shared member between the two circles", () => {
  const { surface, layer, camera } = structureHarness();
  try {
    const at = (x, y) => ({ x, y });
    surface.setProjection({
      nodes: [
        { id: "left", label: "Left release", kind: "document" },
        { id: "member", label: "Ring member with a long name", kind: "person" },
        { id: "shared", label: "Shared person", kind: "person" },
      ],
      positions: new Map([
        ["left", at(-350, 0)],
        ["member", at(-90, 0)],
        ["shared", at(0, -25)],
      ]),
      radialOrigins: new Map([
        ["left", at(-350, 0)],
        ["member", at(-350, 0)],
      ]),
      comparisonSharedIds: new Set(["shared"]),
      edges: [],
    });
    const { zoom } = camera();
    const scale = 2 ** zoom;
    const visibleLabels = layer("lum-world-labels").data;
    const shared = visibleLabels.find((label) => label.text === "Shared person");
    const member = visibleLabels.find((label) => label.text.startsWith("Ring member"));
    assert.ok(shared);
    if (member) {
      const box = (label) => {
        const x = label.position[0] * scale + label.offset[0];
        const y = label.position[1] * scale + label.offset[1];
        const width = label.text.length * 6.6;
        const left =
          x - (label.anchor === "start" ? 0 : label.anchor === "end" ? width : width / 2);
        return { left, right: left + width, y };
      };
      const first = box(shared);
      const second = box(member);
      assert.ok(
        Math.abs(first.y - second.y) >= 13 ||
          first.right <= second.left ||
          second.right <= first.left,
      );
    }
  } finally {
    surface.destroy();
  }
});

test("qualified parallel relationships retain distinct lane geometry and wrap at their bends", () => {
  const { surface, layer } = structureHarness();
  try {
    surface.setProjection({
      nodes: [{ id: "board", label: "Board" }, { id: "person", label: "Applicant" }],
      positions: new Map([["board", { x: 0, y: 0 }], ["person", { x: 0, y: 160 }]]),
      edges: [
        { id: "r1", sourceId: "board", targetId: "person", predicate: "reviews", label: "reviews the initial funding application" },
        { id: "r2", sourceId: "board", targetId: "person", predicate: "reviews", label: "reviews the revised grant application" },
      ],
    });
    const paths = layer(DECK_WORLD_LAYER_IDS.relationships).data;
    assert.equal(paths.length, 2);
    assert.ok(paths.every(({ path }) => path.length === 3));
    const labels = layer(DECK_WORLD_LAYER_IDS.labels).data.filter(({ kind }) => kind === "relationship-label");
    assert.equal(labels.length, 2);
    assert.ok(labels.every(({ text }) => text.includes("\n")), "qualified labels wrap rather than cover the chart");
    assert.deepEqual(labels.map(({ position }) => position), paths.map(({ path }) => path[1]));
  } finally {
    surface.destroy();
  }
});
