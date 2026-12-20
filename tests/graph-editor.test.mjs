import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

test("graph editor separates entity nodes, reusable places, and action-edge context", async () => {
  const html = await readFile(new URL("../site/lum/index.html", import.meta.url), "utf8");
  assert.match(html, /id="tab-graph"/);
  assert.match(html, /id="panel-graph"/);
  assert.match(html, /id="graph-node-form"/);
  assert.match(html, /id="graph-node-identity-details"/);
  assert.match(html, /id="graph-node-alternate-names"/);
  assert.match(html, /id="graph-node-identifiers"/);
  assert.match(html, /id="graph-node-source-ids"/);
  assert.match(html, /id="graph-node-properties"/);
  assert.match(html, /id="graph-node-icon"/);
  assert.match(html, /id="semantic-icon-suggestions"/);
  assert.match(html, /id="graph-place-form"/);
  assert.match(html, /id="graph-place-name"/);
  assert.match(html, /id="graph-place-latitude"/);
  assert.match(html, /id="graph-place-longitude"/);
  assert.match(html, /id="graph-place-radius"/);
  assert.match(html, /id="graph-place-icon"/);
  assert.match(html, /id="graph-place-marker-shape"/);
  assert.match(html, /id="graph-place-area"/);
  assert.match(html, /id="graph-edge-subject"/);
  assert.match(html, /id="graph-edge-predicate"/);
  assert.match(html, /id="graph-edge-object"/);
  assert.match(html, /id="graph-edge-place"/);
  assert.match(html, /id="graph-edge-item-ids"/);
  assert.match(html, /One node = one durable entity/);
  assert.match(html, /Places are map records, never graph nodes/);
  assert.match(html, /Action only: use one specific verb/);
  assert.match(html, /Self-loop edges are structurally invalid/);
  assert.match(html, /One directed action fact gets one edge/);
  assert.match(html, /Distinct reverse actions and genuine graph cycles are allowed/);
  assert.match(html, /id="graph-edge-properties"/);
  assert.match(html, /id="graph-edge-initial-state"/);
  assert.match(html, /id="graph-edge-provenance-details"/);
  assert.match(html, /id="graph-edge-source-ids"/);
  assert.match(html, /id="graph-edge-confidence"/);
  assert.match(html, /id="graph-edge-time-kind"/);
  assert.match(html, /id="graph-edge-time-kind"[\s\S]*value="event" selected/);
  assert.match(html, /Persistent \/ no temporal anchor/);
  assert.match(html, /Time\/date\/period is a property of the edge/);
  assert.match(html, /id="graph-edge-date-range"/);
});

