import assert from "node:assert/strict";
import { test, vi, onTestFinished } from "vite-plus/test";

import { DECK_WORLD_LAYER_IDS, DeckWorldSurface } from "../site/world/deck-world-surface.ts";
import { worldPointerDragMayStart } from "../src/interaction/world-pointer-policy.ts";
import {
  createWorldTouchHoldGate,
  WORLD_TOUCH_HOLD_MS,
  WORLD_TOUCH_HOLD_TOLERANCE_PX,
} from "../src/interaction/world-touch-hold.ts";
import {
  createProjectedWorldInstance,
  createWorldProjection,
  worldInstanceId,
} from "../src/projection/world-projection.ts";

test("the hold gate arms only after a stationary single-finger press", () => {
  const gate = createWorldTouchHoldGate();
  gate.press(1, { x: 50, y: 50 }, 1_000);
  assert.equal(gate.isArmed(1, 1_000 + WORLD_TOUCH_HOLD_MS - 1), false);
  gate.move(1, { x: 50 + WORLD_TOUCH_HOLD_TOLERANCE_PX - 1, y: 50 }, 1_100);
  assert.equal(gate.isArmed(1, 1_000 + WORLD_TOUCH_HOLD_MS), true);

  // Movement after arming is the drag itself and never disarms.
  gate.move(1, { x: 200, y: 200 }, 1_000 + WORLD_TOUCH_HOLD_MS + 5);
  assert.equal(gate.isArmed(1, 1_000 + WORLD_TOUCH_HOLD_MS + 10), true);

  gate.release(1);
  assert.equal(gate.isArmed(1, 5_000), false);
});

test("moving beyond tolerance before the hold completes makes the gesture a pan", () => {
  const gate = createWorldTouchHoldGate();
  gate.press(1, { x: 50, y: 50 }, 0);
  gate.move(1, { x: 50 + WORLD_TOUCH_HOLD_TOLERANCE_PX + 1, y: 50 }, 100);
  assert.equal(gate.isArmed(1, WORLD_TOUCH_HOLD_MS * 2), false);
});

test("a second finger cancels a pending hold so pinch keeps camera ownership", () => {
  const gate = createWorldTouchHoldGate();
  gate.press(1, { x: 50, y: 50 }, 0);
  gate.press(2, { x: 90, y: 50 }, 50);
  assert.equal(gate.isArmed(1, WORLD_TOUCH_HOLD_MS * 2), false);
  assert.equal(gate.isArmed(2, WORLD_TOUCH_HOLD_MS * 2), false);
});

test("world node drag initiation preserves modified and secondary-button browser gestures", () => {
  assert.equal(worldPointerDragMayStart({ srcEvent: { button: 0, ctrlKey: false } }), true);
  assert.equal(
    worldPointerDragMayStart({
      srcEvent: { button: -1, buttons: 1, pointerType: "mouse", ctrlKey: false },
    }),
    true,
    "deck drag-start may originate from a primary-button pointermove",
  );
  assert.equal(
    worldPointerDragMayStart({
      srcEvent: { button: -1, buttons: 2, pointerType: "mouse", ctrlKey: false },
    }),
    false,
  );
  assert.equal(worldPointerDragMayStart({ srcEvent: { button: 2, ctrlKey: false } }), false);
  assert.equal(worldPointerDragMayStart({ srcEvent: { button: 0, ctrlKey: true } }), false);
  assert.equal(worldPointerDragMayStart({ srcEvent: { pointerType: "touch" } }), true);
});

