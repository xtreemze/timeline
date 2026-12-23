import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import {
  createLatestOnlyGate,
  describeComposerStatus,
  reconcileActiveIndex,
} from "../site/components/reusable/composer-async.ts";

const opt = (id, disabled = false) => ({ id, disabled });

test("active option is retained by stable id when suggestions reorder", () => {
  const next = [opt("c"), opt("a"), opt("b")];
  assert.equal(reconcileActiveIndex(next, "b", 0), 2);
});

test("a vanished active option moves to the nearest enabled option, preferring the following one", () => {
  const next = [opt("a"), opt("b"), opt("c"), opt("d")];
  assert.equal(reconcileActiveIndex(next, "gone", 2), 2);
  const withDisabled = [opt("a"), opt("b", true), opt("c", true), opt("d")];
  assert.equal(reconcileActiveIndex(withDisabled, "gone", 1), 0);
  assert.equal(reconcileActiveIndex(withDisabled, "gone", 2), 3);
  assert.equal(reconcileActiveIndex([opt("a"), opt("b", true)], "gone", 1), 0);
});

test("a disabled retained id is treated as vanished; empty and all-disabled lists resolve to 0", () => {
  assert.equal(reconcileActiveIndex([opt("a"), opt("b", true)], "b", 1), 0);
  assert.equal(reconcileActiveIndex([], "a", 3), 0);
  assert.equal(reconcileActiveIndex([opt("a", true)], undefined, 0), 0);
});

test("without a retained id the previous index is clamped", () => {
  assert.equal(reconcileActiveIndex([opt("a"), opt("b")], undefined, 9), 1);
});

test("latest-only gate rejects stale results and aborts the superseded request", () => {
  const gate = createLatestOnlyGate();
  const first = gate.begin();
  assert.equal(first.isCurrent(), true);
  const second = gate.begin();
  assert.equal(first.isCurrent(), false);
  assert.equal(first.signal.aborted, true);
  assert.equal(second.isCurrent(), true);
  assert.equal(second.signal.aborted, false);
  gate.cancel();
  assert.equal(second.isCurrent(), false);
  assert.equal(second.signal.aborted, true);
});

test("status wording covers ready, loading and error without fake options", () => {
  assert.equal(describeComposerStatus("loading", 0), "Loading suggestions");
  assert.equal(describeComposerStatus("error", 0, "Offline"), "Offline");
  assert.equal(describeComposerStatus("error", 0), "Suggestions failed to load");
  assert.equal(describeComposerStatus("ready", 0), "No suggestions");
  assert.equal(describeComposerStatus("ready", 2), "2 suggestions available");
});

test("an equidistant tie prefers the following option", () => {
  const tie = [opt("a"), opt("b", true), opt("c")];
  assert.equal(reconcileActiveIndex(tie, "gone", 1), 2);
});
