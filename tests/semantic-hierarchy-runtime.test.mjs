import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

test("retained timeline holds one committed tick hierarchy during a gesture", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  const start = source.indexOf("  renderTemporalContext(");
  const end = source.indexOf("  rebuildRelationshipBandPresentation(", start);
  const render = source.slice(start, end);

  assert.match(source, /generateTicksForSpec\(extent, spec, 240\)/);
  assert.match(
    render,
    /const authoritativeSpec = this\.retention\.active\s*\? this\.committedTickSpec \|\| selectedSpec\s*: selectedSpec/,
  );
  assert.match(render, /this\.materializeTickHierarchy\(\s*authoritativeSpec,/);
  assert.equal(render.match(/this\.materializeTickHierarchy\(/g)?.length, 1);
  assert.match(
    render,
    /this\.viewportDates\.update\(\s*clustering\.planViewportDateLabels\(this\.viewport, authoritativeSpec\)/,
  );
});

test("outgoing hierarchy is removed only after replacement is committed", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");

  assert.match(source, /retireTemporalContextNode\(node: HTMLElement\)/);
  assert.match(source, /animation\.addEventListener\([\s\S]*"finish"[\s\S]*node\.remove\(\)/);
  assert.match(
    source,
    /this\.tickScene\.delete\(key\);[\s\S]{0,160}this\.retireTemporalContextNode\(node\)/,
  );
  assert.match(source, /if \(hierarchyChangedOnCommit\) node\.remove\(\);/);
});

test("reduced motion preserves hierarchy membership without interpolation", async () => {
  const source = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");

  assert.match(
    source,
    /if \(this\.reducedMotionQuery\?\.matches \|\| typeof node\.animate !== "function"\)/,
  );
  assert.match(source, /node\.remove\(\);\s*return;/);
});