function surfaceHarness() {
  const listeners = new Map();
  const dataset = {};
  const dispatched = [];
  const container = {
    dataset,
    dispatchEvent(event) {
      dispatched.push(event);
      if (event.type === "worldcontextrequest") event.preventDefault();
      return !event.defaultPrevented;
    },
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    removeEventListener(type, listener) {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
  };
  const scatter = [];
  const icons = [];
  let pickResult = null;
  let deckProps = null;
  let beginHook = null;
  const runtime = {
    createGlobeView: (props) => ({ props }),
    createScatterplotLayer(props) {
      const layer = { props };
      scatter.push(layer);
      return layer;
    },
    createIconLayer(props) {
      const layer = { props };
      icons.push(layer);
      return layer;
    },
    createPathLayer: (props) => ({ props }),
    createDeck(props) {
      deckProps = props;
      return {
        setProps() {},
        pickObject: () => pickResult,
        getViewports: () => [
          {
            project: (c) => [c[0] + 100, c[1] + 200, 0.5],
            unproject: (p, o) => [p[0] - 100, p[1] - 200, o?.targetZ ?? 0],
          },
        ],
        redraw() {},
        finalize() {},
      };
    },
  };
  const surface = new DeckWorldSurface(container, runtime);
  const id = worldInstanceId("alice", "meeting");
  surface.setProjection(
    createWorldProjection({
      instances: [
        createProjectedWorldInstance({
          id,
          canonicalId: "alice",
          label: "Alice",
          occurrenceId: "meeting",
          geographicAnchors: [
            { placeId: "stockholm", longitude: 18.0686, latitude: 59.3293, influence: 1 },
          ],
          temporalWeight: 1,
          visualWeight: 1,
          retained: false,
        }),
      ],
      edges: [],
    }),
  );
  const begins = [];
  const updates = [];
  const releases = [];
  const cancels = [];
  surface.setNodeDragSink({
    begin(pointerId, instanceId) {
      begins.push([pointerId, instanceId]);
      beginHook?.();
      return true;
    },
    update(pointerId, position) {
      updates.push([pointerId, position]);
      return true;
    },
    release(pointerId) {
      releases.push(pointerId);
      return true;
    },
    cancel(reason) {
      cancels.push(reason);
    },
  });
  const entityLayer = () =>
    scatter.filter((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entities).at(-1);
  const entityIconLayer = () =>
    icons.filter((layer) => layer.props.id === DECK_WORLD_LAYER_IDS.entityIcons).at(-1);
  const alice = () => entityLayer().props.data.find((datum) => datum.entityId === "alice");
  const aliceIcon = () => entityIconLayer().props.data.find((datum) => datum.entityId === "alice");
  return {
    surface,
    listeners,
    dataset,
    begins,
    updates,
    releases,
    cancels,
    dispatched,
    alice,
    aliceIcon,
    entityLayer,
    entityIconLayer,
    setPickResult(value) {
      pickResult = value;
    },
    setBeginHook(hook) {
      beginHook = hook;
    },
    invokeViewStateChange(payload) {
      deckProps?.onViewStateChange(payload);
    },
    touch(type, pointerId, x, y, timeStamp = Date.now()) {
      let defaultPrevented = false;
      let propagationStopped = false;
      listeners.get(type)?.({
        pointerType: "touch",
        pointerId,
        offsetX: x,
        offsetY: y,
        clientX: x,
        clientY: y,
        timeStamp,
        preventDefault() {
          defaultPrevented = true;
        },
        stopPropagation() {
          propagationStopped = true;
        },
      });
      return { defaultPrevented, propagationStopped };
    },
    dragStart(pointerId, pointerType = "touch", source = {}) {
      return entityLayer().props.onDragStart(
        { object: alice(), x: 118.0786, y: 259.3393 },
        { srcEvent: { pointerId, pointerType, ...source } },
      );
    },
    dragEnd(pointerId, pointerType = "touch") {
      return entityLayer().props.onDragEnd(
        { object: alice(), x: 118.0786, y: 259.3393 },
        { srcEvent: { pointerId, pointerType } },
      );
    },
  };
}

test("a quick one-finger touch drag starting on an entity pans the globe instead of dragging", () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
  onTestFinished(() => vi.useRealTimers());
  const h = surfaceHarness();
  h.setPickResult({ object: h.alice() });

  h.touch("pointerdown", 4, 118, 259);
  vi.advanceTimersByTime(80);
  h.touch("pointermove", 4, 140, 259);

  assert.equal(h.dragStart(4), false, "deck keeps the gesture for camera panning");
  assert.deepEqual(h.begins, []);
});

test("camera-owned touch release cannot become compatibility double-click focus", () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
  onTestFinished(() => vi.useRealTimers());
  const h = surfaceHarness();
  h.setPickResult({ object: h.alice() });
  h.surface.setCamera({ longitude: 18, latitude: 59, zoom: 2, bearing: 0, pitch: 0 });

  h.touch("pointerdown", 4, 118, 259, 1_000);
  h.touch("pointermove", 4, 150, 259, 1_080);
  h.touch("pointerup", 4, 150, 259, 1_120);
  const beforeCompatibilityEvent = h.surface.getCamera();

  h.listeners.get("dblclick")?.({
    offsetX: 118,
    offsetY: 259,
  });

  assert.deepEqual(
    h.surface.getCamera(),
    beforeCompatibilityEvent,
    "touch-generated compatibility dblclick after camera navigation must be ignored",
  );
});

