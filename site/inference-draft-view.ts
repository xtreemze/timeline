/**
 * Renders a reconciled graph-inference proposal into the item editor's review area.
 */

import { TimelinePresentation } from "./event-presentation.ts";
import type { TimelineGraphInference } from "./graph-inference.ts";

export type InferenceProposal = ReturnType<(typeof TimelineGraphInference)["reconcileProposal"]>;

export interface InferenceDraftElements {
  readonly itemInferenceResults?: HTMLElement | null;
  readonly itemInferenceDetails?: HTMLDetailsElement | null;
  readonly itemInferenceClear?: HTMLButtonElement | null;
}

const presentation = TimelinePresentation;

function inferenceMeta(parts: unknown[]) {
  const meta = document.createElement("span");
  meta.className = "inference-candidate-meta";
  meta.textContent = parts.filter(Boolean).join(" · ");
  return meta;
}

function inferenceSources(sourceRefs: unknown) {
  const refs = Array.isArray(sourceRefs) ? sourceRefs : [];
  return refs.length ? `Sources: ${refs.join(", ")}` : "No source reference returned";
}

export function renderInferenceProposal(
  proposal: InferenceProposal,
  els: InferenceDraftElements,
): void {
  if (!els.itemInferenceResults) return;
  const elements: HTMLElement[] = [];

  const summary = document.createElement("p");
  summary.className = "inference-summary";
  summary.textContent = `${proposal.entities.length} entities · ${proposal.places.length} places · ${proposal.relationships.length} actions`;
  elements.push(summary);

  if (proposal.entities.length) {
    const heading = document.createElement("h4");
    heading.textContent = "Entities";
    elements.push(heading);
    for (const candidate of proposal.entities) {
      const row = document.createElement("div");
      row.className = "inference-candidate";
      const title = document.createElement("strong");
      title.textContent = candidate.name;
      row.append(
        title,
        inferenceMeta([
          candidate.status === "existing" ? "Existing node" : "New node",
          candidate.type,
          `${Math.round(candidate.confidence * 100)}% confidence`,
        ]),
      );
      if (candidate.semanticIconSuggestion) {
        const semanticIcon = document.createElement("span");
        semanticIcon.className = "inference-semantic-icon-suggestion";
        semanticIcon.append(
          presentation.createIcon(candidate.semanticIconSuggestion.icon, { size: 16 }),
          document.createTextNode(
            `Suggested semantic icon: ${candidate.semanticIconSuggestion.icon} · inferred · high confidence`,
          ),
        );
        semanticIcon.title = `Advisory presentation suggestion (${candidate.semanticIconSuggestion.reason}); it is not committed automatically.`;
        row.append(semanticIcon);
      }
      const support = document.createElement("small");
      support.textContent = `${inferenceSources(candidate.sourceRefs)}${candidate.rationale ? ` · ${candidate.rationale}` : ""}`;
      row.append(support);
      elements.push(row);
    }
  }

  if (proposal.places.length) {
    const heading = document.createElement("h4");
    heading.textContent = "Places";
    elements.push(heading);
    for (const candidate of proposal.places) {
      const row = document.createElement("div");
      row.className = "inference-candidate";
      const title = document.createElement("strong");
      title.textContent = candidate.name;
      const status =
        candidate.status === "existing"
          ? "Existing place"
          : candidate.status === "new"
            ? "New place with explicit coordinates"
            : "Needs coordinates before it can become a canonical place";
      row.append(
        title,
        inferenceMeta([status, `${Math.round(candidate.confidence * 100)}% confidence`]),
      );
      const support = document.createElement("small");
      support.textContent = `${[candidate.geographicIdentifier, candidate.address].filter(Boolean).join(" · ")}${candidate.rationale ? ` · ${candidate.rationale}` : ""}`;
      row.append(support);
      elements.push(row);
    }
  }

  if (proposal.relationships.length) {
    const heading = document.createElement("h4");
    heading.textContent = "Actions to apply on save";
    elements.push(heading);
    const entityByKey = new Map<string, (typeof proposal.entities)[number]>(
      proposal.entities.map((candidate): [string, (typeof proposal.entities)[number]] => [
        String(candidate.key),
        candidate,
      ]),
    );
    for (const candidate of proposal.relationships) {
      const label = document.createElement("label");
      label.className = "inference-action-candidate";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.dataset.inferenceRelationship = candidate.key;
      checkbox.checked = Boolean(candidate.selectedByDefault);
      checkbox.disabled = candidate.status === "mirrored";
      const copy = document.createElement("span");
      const title = document.createElement("strong");
      const subject = entityByKey.get(candidate.subjectKey)?.name || candidate.subjectKey;
      const object = entityByKey.get(candidate.objectKey)?.name || candidate.objectKey;
      title.textContent = `${subject} —${candidate.predicate}→ ${object}`;
      const status =
        candidate.status === "merge"
          ? "Merge context into existing action"
          : candidate.status === "mirrored"
            ? "Rejected mirrored action"
            : "New action";
      copy.append(
        title,
        inferenceMeta([status, `${Math.round(candidate.confidence * 100)}% confidence`]),
      );
      const support = document.createElement("small");
      support.textContent = `${inferenceSources(candidate.sourceRefs)}${candidate.rationale ? ` · ${candidate.rationale}` : ""}`;
      copy.append(support);
      label.append(checkbox, copy);
      elements.push(label);
    }
  }

  if (proposal.unresolved.length) {
    const heading = document.createElement("h4");
    heading.textContent = "Needs review";
    elements.push(heading);
    const list = document.createElement("ul");
    list.className = "inference-unresolved";
    for (const entry of proposal.unresolved) {
      const item = document.createElement("li");
      item.textContent = `${entry.label || entry.kind}: ${entry.reason}`;
      list.append(item);
    }
    elements.push(list);
  }

  els.itemInferenceResults.replaceChildren(...elements);
  if (els.itemInferenceDetails) els.itemInferenceDetails.open = true;
  if (els.itemInferenceClear) els.itemInferenceClear.hidden = false;
}
