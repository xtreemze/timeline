import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import {
  createLatestOnlyGate,
  describeComposerStatus,
} from "../site/components/reusable/composer-async.ts";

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