test("clean touch taps still double-tap focus immediately after camera navigation", () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
  onTestFinished(() => vi.useRealTimers());
  const h = surfaceHarness();
  h.setPickResult({ object: h.alice() });
  h.surface.setCamera({ longitude: 18, latitude: 59, zoom: 2, bearing: 0, pitch: 0 });

  h.touch("pointerdown", 4, 118, 259, 1_000);
  h.touch("pointermove", 4, 150, 259, 1_080);
  h.touch("pointerup", 4, 150, 259, 1_120);

  h.touch("pointerdown", 5, 118, 259, 2_000);
  h.touch("pointerup", 5, 118, 259, 2_040);
  h.touch("pointerdown", 6, 119, 260, 2_180);
  h.touch("pointerup", 6, 119, 260, 2_220);

  assert.ok(
    h.surface.getCamera().zoom > 2,
    "two clean tap epochs should focus even when they follow a camera-owned gesture",
  );
});

test("a queued pre-threshold move processed after the hold timer still remains a pan", () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
  onTestFinished(() => vi.useRealTimers());
  const h = surfaceHarness();
  h.setPickResult({ object: h.alice() });

  h.touch("pointerdown", 4, 118, 259, 1_000);
  vi.advanceTimersByTime(WORLD_TOUCH_HOLD_MS);
  assert.equal(h.dataset.worldTouchDrag, "holding");
  assert.deepEqual(h.begins, []);

  // This input physically happened 40 ms after pointer-down, before the hold
  // threshold, but is only delivered after the threshold timer ran.
  h.touch("pointermove", 4, 160, 280, 1_040);
  vi.advanceTimersByTime(1);

  assert.equal(h.dataset.worldTouchDrag, undefined);
  assert.deepEqual(h.begins, [], "late delivery must not turn a swipe into a node drag");
  assert.equal(h.dragStart(4), false, "deck keeps ownership for the camera pan");
});

test("a long press on an entity then drag claims the node drag", () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
  onTestFinished(() => vi.useRealTimers());
  const h = surfaceHarness();
  h.setPickResult({ object: h.alice() });

  h.touch("pointerdown", 4, 118, 259);
  assert.equal(h.dataset.worldTouchDrag, "holding");
  vi.advanceTimersByTime(WORLD_TOUCH_HOLD_MS + 1);
  vi.advanceTimersByTime(1);
  assert.equal(h.dataset.worldTouchDrag, "active");
  assert.deepEqual(h.surface.getAccessibleSnapshot().selection, { kind: "entity", id: "alice" });
  assert.deepEqual(
    h.begins,
    [[4, worldInstanceId("alice", "meeting")]],
    "the settled hold claims the node before any drag move",
  );

  h.touch("pointermove", 4, 160, 280);
  assert.equal(
    h.updates.length,
    1,
    "capture-phase touch movement updates the claimed node directly",
  );

  h.touch("pointerup", 4, 160, 280);
  assert.deepEqual(h.releases, [4]);
  assert.equal(h.dataset.worldTouchDrag, undefined);
});

