import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";
import { readTimelineViewSource } from "./support/timeline-view-source.mjs";

test("timeline detail promotion is retired in favor of the composer deck", async () => {
  const [view, presentation] = await Promise.all([
    readTimelineViewSource(),
    readFile(new URL("../site/occurrence-interaction-session.ts", import.meta.url), "utf8"),
  ]);

  const ensureStart = view.indexOf("  ensureFocusPopover(): void");
  const ensureEnd = view.indexOf("\n  closeFocus(): void", ensureStart);
  const ensureBody = view.slice(ensureStart, ensureEnd);
  assert.match(ensureBody, /timelineoccurrenceeditrequest/);
  assert.match(ensureBody, /relationshipId: item\?\.relationshipId/);
  assert.doesNotMatch(ensureBody, /setPresentation\([^\n]*"expanded"/);
  assert.doesNotMatch(ensureBody, /explicitDetailOpen = true/);

  const syncStart = view.indexOf("  syncFocusedPresentation(): void");
  const syncEnd = view.indexOf("\n  syncFocusAttachment(): void", syncStart);
  const sync = view.slice(syncStart, syncEnd);
  assert.match(sync, /candidate\.node\.setExpanded\(false\)/);
  assert.doesNotMatch(sync, /renderFocus\(|syncExpandedDetailGeometry|detailHost/);

  const resolverStart = presentation.indexOf("export function resolveOccurrencePresentation");
  const resolverEnd = presentation.indexOf("\nexport function setComposerDraft", resolverStart);
  const resolver = presentation.slice(resolverStart, resolverEnd);
  assert.match(resolver, /viewport\.focused \? "focused" : "selected"/);
  assert.doesNotMatch(resolver, /return setPresentation\([^\n]*"expanded"/);
});

test("rendered timeline occurrence carries the canonical relationship identity used by its composer context", async () => {
  const [app, view] = await Promise.all([
    readFile(new URL("../site/app.ts", import.meta.url), "utf8"),
    readTimelineViewSource(),
  ]);

  assert.match(
    app,
    /const primaryRelationship = state\.relationships\.find[\s\S]*relationshipId: primaryRelationship \? String\(primaryRelationship\.id\) : undefined,[\s\S]*composition: primaryRelationship/,
  );
  assert.match(app, /relationshipId: occurrence\.relationshipId/);
  assert.match(view, /interface TimelineItem[\s\S]*relationshipId\?: string/);
  assert.match(
    view,
    /timelinefocuschange[\s\S]*relationshipId: item\.relationshipId[\s\S]*presentationSurface: "card"/,
  );
  assert.match(view, /timelineoccurrenceeditrequest[\s\S]*relationshipId: item\.relationshipId/);
});

test("card focus retains the temporal anchor without engaging the old workspace detail layout", async () => {
  const app = await readFile(new URL("../site/app.ts", import.meta.url), "utf8");

  assert.match(app, /presentationSurface === "card"/);
  assert.match(app, /classList\.toggle\("is-event-card-focused"/);
  assert.match(app, /classList\.toggle\("is-event-focused", focused && !cardFocused\)/);
  assert.match(app, /recenterGraph: !cardFocused/);
});

test("composer and result scrolling respect the current motion preference", async () => {
  const app = await readFile(new URL("../site/app.ts", import.meta.url), "utf8");
  for (const target of ["els.itemForm.", "element?."]) {
    const call = app.split(target + "scrollIntoView(")[1]?.split(");")[0];
    assert.ok(call, target);
    assert.match(
      call,
      /behavior:\s*playbackReducedMotion\.matches\s*\?\s*"instant"\s*:\s*"smooth"/,
    );
  }
});
