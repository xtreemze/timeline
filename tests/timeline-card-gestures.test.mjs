import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vite-plus/test";
import { TimelineViewController } from "../site/timeline-view.ts";

function harness() {
  class Target {
    constructor(id, className = "timeline-event-terminal") {
      this.dataset = { id };
      this.classList = { contains: (name) => name === className };
      this.className = className;
    }
    closest() {
      return this;
    }
    matches(selector) {
      return selector.split(", ").includes(`.${this.className}`);
    }
  }
  vi.useFakeTimers();
  vi.stubGlobal("Element", Target);
  vi.stubGlobal("HTMLElement", Target);
  vi.stubGlobal("window", { addEventListener() {}, setTimeout });
  vi.stubGlobal("document", { addEventListener() {} });
  onTestFinished(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const listeners = new Map();
  const surface = {
    addEventListener(type, handler) {
      listeners.set(type, handler);
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 1000, height: 1000 };
    },
    hasPointerCapture() {
      return false;
    },
  };
  const activations = [];
  const focusOptions = [];
  const controller = Object.assign(Object.create(TimelineViewController.prototype), {
    surface,
    root: {
      dispatchEvent(event) {
        if (event.type === "timelineoccurrenceeditrequest") activations.push(event.detail.id);
      },
    },
    relationshipForItem() {
      return null;
    },
    focusItem(id, options) {
      this.focusedId = id;
      focusOptions.push(options);
      return true;
    },
    stage: { addEventListener() {} },
    items: [
      { id: "a", start: 200 },
      { id: "b", start: 450, end: 650 },
    ],
    orientation: "horizontal",
    viewport: { start: 0, end: 1000 },
    touchPointers: new Map(),
    pickedIds: new Set(),
    focusedId: "a",
    suppressClickUntil: 0,
    cancelWheelGesture() {},
    cancelInertia() {},
    commitInteraction() {},
  });
  controller.bind();
  const emit = (type, target, timeStamp) =>
    listeners.get(type)({
      type,
      target,
      timeStamp,
      pointerId: 1,
      pointerType: "touch",
      clientX: 900,
      clientY: 100,
      button: 0,
      isPrimary: true,
      preventDefault() {},
    });
  function tap(id, time, className) {
    const target = new Target(id, className);
    emit("pointerdown", target, time);
    emit("pointerup", target, time + 10);
  }
  return {
    controller,
    activations,
    focusOptions,
    tap,
    cancelTap: (id, time) => {
      const target = new Target(id);
      emit("pointerdown", target, time);
      emit("pointercancel", target, time + 10);
    },
    doubleClick: (id, className) => emit("dblclick", new Target(id, className), 100),
  };
}

test("one tap does not move the camera; a second tap on the same occurrence centers its time", () => {
  const { controller, tap } = harness();
  tap("a", 100);
  assert.deepEqual(controller.viewport, { start: 0, end: 1000 });
  tap("a", 200);
  assert.deepEqual(controller.viewport, { start: -50, end: 450 });
});

test("two nearby taps on different cards are not a double tap", () => {
  const { controller, tap } = harness();
  tap("a", 100);
  tap("b", 200);
  assert.deepEqual(controller.viewport, { start: 0, end: 1000 });
});

test("desktop double-click on a range centers its temporal midpoint", () => {
  const { controller, doubleClick } = harness();
  controller.focusedId = "b";
  doubleClick("b", "timeline-range-segment");
  assert.deepEqual(controller.viewport, { start: 300, end: 800 });
});

test("the compatibility click suppression for a double-tap never consumes a new deliberate tap", () => {
  const { controller, tap } = harness();
  tap("a", 100);
  tap("a", 200);
  assert.ok(controller.suppressClickUntil > performance.now());
  tap("b", 300);
  assert.equal(controller.focusedId, "b");
});

test("tapping an unrelated interactive target never starts a timeline zoom sequence", () => {
  const { controller, tap } = harness();
  tap("a", 100, "some-unrelated-button");
  tap("a", 200, "some-unrelated-button");
  assert.deepEqual(controller.viewport, { start: 0, end: 1000 });
});

test("a clean first touch release activates once without relying on a browser click", () => {
  const { controller, activations, focusOptions, tap } = harness();
  controller.focusedId = null;
  tap("a", 100);
  assert.deepEqual(activations, [], "the reader must not obstruct the second tap");
  assert.deepEqual(focusOptions, [{ moveViewport: false, transition: false }]);
  assert.equal(controller.focusedId, "a");
  tap("a", 200);
  assert.deepEqual(activations, ["a"], "second tap opens details once after zoom");
  vi.advanceTimersByTime(320);
  assert.deepEqual(activations, ["a"], "the first tap timer must not reopen the reader");
  assert.deepEqual(controller.viewport, { start: -50, end: 450 });
});

test("a single touch opens the reader only after the double-tap window closes", () => {
  const { controller, activations, tap } = harness();
  controller.focusedId = null;
  tap("b", 100);
  assert.equal(controller.focusedId, "b");
  assert.deepEqual(activations, []);
  vi.advanceTimersByTime(319);
  assert.deepEqual(activations, []);
  vi.advanceTimersByTime(1);
  assert.deepEqual(activations, ["b"]);
  assert.deepEqual(controller.viewport, { start: 0, end: 1000 });
});

test("separate taps select separate occurrences; only the latest pending reader opens", () => {
  const { controller, activations, tap } = harness();
  controller.focusedId = null;
  tap("a", 100);
  assert.equal(controller.focusedId, "a");
  tap("b", 200);
  assert.equal(controller.focusedId, "b");
  vi.advanceTimersByTime(320);
  assert.deepEqual(activations, ["b"]);
  assert.deepEqual(controller.viewport, { start: 0, end: 1000 });
});

test("cancelling the next pointer gesture cannot open a stale reader", () => {
  const { controller, activations, tap, cancelTap } = harness();
  tap("a", 100);
  cancelTap("a", 200);
  vi.advanceTimersByTime(320);
  assert.deepEqual(activations, []);
  assert.deepEqual(controller.viewport, { start: 0, end: 1000 });
});

test("a pending reader cannot replace selection made by another interaction", () => {
  const { controller, activations, tap } = harness();
  tap("a", 100);
  controller.focusedId = "b";
  vi.advanceTimersByTime(320);
  assert.deepEqual(activations, []);
});
