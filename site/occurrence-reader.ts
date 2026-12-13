/**
 * Read-only presentation of one occurrence: what a reader needs to understand
 * an event, without any editing affordance.
 */

interface ReaderTimePoint {
  readonly value?: string | null;
  readonly precision?: string | null;
}

import { createIcon } from "./event-presentation.ts";
import { auditTimelinePrecision, describePrecisionReasons } from "../src/domain/precision-audit.ts";

export interface ReaderItem {
  readonly id?: string;
  readonly kind?: string;
  readonly start?: string | null;
  readonly end?: string | null;
  readonly time?: { readonly start?: ReaderTimePoint | null; readonly end?: ReaderTimePoint | null } | null;
  readonly title?: string;
  readonly description?: string;
  readonly categoryId?: string;
  readonly placeId?: string | null;
  readonly tags?: readonly ({ readonly label?: string } | string)[];
  readonly evidenceIds?: readonly string[];
  readonly media?: readonly { readonly src: string; readonly alt?: string; readonly caption?: string }[];
}

export interface ReaderState {
  readonly categories?: readonly { readonly id: string; readonly name?: string; readonly color?: string }[];
  readonly places?: readonly { readonly id: string; readonly name?: string }[];
  readonly entities?: readonly { readonly id: string; readonly name?: string }[];
  readonly relationships?: readonly {
    readonly id: string;
    readonly subjectId?: string;
    readonly objectId?: string;
    readonly predicate?: string;
    readonly placeId?: string | null;
    readonly itemIds?: readonly string[];
  }[];
}

export interface OccurrenceReaderModel {
  readonly id: string;
  readonly title: string;
  readonly dateLabel: string;
  readonly placeName: string | null;
  readonly category: { readonly name: string; readonly color: string } | null;
  readonly tags: readonly string[];
  readonly paragraphs: readonly string[];
  readonly facts: readonly string[];
  readonly sources: readonly string[];
  /** Plain-language weaknesses in the date or sourcing; empty when rigorous. */
  readonly precisionNote: string;
  readonly media: readonly { readonly src: string; readonly alt: string; readonly caption: string }[];
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function pointLabel(value: string | null | undefined, precision: string | null | undefined): string {
  if (!value) return "";
  const match = /^(-?\d{1,4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(value);
  if (!match) return value;
  const [, year, month, day] = match;
  const resolved = precision || (day ? "day" : month ? "month" : "year");
  if (resolved === "year" || !month) return String(Number(year));
  const monthName = MONTHS[Number(month) - 1] ?? month;
  if (resolved === "month" || !day) return `${monthName} ${Number(year)}`;
  return `${Number(day)} ${monthName} ${Number(year)}`;
}

export function occurrenceDateLabel(item: ReaderItem): string {
  const start = pointLabel(item.time?.start?.value ?? item.start, item.time?.start?.precision);
  const endValue = item.time?.end?.value ?? (item.kind === "range" ? item.end : null);
  const end = endValue ? pointLabel(endValue, item.time?.end?.precision) : "";
  return end && end !== start ? `${start} – ${end}` : start;
}

function humanPredicate(predicate: string): string {
  return predicate.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}

export function occurrenceReaderModel(item: ReaderItem, state: ReaderState): OccurrenceReaderModel {
  const id = String(item.id ?? "");
  const nameOf = (entityId?: string) =>
    state.entities?.find((entity) => entity.id === entityId)?.name ?? entityId ?? "";
  const linked = (state.relationships ?? []).filter((relationship) =>
    (relationship.itemIds ?? []).map(String).includes(id),
  );
  const placeId = linked.find((relationship) => relationship.placeId)?.placeId ?? item.placeId ?? null;
  const place = placeId ? state.places?.find((candidate) => candidate.id === placeId) : undefined;
  const category = state.categories?.find((candidate) => candidate.id === item.categoryId);
  return {
    id,
    title: item.title?.trim() || "Untitled event",
    dateLabel: occurrenceDateLabel(item),
    placeName: place?.name ?? null,
    category: category ? { name: category.name ?? category.id, color: category.color ?? "#64748B" } : null,
    tags: (item.tags ?? [])
      .map((tag) => (typeof tag === "string" ? tag : tag.label ?? ""))
      .filter(Boolean),
    paragraphs: (item.description ?? "")
      .split(/\n\s*\n/)
      .map((paragraph) => paragraph.trim())
      .filter(Boolean),
    facts: linked.map(
      (relationship) =>
        `${nameOf(relationship.subjectId)} ${humanPredicate(relationship.predicate ?? "")} ${nameOf(relationship.objectId)}`.trim(),
    ),
    sources: [...(item.evidenceIds ?? [])],
    precisionNote: describePrecisionReasons(auditTimelinePrecision({ items: [item] }).flags[0]?.reasons ?? []),
    media: (item.media ?? [])
      .filter((entry) => typeof entry?.src === "string" && entry.src)
      .map((entry) => ({ src: entry.src, alt: entry.alt ?? "", caption: entry.caption ?? "" })),
  };
}

function element<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Renders the model into the reader body. Text only: no HTML from data. */
export function renderOccurrenceReader(body: HTMLElement, model: OccurrenceReaderModel): void {
  const doc = body.ownerDocument;
  body.replaceChildren();
  const meta = element(doc, "p", "occurrence-reader-meta");
  meta.textContent = [model.dateLabel, model.placeName].filter(Boolean).join(" · ");
  body.append(meta);
  if (model.category || model.tags.length) {
    const chips = element(doc, "ul", "occurrence-reader-chips");
    chips.setAttribute("aria-label", "Category and tags");
    if (model.category) {
      const chip = element(doc, "li", "occurrence-reader-chip is-category", model.category.name);
      chip.style.setProperty("--chip-color", model.category.color);
      chips.append(chip);
    }
    for (const tag of model.tags) chips.append(element(doc, "li", "occurrence-reader-chip", tag));
    body.append(chips);
  }
  if (model.precisionNote) {
    const flag = element(doc, "p", "occurrence-reader-precision");
    flag.title = `Needs sharpening: ${model.precisionNote}`;
    flag.append(createIcon("search", { size: 14 }), element(doc, "span", undefined, model.precisionNote));
    body.append(flag);
  }
  for (const paragraph of model.paragraphs) body.append(element(doc, "p", "occurrence-reader-text", paragraph));
  if (model.facts.length) {
    const facts = element(doc, "ul", "occurrence-reader-facts");
    facts.setAttribute("aria-label", "Who did what");
    for (const fact of model.facts) facts.append(element(doc, "li", undefined, fact));
    body.append(facts);
  }
  if (model.media.length) {
    const gallery = element(doc, "div", "occurrence-reader-media");
    for (const entry of model.media) {
      const figure = element(doc, "figure");
      // Images are data from the project: shown in place, enlarged on request.
      const enlarge = element(doc, "button", "occurrence-reader-media-toggle");
      enlarge.type = "button";
      enlarge.setAttribute("aria-label", entry.alt ? `Enlarge: ${entry.alt}` : "Enlarge image");
      enlarge.setAttribute("aria-pressed", "false");
      const image = element(doc, "img");
      image.src = entry.src;
      image.alt = entry.alt;
      image.loading = "lazy";
      enlarge.append(image);
      figure.append(enlarge);
      if (entry.caption) figure.append(element(doc, "figcaption", undefined, entry.caption));
      gallery.append(figure);
    }
    body.append(gallery);
  }
  if (model.sources.length) {
    body.append(element(doc, "p", "occurrence-reader-sources", `Sources: ${model.sources.join(", ")}`));
  }
}