test("touch hold locks the camera before handing the node to the drag sink", () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
  onTestFinished(() => vi.useRealTimers());
  const h = surfaceHarness();
  h.setPickResult({ object: h.alice() });
  h.surface.setCamera({ longitude: 18, latitude: 59, zoom: 5, bearing: 0, pitch: 20 });
  const before = h.surface.getCamera();

  h.setBeginHook(() => {
    h.invokeViewStateChange({
      viewState: { longitude: 45, latitude: 10, zoom: 7, bearing: 35, pitch: 40 },
      interactionState: { isPanning: true },
    });
  });

  h.touch("pointerdown", 4, 118, 259);
  vi.advanceTimersByTime(WORLD_TOUCH_HOLD_MS + 1);
  vi.advanceTimersByTime(1);

  assert.deepEqual(
    h.surface.getCamera(),
    before,
    "a synchronous renderer camera frame cannot steal ownership during touch drag activation",
  );
});

test("owned long-press release reaches deck so its touch contact terminates", () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
  onTestFinished(() => vi.useRealTimers());
  const h = surfaceHarness();
  h.setPickResult({ object: h.alice() });

  h.touch("pointerdown", 4, 118, 259);
  vi.advanceTimersByTime(WORLD_TOUCH_HOLD_MS + 1);
  vi.advanceTimersByTime(1);
  assert.equal(h.dataset.worldTouchDrag, "active");

  const move = h.touch("pointermove", 4, 160, 280);
  assert.equal(move.defaultPrevented, true);
  assert.equal(
    move.propagationStopped,
    true,
    "claimed drag movement must stay out of deck's camera controller",
  );

  const release = h.touch("pointerup", 4, 160, 280);
  assert.equal(release.defaultPrevented, true);
  assert.equal(
    release.propagationStopped,
    false,
    "deck saw pointerdown before the hold; its matching pointerup must reach the recognizer",
  );
  assert.deepEqual(h.releases, [4]);
  assert.equal(h.dataset.worldTouchDrag, undefined);

  h.touch("pointerdown", 5, 118, 259);
  assert.equal(
    h.dataset.worldTouchDrag,
    "holding",
    "the next single contact starts a fresh one-finger gesture epoch",
  );
});

test("long-press pickup flashes without changing the actively dragged node altitude", () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
  onTestFinished(() => vi.useRealTimers());
  const h = surfaceHarness();
  h.setPickResult({ object: h.alice() });

  const initialLayer = h.entityIconLayer();
  const initialDatum = h.aliceIcon();
  const initialSize = initialLayer.props.getSize(initialDatum);
  const initialPosition = initialLayer.props.getPosition(initialDatum);

  h.touch("pointerdown", 4, 118, 259);
  vi.advanceTimersByTime(WORLD_TOUCH_HOLD_MS + 1);
  vi.advanceTimersByTime(1);
  assert.deepEqual(h.begins, [[4, worldInstanceId("alice", "meeting")]]);

  const flashedLayer = h.entityIconLayer();
  const flashedDatum = h.aliceIcon();
  assert.ok(
    flashedLayer.props.getSize(flashedDatum) > initialSize,
    "long-press activation should visibly flash the node",
  );

  const draggedLayer = h.entityIconLayer();
  const draggedPosition = draggedLayer.props.getPosition(h.aliceIcon());
  assert.equal(
    draggedPosition[2],
    initialPosition[2],
    "the active node must keep its pre-gesture altitude while it is being dragged",
  );

  h.touch("pointerup", 4, 118, 259);
  assert.deepEqual(h.releases, [4]);
  const releasedLayer = h.entityIconLayer();
  const releasedDatum = h.aliceIcon();
  assert.deepEqual(
    releasedLayer.props.getPosition(releasedDatum),
    initialPosition,
    "release should restore the authored force altitude",
  );
  assert.equal(
    releasedLayer.props.getSize(releasedDatum),
    initialSize,
    "release should clear any remaining pickup flash",
  );
});

