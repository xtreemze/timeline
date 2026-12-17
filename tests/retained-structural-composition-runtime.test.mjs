import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, vi } from "vite-plus/test";
import { TimelineViewController } from "../site/timeline-view.ts";

test("focus and orientation share the retained structural transaction boundary", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");

  assert.match(
    source,
    /runStructuralTransaction\(update: \(\) => void, options: \{ viewTransition\?: boolean \} = \{\}\)/,
  );
  assert.match(source, /this\.beginInteraction\(\)/);
  assert.match(source, /this\.root\.dataset\.sceneState = "settling"/);
  assert.match(source, /document\.startViewTransition\(commit\)/);
  assert.match(source, /update\(\);\s*this\.commitInteraction\(\)/);
  assert.match(source, /activeElement\.focus\(\{ preventScroll: true \}\)/);
  assert.match(source, /setOrientation[\s\S]*this\.runStructuralTransaction\(\(\) => \{/);
});

test("structural transactions preserve reduced-motion semantic commits", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");

  assert.match(source, /!this\.reducedMotionQuery\?\.matches/);
  assert.match(source, /if \(canTransition\)[\s\S]*document\.startViewTransition\(commit\)/);
  assert.match(source, /}\s*commit\(\);\s*}/);
});

// Execute the current focus/close methods: playback may explicitly opt out of
// animation; stepping between events remains synchronous.
test("focus passes the correct transition option to the retained structural transaction", () => {
  const calls = [];
  const controller = {
    items: [{ id: "first" }, { id: "second" }],
    focusedId: null,
    pickedIds: new Set(),
    runStructuralTransaction(update, options) {
      calls.push({ update, options });
    },
  };
  const focusItem = TimelineViewController.prototype.focusItem;
  assert.equal(focusItem.call(controller, "first"), true);
  assert.deepEqual(calls.pop().options, { viewTransition: true });
  assert.equal(focusItem.call(controller, "first", { transition: false }), true);
  assert.deepEqual(calls.pop().options, { viewTransition: false });
  controller.focusedId = "first";
  assert.equal(focusItem.call(controller, "second"), true);
  assert.deepEqual(calls.pop().options, { viewTransition: false });
});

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

test("the structural transaction commits synchronously for playback and reduced motion", () => {
  for (const [options, reducedMotion, activeTransition, expectedTransition] of [
    [{ viewTransition: false }, false, null, false],
    [{}, true, null, false],
    [{}, false, {}, false],
    [{}, false, null, true],
  ]) {
    const calls = [];
    vi.stubGlobal("HTMLElement", class {});
    vi.stubGlobal("document", {
      activeElement: null,
      activeViewTransition: activeTransition,
      startViewTransition(commit) {
        calls.push("transition");
        commit();
      },
    });
    try {
      const controller = {
        root: { dataset: {} },
        stage: { dataset: {} },
        reducedMotionQuery: { matches: reducedMotion },
        cancelWheelGesture() {},
        cancelInertia() {},
        beginInteraction() {
          calls.push("begin");
        },
        commitInteraction() {
          calls.push("commit");
        },
      };
      TimelineViewController.prototype.runStructuralTransaction.call(
        controller,
        () => calls.push("update"),
        options,
      );
      assert.deepEqual(calls, [
        "begin",
        ...(expectedTransition ? ["transition"] : []),
        "update",
        "commit",
      ]);
      assert.equal(controller.root.dataset.sceneState, "settling");
      assert.equal(controller.stage.dataset.sceneState, "settling");
    } finally {
      vi.unstubAllGlobals();
    }
  }
});