test("entity semantic icon authoring exposes resolved preview and visible list semantics", async () => {
  const [html, source] = await Promise.all([
    readFile(new URL("../site/lum/index.html", import.meta.url), "utf8"),
    readFile(new URL("../site/app.ts", import.meta.url), "utf8"),
  ]);

  assert.match(html, /id="graph-node-icon-preview"/);
  assert.match(html, /id="graph-node-icon-status"/);
  assert.match(source, /defaultSemanticIconForEntityType/);
  assert.match(source, /function syncGraphNodeIconPreview/);
  assert.match(source, /graphNodeIcon\.addEventListener\("input"/);
  assert.match(source, /graphNodeType\.addEventListener\("input"/);
  assert.match(source, /dataset\.iconOrigin/);
  assert.match(source, /renderGraphNodes[\s\S]*presentation\.createIcon/);
});

test("place authoring suggests stable semantic place-type icons without overriding explicit choices", async () => {
  const source = await readFile(new URL("../site/app.ts", import.meta.url), "utf8");
  assert.match(source, /suggestSemanticIconForPlace/);
  assert.match(
    source,
    /graphPlaceName\.addEventListener\("input"[\s\S]*current !== "place"[\s\S]*suggestSemanticIconForPlace/,
  );
  assert.match(source, /option\.label = semanticIconLabel\(icon\)/);
});

test("timeline includes an interactive temporal node-edge graph lens", async () => {
  const [html, source, css] = await Promise.all([
    readFile(new URL("../site/lum/index.html", import.meta.url), "utf8"),
    readFile(new URL("../site/temporal-graph-view.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/styles.css", import.meta.url), "utf8"),
  ]);
  assert.match(html, /id="temporal-graph-view"/);
  assert.match(html, /class="temporal-graph-canvas"/);
  assert.match(source, /graphForWindow/);
  assert.match(source, /temporalState/);
  assert.match(source, /GraphSurfaceFactory/);
  assert.match(source, /graphselectionchange/);
  assert.doesNotMatch(source, /graphnodefocus|graphstoryfocus|graphentityfocus|graphedgefocus/);
  assert.match(source, /updateTemporalEdges/);
  assert.doesNotMatch(html, /orb-graph\.bundle\.js/);
  assert.doesNotMatch(html, /leaflet\.bundle\.js/);
  assert.doesNotMatch(html, /evidence-extraction\.bundle\.js/);
  assert.match(css, /\.temporal-graph-canvas canvas/);
});

test("application provides CRUD handlers for entity nodes, places, and structured action edges", async () => {
  const source = await readFile(new URL("../site/app.ts", import.meta.url), "utf8");
  assert.match(source, /beginGraphNodeEdit/);
  assert.match(source, /removeGraphNode/);
  assert.match(source, /beginGraphPlaceEdit/);
  assert.match(source, /removeGraphPlace/);
  assert.match(source, /renderGraphPlaces/);
  assert.match(source, /spatial\.placeFromForm/);
  assert.match(source, /spatial\.placeIdentity/);
  assert.match(source, /graphPlaceOptions/);
  assert.match(source, /placeForItem/);
  assert.match(source, /beginGraphEdgeEdit/);
  assert.match(source, /removeGraphEdge/);
  assert.match(source, /parseJsonObject/);
  assert.match(source, /parseJsonArray/);
  assert.match(source, /parseLineList/);
  assert.match(source, /graphNodeAlternateNames/);
  assert.match(source, /graphNodeSourceIds/);
  assert.match(source, /graphEdgeSourceIds/);
  assert.match(source, /graphEdgeConfidence/);
  assert.match(source, /graph\.validateEntityNode/);
  assert.match(source, /graph\.validateActionPredicate/);
  assert.match(source, /graph\.validateGraphInput/);
  assert.match(source, /graph\.findDuplicateRelationship/);
  assert.match(source, /graph\.findMirroredRelationship/);
  assert.match(source, /Keep one canonical edge and add chronology, provenance, place, confidence/);
  assert.match(source, /graphContextItemOptions/);
  assert.match(source, /placeId:\s*els\.graphEdgePlace\.value/);
  assert.match(source, /Confidence must be between 0 and 1/);
  assert.match(source, /subjectId === objectId/);
  assert.match(source, /edge cannot originate from and target the same node/);
  assert.match(source, /connected \$\{edgeCount === 1 \? "edge" : "edges"\} will also be removed/);
  for (const [handler, collection] of [
    ["removeItem", "items"],
    ["removeStory", "stories"],
    ["removeCategory", "categories"],
    ["removeGraphNode", "entities"],
    ["removeGraphPlace", "places"],
    ["removeGraphEdge", "relationships"],
  ]) {
    const start = source.indexOf(`function ${handler}(id)`);
    assert.ok(start >= 0);
    const body = source.slice(start, source.indexOf("\n}", start));
    assert.ok(
      body.includes(
        `applyProjectTransaction(state, [{ op: "delete", collection: "${collection}", id }])`,
      ),
      `${handler} must delegate deletion and reference cleanup to the application command`,
    );
  }
  assert.match(source, /collectRelationChangeForm/);
  assert.match(source, /buildGraphEdgeTime/);
  assert.match(source, /timelineviewportchange/);
  assert.match(source, /temporalGraphView\?\.setWindow/);
  assert.match(source, /applyProjectTransaction/);
  for (const collection of ["entities", "places", "relationships", "stories", "categories"]) {
    assert.match(
      source,
      new RegExp(
        `applyProjectTransaction\\(state,\\s*\\[\\s*\\{\\s*op:\\s*["']upsert["'],\\s*collection:\\s*["']${collection}["']`,
        "s",
      ),
      `${collection} form must delegate its canonical upsert to the application command`,
    );
  }
  assert.doesNotMatch(source, /state\.entities(?:\[[^\]]+\]\s*=|\.push\()/);
  assert.doesNotMatch(source, /state\.places(?:\[[^\]]+\]\s*=|\.push\()/);
  assert.doesNotMatch(source, /state\.relationships(?:\[[^\]]+\]\s*=|\.push\()/);
  assert.doesNotMatch(source, /state\.stories(?:\[[^\]]+\]\s*=|\.push\()/);
  assert.doesNotMatch(source, /state\.categories(?:\[[^\]]+\]\s*=|\.push\()/);
});

test("event editor can change relations at the event timestamp", async () => {
  const html = await readFile(new URL("../site/lum/index.html", import.meta.url), "utf8");
  assert.match(html, /id="item-relation-changes-details"/);
  assert.match(html, /data-relation-change-slot="1"/);
  assert.match(html, /value="activate"/);
  assert.match(html, /value="deactivate"/);
  assert.match(html, /value="update"/);
});

test("temporal graph exposes renderer-neutral recenter and layout refresh for presentation resizing", async () => {
  const source = await readFile(new URL("../site/temporal-graph-view.ts", import.meta.url), "utf8");
  assert.match(source, /refreshLayout\(\)/);
  assert.match(source, /this\.surface\.recenter\(\)/);
  assert.match(source, /this\.surface\.refreshLayout\(\)/);
  assert.doesNotMatch(source, /this\.orb\./);
});

test("focused presentation graph limits itself to the event neighborhood", async () => {
  const source = await readFile(new URL("../site/temporal-graph-view.ts", import.meta.url), "utf8");
  assert.match(source, /setFocus\(id:\s*string \| number \| null\)/);
  assert.match(source, /graph\.neighborhoodGraph\(this\.model, this\.focusedId/);
  assert.match(source, /relevant nodes/);
});

test("graph exploration never opens editors while graph authoring stays inside explicit Edit mode", async () => {
  const source = await readFile(new URL("../site/app.ts", import.meta.url), "utf8");
  assert.match(source, /mode:\s*"view"/);
  assert.match(source, /function presentationModeActive\(\)[\s\S]*ui\.mode !== "edit"/);
  assert.doesNotMatch(source, /graphentityfocus|graphedgefocus|graphnodefocus|graphstoryfocus/);
  assert.match(source, /graphNodeList\.addEventListener\("click"[\s\S]*beginGraphNodeEdit/);
  assert.match(source, /graphEdgeList\.addEventListener\("click"[\s\S]*beginGraphEdgeEdit/);
  assert.doesNotMatch(source, /timelinefocusedit/);
  assert.match(source, /editorToggle\??\.addEventListener\("click"/);
  assert.match(source, /resetGraphEdgeForm[\s\S]*graphEdgeTimeKind\.value = "event"/);
});

test("graph refresh rerenders through GraphSurface after reparenting or container resize", async () => {
  const view = await readFile(new URL("../site/temporal-graph-view.ts", import.meta.url), "utf8");
  assert.match(view, /new ResizeObserver\(\(entries:\s*ResizeObserverEntry\[\]\) => \{/);
  assert.match(view, /entries\.find\(\(candidate\) => candidate\.target === this\.canvas\)/);
  assert.match(view, /this\.lastCanvasSize/);
  assert.match(view, /this\.resizeObserver\.observe\(this\.canvas\)/);
  assert.match(view, /refreshLayout\(\)[\s\S]*this\.surface\.refreshLayout\(\)/);
});

test("graph editor uses the shared semantic icon vocabulary for nodes and places", async () => {
  const [html, app] = await Promise.all([
    readFile(new URL("../site/lum/index.html", import.meta.url), "utf8"),
    readFile(new URL("../site/app.ts", import.meta.url), "utf8"),
  ]);
  assert.match(html, /id="graph-node-icon"[\s\S]*list="semantic-icon-suggestions"/);
  assert.match(html, /id="graph-place-icon"[\s\S]*list="semantic-icon-suggestions"/);
  assert.match(app, /presentation\.AUTHORING_ICON_NAMES\.map/);
  assert.match(app, /attributes\.style/);
});
