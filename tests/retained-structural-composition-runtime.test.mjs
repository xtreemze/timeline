import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vite-plus/test";
import { TimelineViewController } from "../site/timeline-view.ts";

test("focus, orientation and closing share the retained structural transaction boundary", () => {
  const calls = [];
  const controller = Object.assign(Object.create(TimelineViewController.prototype), {
    items: [{ id: "a" }, { id: "b" }],
    focusedId: null,
    pickedIds: new Set(),
    orientation: "horizontal",
    runStructuralTransaction(update, options) {
      assert.equal(typeof update, "function");
      calls.push(options?.viewTransition);
    },
  });

  // Initial non-pointer focus may animate; direct activation must keep the actual
  // occurrence hit-testable for the next tap. Both use the same transaction.
  assert.equal(controller.focusItem("a"), true);
  assert.equal(controller.focusItem("a", { transition: false }), true);
  controller.focusedId = "a";
  assert.equal(controller.focusItem("b"), true);
  controller.setOrientation("portrait", { persist: false });
  controller.closeFocus();
  controller.closeFocus({ transition: false });

  assert.deepEqual(calls, [true, false, false, undefined, undefined, false]);
});

function transactionHarness({ reducedMotion = false, activeTransition = false } = {}) {
  const operations = [];
  class FocusTarget {
    isConnected = true;
    focus(options) {
      assert.deepEqual(options, { preventScroll: true });
      operations.push("restore-focus");
    }
  }
  const activeElement = new FocusTarget();
  let deferredCommit;
  const startViewTransition = vi.fn((commit) => {
    deferredCommit = commit;
  });
  vi.stubGlobal("HTMLElement", FocusTarget);
  vi.stubGlobal("document", {
    activeElement,
    startViewTransition,
    activeViewTransition: activeTransition ? {} : undefined,
  });
  onTestFinished(() => vi.unstubAllGlobals());

  const controller = Object.assign(Object.create(TimelineViewController.prototype), {
    root: { dataset: {} },
    stage: { dataset: {} },
    surface: { contains: (element) => element === activeElement },
    reducedMotionQuery: { matches: reducedMotion },
    zoomedOutSinceCommit: true,
    cancelWheelGesture: () => operations.push("cancel-wheel"),
    cancelInertia: () => operations.push("cancel-inertia"),
    beginInteraction: () => operations.push("begin"),
    commitInteraction: () => operations.push("commit"),
  });
  return {
    controller,
    operations,
    startViewTransition,
    update: () => operations.push("update"),
    finishTransition: () => deferredCommit(),
  };
}

test("animated structural transactions settle, perform one semantic commit and restore focus", () => {
  const { controller, operations, startViewTransition, update, finishTransition } =
    transactionHarness();
  controller.runStructuralTransaction(update);

  assert.equal(controller.zoomedOutSinceCommit, false);
  assert.equal(controller.root.dataset.sceneState, "settling");
  assert.equal(controller.stage.dataset.sceneState, "settling");
  assert.deepEqual(operations, ["cancel-wheel", "cancel-inertia", "begin"]);
  assert.equal(startViewTransition.mock.calls.length, 1);

  finishTransition();
  assert.deepEqual(operations, [
    "cancel-wheel",
    "cancel-inertia",
    "begin",
    "update",
    "commit",
    "restore-focus",
  ]);
});

for (const { name, harnessOptions, transactionOptions } of [
  {
    name: "explicit synchronous activation",
    harnessOptions: {},
    transactionOptions: { viewTransition: false },
  },
  { name: "reduced motion", harnessOptions: { reducedMotion: true } },
  { name: "an already active transition", harnessOptions: { activeTransition: true } },
]) {
  test(`structural transactions preserve synchronous semantic commits with ${name}`, () => {
    const { controller, operations, startViewTransition, update } =
      transactionHarness(harnessOptions);
    controller.runStructuralTransaction(update, transactionOptions);

    assert.equal(startViewTransition.mock.calls.length, 0);
    assert.deepEqual(operations, [
      "cancel-wheel",
      "cancel-inertia",
      "begin",
      "update",
      "commit",
      "restore-focus",
    ]);
  });
}

test("clearing focus goes through the retained transaction, with explicit animation control", () => {
  const calls = [];
  const controller = {
    focusedId: "first",
    clearFocusedItem() {
      calls.push("clear");
    },
    runStructuralTransaction(update, options) {
      calls.push(options);
      update();
    },
  };
  const closeFocus = TimelineViewController.prototype.closeFocus;
  closeFocus.call(controller);
  assert.deepEqual(calls.splice(0), [{ viewTransition: undefined }, "clear"]);
  closeFocus.call(controller, { transition: false });
  assert.deepEqual(calls.splice(0), [{ viewTransition: false }, "clear"]);
  controller.focusedId = null;
  closeFocus.call(controller);
  assert.deepEqual(calls, []);
});

test("restoring a time window commits the saved bounds without losing focus", () => {
  const controller = Object.assign(Object.create(TimelineViewController.prototype), {
    items: [{ id: "a" }],
    focusedId: "a",
    viewport: { start: 0, end: 100 },
    zoomedOutSinceCommit: true,
    commitInteraction: vi.fn(),
  });
  const saved = { start: -30, end: 40 };
  assert.equal(controller.restoreViewport?.(saved), true);
  assert.deepEqual(controller.getViewport(), saved);
  assert.equal(controller.viewportInitialized, true);
  assert.equal(controller.zoomedOutSinceCommit, false);
  assert.equal(controller.focusedItemId(), "a");
  for (const end of [NaN, Infinity, -31, -30]) {
    assert.equal(controller.restoreViewport({ start: -30, end }), false);
  }
  assert.deepEqual(controller.getViewport(), saved);
  assert.equal(controller.commitInteraction.mock.calls.length, 1);
});
