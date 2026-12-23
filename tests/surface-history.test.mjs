import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createSurfaceHistory } from "../site/surface-history.ts";

function harness(initialOpen = []) {
  const open = [...initialOpen];
  const calls = [];
  const controller = createSurfaceHistory({
    history: {
      pushState: () => calls.push("push"),
      back: () => calls.push("back"),
    },
    isAnySurfaceOpen: () => open.length > 0,
    closeTopSurface: () => calls.push(`close:${open.pop()}`),
  });
  return { open, calls, controller };
}

test("opening a surface pushes exactly one history entry", () => {
  const { open, calls, controller } = harness();
  controller.sync();
  assert.deepEqual(calls, []);
  open.push("composer");
  controller.sync();
  open.push("browser");
  controller.sync();
  assert.deepEqual(calls, ["push"]);
  assert.equal(controller.hasEntry, true);
});

test("Back closes the top surface and keeps an entry while others remain open", () => {
  const { open, calls, controller } = harness();
  open.push("focus", "composer");
  controller.sync();
  controller.handlePopState();
  assert.deepEqual(calls, ["push", "close:composer", "push"]);
  controller.handlePopState();
  assert.deepEqual(calls, ["push", "close:composer", "push", "close:focus"]);
  assert.equal(controller.hasEntry, false);
  assert.deepEqual(open, []);
});

test("closing the last surface in the UI removes the entry without closing anything else", () => {
  const { open, calls, controller } = harness();
  open.push("browser");
  controller.sync();
  open.pop();
  controller.sync();
  assert.deepEqual(calls, ["push", "back"]);
  controller.handlePopState();
  assert.deepEqual(calls, ["push", "back"]);
});

test("Back with no surface open is left to the browser", () => {
  const { calls, controller } = harness();
  controller.handlePopState();
  assert.deepEqual(calls, []);
});

test("only pops owned by the surface consume the associated bookmark traversal", () => {
  const { open, controller } = harness();
  assert.equal(controller.handlePopState(), false);
  open.push("focus");
  controller.sync();
  assert.equal(controller.handlePopState(), true);
  open.push("composer");
  controller.sync();
  open.pop();
  controller.sync();
  assert.equal(controller.handlePopState(), true);
  assert.equal(controller.handlePopState(), false);
});

test("choosing a story cannot push transient focus over an in-flight Browse dismissal", () => {
  const { open, calls, controller } = harness(["browser"]);
  controller.sync();
  open.pop();
  controller.sync();
  open.push("focus");
  controller.sync();
  assert.deepEqual(calls, ["push", "back"]);
  open.pop();
  controller.sync();
  assert.equal(controller.handlePopState(), true);
  assert.deepEqual(calls, ["push", "back"]);
  assert.equal(controller.hasEntry, false);
});

test("a surface still open after dismissal gets one entry on the restored page", () => {
  const { open, calls, controller } = harness(["browser"]);
  controller.sync();
  open.pop();
  controller.sync();
  open.push("composer");
  controller.sync();
  assert.equal(controller.hasEntry, false);
  controller.handlePopState();
  assert.deepEqual(calls, ["push", "back", "push"]);
  controller.handlePopState();
  assert.deepEqual(calls, ["push", "back", "push", "close:composer"]);
});
