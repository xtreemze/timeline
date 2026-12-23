import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

test("generated proposal review is a bounded modal application sheet", async () => {
  const [html, css] = await Promise.all([
    readFile(new URL("../site/lum/index.html", import.meta.url), "utf8"),
    readFile(new URL("../site/spatial-shell.css", import.meta.url), "utf8"),
  ]);

  assert.match(
    html,
    /<ui-dialog id="project-import-review"[\s\S]*<ui-dialog-content id="project-import-review-sheet"[\s\S]*<ui-dialog-title><h2 id="project-import-review-title"/,
  );
  for (const id of [
    "project-import-review-summary",
    "project-import-review-sources",
    "project-import-review-unresolved",
    "project-import-review-findings",
    "project-import-review-notes",
    "project-import-review-instructions",
    "project-import-review-approve",
    "project-import-review-cancel",
    "project-import-review-close",
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }

  assert.match(css, /\.project-import-review-sheet \{[\s\S]*position:\s*fixed[\s\S]*inset:/);
  assert.match(css, /\.project-import-review-panel[\s\S]*overflow-y:\s*auto/);
  assert.match(css, /\.project-import-review-actions[\s\S]*min-block-size:\s*44px/);
});

test("staging opens review and approval revalidates before canonical import", async () => {
  const app = await readFile(new URL("../site/app.ts", import.meta.url), "utf8");
  const reviewView = await readFile(
    new URL("../site/project-import-review-view.ts", import.meta.url),
    "utf8",
  );

  assert.match(reviewView, /export function renderProjectImportReview/);
  assert.match(app, /renderProjectImportReview\(review, els\)/);
  assert.match(app, /function setProjectImportReviewOpen/);
  assert.match(
    app,
    /pendingProjectImportReview = staged;[\s\S]*renderProjectImportReview\(review, els\)[\s\S]*setProjectImportReviewOpen\(true\)/,
  );
  assert.match(
    app,
    /projectImportReviewApprove\.addEventListener\("click"[\s\S]*verifyStagedProjectImport\([\s\S]*applyImportedTimeline\(/,
  );
  assert.match(
    app,
    /function discardProjectImportReview[\s\S]*pendingProjectImportReview = null[\s\S]*projectImportReviewCancel\.addEventListener\("click", discardProjectImportReview/,
  );
  assert.match(
    app,
    /projectImportReviewClose\.addEventListener\("click", discardProjectImportReview/,
  );
  assert.match(
    reviewView,
    /projectImportReviewApprove\.disabled\s*=\s*review\.status !== "ready-for-user-verification"/,
  );
});

test("review makes provenance, unresolved facts, and findings visible without exposing background controls", async () => {
  const app = await readFile(new URL("../site/app.ts", import.meta.url), "utf8");
  const reviewView = await readFile(
    new URL("../site/project-import-review-view.ts", import.meta.url),
    "utf8",
  );

  assert.match(reviewView, /review\.sources/);
  assert.match(reviewView, /review\.unresolved/);
  assert.match(reviewView, /review\.warnings/);
  assert.match(reviewView, /review\.errors/);
  assert.match(reviewView, /review\.generationNotes/);
  assert.match(reviewView, /review\.verificationInstructions/);
  assert.match(reviewView, /review\.fingerprint/);

  assert.match(app, /presentationStage\.inert = Boolean\([\s\S]*ui\.importReviewOpen/);
  assert.match(app, /appToolDock\.inert = ui\.importReviewOpen/);
  assert.match(
    app,
    /projectImportReview\.addEventListener\("openchange"[\s\S]*discardProjectImportReview\(\)/,
  );
});

test("review dismissal restores focus without scrolling and verified warnings are not mislabeled as conversion warnings", async () => {
  const app = await readFile(new URL("../site/app.ts", import.meta.url), "utf8");

  assert.match(
    app,
    /setProjectImportReviewOpen[\s\S]*projectMenuToggle\.focus\(\{ preventScroll: true \}\)/,
  );
  assert.match(app, /applyImportedTimeline\(verified, "Verified import"\)/);
  assert.doesNotMatch(
    app,
    /applyImportedTimeline\(verified, "Verified import", review\.warnings\.length\)/,
  );
});
