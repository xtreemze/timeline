import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vite-plus/test";
import { pulseHaptic } from "../site/timeline-motion.ts";

function harness({ native = true, hidden = false, reject = false } = {}) {
  const postMessage = vi.fn(async () => {
    if (reject) throw new Error("Unavailable native response");
    return true;
  });
  const vibrate = vi.fn(() => true);
  vi.stubGlobal("document", { visibilityState: hidden ? "hidden" : "visible" });
  vi.stubGlobal(
    "window",
    native ? { webkit: { messageHandlers: { lumHaptic: { postMessage } } } } : {},
  );
  vi.stubGlobal("navigator", { vibrate });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  return { postMessage, vibrate };
}

test("trusted long press submits a single typed native request instead of vibration", async () => {
  const { postMessage, vibrate } = harness();
  assert.equal(await pulseHaptic("long-press", true), true);
  assert.deepEqual(postMessage.mock.calls, [[{ version: 1, kind: "long-press" }]]);
  assert.equal(vibrate.mock.calls.length, 0);
});

test("native transport is silent for programmatic, unknown and hidden events", async () => {
  const { postMessage, vibrate } = harness();
  assert.equal(await pulseHaptic("cluster"), false);
  assert.equal(await pulseHaptic("selection"), false);
  assert.equal(await pulseHaptic("unknown", true), false);
  assert.equal(postMessage.mock.calls.length, 0);
  assert.equal(vibrate.mock.calls.length, 0);
  vi.stubGlobal("document", { visibilityState: "hidden" });
  assert.equal(await pulseHaptic("long-press", true), false);
  assert.equal(postMessage.mock.calls.length, 0);
});

test("native rejection does not double-pulse through a second transport", async () => {
  const { postMessage, vibrate } = harness({ reject: true });
  assert.equal(await pulseHaptic("long-press", true), false);
  assert.equal(postMessage.mock.calls.length, 1);
  assert.equal(vibrate.mock.calls.length, 0);
});

test("browser long presses use the existing selection-style pulse", async () => {
  const { postMessage, vibrate } = harness({ native: false });
  assert.equal(await pulseHaptic("long-press", true), true);
  assert.equal(postMessage.mock.calls.length, 0);
  assert.deepEqual(vibrate.mock.calls, [[7]]);
});

test("touch and trackpad gestures do not rumble an unrelated connected controller", async () => {
  const { vibrate } = harness({ native: false });
  const playEffect = vi.fn(async () => true);
  vi.stubGlobal("navigator", {
    vibrate,
    getGamepads: () => [{ vibrationActuator: { playEffect } }],
  });
  assert.equal(await pulseHaptic("long-press", true, "touch"), true);
  assert.equal(await pulseHaptic("long-press", true, "pointer"), false);
  assert.equal(playEffect.mock.calls.length, 0);
  assert.deepEqual(vibrate.mock.calls, [[7]]);
});

test("only the initiating controller gets rumble and native or mobile transports are not duplicated", async () => {
  const { postMessage, vibrate } = harness();
  const playEffect = vi.fn(async () => true);
  const originatingController = { vibrationActuator: { playEffect } };
  const unrelated = vi.fn(async () => true);
  vi.stubGlobal("navigator", {
    vibrate,
    getGamepads: () => [{ vibrationActuator: { playEffect: unrelated } }, originatingController],
  });
  assert.equal(await pulseHaptic("selection", true, originatingController), true);
  assert.equal(playEffect.mock.calls.length, 1);
  assert.equal(unrelated.mock.calls.length, 0);
  assert.equal(postMessage.mock.calls.length, 0);
  assert.equal(vibrate.mock.calls.length, 0);
});
