import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";
import { readTimelineViewSource } from "./support/timeline-view-source.mjs";

test("timeline controller implements every focus command used by app orchestration", async () => {
  const [app, view] = await Promise.all([
    readFile(new URL("../site/app.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8"),
  ]);

  assert.match(app, /timelineView\?\.focusAdjacent\(/);
  assert.match(app, /timelineView\?\.stepFocusMedia\(/);
  assert.match(view, /focusAdjacent\(\s*delta: number/);
  assert.match(view, /stepFocusMedia\(delta: number\)/);
});

test("focused ranges recover duration and delegate retained media controls to the deck", async () => {
  const [deck, css] = await Promise.all([
    readFile(new URL("../site/components/occurrence-media-deck.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/timeline-view.css", import.meta.url), "utf8"),
  ]);

  assert.match(deck, /timeline-focus-hero-image/);
  assert.match(deck, /timeline-focus-slideshow-controls/);
  assert.match(deck, /timeline-focus-slide-dot/);
  assert.match(deck, /aria-current/);
  assert.match(css, /\.timeline-focus-hero-image/);
  assert.match(css, /\.timeline-focus-slide-dot/);
});

test("media stepping updates only the focused deck instead of rerendering detail", async () => {
  const view = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");

  assert.match(
    view,
    /stepFocusMedia\(delta: number\)[\s\S]*querySelector<LuumOccurrenceDeckElement>[\s\S]*deck\?\.stepBy\(direction\)/,
  );
  assert.doesNotMatch(
    view,
    /stepFocusMedia\(delta: number\)[\s\S]{0,900}this\.renderFocus\(item\)/,
  );
  assert.doesNotMatch(view, /stepFocusMedia\(delta: number\)[\s\S]{0,900}this\.render\(\)/);
});

test("retained event terminals preserve semantic media, tag icons, and connector weight", async () => {
  const [view, card, css] = await Promise.all([
    readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/components/timeline-event-card.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/timeline-view.css", import.meta.url), "utf8"),
  ]);

  assert.match(card, /timeline-event-art-image/);
  assert.match(card, /timeline-event-icon-badge/);
  assert.match(card, /primaryTag[\s\S]*iconName/);
  assert.match(card, /class LuumEventCardElement extends LitElement/);
  assert.match(card, /setSemanticItem\(item: TimelineEventCardItem\)/);
  assert.match(card, /data-timeline-icon/);
  assert.match(card, /this\.dataset\.connectorWeight/);
  assert.match(card, /aria-controls=\$\{detailId\}/);
  assert.match(card, /aria-expanded="false"/);
  assert.match(card, /setExpanded\(expanded: boolean\)/);
  assert.match(card, /setAttribute\("aria-expanded", String\(expanded\)\)/);
  assert.match(card, /class="timeline-event-detail"/);
  assert.match(
    view,
    /connectorWeight === "fine" \? 1 : item\.connectorWeight === "strong" \? 4 : 2/,
  );
  assert.match(css, /\.timeline-event-art-image/);
  assert.match(css, /\.timeline-event-icon-badge/);
});

test("timeline uses a Lit custom-element ownership boundary without reactive scene rendering", async () => {
  const [html, view] = await Promise.all([
    readFile(new URL("../site/lum/index.html", import.meta.url), "utf8"),
    readFile(new URL("../site/components/timeline-element.ts", import.meta.url), "utf8"),
  ]);

  assert.match(html, /<luum-timeline id="timeline-view"/);
  assert.match(html, /<\/luum-timeline>/);
  assert.match(
    view,
    /import \{ RetainedTimelineElement \} from "\.\/reusable\/retained-timeline\.ts"/,
  );
  assert.match(
    view,
    /class LuumTimelineElement extends RetainedTimelineElement<TimelineViewController>/,
  );
  assert.match(view, /protected override createTimelineController\(\): TimelineViewController/);
  assert.match(view, /return new TimelineViewController\(this\)/);
  assert.match(view, /customElements\.define\("luum-timeline", LuumTimelineElement\)/);
});

test("retained event cards use Lit for semantic content but not interaction geometry", async () => {
  const [view, card] = await Promise.all([
    readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/components/timeline-event-card.ts", import.meta.url), "utf8"),
  ]);

  assert.match(card, /customElements\.define\("luum-event-card", LuumEventCardElement\)/);
  assert.match(view, /new LuumEventCardElement\(\)/);
  assert.match(view, /contentRevision: ""/);
  assert.match(view, /this\.updateRecordContent\(record\)/);
  assert.match(
    view,
    /if \(record\.contentRevision !== revision\)[\s\S]*node\.setSemanticItem\(item\)/,
  );
  const positionStart = view.search(/\n {2}positionRecord\(\s*record: SceneRecord/);
  const positionEnd = view.indexOf("\n  animateEntry(", positionStart);
  assert.ok(
    positionStart >= 0 && positionEnd > positionStart,
    "positionRecord method must be found",
  );
  const positionBody = view.slice(positionStart, positionEnd);
  assert.match(positionBody, /node\.style\.transform/);
  assert.doesNotMatch(positionBody, /requestUpdate|setSemanticItem/);
});

test("world graph mounts behind a Lit lifecycle boundary", async () => {
  const [html, source] = await Promise.all([
    readFile(new URL("../site/lum/index.html", import.meta.url), "utf8"),
    readFile(new URL("../site/components/world-surface-element.ts", import.meta.url), "utf8"),
  ]);

  assert.match(html, /<luum-world-surface id="temporal-graph-view"/);
  assert.match(html, /<\/luum-world-surface>/);
  assert.match(source, /extends ImperativeSurfaceElement<WorldSurfaceOwnedView>/);
  assert.match(source, /adoptView\([\s\S]*adoptSurfaceController\(view\)/);
  assert.match(source, /disconnectedCallback\(\)[\s\S]*releaseSurfaceController\(\)/);
});

test("Lit event card has no ambient Timeline globals", async () => {
  const card = await readFile(
    new URL("../site/components/timeline-event-card.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(card, /globalThis\.Timeline/);
  assert.match(card, /import \{ createIcon \} from "\.\.\/event-presentation\.ts"/);
});

test("timeline points and ranges share zoom gestures and ranges offer an explicit event action", async () => {
  const view = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");

  assert.match(view, /interactive:\s*Boolean\(timelineInteractionTarget\)/);
  assert.match(view, /zoomable:\s*!interactiveTarget \|\| Boolean\(timelineOccurrenceTarget\)/);
  assert.match(view, /tap\.cancelled \|\| !tap\.zoomable/);
  assert.match(
    view,
    /tap\.interactive[\s\S]*TOUCH_TAP_MOVE_TOLERANCE_PX[\s\S]*beginSurfaceDrag\(event\.pointerId, \{ x: tap\.startX, y: tap\.startY \}\)/,
  );
  assert.match(
    view,
    /timelineOccurrenceTarget[\s\S]*"\.timeline-event-terminal, \.timeline-range-segment"/,
  );
  assert.match(
    view,
    /addEventListener\("dblclick"[\s\S]*zoomTimelineAtClientPoint\(event\.clientX, event\.clientY, occurrenceTarget\?\.dataset\.id\)/,
  );
  assert.match(
    view,
    /activateOccurrence\(\s*id: string,\s*\{\s*openReader = true,\s*userInitiated = false,\s*source,\s*\}:\s*\{\s*openReader\?: boolean;\s*userInitiated\?: boolean;\s*source\?: "touch" \| "pointer" \| "keyboard";\s*\} = \{\},\s*\): boolean[\s\S]*focusItem\(id, \{ moveViewport: false, transition: false \}\)[\s\S]*const selectOccurrence[\s\S]*this\.activateOccurrence\(record\.item\.id, \{\s*userInitiated: event\.isTrusted,\s*source: event\.detail === 0 \? "keyboard" : "pointer",\s*\}\)[\s\S]*terminal\.addEventListener\("click", selectOccurrence\)[\s\S]*range\.addEventListener\("click", selectOccurrence\)/,
  );
  assert.match(view, /borderBoxSize[\s\S]*contentRect\.width[\s\S]*contentRect\.height/);
});

test("the timeline controller no longer carries the retired focus renderer", async () => {
  const view = await readTimelineViewSource();
  assert.doesNotMatch(view, /\brenderFocus\b|\bcreateFocusHero\b/);
  // The deck custom element must stay registered by the view that renders it.
  assert.match(view, /^import "\.\/components\/occurrence-media-deck\.ts";$/m);
});
