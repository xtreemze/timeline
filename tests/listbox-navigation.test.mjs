import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import {
  clampIndex,
  wheelStep,
  wrapIndex,
} from "../site/components/reusable/listbox-navigation.ts";

test("wrap and clamp handle empty lists and negative indexes", () => {
  assert.equal(wrapIndex(-1, 4), 3);
  assert.equal(wrapIndex(4, 4), 0);
  assert.equal(wrapIndex(2, 0), 0);
  assert.equal(clampIndex(-3, 4), 0);
  assert.equal(clampIndex(9, 4), 3);
  assert.equal(clampIndex(1, 0), 0);
});

test("wheel steps ignore zoom and horizontal gestures and throttle bursts", () => {
  const base = { deltaX: 0, deltaY: 40, ctrlKey: false, timeStamp: 1000 };
  assert.deepEqual(wheelStep({ ...base, ctrlKey: true }, 0), { handled: false });
  assert.deepEqual(wheelStep({ ...base, deltaX: 40 }, 0), { handled: false });
  assert.deepEqual(wheelStep({ ...base, deltaY: 0 }, 0), { handled: false });
  assert.deepEqual(wheelStep(base, 0), { handled: true, step: 1, stepAt: 1000 });
  assert.deepEqual(wheelStep({ ...base, deltaY: -40, timeStamp: 1010 }, 1000), {
    handled: true,
    step: 0,
    stepAt: 1000,
  });
  assert.deepEqual(wheelStep({ ...base, deltaY: -40, timeStamp: 1100 }, 1000), {
    handled: true,
    step: -1,
    stepAt: 1100,
  });
});

import {
  centeredScrollTop,
  revealDelta,
  toggleSelection,
} from "../site/components/reusable/listbox-navigation.ts";

test("centering clamps to the scroll range", () => {
  const base = { choiceHeight: 40, clientHeight: 200, scrollHeight: 1000 };
  assert.equal(centeredScrollTop({ ...base, choiceTop: 10, scrollTop: 0 }), 0);
  assert.equal(centeredScrollTop({ ...base, choiceTop: 300, scrollTop: 100 }), 320);
  assert.equal(centeredScrollTop({ ...base, choiceTop: 900, scrollTop: 700 }), 800);
  assert.equal(centeredScrollTop({ ...base, scrollHeight: 100, choiceTop: 50, scrollTop: 0 }), 0);
});

test("reveal delta is zero inside the panel and signed outside it", () => {
  const panel = { top: 100, bottom: 300 };
  assert.equal(revealDelta({ top: 120, bottom: 160 }, panel), 0);
  assert.equal(revealDelta({ top: 80, bottom: 120 }, panel), -20);
  assert.equal(revealDelta({ top: 280, bottom: 330 }, panel), 30);
});

test("selection toggles by stable id and ignores disabled options", () => {
  const a = { id: "a" };
  const b = { id: "b" };
  assert.deepEqual(toggleSelection([a], b, true), { selected: [a, b], removed: false });
  assert.deepEqual(toggleSelection([a, b], { id: "a" }, true), { selected: [b], removed: true });
  assert.deepEqual(toggleSelection([a], b, false), { selected: [b], removed: false });
  assert.deepEqual(toggleSelection([a], { id: "c", disabled: true }, true), {
    selected: [a],
    removed: false,
  });
});

import { activeDescendantId } from "../site/components/reusable/listbox-navigation.ts";

test("aria-activedescendant only resolves to an existing enabled option", () => {
  const id = (index) => `opt-${index}`;
  const options = [{ disabled: false }, { disabled: true }];
  assert.equal(activeDescendantId(options, 0, id), "opt-0");
  assert.equal(activeDescendantId(options, 1, id), null);
  assert.equal(activeDescendantId(options, 5, id), null);
  assert.equal(activeDescendantId([], 0, id), null);
});
