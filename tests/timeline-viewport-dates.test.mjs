import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vite-plus/test";

// Reading Element.getAnimations() forces a style recalculation, which costs tens of
// milliseconds inside a render frame while the viewport dates change during a drag. The
// slots must cancel the animations they started themselves instead.
function fakeDocument(counters) {
  const element = () => {
    const el = {
      className: "",
      dataset: {},
      hidden: false,
      textContent: "",
      children: [],
      setAttribute() {},
      append(...nodes) {
        el.children.push(...nodes);
      },
      getAnimations() {
        counters.getAnimations += 1;
        return [];
      },
      animate() {
        const animation = {
          cancelled: false,
          cancel() {
            animation.cancelled = true;
            counters.cancelled += 1;
          },
          addEventListener() {},
        };
        counters.started.push(animation);
        return animation;
      },
    };
    return el;
  };
  return { createElement: element };
}

const fields = (day, month, year) => ({ day, month, year });
const plan = (year) => ({
  left: fields("1", "JAN", year),
  right: fields("2", "FEB", year),
  showDay: true,
  showMonth: true,
});

test("changing viewport dates never reads getAnimations and still cancels its own animations", async () => {
  const { TimelineViewportDates } = await import("../site/timeline-viewport-dates.ts");
  const counters = { getAnimations: 0, cancelled: 0, started: [] };
  const dates = new TimelineViewportDates(fakeDocument(counters));
  dates.update(plan("1900"), { start: 0, end: 10 }, false);
  dates.update(plan("1901"), { start: 5, end: 15 }, false);
  assert.ok(counters.started.length > 0, "a changed value animates");
  dates.update(plan("1902"), { start: 10, end: 20 }, false);
  assert.equal(counters.getAnimations, 0);
  assert.ok(counters.cancelled > 0, "the previous animations were cancelled");
  assert.ok(counters.started.slice(0, 2).every((animation) => animation.cancelled));
});

test("date feedback reports actual visible value changes once, not initial values or hidden fields", async () => {
  const { TimelineViewportDates, TimelineDateDetent } = await import(
    "../site/timeline-viewport-dates.ts"
  );
  const counters = { getAnimations: 0, cancelled: 0, started: [] };
  const dates = new TimelineViewportDates(fakeDocument(counters));
  const detent = new TimelineDateDetent();
  assert.equal(dates.update(plan("1900"), { start: 0, end: 10 }, true), false);
  assert.equal(dates.update(plan("1900"), { start: 1, end: 11 }, true), false);
  const changed = dates.update(plan("1901"), { start: 2, end: 12 }, true);
  assert.equal(changed, true, "both year fields change in one update even under reduced motion");
  assert.equal(detent.admit(changed, false, 10), false, "programmatic transition is silent");
  assert.equal(detent.admit(changed, true, 10), true);
  assert.equal(detent.admit(true, true, 149), false, "rapid boundaries do not stack");
  assert.equal(detent.admit(false, true, 150), false, "no pending pulse from a suppressed change");
  assert.equal(detent.admit(true, true, 150), true);
  const hidden = { ...plan("1901"), showDay: false, showMonth: false };
  assert.equal(dates.update(hidden, { start: 3, end: 13 }, true), false);
  assert.equal(
    dates.update({ ...hidden, left: fields("8", "MAR", "1901") }, { start: 4, end: 14 }, true),
    false,
  );
  assert.equal(
    dates.update(plan("1901"), { start: 5, end: 15 }, true),
    false,
    "newly shown values are not a crossing",
  );
  assert.equal(dates.update(null, { start: 0, end: 0 }, true), false);
  assert.equal(
    dates.update(plan("1902"), { start: 7, end: 17 }, true),
    false,
    "first render after reset is silent",
  );
  assert.equal(counters.getAnimations, 0);
});

test("calendar detents use one supported vibration only, never an unrelated gamepad", async () => {
  const { pulseHaptic } = await import("../site/timeline-motion.ts");
  const vibrate = vi.fn(() => true);
  const getGamepads = vi.fn(() => [{ vibrationActuator: { pulse: vi.fn() } }]);
  vi.stubGlobal("navigator", { vibrate, getGamepads });
  vi.stubGlobal("document", { visibilityState: "visible" });
  onTestFinished(() => vi.unstubAllGlobals());
  assert.equal(await pulseHaptic("date"), true);
  assert.deepEqual(vibrate.mock.calls, [[4]]);
  assert.equal(getGamepads.mock.calls.length, 0);
  vi.stubGlobal("document", { visibilityState: "hidden" });
  assert.equal(await pulseHaptic("date"), false);
  assert.equal(vibrate.mock.calls.length, 1);
  vi.stubGlobal("document", { visibilityState: "visible" });
  vi.stubGlobal("navigator", { getGamepads });
  assert.equal(await pulseHaptic("date"), false);
  assert.equal(getGamepads.mock.calls.length, 0);
});
