/**
 * Renders a staged project import into the review dialog's elements.
 */

import type { StagedProjectImport } from "../src/application/project-import-review.ts";
import type { TimelineState } from "./timeline-state/types.ts";

export interface ProjectImportReviewElements {
  readonly projectImportReviewStatus: HTMLElement;
  readonly projectImportReviewSummary: HTMLElement;
  readonly projectImportReviewFingerprint: HTMLElement;
  readonly projectImportReviewSources: HTMLUListElement;
  readonly projectImportReviewUnresolved: HTMLUListElement;
  readonly projectImportReviewFindings: HTMLUListElement;
  readonly projectImportReviewNotes: HTMLElement;
  readonly projectImportReviewInstructions: HTMLUListElement;
  readonly projectImportReviewApprove: HTMLButtonElement;
}

function reviewListItem(text: string, className = ""): HTMLLIElement {
  const item = document.createElement("li");
  item.textContent = text;
  if (className) item.className = className;
  return item;
}

export function renderProjectImportReview(
  review: StagedProjectImport<TimelineState>,
  els: ProjectImportReviewElements,
): void {
  const summary = review.summary;
  els.projectImportReviewStatus.textContent =
    review.status === "ready-for-user-verification"
      ? "This generated project has passed structural checks but still requires your verification."
      : "This generated project cannot be approved until the reported errors are repaired.";
  els.projectImportReviewSummary.textContent = `${summary.items} items · ${summary.stories} stories · ${summary.entities} entities · ${summary.relationships} relationships · ${summary.places} places · ${summary.evidence} evidence records · ${summary.sources} sources`;
  els.projectImportReviewFingerprint.textContent = review.fingerprint;

  const sourceItems = review.sources.map((source) => {
    const id = String(source.id ?? "source");
    const title = String(source.title ?? id);
    const locator = String(source.locator ?? "").trim();
    return reviewListItem(locator ? `${title} · ${locator}` : title);
  });
  els.projectImportReviewSources.replaceChildren(
    ...(sourceItems.length ? sourceItems : [reviewListItem("No source manifest supplied.")]),
  );

  els.projectImportReviewUnresolved.replaceChildren(
    ...(review.unresolved.length
      ? review.unresolved.map((entry) => reviewListItem(entry))
      : [reviewListItem("No unresolved facts were reported.")]),
  );

  const findings = [
    ...review.errors.map((entry) =>
      reviewListItem(`Error: ${entry}`, "project-import-review-findings-error"),
    ),
    ...review.warnings.map((entry) => reviewListItem(`Warning: ${entry}`)),
  ];
  els.projectImportReviewFindings.replaceChildren(
    ...(findings.length ? findings : [reviewListItem("No validation findings.")]),
  );

  els.projectImportReviewNotes.textContent =
    review.generationNotes || "No generation notes were supplied.";
  els.projectImportReviewInstructions.replaceChildren(
    ...(review.verificationInstructions.length
      ? review.verificationInstructions.map((entry) => reviewListItem(entry))
      : [
          reviewListItem(
            "Inspect the sources, evidence, chronology, entities, relationships, dates, and places before approval.",
          ),
        ]),
  );

  els.projectImportReviewApprove.disabled =
    review.status !== "ready-for-user-verification" || review.errors.length > 0;
}
