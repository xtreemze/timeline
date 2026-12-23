import { safeUrl } from "./evidence-store.ts";
import { parse } from "./temporal-standards.ts";

/**
 * Read-only presentation of one occurrence: what a reader needs to understand
 * an event, without any editing affordance.
 */

interface ReaderTimePoint {
  readonly value?: string | null;
  readonly precision?: string | null;
}

import {
  assessmentSections,
  assessmentsOf,
  type EventAssessment,
} from "../src/application/event-assessments.ts";
import { auditTimelinePrecision, describePrecisionReasons } from "../src/domain/precision-audit.ts";
import { createIcon } from "./event-presentation.ts";

interface ReaderMoment {
  readonly id?: string;
  readonly name: string;
  readonly label?: string;
  readonly description?: string;
  readonly start: number;
}

export interface ReaderItem {
  readonly id?: string;
  readonly kind?: string;
  readonly start?: string | null;
  readonly end?: string | null;
  readonly time?: {
    readonly start?: ReaderTimePoint | null;
    readonly end?: ReaderTimePoint | null;
  } | null;
  readonly title?: string;
  readonly description?: string;
  readonly recordedRange?: string;
  /** Why the date is what it is; shown as its own section, never merged into the description. */
  readonly dateNote?: string;
  readonly moments?: readonly ReaderMoment[];
  readonly categoryId?: string;
  readonly placeId?: string | null;
  readonly tags?: readonly ({ readonly label?: string } | string)[];
  readonly evidenceIds?: readonly string[];
  readonly extensions?: {
    readonly lumProject?: { readonly reviewedEvidence?: readonly unknown[] };
  };
  readonly media?: readonly {
    readonly src: string;
    readonly alt?: string;
    readonly caption?: string;
    readonly momentId?: string;
  }[];
  readonly assessments?: readonly unknown[];
}

export interface ReaderState {
  readonly evidence?: readonly {
    readonly id: string;
    readonly title: string;
    readonly type?: string;
    readonly url?: string;
    readonly file?: { readonly blobKey: string } | null;
  }[];
  readonly categories?: readonly {
    readonly id: string;
    readonly name?: string;
    readonly color?: string;
  }[];
  readonly places?: readonly { readonly id: string; readonly name?: string }[];
  readonly entities?: readonly { readonly id: string; readonly name?: string }[];
  readonly relationships?: readonly {
    readonly id: string;
    readonly subjectId?: string;
    readonly objectId?: string;
    readonly predicate?: string;
    readonly placeId?: string | null;
    readonly itemIds?: readonly string[];
    readonly sourceIds?: readonly string[];
  }[];
}

export interface ReaderAssessment {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly text: string;
  readonly statusLabel: string;
  readonly by: string;
  readonly caseRef: string;
  readonly sources: readonly string[];
  readonly basedOn: readonly string[];
  /** "Carried out" or "Not carried out"; empty unless an outcome records it. */
  readonly enforcementLabel: string;
}

export interface ReaderAssessmentSection {
  readonly key: string;
  readonly title: string;
  readonly items: readonly ReaderAssessment[];
}

export interface ReaderRelationshipFact {
  readonly relationshipId: string;
  readonly text: string;
  readonly sourceIds: readonly string[];
}

export interface OccurrenceReaderModel {
  readonly id: string;
  readonly title: string;
  readonly dateLabel: string;
  readonly placeName: string | null;
  readonly category: { readonly name: string; readonly color: string } | null;
  readonly tags: readonly string[];
  readonly paragraphs: readonly string[];
  /** Empty when the event carries no date note. */
  readonly dateNote: string;
  readonly moments: readonly ReaderMoment[];
  readonly facts: readonly ReaderRelationshipFact[];
  readonly sources: readonly string[];
  readonly sourceLinks: ReadonlyMap<
    string,
    { readonly title: string; readonly url: string; readonly preview?: true }
  >;
  readonly localSources: ReadonlyMap<string, string>;
  readonly sourcePages: ReadonlyMap<string, number>;
  /** Plain-language weaknesses in the date or sourcing; empty when rigorous. */
  readonly precisionNote: string;
  readonly media: readonly {
    readonly src: string;
    readonly alt: string;
    readonly caption: string;
    readonly momentId?: string;
  }[];
  /** Why and what authorities found: kept apart from the facts above. */
  readonly assessmentSections: readonly ReaderAssessmentSection[];
}

