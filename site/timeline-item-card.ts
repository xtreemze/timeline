/**
 * Builds the list-view card for one timeline item.
 */

import { semanticColorCss } from "../src/presentation/semantic-color.ts";
import { TimelinePresentation } from "./event-presentation.ts";
import { timelinePreviewSource } from "./timeline-preview-source.ts";
import type { CategoryRecord, StoryRecord, TimelineItemRecord } from "./timeline-state/types.ts";

const presentation = TimelinePresentation;

export interface TimelineItemCardDependencies {
  readonly getCategory: (id: string) => CategoryRecord;
  readonly placeForItem: (
    itemId: string,
  ) => { name?: string; geographicIdentifier?: string } | null | undefined;
  readonly storyMembershipCount: (itemId: string) => number;
  readonly formatDateParts: (value: string) => { date: string; time: string };
  readonly formatDateInline: (value: string | null) => string;
  readonly actionButton: (label: string, action: string, ariaLabel: string) => HTMLButtonElement;
}

export function renderTimelineItemCard(
  item: TimelineItemRecord,
  activeStory: StoryRecord | null,
  storyCursor: number,
  deps: TimelineItemCardDependencies,
): HTMLLIElement {
  const {
    getCategory,
    placeForItem,
    storyMembershipCount,
    formatDateParts,
    formatDateInline,
    actionButton,
  } = deps;
  const category = getCategory(item.categoryId);
  const li = document.createElement("li");
  li.className = `timeline-item${item.kind === "range" ? " is-range" : ""}`;
  li.dataset.id = item.id;
  li.style.setProperty("--category-color", semanticColorCss(category.color, "ambient"));

  let storyIndex = -1;
  if (activeStory) {
    storyIndex = activeStory.itemIds.indexOf(item.id);
    const currentId = activeStory.itemIds[storyCursor];
    li.classList.toggle("is-current", item.id === currentId);
    li.classList.toggle("story-dimmed", item.id !== currentId);
  }

  const dateWrap = document.createElement("div");
  dateWrap.className = "timeline-date";
  const start = formatDateParts(item.start);
  const startDate = document.createElement("strong");
  startDate.textContent = start.date;
  dateWrap.append(startDate);
  const detail = document.createElement("span");
  if (item.kind === "range") {
    detail.textContent = `${start.time ? `${start.time} · ` : ""}→ ${formatDateInline(item.end)}`;
    detail.className = "range-end";
  } else {
    detail.textContent = start.time;
  }
  if (detail.textContent) dateWrap.append(detail);

  const marker = document.createElement("div");
  marker.className = "timeline-marker";
  marker.setAttribute("aria-hidden", "true");

  const card = document.createElement("article");
  card.className = "timeline-card";

  const top = document.createElement("div");
  top.className = "timeline-card-top";
  const heading = document.createElement("h3");
  heading.textContent = item.title;
  const actions = document.createElement("div");
  actions.className = "card-actions";

  if (activeStory && storyIndex !== storyCursor) {
    const focus = actionButton("Focus", "story-focus", `Focus ${item.title}`);
    focus.dataset.storyIndex = String(storyIndex);
    actions.append(focus);
  }
  actions.append(actionButton("Focus", "focus-item", `Focus ${item.title}`));
  top.append(heading, actions);

  const firstMedia = item.media?.[0];
  if (firstMedia) {
    const thumb = document.createElement("img");
    thumb.className = "timeline-card-media";
    thumb.alt = firstMedia.alt || "";
    thumb.loading = "lazy";
    thumb.decoding = "async";
    thumb.fetchPriority = "low";
    thumb.src = timelinePreviewSource(firstMedia.src);
    card.append(thumb);
  }
  card.append(top);

  if (item.description) {
    const description = document.createElement("p");
    description.textContent = item.description;
    card.append(description);
  }

  const meta = document.createElement("div");
  meta.className = "card-meta";
  const categoryBadge = document.createElement("span");
  categoryBadge.className = "category";
  categoryBadge.style.setProperty("--category-color", semanticColorCss(category.color, "ambient"));
  categoryBadge.textContent = category.name;
  const kindBadge = document.createElement("span");
  kindBadge.className = "kind-badge";
  kindBadge.textContent = item.kind;
  meta.append(categoryBadge, kindBadge);

  const itemPlace = placeForItem(item.id);
  const locationLabel = itemPlace?.name || itemPlace?.geographicIdentifier;
  if (locationLabel) {
    const placeBadge = document.createElement("span");
    placeBadge.className = "location-badge";
    placeBadge.textContent = locationLabel;
    meta.append(placeBadge);
  }

  for (const tag of item.tags || []) {
    const tagElement = presentation.createTag(tag);
    if (tagElement) meta.append(tagElement);
  }

  const evidenceCount = item.evidenceIds?.length || 0;
  if (evidenceCount) {
    const evidenceBadge = document.createElement("span");
    evidenceBadge.className = "evidence-count-badge";
    evidenceBadge.textContent = `${evidenceCount} ${evidenceCount === 1 ? "source" : "sources"}`;
    meta.append(evidenceBadge);
  }

  if (activeStory && storyIndex >= 0) {
    const step = document.createElement("span");
    step.className = "story-step";
    step.textContent = `Story step ${storyIndex + 1}`;
    meta.append(step);
  } else {
    const memberships = storyMembershipCount(item.id);
    if (memberships) {
      const membership = document.createElement("span");
      membership.className = "story-membership";
      membership.textContent = `In ${memberships} ${memberships === 1 ? "story" : "stories"}`;
      meta.append(membership);
    }
  }
  card.append(meta);
  li.append(dateWrap, marker, card);
  return li;
}
