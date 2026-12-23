/**
 * Workspace timeline export to the vendor-neutral interchange shape.
 */

import type { TimelineItem } from "./legacy-import.ts";
import { asRecord, clonedRecord, cloneJson, SCHEMA_VERSION, text } from "./shared.ts";

export function sourceExtension(record: { extensions?: unknown }): Record<string, unknown> {
  return asRecord(asRecord(record?.extensions)?.externalInterchange) ?? {};
}

export interface ExportItem {
  [key: string]: unknown;
  id: unknown;
  title: string;
  description: string;
  group: unknown;
  start?: string;
  end?: string | null;
  date?: string;
}

export interface ExportCategory {
  id: string;
  name?: string;
  color?: string;
  extensions?: {
    externalInterchange?: {
      sourceId?: unknown;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
}

export function exportItem(
  item: TimelineItem,
  categoriesById: Map<string, ExportCategory>,
): ExportItem {
  const extension = sourceExtension(item);
  const raw =
    extension.raw && typeof extension.raw === "object" && !Array.isArray(extension.raw)
      ? cloneJson(extension.raw)
      : {};
  const category = categoriesById.get(item.categoryId);
  const base: ExportItem = {
    ...(raw as Record<string, unknown>),
    id: extension.sourceId ?? item.id,
    title: item.title,
    description: item.description || "",
    group: category?.extensions?.externalInterchange?.sourceId ?? category?.name ?? item.categoryId,
  };
  if (item.time) base.time = cloneJson(item.time);
  if (item.location) base.location = cloneJson(item.location);
  if (Array.isArray(item.tags) && item.tags.length) base.tags = cloneJson(item.tags);
  if (item.presentation) base.presentation = cloneJson(item.presentation);
  if (Array.isArray(item.relationChanges) && item.relationChanges.length)
    base.relationChanges = cloneJson(item.relationChanges);
  if (Array.isArray(item.evidenceIds) && item.evidenceIds.length)
    base.evidenceIds = cloneJson(item.evidenceIds);

  if (Array.isArray(item.media) && item.media.length) {
    base.media = item.media.map((entry: unknown) => ({
      url: (entry as Record<string, unknown>).src,
      alt: (entry as Record<string, unknown>).alt || "",
      caption: (entry as Record<string, unknown>).caption || "",
    }));
  } else if (Array.isArray(extension.media) && extension.media.length) {
    base.media = cloneJson(extension.media);
  }
  if (Array.isArray(extension.comments) && extension.comments.length)
    base.comments = cloneJson(extension.comments);
  if (extension.statistics !== undefined && extension.statistics !== null)
    base.statistics = cloneJson(extension.statistics);

  if (item.kind === "range") {
    base.start = item.start;
    base.end = item.end;
    delete base.date;
  } else {
    base.date = item.start;
    delete base.start;
    delete base.end;
  }
  return base;
}

export interface ExportResult {
  title: string;
  groups: Array<Record<string, unknown>>;
  events: ExportItem[];
  periods: ExportItem[];
  _timeline: {
    format: string;
    schemaVersion: number;
    generatedBy: string;
    canonicalVersion: number;
    stories: unknown;
    entities: unknown;
    places: unknown;
    relationships: unknown;
    evidence: unknown;
    reasoning: unknown;
    note: string;
  };
}

export function exportData(timeline: Record<string, unknown>): ExportResult {
  if (!timeline || typeof timeline !== "object") throw new Error("Expected a Timeline document.");
  const categories: ExportCategory[] = Array.isArray(timeline.categories)
    ? (timeline.categories as ExportCategory[])
    : [];
  const items = Array.isArray(timeline.items) ? (timeline.items as TimelineItem[]) : [];
  const categoriesById = new Map<string, ExportCategory>(
    categories.map((category): [string, ExportCategory] => [String(category.id), category]),
  );

  const groups = categories.map((category) => {
    const extension = sourceExtension(category);
    const raw =
      extension.raw && typeof extension.raw === "object" && !Array.isArray(extension.raw)
        ? clonedRecord(extension.raw)
        : {};
    return {
      ...raw,
      id: extension.sourceId ?? category.id,
      name: category.name,
      color: category.color,
    };
  });

  const events: ExportItem[] = [];
  const periods: ExportItem[] = [];
  for (const item of items) {
    const converted = exportItem(item, categoriesById);
    if (item.kind === "range") periods.push(converted);
    else events.push(converted);
  }

  return {
    title: text(timeline.title as string, 120),
    groups,
    events,
    periods,
    _timeline: {
      format: "timeline-interchange",
      schemaVersion: SCHEMA_VERSION,
      generatedBy: "xtreemze/timeline",
      canonicalVersion: Number(timeline.version) || 2,
      stories: cloneJson(Array.isArray(timeline.stories) ? timeline.stories : []),
      entities: cloneJson(Array.isArray(timeline.entities) ? timeline.entities : []),
      places: cloneJson(Array.isArray(timeline.places) ? timeline.places : []),
      relationships: cloneJson(Array.isArray(timeline.relationships) ? timeline.relationships : []),
      evidence: cloneJson(Array.isArray(timeline.evidence) ? timeline.evidence : []),
      reasoning: cloneJson(
        timeline.reasoning && typeof timeline.reasoning === "object" ? timeline.reasoning : {},
      ),
      note: "Timeline interchange keeps external event, period, group, story, entity, reusable place, relationship, evidence, and analytical reasoning metadata behind a vendor-neutral adapter and preserves imported extension records when available. PDF blobs remain browser-local and are not embedded in interchange JSON.",
    },
  };
}
