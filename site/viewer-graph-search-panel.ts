/**
 * Viewer graph search panel: renders ranked node and edge hits and hands a chosen hit back
 * to the application as a selection.
 */

import {
  createViewerGraphSearch,
  type ViewerGraphHit,
} from "../src/application/viewer-graph-search.ts";
import { timelineItemIdForRelationshipSelection } from "./occurrence-composer-selection.ts";
import type { TimelineItemRecord, TimelineState } from "./timeline-state/types.ts";

export interface ViewerGraphSearchElements {
  readonly viewerSearchQuery: HTMLInputElement;
  readonly viewerSearchStatus: HTMLElement;
  readonly viewerSearchResults: HTMLUListElement;
  readonly viewerSearchOpenEvent: HTMLButtonElement;
}

export interface ViewerGraphSearchDependencies {
  readonly els: ViewerGraphSearchElements;
  readonly getState: () => TimelineState;
  readonly getItem: (id: string) => TimelineItemRecord | null;
  readonly select: (selection: {
    kind: ViewerGraphHit["kind"];
    id: string;
    itemId?: string;
  }) => void;
  /** Opens the read-only reader for an item and leaves the search surface. */
  readonly openItemReader: (itemId: string) => void;
}

export interface ViewerGraphSearchPanel {
  render(): void;
  /** Drops the cached search index so the next query sees the current project. */
  invalidate(): void;
}

export function createViewerGraphSearchPanel(
  deps: ViewerGraphSearchDependencies,
): ViewerGraphSearchPanel {
  const { els, getItem } = deps;
  let search: ReturnType<typeof createViewerGraphSearch> | undefined;

  function render(): void {
    const state = deps.getState();
    const query = els.viewerSearchQuery.value.trim();
    const results = els.viewerSearchResults;
    const status = els.viewerSearchStatus;
    const openEvent = els.viewerSearchOpenEvent;
    results.replaceChildren();
    results.hidden = true;
    status.hidden = !query;
    openEvent.hidden = true;
    openEvent.onclick = null;
    openEvent.textContent = "";
    if (!query) {
      status.textContent = "";
      return;
    }
    if (query.length < 2) {
      status.textContent = "Type at least two characters.";
      return;
    }
    search ??= createViewerGraphSearch(state);
    const hits = search(query);
    results.hidden = !hits.length;
    status.textContent = hits.length
      ? `Top matches · ${hits.length} shown`
      : "No matching nodes or edges in this project.";

    function select(hit: ViewerGraphHit, control: HTMLButtonElement): void {
      const relationship =
        hit.kind === "relationship"
          ? state.relationships.find(({ id }) => id === hit.id)
          : undefined;
      const itemId = relationship
        ? timelineItemIdForRelationshipSelection(relationship, state.items)
        : null;
      deps.select({ kind: hit.kind, id: hit.id, ...(itemId ? { itemId } : {}) });
      results.querySelector('[aria-current="true"]')?.removeAttribute("aria-current");
      control.setAttribute("aria-current", "true");
      const item = itemId ? getItem(itemId) : null;
      openEvent.hidden = !item;
      openEvent.onclick = null;
      if (item) {
        openEvent.textContent = `View ${item.title}`;
        openEvent.onclick = () => {
          deps.openItemReader(item.id);
        };
      }
    }

    for (const hit of hits) {
      const row = document.createElement("li");
      const control = document.createElement("button");
      control.type = "button";
      control.className = "browser-story-card viewer-graph-hit";
      const text = document.createElement("span");
      const label = document.createElement("strong");
      label.textContent = hit.label;
      text.append(label);
      if (hit.caption) {
        const caption = document.createElement("span");
        caption.className = "browser-story-meta";
        caption.textContent = hit.caption;
        text.append(caption);
      }
      const kind = document.createElement("small");
      kind.textContent = hit.kind === "entity" ? "Node" : "Edge";
      control.append(text, kind);
      control.addEventListener("click", () => select(hit, control));
      row.append(control);
      results.append(row);
    }
  }

  return {
    render,
    invalidate() {
      search = undefined;
    },
  };
}
