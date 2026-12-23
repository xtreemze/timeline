import assert from "node:assert/strict";
import { test } from "vite-plus/test";

// `:has(x:not([hidden]))` makes every element a candidate match, so any DOM change under the
// anchor re-evaluates the whole document's style. The stylesheet asks `:has(x[data-shown])`
// instead, and this module keeps `data-shown` equal to "not hidden" (and not blocked).
function fakeElement({ hidden = false, attributes = {} } = {}) {
  const attrs = new Map(Object.entries(attributes));
  if (hidden) attrs.set("hidden", "");
  const el = {
    attrs,
    hasAttribute: (name) => attrs.has(name),
    getAttribute: (name) => attrs.get(name) ?? null,
    setAttribute: (name, value) => attrs.set(name, String(value)),
    removeAttribute: (name) => attrs.delete(name),
    toggleAttribute(name, force) {
      if (force) attrs.set(name, "");
      else attrs.delete(name);
      return force;
    },
  };
  return el;
}

test("data-shown follows the hidden attribute, and a blocking attribute hides it too", async () => {
  const { syncShownState } = await import("../site/shown-state.ts");
  const strip = fakeElement({ hidden: true });
  syncShownState(strip);
  assert.equal(strip.hasAttribute("data-shown"), false);
  strip.attrs.delete("hidden");
  syncShownState(strip);
  assert.equal(strip.hasAttribute("data-shown"), true);

  const focus = fakeElement({ attributes: { "data-structure": "" } });
  syncShownState(focus, ["data-structure"]);
  assert.equal(focus.hasAttribute("data-shown"), false, "structure focus is not 'shown'");
  focus.attrs.delete("data-structure");
  syncShownState(focus, ["data-structure"]);
  assert.equal(focus.hasAttribute("data-shown"), true);
});

test("mirrorShownState syncs every watched element at start and when the attribute changes", async () => {
  const { mirrorShownState } = await import("../site/shown-state.ts");
  const hiddenStrip = fakeElement({ hidden: true });
  const openReader = fakeElement();
  const byId = { "story-strip": hiddenStrip, "occurrence-reader": openReader };
  const observed = [];
  const doc = { getElementById: (id) => byId[id] ?? null };
  const stop = mirrorShownState(
    doc,
    [{ id: "story-strip" }, { id: "occurrence-reader" }, { id: "missing" }],
    (element, callback, options) => {
      observed.push({ element, callback, options });
      return () => {};
    },
  );
  assert.equal(hiddenStrip.hasAttribute("data-shown"), false);
  assert.equal(openReader.hasAttribute("data-shown"), true);
  assert.equal(observed.length, 2, "a missing element is skipped, not an error");

  hiddenStrip.attrs.delete("hidden");
  observed[0].callback();
  assert.equal(hiddenStrip.hasAttribute("data-shown"), true);
  assert.deepEqual(observed[0].options.attributeFilter.sort(), ["hidden"]);
  stop();
});

// `:root:has(...)` and `body:has(...)` are re-evaluated on every DOM change below them. The
// stylesheet reads flags on <html> instead, written only when the answer changes.
test("mirrorRootFlags sets html flags from the shell, strip, playback and story focus", async () => {
  const { mirrorRootFlags } = await import("../site/shown-state.ts");
  const shell = fakeElement({ attributes: { "data-reading": "false" } });
  const strip = fakeElement({ hidden: true });
  const focus = fakeElement();
  const progress = fakeElement({ hidden: true });
  const byId = {
    "app-shell": shell,
    "story-strip": strip,
    "story-focus": focus,
    "timeline-playback-progress": progress,
  };
  const root = fakeElement();
  const callbacks = [];
  const doc = { getElementById: (id) => byId[id] ?? null, documentElement: root };
  mirrorRootFlags(doc, undefined, (_el, callback) => {
    callbacks.push(callback);
    return () => {};
  });
  assert.equal(root.hasAttribute("data-has-shell"), true);
  assert.equal(root.hasAttribute("data-strip-shown"), false);
  assert.equal(root.hasAttribute("data-playback-shown"), false);
  assert.equal(root.hasAttribute("data-title-over-story"), true);

  strip.removeAttribute("hidden");
  progress.removeAttribute("hidden");
  shell.setAttribute("data-reading", "true");
  for (const callback of callbacks) callback();
  assert.equal(root.hasAttribute("data-strip-shown"), true);
  assert.equal(root.hasAttribute("data-playback-shown"), true);
  assert.equal(root.hasAttribute("data-title-over-story"), false);
  focus.setAttribute("data-structure", "");
  shell.setAttribute("data-reading", "false");
  for (const callback of callbacks) callback();
  assert.equal(root.hasAttribute("data-title-over-story"), false);
});
