import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

test("timeline pinch keeps the gesture midpoint anchored in time", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  assert.match(source, /touchPointers = new Map<number, TouchPointerState>\(\)/);
  assert.match(source, /const beginPinch = \(\): boolean =>/);
  assert.match(source, /anchorTime: this\.viewport\.start \+ span \* geometry\.ratio/);
  assert.match(source, /this\.pinch\.distance \/ geometry\.distance/);
  assert.match(source, /this\.pinch\.anchorTime - nextSpan \* geometry\.ratio/);
  assert.match(source, /this\.emitViewport\(false\)/);
});

test("double tap zooms around the tapped temporal coordinate", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  assert.match(source, /DOUBLE_TAP_ZOOM_FACTOR\s*=\s*0\.5/);
  assert.match(source, /TOUCH_DOUBLE_TAP_MS\s*=\s*320/);
  assert.match(source, /TOUCH_DOUBLE_TAP_DISTANCE_PX\s*=\s*28/);
  assert.match(source, /const registerTouchTap/);
  assert.match(source, /zoomable:\s*!interactiveTarget \|\| Boolean\(timelineOccurrenceTarget\)/);
  assert.match(source, /tap\.cancelled \|\| !tap\.zoomable/);
  assert.match(
    source,
    /addEventListener\("dblclick"[\s\S]*zoomTimelineAtClientPoint\(event\.clientX, event\.clientY, occurrenceTarget\?\.dataset\.id\)/,
  );
  // The tap window is measured on input timestamps, so a long task between
  // the taps cannot turn a quick double-tap into two single taps.
  assert.match(
    source,
    /const registerTouchTap[\s\S]*?const now = Number\(event\.timeStamp\) \|\| performance\.now\(\)/,
  );
  assert.match(source, /nextSpan = Math\.max\(MIN_SPAN_MS, span \* DOUBLE_TAP_ZOOM_FACTOR\)/);
  assert.match(source, /start: anchor - nextSpan \* anchorRatio/);
});

test("card double-tap is identity-bound and centers the occurrence rather than its card geometry", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  assert.match(source, /previous\.occurrenceId === tap\.occurrenceId/);
  assert.match(source, /zoomTimelineAtClientPoint\(point\.x, point\.y, tap\.occurrenceId\)/);
  assert.match(
    source,
    /zoomTimelineAtClientPoint\(event\.clientX, event\.clientY, occurrenceTarget\?\.dataset\.id\)/,
  );
  assert.match(
    source,
    /const item = occurrenceId[\s\S]*?this\.items\.find\(\(candidate\) => candidate\.id === occurrenceId\)/,
  );
  assert.match(source, /const anchorRatio = item \? 0\.5 : ratio/);
  assert.match(
    source,
    /if \(tap\.occurrenceId\) \{[\s\S]*?this\.activateOccurrence\(id, \{ openReader: false \}\)/,
  );
  assert.match(
    source,
    /const selectOccurrence = \(event: MouseEvent\): void => \{[\s\S]*?event\.detail > 1[\s\S]*?this\.lastActivatedOccurrenceId === record\.item\.id[\s\S]*?return;/,
  );
});

test("one-finger pan caches surface geometry instead of forcing layout on every pointer move", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  const moveStart = source.indexOf('this.surface.addEventListener("pointermove"');
  const finishStart = source.indexOf("const finishPointer", moveStart);
  const pointerMoveBody = source.slice(moveStart, finishStart);

  assert.match(source, /usableLength: number/);
  assert.match(source, /this\.startInertia\(releaseVelocity, drag\.usableLength\)/);
  assert.doesNotMatch(pointerMoveBody, /getBoundingClientRect\(\)/);
});

test("pinch can hand off continuously to one-finger pan", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  assert.match(source, /const remaining = Array\.from\(this\.touchPointers\.values\(\)\)\[0\]/);
  assert.match(source, /beginSurfaceDrag\(remaining\.pointerId, remaining\)/);
  assert.match(source, /releasePointerCapture\(event\.pointerId\)/);
});

test("interrupted touch gestures clear capture state and commit the retained epoch", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  assert.match(source, /const abortSurfaceGesture = \(\): void =>/);
  assert.match(source, /this\.touchPointers\.clear\(\)/);
  assert.match(source, /this\.pinch = null/);
  assert.match(source, /window\.addEventListener\("blur", abortSurfaceGesture\)/);
  assert.match(source, /document\.addEventListener\("visibilitychange"/);
  assert.match(source, /window\.addEventListener\("orientationchange", abortSurfaceGesture\)/);
  assert.match(source, /visualViewport\?\.addEventListener\("resize"/);
  assert.match(source, /this\.commitInteraction\(\)/);
});