const STATUS_LABELS: Record<string, string> = {
  hypothesis: "Hypothesis",
  inference: "Inference",
  "authority-finding": "Authority finding",
};

function enforcementLabel(entry: EventAssessment): string {
  if (entry.kind !== "outcome") return "";
  const state =
    entry.enforced === true
      ? "Carried out"
      : entry.enforced === false
        ? "Not carried out"
        : "Enforcement unknown";
  return entry.enforcement && entry.enforcement.toLowerCase() !== state.toLowerCase()
    ? `${state}: ${entry.enforcement}`
    : state;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function pointLabel(
  value: string | null | undefined,
  precision: string | null | undefined,
): string {
  if (!value) return "";
  const parsed = parse(value);
  if (!parsed) return value;
  const { year, month, day, hour, minute, second, fraction, offset } = parsed;
  const resolved = precision || parsed.precision;
  if (["millennium", "century", "decade", "year"].includes(resolved) || month === null)
    return String(year);
  const monthName = MONTHS[month - 1] ?? String(month);
  if (resolved === "month" || day === null) return `${monthName} ${year}`;
  const date = `${day} ${monthName} ${year}`;
  if (resolved === "day" || hour === null) return date;
  const pad = (part: number) => String(part).padStart(2, "0");
  let time = pad(hour);
  if (resolved !== "hour" && minute !== null) time += `:${pad(minute)}`;
  if (["second", "millisecond"].includes(resolved) && second !== null) time += `:${pad(second)}`;
  if (resolved === "millisecond" && fraction) time += `.${fraction}`;
  return `${date}, ${time}${offset ?? ""}`;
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
  const placeId =
    linked.find((relationship) => relationship.placeId)?.placeId ?? item.placeId ?? null;
  const place = placeId ? state.places?.find((candidate) => candidate.id === placeId) : undefined;
  const category = state.categories?.find((candidate) => candidate.id === item.categoryId);
  const sources = [...new Set(item.evidenceIds)];
  const evidenceById = new Map(state.evidence?.map((evidence) => [evidence.id, evidence]));
  const sourceLinks = new Map<string, { title: string; url: string; preview?: true }>();
  const localSources = new Map<string, string>();
  const sourcePages = new Map<string, number>();
  for (const citation of item.extensions?.lumProject?.reviewedEvidence ?? []) {
    if (!citation || typeof citation !== "object") continue;
    const { sourceId, pages } = citation as { sourceId?: unknown; pages?: unknown };
    if (
      typeof sourceId === "string" &&
      Array.isArray(pages) &&
      Number.isSafeInteger(pages[0]) &&
      pages[0] > 0
    ) {
      sourcePages.set(sourceId, pages[0]);
    }
  }
  for (const sourceId of sources) {
    const record = evidenceById.get(sourceId);
    if (!record) continue;
    if (record.file?.blobKey) localSources.set(sourceId, record.title);
    const url = safeUrl(record.url);
    if (url) {
      sourceLinks.set(sourceId, {
        title: record.title,
        url,
        ...(record.type === "pdf" || record.type === "image" ? { preview: true } : {}),
      });
    }
  }
  return {
    id,
    title: item.title?.trim() || "Untitled event",
    dateLabel: item.recordedRange || occurrenceDateLabel(item),
    moments: [...(item.moments ?? [])].sort((a, b) => a.start - b.start),
    placeName: place?.name ?? null,
    category: category
      ? { name: category.name ?? category.id, color: category.color ?? "#64748B" }
      : null,
    tags: (item.tags ?? [])
      .map((tag) => (typeof tag === "string" ? tag : (tag.label ?? "")))
      .filter(Boolean),
    paragraphs: (item.description ?? "")
      .split(/\n\s*\n/)
      .map((paragraph) => paragraph.trim())
      .filter(Boolean),
    dateNote: item.dateNote?.trim() ?? "",
    facts: linked.map((relationship) => ({
      relationshipId: relationship.id,
      text: `${nameOf(relationship.subjectId)} ${humanPredicate(relationship.predicate ?? "")} ${nameOf(relationship.objectId)}`.trim(),
      sourceIds: [...new Set(relationship.sourceIds ?? [])],
    })),
    sources,
    sourceLinks,
    localSources,
    sourcePages,
    precisionNote: (auditTimelinePrecision({ items: [item] }).flags[0]?.reasons ?? [])
      .map((reason) =>
        reason === "unsourced" ? "No event source attached" : describePrecisionReasons([reason]),
      )
      .join("; "),
    media: (item.media ?? [])
      .filter((entry) => typeof entry?.src === "string" && entry.src)
      .map((entry) => ({
        src: entry.src,
        alt: entry.alt ?? "",
        caption: entry.caption ?? "",
        ...(entry.momentId ? { momentId: entry.momentId } : {}),
      })),
    assessmentSections: assessmentSections(
      assessmentsOf({ attributes: { assessments: item.assessments } }),
    ).map((section) => ({
      key: section.key,
      title: section.title,
      items: section.items.map((entry) => ({
        id: entry.id,
        kind: entry.kind,
        name: entry.name,
        text: entry.text,
        statusLabel: STATUS_LABELS[entry.status] ?? entry.status,
        by: entry.by,
        caseRef: entry.caseRef,
        sources: entry.sourceIds,
        basedOn: entry.basedOn,
        enforcementLabel: enforcementLabel(entry),
      })),
    })),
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
export function renderOccurrenceReader(
  body: HTMLElement,
  model: OccurrenceReaderModel,
  actions?: {
    sourceTitle(id: string): string | undefined;
    openSource(id: string, page?: number): void;
  },
): void {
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
    flag.append(
      createIcon("search", { size: 14 }),
      element(doc, "span", undefined, model.precisionNote),
    );
    body.append(flag);
  }
  for (const paragraph of model.paragraphs)
    body.append(element(doc, "p", "occurrence-reader-text", paragraph));
  if (model.dateNote) {
    const note = element(doc, "section", "occurrence-reader-date-note");
    note.append(
      element(doc, "h3", "occurrence-reader-date-note-title", "Date note"),
      element(doc, "p", "occurrence-reader-text", model.dateNote),
    );
    body.append(note);
  }
  if (model.moments.length) {
    const moments = element(doc, "ul", "occurrence-reader-facts");
    moments.setAttribute("aria-label", "Moments");
    for (const moment of model.moments) {
      const row = element(doc, "li");
      row.append(element(doc, "strong", undefined, moment.name));
      if (moment.label) {
        row.append(element(doc, "p", "occurrence-reader-assessment-trail", moment.label));
      }
      if (moment.description) {
        row.append(element(doc, "p", "occurrence-reader-text", moment.description));
      }
      moments.append(row);
    }
    body.append(moments);
  }
  if (model.facts.length) {
    const facts = element(doc, "ul", "occurrence-reader-facts");
    facts.setAttribute("aria-label", "Who did what");
    for (const fact of model.facts) {
      const row = element(doc, "li");
      row.setAttribute("data-relationship-id", fact.relationshipId);
      row.append(element(doc, "span", undefined, fact.text));
      row.append(
        element(
          doc,
          "p",
          "occurrence-reader-assessment-trail",
          fact.sourceIds.length
            ? `Relationship sources: ${fact.sourceIds.join(", ")}`
            : "No relationship source attached",
        ),
      );
      facts.append(row);
    }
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
      enlarge.setAttribute("aria-haspopup", "dialog");
      const image = element(doc, "img");
      image.src = entry.src;
      image.alt = entry.alt;
      image.loading = "lazy";
      enlarge.append(image);
      figure.append(enlarge);
      const moment = entry.momentId
        ? model.moments.find((candidate) => candidate.id === entry.momentId)
        : undefined;
      if (moment && entry.momentId) figure.dataset.momentId = entry.momentId;
      if (entry.caption || moment) {
        const caption = element(doc, "figcaption", undefined, entry.caption);
        if (moment)
          caption.append(
            element(doc, "p", "occurrence-reader-assessment-trail", `Moment: ${moment.name}`),
          );
        figure.append(caption);
      }
      gallery.append(figure);
    }
    body.append(gallery);
  }
  for (const section of model.assessmentSections) {
    // Collapsed by default: a reader meets the facts first and opens the why on request.
    const block = element(doc, "details", "occurrence-reader-assessments");
    block.setAttribute("data-epistemic", section.key);
    block.setAttribute("aria-label", section.title);
    block.append(
      element(
        doc,
        "summary",
        "occurrence-reader-assessments-title",
        `${section.title} (${section.items.length})`,
      ),
    );
    for (const entry of section.items) {
      const card = element(doc, "article", "occurrence-reader-assessment");
      card.setAttribute("data-kind", entry.kind);
      const head = element(doc, "p", "occurrence-reader-assessment-head");
      head.append(
        element(doc, "strong", undefined, entry.name),
        element(doc, "span", "occurrence-reader-status", entry.statusLabel),
      );
      card.append(head);
      if (entry.enforcementLabel)
        card.append(element(doc, "p", "occurrence-reader-enforcement", entry.enforcementLabel));
      if (entry.text) card.append(element(doc, "p", "occurrence-reader-text", entry.text));
      const trail = [
        entry.by && `By ${entry.by}`,
        entry.caseRef && `File ${entry.caseRef}`,
        entry.sources.length && `Sources: ${entry.sources.join(", ")}`,
        entry.basedOn.length && `Based on: ${entry.basedOn.join(", ")}`,
      ].filter(Boolean);
      if (trail.length)
        card.append(element(doc, "p", "occurrence-reader-assessment-trail", trail.join(" · ")));
      block.append(card);
    }
    body.append(block);
  }
  if (model.sources.length) {
    const citations = element(doc, "p", "occurrence-reader-sources");
    if (
      !model.sourceLinks.size &&
      !(
        actions && model.sources.some((id) => model.localSources.has(id) || actions.sourceTitle(id))
      )
    ) {
      citations.textContent = `Event sources: ${model.sources.join(", ")}`;
    } else {
      citations.append("Event sources: ");
      for (const [index, sourceId] of model.sources.entries()) {
        if (index) citations.append(", ");
        const localTitle = model.localSources.get(sourceId);
        if (localTitle && actions) {
          const button = element(
            doc,
            "button",
            "occurrence-reader-source-file",
            `${sourceId} · ${localTitle}`,
          );
          button.type = "button";
          button.addEventListener("click", () =>
            actions.openSource(sourceId, model.sourcePages.get(sourceId)),
          );
          citations.append(button);
          continue;
        }
        const source = model.sourceLinks.get(sourceId);
        if (!source) {
          const title = actions?.sourceTitle(sourceId);
          if (actions && title) {
            const button = element(doc, "button", "occurrence-reader-source", title);
            button.type = "button";
            button.title = sourceId;
            button.addEventListener("click", () =>
              actions.openSource(sourceId, model.sourcePages.get(sourceId)),
            );
            citations.append(button);
          } else citations.append(sourceId);
          continue;
        }
        if (actions && source.preview) {
          const button = element(doc, "button", "occurrence-reader-source-file", source.title);
          button.type = "button";
          button.title = sourceId;
          button.addEventListener("click", () =>
            actions.openSource(sourceId, model.sourcePages.get(sourceId)),
          );
          citations.append(button, " ");
        }
        const preview = actions && source.preview;
        const link = element(
          doc,
          "a",
          undefined,
          preview ? "Open original" : `${sourceId} · ${source.title}`,
        );
        if (preview) link.setAttribute("aria-label", `Open original: ${source.title} (new tab)`);
        link.href = source.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        citations.append(link);
      }
    }
    body.append(citations);
  }
}
