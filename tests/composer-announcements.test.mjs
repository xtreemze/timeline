import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import {
  describeSelection,
  describeSuggestions,
} from "../site/components/reusable/composer-announcements.ts";

test("suggestion counts are announced with correct plurals and an empty state", () => {
  assert.equal(describeSuggestions(0), "No suggestions");
  assert.equal(describeSuggestions(1), "1 suggestion available");
  assert.equal(describeSuggestions(7), "7 suggestions available");
});

test("a single-select choice is announced as selected", () => {
  assert.equal(
    describeSelection({ label: "Ada Lovelace" }, { multiple: false, selectedCount: 1 }),
    "Ada Lovelace selected",
  );
});

test("multi-select announces add and remove with the running count", () => {
  assert.equal(
    describeSelection({ label: "Ada" }, { multiple: true, selectedCount: 2, removed: false }),
    "Ada added, 2 selected",
  );
  assert.equal(
    describeSelection({ label: "Ada" }, { multiple: true, selectedCount: 1, removed: true }),
    "Ada removed, 1 selected",
  );
});
