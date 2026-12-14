import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { shouldRevealRequestedFocus } from "../src/application/focus-reveal-policy.ts";

test("a re-render that repeats the same story focus never moves the viewport back", () => {
  assert.equal(
    shouldRevealRequestedFocus({
      requestedId: "first",
      previousRequestedId: "first",
      itemSetChanged: false,
      overlapsViewport: false,
    }),
    false,
  );
});

test("a new focus request outside the viewport is revealed", () => {
  assert.equal(
    shouldRevealRequestedFocus({
      requestedId: "second",
      previousRequestedId: "first",
      itemSetChanged: false,
      overlapsViewport: false,
    }),
    true,
  );
});

test("a new focus request already in view does not move the viewport", () => {
  assert.equal(
    shouldRevealRequestedFocus({
      requestedId: "second",
      previousRequestedId: "first",
      itemSetChanged: false,
      overlapsViewport: true,
    }),
    false,
  );
});

test("opening a different story or project reveals its focus", () => {
  assert.equal(
    shouldRevealRequestedFocus({
      requestedId: "first",
      previousRequestedId: "first",
      itemSetChanged: true,
      overlapsViewport: true,
    }),
    true,
  );
});

test("no request means no reveal", () => {
  assert.equal(
    shouldRevealRequestedFocus({
      requestedId: null,
      previousRequestedId: "first",
      itemSetChanged: true,
      overlapsViewport: false,
    }),
    false,
  );
});