test("a second finger during the hold cancels it and never starts a node drag", () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
  onTestFinished(() => vi.useRealTimers());
  const h = surfaceHarness();
  h.setPickResult({ object: h.alice() });

  h.touch("pointerdown", 4, 118, 259);
  vi.advanceTimersByTime(100);
  h.touch("pointerdown", 5, 180, 259);
  vi.advanceTimersByTime(WORLD_TOUCH_HOLD_MS + 1);

  assert.equal(h.dataset.worldTouchDrag, undefined);
  assert.equal(h.dragStart(4), false);
  assert.deepEqual(h.begins, []);
});

for (const ending of ["pointerup", "pointercancel"]) {
  test(`a non-owning second finger ${ending} cannot clear an active node drag`, () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
    onTestFinished(() => vi.useRealTimers());
    const h = surfaceHarness();
    h.setPickResult({ object: h.alice() });

    const initialPosition = h.entityIconLayer().props.getPosition(h.aliceIcon());
    h.touch("pointerdown", 4, 118, 259);
    vi.advanceTimersByTime(WORLD_TOUCH_HOLD_MS + 1);
    vi.advanceTimersByTime(1);
    assert.equal(h.dataset.worldTouchDrag, "active");
    assert.equal(h.begins.length, 1);

    h.touch("pointerdown", 5, 180, 259);
    h.touch(ending, 5, 180, 259);

    assert.equal(h.dataset.worldTouchDrag, "active");
    assert.deepEqual(h.releases, []);
    assert.deepEqual(h.cancels, []);
    assert.equal(
      h.entityIconLayer().props.getPosition(h.aliceIcon())[2],
      initialPosition[2],
      "a later contact cannot change the owning node's stable drag altitude",
    );

    h.touch("pointermove", 4, 150, 275);
    assert.equal(h.updates.length, 1);
    h.touch("pointerup", 4, 150, 275);
    assert.deepEqual(h.releases, [4]);
    assert.equal(h.dataset.worldTouchDrag, undefined);
  });
}

test("stationary long-press on empty world launches authoring without claiming a node drag", () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
  onTestFinished(() => vi.useRealTimers());
  const h = surfaceHarness();
  h.setPickResult(null);

  h.touch("pointerdown", 4, 118, 259, 1_000);
  vi.advanceTimersByTime(WORLD_TOUCH_HOLD_MS + 1);
  vi.advanceTimersByTime(1);

  const request = h.dispatched.find((event) => event.type === "worldcontextrequest");
  assert.ok(request, "empty-world hold publishes the authoring context request");
  assert.deepEqual(request.detail.position, {
    longitude: 18,
    latitude: 59,
    altitudeMeters: 0,
  });
  assert.deepEqual(h.begins, [], "authoring hold never starts the node drag sink");

  const move = h.touch("pointermove", 4, 130, 270, 1_600);
  assert.equal(move.defaultPrevented, true);
  assert.equal(move.propagationStopped, true, "camera cannot move after authoring owns the hold");

  const release = h.touch("pointerup", 4, 130, 270, 1_650);
  assert.equal(release.defaultPrevented, true);
  assert.equal(
    release.propagationStopped,
    false,
    "deck still receives terminal pointer-up cleanup",
  );
});

test("moving empty-world touch before the hold threshold remains camera-owned", () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
  onTestFinished(() => vi.useRealTimers());
  const h = surfaceHarness();
  h.setPickResult(null);

  h.touch("pointerdown", 4, 10, 10, 1_000);
  vi.advanceTimersByTime(80);
  h.touch("pointermove", 4, 40, 10, 1_080);
  vi.advanceTimersByTime(WORLD_TOUCH_HOLD_MS * 2);

  assert.equal(
    h.dispatched.some((event) => event.type === "worldcontextrequest"),
    false,
  );
  assert.deepEqual(h.begins, []);
});

