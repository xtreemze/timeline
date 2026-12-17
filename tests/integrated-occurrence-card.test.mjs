import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";
import { TimelineViewController } from "../site/timeline-view.ts";

test("expanded occurrence offers a sentence and routes editing through the shared composer", async () => {
  const [view, app, css, composer, contextDeck] = await Promise.all([
    readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/app.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/timeline-view.css", import.meta.url), "utf8"),
    readFile(new URL("../site/components/occurrence-composer.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/occurrence-context-deck.ts", import.meta.url), "utf8"),
  ]);
  assert.match(view, /timeline-occurrence-sentence/);
  assert.match(view, /timelineoccurrenceeditrequest/);
  assert.match(view, /occurrenceContextDeckFrames\(item\.media, item\.description\)/);
  assert.match(composer, /occurrenceContextDeckFrames/);
  assert.match(composer, /<luum-occurrence-deck class="composer-context-deck">/);
  assert.match(contextDeck, /kind: "context"/);
  assert.match(app, /selectedItem\?\.media[\s\S]*\.map\(\(entry\)/);
  assert.match(app, /addEventListener\("timelineoccurrenceeditrequest"/);
  assert.match(app, /setOccurrenceComposerOpen\(true\)/);
  assert.match(css, /\.timeline-event-detail \.timeline-occurrence-sentence/);
  assert.match(css, /\.timeline-event-detail \.timeline-focus-hero/);
});

test("card field selection opens the shared composer at the matching sentence section", async () => {
  const [view, app, composer] = await Promise.all([
    readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/app.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/components/occurrence-composer.ts", import.meta.url), "utf8"),
  ]);
  assert.match(view, /detail: \{ id: item\.id, relationshipId: item\.relationshipId, field \}/);
  assert.match(app, /occurrenceComposer\.focusSection\(field\)/);
  assert.match(composer, /composerEditableSections\(this\.value\)/);
  assert.match(
    composer,
    /const start = section\?\.start \?\? this\.value\.length;\s*const end = section\?\.end \?\? this\.value\.length;/,
  );
  assert.match(composer, /this\.focusInputRange\(start, end\)/);
  assert.match(
    composer,
    /private focusInputRange\(start: number, end = start\)[\s\S]*input\.setSelectionRange\(start, end\)/,
  );
});

test("direct occurrence activation always requests the composer, including an already-focused card", async () => {
  const events = [];
  const focusCalls = [];
  const controller = Object.assign(Object.create(TimelineViewController.prototype), {
    items: [{ id: "point", relationshipId: "fact" }, { id: "range" }],
    focusedId: "point",
    root: { dispatchEvent: (event) => events.push(event) },
    relationshipForItem: (item) =>
      item.relationshipId
        ? { kind: "relationship", id: item.relationshipId }
        : { kind: "occurrence", id: item.id },
    focusItem(id, options) {
      this.focusedId = id;
      focusCalls.push({ id, options });
      return true;
    },
  });
  assert.equal(controller.activateOccurrence("point"), true);
  assert.equal(controller.activateOccurrence("point"), true);
  assert.deepEqual(focusCalls, [], "reopening the focused point must not shift the viewport");
  assert.deepEqual(
    events.map((event) => [event.type, event.bubbles, event.detail]),
    [
      [
        "timelineoccurrenceeditrequest",
        true,
        { id: "point", relationshipId: "fact", selection: { kind: "relationship", id: "fact" } },
      ],
      [
        "timelineoccurrenceeditrequest",
        true,
        { id: "point", relationshipId: "fact", selection: { kind: "relationship", id: "fact" } },
      ],
    ],
  );

  // Touch selection is immediate, but the overlay waits for arbiter resolution.
  assert.equal(controller.activateOccurrence("range", { openReader: false }), true);
  assert.deepEqual(focusCalls, [
    { id: "range", options: { moveViewport: false, transition: false } },
  ]);
  assert.equal(events.length, 2);
  controller.requestOccurrenceReader("range");
  assert.equal(events.at(-1).detail.id, "range");
  assert.equal(controller.activateOccurrence("missing"), false);
  assert.equal(events.length, 3);

  const view = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  assert.doesNotMatch(
    view,
    /if \(this\.focusedId === item\.id\) \{\s*this\.ensureFocusPopover\(\);/,
  );
  assert.match(view, /timeline-semantic-occurrence[\s\S]*timelineoccurrenceeditrequest/);
  assert.match(
    view,
    /activateCommittedCluster[\s\S]*timelineoccurrenceeditrequest[\s\S]*relationshipId: this\.items\.find\(\(item\) => item\.id === selectedId\)\?\.relationshipId/,
  );
});
