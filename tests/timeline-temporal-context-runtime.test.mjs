import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

test("semantic zoom again maps whole context through local context to isolation", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");

  assert.match(source, /semanticZoomTargets\(\)/);
  // The slider maps to a span only; the window stays centred on the current focus.
  assert.match(source, /semanticZoomWindow\(/);
  assert.match(source, /semanticZoomValueForSpan/);
  assert.match(source, /aria-valuetext/);
  assert.match(source, /zoomSlider\?\.addEventListener\("input"/);
  assert.match(source, /zoomSlider\?\.addEventListener\("change"/);
});

test("temporal ticks are retained by stable calendar identity instead of rebuilt wholesale", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");

  assert.match(source, /tickScene = new Map<string, HTMLDivElement>\(\)/);
  assert.match(source, /this\.viewportDates = new TimelineViewportDates/);
  assert.match(source, /tickSceneKey\(\{ unit: tick\.spec\.unit, value: tick\.value \}\)/);
  assert.match(source, /this\.tickScene\.get\(key\)/);
  assert.match(source, /this\.stage\.append\(this\.viewportDates\.root\)/);
  assert.match(source, /if \(!this\.retention\.active\)[\s\S]*this\.tickScene/);
  assert.doesNotMatch(source, /renderTemporalContext[\s\S]{0,4000}replaceChildren/);
});

test("active interaction keeps one committed hierarchy and adopts the incoming hierarchy only on commit", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");

  assert.match(source, /committedTickSpecKey/);
  assert.match(source, /committedTickSpec: SemanticTickSpec \| null/);
  assert.match(source, /incomingHierarchy =/);
  assert.match(source, /this\.retention\.active/);
  assert.match(source, /selectedKey !== committedKey/);
  assert.match(source, /materializeTickHierarchy/);
  assert.match(source, /generateTicksForSpec/);
  assert.match(source, /dataset\.incomingTickHierarchy/);
  assert.match(source, /positionTemporalNode/);
  assert.match(source, /resolveTickLabelCollisions/);
  assert.match(source, /TEMPORAL_LABEL_GAP_PX/);
  assert.match(source, /hierarchyChangedOnCommit/);
  assert.match(source, /if \(hierarchyChangedOnCommit\) node\.remove\(\)/);
  assert.doesNotMatch(source, /const incomingAccentPlan =/);
});

test("ambient calendar context uses the viewport instead of event-positioned accents", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  assert.match(source, /TimelineClustering as clustering/);
  assert.match(source, /clustering\.planViewportDateLabels\(this\.viewport, authoritativeSpec\)/);
  assert.match(source, /clustering\.compactTickLabel/);
  assert.doesNotMatch(source, /this\.contextLabel|materializeTemporalAccents/);
  assert.match(source, /scale\.generateTicks/);
});
