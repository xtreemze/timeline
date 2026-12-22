import assert from "node:assert/strict";
import { test } from "vite-plus/test";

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