test("a second finger cancels empty-world authoring hold and yields to camera pinch", () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
  onTestFinished(() => vi.useRealTimers());
  const h = surfaceHarness();
  h.setPickResult(null);

  h.touch("pointerdown", 4, 10, 10, 1_000);
  vi.advanceTimersByTime(100);
  h.touch("pointerdown", 5, 60, 10, 1_100);
  vi.advanceTimersByTime(WORLD_TOUCH_HOLD_MS * 2);

  assert.equal(
    h.dispatched.some((event) => event.type === "worldcontextrequest"),
    false,
  );
});

test("mouse and pen drags stay immediate", () => {
  const h = surfaceHarness();
  assert.equal(
    h.dragStart(9, "mouse", { button: -1, buttons: 1 }),
    true,
    "a real deck pointermove-derived drag start must claim the node",
  );
  assert.equal(h.dragStart(10, "pen", { button: -1, buttons: 1 }), true);
  assert.equal(h.begins.length, 2);
});

test("modified and secondary-button mouse drags never claim the world node", () => {
  const h = surfaceHarness();
  assert.equal(h.dragStart(9, "mouse", { button: 2 }), false);
  assert.equal(h.dragStart(10, "mouse", { button: 0, ctrlKey: true }), false);
  assert.deepEqual(h.begins, []);
});

test("destroy removes every touch-hold listener", () => {
  const h = surfaceHarness();
  h.surface.destroy();
  assert.equal(h.listeners.size, 0);
});

test("a claimed node drag stops deck event propagation so the controller never pans", () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: 10_000 });
  onTestFinished(() => vi.useRealTimers());
  const h = surfaceHarness();
  h.setPickResult({ object: h.alice() });
  let stopped = 0;
  const event = (pointerType) => ({
    srcEvent: { pointerId: 4, pointerType },
    stopPropagation() {
      stopped += 1;
    },
  });

  assert.equal(
    h.entityLayer().props.onDragStart({ object: h.alice(), x: 118, y: 259 }, event("touch")),
    false,
  );
  assert.equal(stopped, 0, "an unclaimed touch drag stays with the camera");

  h.touch("pointerdown", 4, 118, 259);
  vi.advanceTimersByTime(WORLD_TOUCH_HOLD_MS + 1);
  assert.equal(
    h.entityLayer().props.onDragStart({ object: h.alice(), x: 118, y: 259 }, event("touch")),
    true,
  );
  assert.equal(stopped, 1);
});

test("a quick swipe processed late on a busy thread still pans instead of claiming the node", () => {
  const gate = createWorldTouchHoldGate();
  gate.press(1, { x: 0, y: 0 }, 1_000);
  // The hold timer fires late and arms before the queued move is handled...
  assert.equal(gate.isArmed(1, 1_000 + WORLD_TOUCH_HOLD_MS + 50), true);
  // ...but the move itself happened 40 ms after touch-down, beyond tolerance.
  gate.move(1, { x: 60, y: 0 }, 1_040);
  assert.equal(gate.isArmed(1, 1_000 + WORLD_TOUCH_HOLD_MS + 60), false);
});

test("once the node drag is committed later moves never cancel it", () => {
  const gate = createWorldTouchHoldGate();
  gate.press(1, { x: 0, y: 0 }, 1_000);
  assert.equal(gate.isArmed(1, 1_000 + WORLD_TOUCH_HOLD_MS), true);
  gate.commit(1);
  gate.move(1, { x: 80, y: 0 }, 1_010);
  assert.equal(gate.isArmed(1, 1_000 + WORLD_TOUCH_HOLD_MS + 20), true);
});
