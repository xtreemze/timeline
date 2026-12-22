import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import {
  clampIndex,
  firstEnabledIndex,
  lastEnabledIndex,
  moveActiveIndex,
  wheelStep,
  wrapIndex,
} from "../site/components/reusable/listbox-navigation.ts";

const rows = (...flags) => flags.map((disabled) => ({ disabled }));

test("wrap and clamp handle empty lists and negative indexes", () => {
  assert.equal(wrapIndex(-1, 4), 3);
  assert.equal(wrapIndex(4, 4), 0);
  assert.equal(wrapIndex(2, 0), 0);
  assert.equal(clampIndex(-3, 4), 0);
  assert.equal(clampIndex(9, 4), 3);
  assert.equal(clampIndex(1, 0), 0);
});

test("moving skips disabled options and wraps in both directions", () => {
  const options = rows(false, true, false);
  assert.equal(moveActiveIndex(options, 0, 1), 2);
  assert.equal(moveActiveIndex(options, 2, 1), 0);
  assert.equal(moveActiveIndex(options, 0, -1), 2);
});

test("moving with nothing enabled keeps the active index", () => {
  assert.equal(moveActiveIndex(rows(true, true), 1, 1), 1);
  assert.equal(moveActiveIndex([], 0, 1), 0);
});

test("home and end pick the first and last enabled option", () => {
  const options = rows(true, false, false, true);
  assert.equal(firstEnabledIndex(options), 1);
  assert.equal(lastEnabledIndex(options), 2);
  assert.equal(firstEnabledIndex(rows(true)), 0);
  assert.equal(lastEnabledIndex(rows(true)), 0);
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

import {
  activeDescendantId,
  isListboxExpanded,
} from "../site/components/reusable/listbox-navigation.ts";

test("aria-activedescendant only resolves to an existing enabled option", () => {
  const id = (index) => `opt-${index}`;
  const options = [{ disabled: false }, { disabled: true }];
  assert.equal(activeDescendantId(options, 0, id), "opt-0");
  assert.equal(activeDescendantId(options, 1, id), null);
  assert.equal(activeDescendantId(options, 5, id), null);
  assert.equal(activeDescendantId([], 0, id), null);
});

test("listbox expansion needs an enabled host and options", () => {
  assert.equal(isListboxExpanded(false, 2), true);
  assert.equal(isListboxExpanded(true, 2), false);
  assert.equal(isListboxExpanded(false, 0), false);
});
