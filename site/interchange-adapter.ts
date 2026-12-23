/**
 * Timeline interchange adapter
 * Converts external data formats (JSON interchange, XML) to/from Timeline format
 * Vendor-neutral import/export with extension preservation
 */

import {
  compileExampleStoryProject,
  type LegacyExampleSample,
  type LegacyExampleStory,
} from "../src/application/example-story-compiler.ts";
import {
  LUM_PROJECT_INTERCHANGE_FORMAT,
  serializeProjectInterchange,
  validateProjectInterchange,
} from "../src/application/project-interchange.ts";
import type { ProjectSnapshot } from "../src/application/project-repository.ts";
import type { CanonicalProject } from "../src/domain/project.ts";

const FORMAT = "timeline.interchange";
const SCHEMA_VERSION = 1;
const MAX_PRESERVED_RECORD_CHARS = 64_000;
const DEFAULT_COLOR = "#667085";
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

function cloneJson(value: unknown): unknown {
  if (value === undefined) return undefined;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return null;
  }
}

function boundedClone(value: unknown): unknown {
  const cloned = cloneJson(value);
  if (cloned === undefined || cloned === null) return cloned;
  const serialized = JSON.stringify(cloned);
  if (serialized.length <= MAX_PRESERVED_RECORD_CHARS) return cloned;
  return {
    truncated: true,
    originalKeys: cloned && typeof cloned === "object" ? Object.keys(cloned).slice(0, 100) : [],
  };
}

function clonedArray(value: unknown): unknown[] {
  const cloned = boundedClone(value);
  return Array.isArray(cloned) ? cloned : [];
}

function clonedRecord(value: unknown): Record<string, unknown> {
  const cloned = boundedClone(value);
  return cloned && typeof cloned === "object" && !Array.isArray(cloned)
    ? (cloned as Record<string, unknown>)
    : {};
}

function firstDefined(object: unknown, keys: string[]): unknown {
  if (!object || typeof object !== "object") return undefined;
  const obj = object as Record<string, unknown>;
  for (const key of keys) {
    const value = obj[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

function firstArray(object: unknown, keys: string[]): unknown[] {
  const obj = object as Record<string, unknown>;
  for (const key of keys) {
    if (Array.isArray(obj[key])) return obj[key] as unknown[];
  }
  return [];
}

function text(value: unknown, max: number = 2000): string {
  if (value === undefined || value === null) return "";
  return String(value).trim().slice(0, max);
}

function safeToken(value: unknown, fallback: string): string {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  return normalized || fallback;
}

function normalizeColor(value: unknown): string {
  const candidate = typeof value === "string" ? value.trim() : "";
  return COLOR_PATTERN.test(candidate) ? candidate.toLowerCase() : DEFAULT_COLOR;
}

function pad(value: unknown, width: number = 2): string {
  return String(value).padStart(width, "0");
}

function canonicalDateFromDate(date: Date, includeTime: boolean = true): string | null {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return null;
  const day = `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  if (!includeTime) return day;
  return `${day}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

function normalizeTemporalValue(
  value: unknown,
  warnings: string[],
  fieldName: string,
): string | null {
  if (value === undefined || value === null || value === "") return null;

  if (typeof value === "number" && Number.isFinite(value)) {
    const milliseconds = Math.abs(value) < 100_000_000_000 ? value * 1000 : value;
    const date = new Date(milliseconds);
    const canonical = canonicalDateFromDate(date, true);
    if (!canonical) return null;
    warnings.push(`${fieldName} numeric timestamp was normalized to UTC minute precision.`);
    return canonical;
  }

  if (typeof value === "object") {
    const year = Number(firstDefined(value, ["year", "y"]));
    const month = Number(firstDefined(value, ["month", "m"]));
    const day = Number(firstDefined(value, ["day", "date", "d"]));
    if (Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day)) {
      const hourRaw = firstDefined(value, ["hour", "hours", "h"]);
      const minuteRaw = firstDefined(value, ["minute", "minutes", "min"]);
      const hour = hourRaw === undefined ? null : Number(hourRaw);
      const minute = minuteRaw === undefined ? 0 : Number(minuteRaw);
      const date = new Date(Date.UTC(year, month - 1, day, hour ?? 0, minute));
      if (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
      ) {
        return canonicalDateFromDate(date, hour !== null);
      }
    }
    const nested = firstDefined(value, ["value", "iso", "dateTime", "datetime", "timestamp"]);
    if (nested !== undefined && nested !== value)
      return normalizeTemporalValue(nested, warnings, fieldName);
    return null;
  }

  const source = String(value).trim();
  const simple = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(source);
  if (simple) {
    const canonical = `${simple[1]}-${simple[2]}-${simple[3]}${simple[4] ? `T${simple[4]}:${simple[5]}` : ""}`;
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(source) || /:\d{2}(?:[.,]\d+)?/.test(source.slice(10))) {
      warnings.push(
        `${fieldName} contained timezone/second precision; Timeline v2 keeps minute precision while preserving the source record.`,
      );
    }
    return canonical;
  }

  const timestamp = Date.parse(source);
  if (Number.isFinite(timestamp)) {
    warnings.push(
      `${fieldName} was parsed from a non-canonical interchange date and normalized to UTC minute precision.`,
    );
    return canonicalDateFromDate(new Date(timestamp), true);
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function sourceRoot(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object") return {};
  const obj = payload as Record<string, unknown>;
  if (obj.timeline && typeof obj.timeline === "object")
    return obj.timeline as Record<string, unknown>;
  const data = asRecord(obj.data);
  if (data?.timeline && typeof data.timeline === "object")
    return data.timeline as Record<string, unknown>;
  if (obj.data && typeof obj.data === "object" && !Array.isArray(obj.data))
    return obj.data as Record<string, unknown>;
  if (obj.project && typeof obj.project === "object") return obj.project as Record<string, unknown>;
  return obj;
}

function extractGroupReference(raw: unknown): unknown {
  const direct = firstDefined(raw, [
    "groupId",
    "group_id",
    "categoryId",
    "category_id",
    "group",
    "category",
    "tag",
  ]);
  if (direct && typeof direct === "object")
    return firstDefined(direct, ["id", "name", "title", "label"]);
  if (direct !== undefined) return direct;
  const tags = firstArray(raw, ["groups", "categories", "tags"]);
  const first = tags[0];
  return first && typeof first === "object"
    ? firstDefined(first, ["id", "name", "title", "label"])
    : first;
}

interface PreservedFields {
  sourceType: string;
  sourceId: string | null;
  media: unknown;
  comments: unknown;
  statistics: unknown;
  raw: unknown;
}

function collectPreservedFields(
  raw: unknown,
  sourceType: string,
  sourceId: unknown,
): PreservedFields {
  const media = firstArray(raw, ["media", "attachments", "images", "videos", "links"]);
  const comments = firstArray(raw, ["comments", "notes"]);
  const statistics = firstDefined(raw, ["statistics", "stats", "chart", "series"]);
  return {
    sourceType,
    sourceId: sourceId === undefined || sourceId === null ? null : String(sourceId),
    media: boundedClone(media),
    comments: boundedClone(comments),
    statistics: boundedClone(statistics),
    raw: boundedClone(raw),
  };
}

interface TimelineItem {
  id: string;
  kind: "event" | "range";
  start: string;
  end: string | null;
  title: string;
  description: string;
  categoryId: string;
  extensions: {
    externalInterchange: PreservedFields;
  };
  media?: unknown;
  tags?: unknown;
  location?: unknown;
  time?: unknown;
  presentation?: unknown;
  relationChanges?: unknown;
  evidenceIds?: unknown;
}

function extractItem(
  raw: unknown,
  sourceType: string,
  index: number,
  categoryFor: (ref: unknown, raw: unknown) => string,
  warnings: string[],
): TimelineItem | null {
  if (!raw || typeof raw !== "object") {
    warnings.push(`Ignored ${sourceType} ${index + 1}: expected an object.`);
    return null;
  }

  const startRaw = firstDefined(raw, [
    "start",
    "startDate",
    "start_date",
    "date",
    "datetime",
    "dateTime",
    "time",
    "timestamp",
    "from",
  ]);
  const endRaw = firstDefined(raw, ["end", "endDate", "end_date", "to", "finish", "finishDate"]);
  const start = normalizeTemporalValue(startRaw, warnings, `${sourceType} ${index + 1} start`);
  const end = normalizeTemporalValue(endRaw, warnings, `${sourceType} ${index + 1} end`);
  const kind = sourceType === "period" || end ? "range" : "event";

  if (!start) {
    warnings.push(`Ignored ${sourceType} ${index + 1}: no supported start date was found.`);
    return null;
  }
  if (kind === "range" && !end) {
    warnings.push(`Ignored period ${index + 1}: no supported end date was found.`);
    return null;
  }

  const sourceId = firstDefined(raw, ["id", "_id", "uid", "eventId", "periodId", "key"]);
  const fallbackId = `${sourceType}-${index + 1}`;
  const id = `ext-${safeToken(sourceId, fallbackId)}`;
  const title =
    text(firstDefined(raw, ["title", "name", "label", "text", "caption"]), 160) ||
    `Untitled ${sourceType}`;
  const description = text(
    firstDefined(raw, ["description", "content", "details", "body", "note", "notes"]),
    2000,
  );
  const categoryId = categoryFor(extractGroupReference(raw), raw);

  const item: TimelineItem = {
    id,
    kind,
    start,
    end: kind === "range" ? (end as string) : null,
    title,
    description,
    categoryId,
    extensions: {
      externalInterchange: collectPreservedFields(raw, sourceType, sourceId),
    },
  };
  const rawObj = raw as Record<string, unknown>;
  if (Array.isArray(rawObj.media)) item.media = boundedClone(rawObj.media);
  if (Array.isArray(rawObj.tags)) item.tags = boundedClone(rawObj.tags);
  if (rawObj.location && typeof rawObj.location === "object")
    item.location = boundedClone(rawObj.location);
  if (rawObj.time && typeof rawObj.time === "object") item.time = boundedClone(rawObj.time);
  if (rawObj.presentation && typeof rawObj.presentation === "object")
    item.presentation = boundedClone(rawObj.presentation);
  if (Array.isArray(rawObj.relationChanges))
    item.relationChanges = boundedClone(rawObj.relationChanges);
  if (Array.isArray(rawObj.evidenceIds)) item.evidenceIds = boundedClone(rawObj.evidenceIds);
  return item;
}

interface ImportResult {
  timeline: {
    version: number;
    title: string;
    categories: unknown[];
    items: TimelineItem[];
    stories: unknown[];
    entities: unknown[];
    places: unknown[];
    relationships: unknown[];
    evidence: unknown[];
    reasoning: Record<string, unknown>;
    extensions: {
      externalInterchange: Record<string, unknown>;
    };
  };
  warnings: string[];
  source: {
    format: string;
    schemaVersion: number;
    eventCount: number;
    periodCount: number;
    groupCount: number;
  };
}

function importObject(payload: unknown): ImportResult {
  const warnings: string[] = [];
  const root = sourceRoot(payload);
  const rawGroups = firstArray(root, ["groups", "categories", "tags"]);
  const categories: ExportCategory[] = [];
  const groupMap = new Map<string, string>();
  const usedCategoryIds = new Set<string>();

  const addCategory = (reference: unknown, raw: Record<string, unknown> = {}): string => {
    const sourceId = reference ?? firstDefined(raw, ["id", "_id", "uid", "name", "title", "label"]);
    const sourceName = firstDefined(raw, ["name", "title", "label"]) ?? sourceId ?? "Interchange";
    let id = `ext-group-${safeToken(sourceId, safeToken(sourceName, String(categories.length + 1)))}`;
    let suffix = 2;
    const baseId = id;
    while (usedCategoryIds.has(id)) id = `${baseId}-${suffix++}`;
    const category = {
      id,
      name: text(String(sourceName), 60) || "Interchange",
      color: normalizeColor(
        firstDefined(raw, ["color", "backgroundColor", "background_color", "hex"]),
      ),
      extensions: {
        externalInterchange: {
          sourceId: sourceId === undefined || sourceId === null ? null : String(sourceId),
          raw: boundedClone(raw),
        },
      },
    };
    categories.push(category);
    usedCategoryIds.add(id);
    for (const key of [sourceId, sourceName]) {
      if (key !== undefined && key !== null && String(key).trim()) groupMap.set(String(key), id);
    }
    return id;
  };

  rawGroups.forEach((raw, index) => {
    if (raw && typeof raw === "object")
      addCategory(
        firstDefined(raw, ["id", "_id", "uid", "name", "title"]),
        raw as Record<string, unknown>,
      );
    else addCategory(raw, { id: String(raw), name: String(raw) || `Group ${index + 1}` });
  });

  const categoryFor = (reference: unknown, raw: unknown): string => {
    if (reference !== undefined && reference !== null && groupMap.has(String(reference))) {
      return groupMap.get(String(reference))!;
    }
    if (reference !== undefined && reference !== null && String(reference).trim()) {
      return addCategory(reference, {
        id: String(reference),
        name: typeof reference === "string" ? reference : `Group ${categories.length + 1}`,
        color: String(firstDefined(raw, ["color", "backgroundColor", "background_color"]) ?? ""),
      });
    }
    return (
      categories[0]?.id ??
      addCategory("default", { id: "default", name: "Interchange", color: DEFAULT_COLOR })
    );
  };

  const events = [...firstArray(root, ["events", "points", "milestones", "dates"])];
  const periods = [...firstArray(root, ["periods", "ranges", "intervals", "eras"])];
  const genericItems = firstArray(root, ["items", "entries"]);

  for (const raw of genericItems) {
    const type = text(firstDefined(raw, ["kind", "type", "itemType"]), 40).toLowerCase();
    const hasEnd = firstDefined(raw, ["end", "endDate", "end_date", "to", "finish"]) !== undefined;
    if (hasEnd || /period|range|interval|era/.test(type)) periods.push(raw);
    else events.push(raw);
  }

  const items: TimelineItem[] = [];
  events.forEach((raw, index) => {
    const item = extractItem(raw, "event", index, categoryFor, warnings);
    if (item) items.push(item);
  });
  periods.forEach((raw, index) => {
    const item = extractItem(raw, "period", index, categoryFor, warnings);
    if (item) items.push(item);
  });

  if (!items.length) {
    throw new Error("No interchange events or periods with supported dates were found.");
  }

  const sourceTitle = text(
    firstDefined(root, ["title", "name", "timelineTitle", "timeline_name"]),
    120,
  );
  const rootExtensions: Record<string, unknown> = {
    sourceId: firstDefined(root, ["id", "_id", "uid", "timelineId"]),
    description: text(firstDefined(root, ["description", "summary", "about"]), 4000),
    background: boundedClone(
      firstDefined(root, ["background", "backgroundImage", "background_image", "cover"]),
    ),
    rawMetadata: boundedClone(firstDefined(root, ["metadata", "settings", "config", "options"])),
  };

  const timelineMetadata = (
    (payload as Record<string, unknown>)?._timeline &&
    typeof (payload as Record<string, unknown>)._timeline === "object"
      ? (payload as Record<string, unknown>)._timeline
      : {}
  ) as Record<string, unknown>;

  return {
    timeline: {
      version: 2,
      title: sourceTitle,
      categories,
      items,
      stories: Array.isArray(timelineMetadata.stories) ? clonedArray(timelineMetadata.stories) : [],
      entities: Array.isArray(timelineMetadata.entities)
        ? clonedArray(timelineMetadata.entities)
        : [],
      places: Array.isArray(timelineMetadata.places) ? clonedArray(timelineMetadata.places) : [],
      relationships: Array.isArray(timelineMetadata.relationships)
        ? clonedArray(timelineMetadata.relationships)
        : [],
      evidence: Array.isArray(timelineMetadata.evidence)
        ? clonedArray(timelineMetadata.evidence)
        : [],
      reasoning:
        timelineMetadata.reasoning && typeof timelineMetadata.reasoning === "object"
          ? clonedRecord(timelineMetadata.reasoning)
          : {},
      extensions: {
        externalInterchange: rootExtensions,
      },
    },
    warnings,
    source: {
      format: FORMAT,
      schemaVersion: SCHEMA_VERSION,
      eventCount: events.length,
      periodCount: periods.length,
      groupCount: categories.length,
    },
  };
}

function xmlText(node: Element | null, names: string[]): string | undefined {
  for (const name of names) {
    const attribute = node?.getAttribute?.(name);
    if (attribute !== null && attribute !== undefined && attribute !== "") return attribute;
    const child = (Array.from(node?.children || []) as Element[]).find(
      (candidate) => candidate.localName?.toLowerCase() === name.toLowerCase(),
    );
    if (child?.textContent?.trim()) return child.textContent.trim();
  }
  return undefined;
}

interface XmlRecord {
  id?: string;
  type: string;
  title?: string;
  description?: string;
  date?: string;
  start?: string;
  end?: string;
  group?: string;
  color?: string;
}

function xmlRecord(node: Element | null, kind: string): XmlRecord {
  return {
    id: xmlText(node, ["id", "uid", "key"]),
    type: kind,
    title: xmlText(node, ["title", "name", "label", "text"]),
    description: xmlText(node, ["description", "content", "details", "note"]),
    date: xmlText(node, ["date", "datetime", "time", "timestamp"]),
    start: xmlText(node, ["start", "startDate", "from"]),
    end: xmlText(node, ["end", "endDate", "to", "finish"]),
    group: xmlText(node, ["group", "groupId", "category", "categoryId", "tag"]),
    color: xmlText(node, ["color", "backgroundColor"]),
  };
}

interface ParsedXml {
  title?: string;
  description?: string;
  events: XmlRecord[];
  periods: XmlRecord[];
  groups: Array<Record<string, unknown>>;
}

function parseXml(xml: string): ParsedXml {
  if (typeof DOMParser !== "function")
    throw new Error("XML import requires the browser DOMParser API.");
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.querySelector("parsererror"))
    throw new Error("The external XML file is not well formed.");

  const root = document.documentElement;
  const lowerName = (node: Element | null) => node?.localName?.toLowerCase() || "";
  const all = Array.from(root.querySelectorAll("*"));
  const events = all
    .filter((node: Element) => ["event", "point", "milestone"].includes(lowerName(node)))
    .map((node: Element) => xmlRecord(node, "event"));
  const periods = all
    .filter((node: Element) => ["period", "range", "interval", "era"].includes(lowerName(node)))
    .map((node: Element) => xmlRecord(node, "period"));
  const groups = all
    .filter((node: Element) => ["group", "category", "tag"].includes(lowerName(node)))
    .map((node: Element) => ({
      id: xmlText(node, ["id", "uid", "key"]) || node.textContent?.trim(),
      name: xmlText(node, ["name", "title", "label"]) || node.textContent?.trim(),
      color: xmlText(node, ["color", "backgroundColor"]),
    }));

  return {
    title: xmlText(root, ["title", "name"]),
    description: xmlText(root, ["description", "summary"]),
    events,
    periods,
    groups,
  };
}

export function importData(input: unknown): ImportResult {
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) throw new Error("The interchange input is empty.");
    if (trimmed.startsWith("<")) return importObject(parseXml(trimmed));
    return importObject(JSON.parse(trimmed));
  }
  return importObject(input);
}

export function isLikelyInterchange(input: unknown): boolean {
  if (!input || typeof input !== "object") return false;
  const root = sourceRoot(input);
  const format = text(
    firstDefined(
      ((input as Record<string, unknown>)?._timeline || input) as Record<string, unknown>,
      ["format", "source", "application"],
    ),
    80,
  ).toLowerCase();
  if (/timeline[._ -]?interchange/.test(format)) return true;
  return (
    Array.isArray(root.periods) ||
    Array.isArray(root.groups) ||
    Array.isArray(root.statistics) ||
    Array.isArray(root.attachments)
  );
}

function sourceExtension(record: { extensions?: unknown }): Record<string, unknown> {
  return asRecord(asRecord(record?.extensions)?.externalInterchange) ?? {};
}

interface ExportItem {
  [key: string]: unknown;
  id: unknown;
  title: string;
  description: string;
  group: unknown;
  start?: string;
  end?: string | null;
  date?: string;
}

interface ExportCategory {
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

function exportItem(item: TimelineItem, categoriesById: Map<string, ExportCategory>): ExportItem {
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

interface ExportResult {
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

export interface LegacyCanonicalBridgeOptions {
  readonly projectKey: string;
  readonly savedAt: string;
}

export interface LegacyCanonicalBridgeResult {
  readonly serialized: string;
  readonly snapshot: ProjectSnapshot;
  readonly validation: ReturnType<typeof validateProjectInterchange>;
  readonly warnings: readonly string[];
}

function itemWithCanonicalTime(item: Record<string, unknown>): Record<string, unknown> {
  if (item?.time && typeof item.time === "object") return item;
  const start = typeof item?.start === "string" && item.start.trim() ? item.start.trim() : null;
  if (!start) return item;
  if (item.kind === "range") {
    const end = typeof item?.end === "string" && item.end.trim() ? item.end.trim() : null;
    return {
      ...item,
      time: {
        type: "interval",
        start: { value: start },
        ...(end ? { end: { value: end } } : {}),
      },
    };
  }
  return {
    ...item,
    time: {
      type: "instant",
      start: { value: start },
    },
  };
}

function stableJson(value: unknown): string {
  return JSON.stringify(value);
}

function mergeCanonicalRecords<T extends { readonly id: string }>(
  collection: string,
  target: Map<string, T>,
  records: readonly T[],
): void {
  for (const record of records) {
    const id = String(record.id ?? "");
    if (!id) throw new Error(`Legacy ${collection} contains a record without a canonical ID.`);
    const existing = target.get(id);
    if (existing && stableJson(existing) !== stableJson(record)) {
      throw new Error(
        `Legacy ${collection} record ${id} resolves to conflicting canonical values across stories.`,
      );
    }
    if (!existing) target.set(id, structuredClone(record));
  }
}

function isStringIdList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((id) => typeof id === "string" && id.trim().length > 0)
  );
}

function assertLegacyStory(value: unknown): asserts value is LegacyExampleStory {
  const story = asRecord(value);
  if (!story || typeof story.id !== "string" || !story.id.trim()) {
    throw new Error("Every legacy story needs a stable ID before canonical conversion.");
  }
  if (typeof story.title !== "string") {
    throw new Error(`Legacy story ${story.id} must have a string title.`);
  }
  if (!isStringIdList(story.itemIds)) {
    throw new Error(`Legacy story ${story.id} itemIds must contain non-empty string IDs.`);
  }
  if (story.placeIds !== undefined && !isStringIdList(story.placeIds)) {
    throw new Error(`Legacy story ${story.id} placeIds must contain non-empty string IDs.`);
  }
  if (story.description !== undefined && typeof story.description !== "string") {
    throw new Error(`Legacy story ${story.id} description must be a string.`);
  }
  if (story.extensions !== undefined && !asRecord(story.extensions)) {
    throw new Error(`Legacy story ${story.id} extensions must be an object.`);
  }
}

export function timelineToLumInterchange(
  timeline: Record<string, unknown>,
  options: LegacyCanonicalBridgeOptions,
): LegacyCanonicalBridgeResult {
  if (!timeline || typeof timeline !== "object") {
    throw new Error("Expected a legacy Timeline document to canonicalize.");
  }
  const stories: LegacyExampleStory[] = [];
  const storyIds = new Set<string>();
  for (const rawStory of Array.isArray(timeline.stories) ? timeline.stories : []) {
    assertLegacyStory(rawStory);
    if (storyIds.has(rawStory.id)) {
      throw new Error(`Duplicate legacy story ID: ${rawStory.id}.`);
    }
    storyIds.add(rawStory.id);
    stories.push(rawStory);
  }
  if (stories.length === 0) {
    throw new Error(
      "Legacy chronology cannot become canonical Lūm without an explicit story/occurrence ownership context. The adapter will not invent actors, relationships, or story membership.",
    );
  }
  if (Array.isArray(timeline.trajectories) && timeline.trajectories.length > 0) {
    throw new Error(
      "Legacy Timeline trajectories must be migrated through the canonical trajectory importer; the compatibility adapter will not drop them.",
    );
  }

  const items = (Array.isArray(timeline.items) ? timeline.items : []).map(itemWithCanonicalTime);
  const itemIds = new Set(
    items.map((item: Record<string, unknown>) => String(item?.id ?? "")).filter(Boolean),
  );
  const coveredItemIds = new Set(stories.flatMap((story) => story.itemIds));
  const uncoveredItems = [...itemIds].filter((id) => !coveredItemIds.has(id));
  if (uncoveredItems.length > 0) {
    throw new Error(
      `Legacy Timeline items are not owned by any story and cannot be dropped during canonical conversion: ${uncoveredItems.join(", ")}.`,
    );
  }

  const sample: LegacyExampleSample = {
    title: typeof timeline.title === "string" ? timeline.title : "",
    entities: Array.isArray(timeline.entities)
      ? (timeline.entities as Record<string, unknown>[])
      : [],
    relationships: Array.isArray(timeline.relationships)
      ? (timeline.relationships as Record<string, unknown>[])
      : [],
    items: items as Record<string, unknown>[],
    places: Array.isArray(timeline.places) ? (timeline.places as Record<string, unknown>[]) : [],
    evidence: Array.isArray(timeline.evidence)
      ? (timeline.evidence as Record<string, unknown>[])
      : [],
    categories: Array.isArray(timeline.categories)
      ? (timeline.categories as Record<string, unknown>[])
      : [],
    stories,
  };

  const entities = new Map<string, NonNullable<CanonicalProject["entities"]>[number]>();
  const relationships = new Map<string, NonNullable<CanonicalProject["relationships"]>[number]>();
  const occurrences = new Map<string, NonNullable<CanonicalProject["occurrences"]>[number]>();
  const places = new Map<string, NonNullable<CanonicalProject["places"]>[number]>();
  const sources = new Map<string, NonNullable<CanonicalProject["sources"]>[number]>();
  const categories = new Map<string, NonNullable<CanonicalProject["categories"]>[number]>();
  const canonicalStories = new Map<string, NonNullable<CanonicalProject["stories"]>[number]>();
  let schemaVersion: number | null = null;

  for (const story of stories) {
    const storyId = typeof story?.id === "string" ? story.id : "";
    if (!storyId)
      throw new Error("Every legacy story needs a stable ID before canonical conversion.");
    const compiled = compileExampleStoryProject(sample, storyId, {
      projectKey: options.projectKey,
      savedAt: options.savedAt,
    });
    schemaVersion ??= compiled.snapshot.project.schemaVersion;
    mergeCanonicalRecords("entities", entities, compiled.snapshot.project.entities);
    mergeCanonicalRecords("relationships", relationships, compiled.snapshot.project.relationships);
    mergeCanonicalRecords("occurrences", occurrences, compiled.snapshot.project.occurrences ?? []);
    mergeCanonicalRecords("places", places, compiled.snapshot.project.places ?? []);
    mergeCanonicalRecords("sources", sources, compiled.snapshot.project.sources ?? []);
    mergeCanonicalRecords("categories", categories, compiled.snapshot.project.categories ?? []);
    mergeCanonicalRecords("stories", canonicalStories, compiled.snapshot.project.stories ?? []);
  }

  const rawRelationshipIds = new Set(
    (sample.relationships as Record<string, unknown>[])
      .map((relationship) => String(relationship?.id ?? ""))
      .filter(Boolean),
  );
  const droppedRelationships = [...rawRelationshipIds].filter((id) => !relationships.has(id));
  if (droppedRelationships.length > 0) {
    throw new Error(
      `Legacy relationships are not owned by any canonical story occurrence and cannot be dropped: ${droppedRelationships.join(", ")}.`,
    );
  }

  const rawEntityIds = new Set(
    (sample.entities as Record<string, unknown>[])
      .map((entity) => String(entity?.id ?? ""))
      .filter(Boolean),
  );
  const droppedEntities = [...rawEntityIds].filter((id) => !entities.has(id));
  if (droppedEntities.length > 0) {
    throw new Error(
      `Legacy entities are not connected to canonical story facts and cannot be dropped: ${droppedEntities.join(", ")}.`,
    );
  }

  const rawPlaceIds = new Set(
    (sample.places as Record<string, unknown>[])
      .map((place) => String(place?.id ?? ""))
      .filter(Boolean),
  );
  const droppedPlaces = [...rawPlaceIds].filter((id) => !places.has(id));
  if (droppedPlaces.length > 0) {
    throw new Error(
      `Legacy places are not referenced by canonical stories/facts and cannot be dropped: ${droppedPlaces.join(", ")}.`,
    );
  }

  const project: CanonicalProject = {
    schemaVersion: schemaVersion ?? 3,
    entities: [...entities.values()],
    relationships: [...relationships.values()],
    occurrences: [...occurrences.values()],
    places: [...places.values()],
    sources: [...sources.values()],
    categories: [...categories.values()],
    stories: [...canonicalStories.values()],
  };
  const snapshot: ProjectSnapshot = {
    projectKey: options.projectKey,
    revision: 1,
    savedAt: options.savedAt,
    project,
  };
  const serialized = serializeProjectInterchange(snapshot);
  const validation = validateProjectInterchange(serialized);
  if (!validation.valid) {
    throw new Error(
      `Legacy Timeline conversion produced invalid canonical Lūm: ${validation.diagnostics
        .map((finding) => `${finding.path || "/"}: ${finding.message}`)
        .join(" ")}`,
    );
  }
  return Object.freeze({
    serialized,
    snapshot: validation.snapshot,
    validation,
    warnings: Object.freeze([]),
  });
}

export function toLumInterchange(
  input: unknown,
  options: LegacyCanonicalBridgeOptions,
): LegacyCanonicalBridgeResult {
  const imported = importData(input);
  const converted = timelineToLumInterchange(imported.timeline, options);
  return Object.freeze({
    ...converted,
    warnings: Object.freeze([...imported.warnings]),
  });
}

export interface LumProjectOpenResult {
  readonly timeline: Record<string, unknown>;
  readonly warnings: readonly string[];
}

/** True when the input is a canonical `lum-project` envelope rather than a workspace timeline. */
export function isLumProjectInterchange(input: unknown): boolean {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const envelope = input as Record<string, unknown>;
  return (
    envelope.format === LUM_PROJECT_INTERCHANGE_FORMAT &&
    !!envelope.project &&
    typeof envelope.project === "object"
  );
}

/** Derived workspace item ID for a timed relationship listed as a story member. */
export function relationshipItemId(relationshipIdValue: string): string {
  return `${relationshipIdValue}-occurrence`;
}

function temporalValue(extent: unknown, edge: "start" | "end"): string | null {
  const point = record(record(extent)[edge]);
  return typeof point.value === "string" && point.value.trim() ? point.value.trim() : null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0)
    : [];
}

/**
 * Opens a canonical Lūm project envelope as a workspace timeline.
 *
 * Every story member becomes a timeline item: canonical occurrences map directly, and a timed
 * relationship that a story lists as a member becomes an item whose relationship context points
 * back at it. The envelope is validated first, so an invalid file fails closed instead of
 * replacing the workspace with an empty timeline.
 */
export function lumInterchangeToTimeline(input: unknown): LumProjectOpenResult {
  if (!isLumProjectInterchange(input)) {
    throw new Error('Expected a canonical Lūm project envelope (format "lum-project").');
  }
  const validation = validateProjectInterchange(
    typeof input === "string" ? input : JSON.stringify(input),
  );
  if (!validation.valid) {
    throw new Error(
      `This Lūm project file is invalid and was not opened: ${validation.diagnostics
        .slice(0, 5)
        .map((finding) => `${finding.path || "/"}: ${finding.message}`)
        .join(" ")}`,
    );
  }
  const snapshot = validation.snapshot;
  const project = record(snapshot.project);
  const warnings: string[] = [];
  const entities = (project.entities as Record<string, unknown>[] | undefined) ?? [];
  const relationships = (project.relationships as Record<string, unknown>[] | undefined) ?? [];
  const occurrences = (project.occurrences as Record<string, unknown>[] | undefined) ?? [];
  const sources = (project.sources as Record<string, unknown>[] | undefined) ?? [];
  const categories = (project.categories as Record<string, unknown>[] | undefined) ?? [];
  const places = (project.places as Record<string, unknown>[] | undefined) ?? [];
  const stories = (project.stories as Record<string, unknown>[] | undefined) ?? [];
  const entityNames = new Map(entities.map((entity) => [String(entity.id), String(entity.name)]));

  const items: Record<string, unknown>[] = [];
  const itemIds = new Set<string>();
  const relationshipItemIds = new Map<string, string[]>();
  const linkRelationship = (relationshipIdValue: string, itemIdValue: string) => {
    const linked = relationshipItemIds.get(relationshipIdValue) ?? [];
    if (!linked.includes(itemIdValue)) linked.push(itemIdValue);
    relationshipItemIds.set(relationshipIdValue, linked);
  };

  const composition = (attributes: Record<string, unknown>): Record<string, unknown> => {
    const significance = Number(attributes.significance);
    const moments = Array.isArray(attributes.moments) ? structuredClone(attributes.moments) : [];
    const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
    const partOf = text(attributes.partOf);
    const cluster = text(attributes.cluster);
    const clusterLabel = text(attributes.clusterLabel);
    const composed = {
      ...(Number.isFinite(significance) ? { significance } : {}),
      ...(moments.length > 0 ? { moments } : {}),
      ...(partOf ? { partOf } : {}),
      ...(cluster ? { cluster } : {}),
      ...(cluster && attributes.clusterLead === true ? { clusterLead: true } : {}),
      ...(cluster && clusterLabel ? { clusterLabel } : {}),
    };
    return Object.keys(composed).length > 0 ? { eventComposition: composed } : {};
  };

  const pushItem = (
    id: string,
    title: string,
    time: unknown,
    attributes: Record<string, unknown>,
    evidenceIds: string[],
    confidence: unknown,
    origin: "occurrence" | "relationship",
    placement: { placeId?: string; participantEntityIds?: string[] } = {},
  ) => {
    const start = temporalValue(time, "start");
    if (!start) {
      warnings.push(`${origin} ${id} has no locatable start and is not shown on the timeline.`);
      return;
    }
    const end = temporalValue(time, "end");
    const kind = record(time).type === "interval" && end ? "range" : "event";
    items.push({
      id,
      kind,
      start,
      end: kind === "range" ? end : null,
      time: structuredClone(time),
      title,
      description: typeof attributes.description === "string" ? attributes.description : "",
      ...(typeof attributes.categoryId === "string" ? { categoryId: attributes.categoryId } : {}),
      ...(Array.isArray(attributes.categoryIds)
        ? { categoryIds: stringList(attributes.categoryIds) }
        : {}),
      ...(Array.isArray(attributes.tags) ? { tags: structuredClone(attributes.tags) } : {}),
      ...(Array.isArray(attributes.media) ? { media: structuredClone(attributes.media) } : {}),
      ...(typeof attributes.dateNote === "string" && attributes.dateNote.trim()
        ? { dateNote: attributes.dateNote }
        : {}),
      ...(Array.isArray(attributes.assessments) && attributes.assessments.length
        ? { assessments: structuredClone(attributes.assessments) }
        : {}),
      evidenceIds,
      confidence: typeof confidence === "number" && Number.isFinite(confidence) ? confidence : null,
      extensions: {
        lumProject: {
          origin,
          ...(Array.isArray(attributes.reviewedEvidence)
            ? { reviewedEvidence: structuredClone(attributes.reviewedEvidence) }
            : {}),
          // An occurrence with no relationship keeps its own place and participants, so the
          // map can still place it.
          ...(placement.placeId ? { placeId: placement.placeId } : {}),
          ...(placement.participantEntityIds?.length
            ? { participantEntityIds: placement.participantEntityIds }
            : {}),
        },
        ...composition(attributes),
      },
    });
    itemIds.add(id);
  };

  for (const occurrence of occurrences) {
    const id = String(occurrence.id);
    const attributes = record(occurrence.attributes);
    pushItem(
      id,
      typeof occurrence.title === "string" && occurrence.title.trim() ? occurrence.title : id,
      occurrence.time,
      attributes,
      stringList(occurrence.sourceIds),
      occurrence.confidence,
      "occurrence",
      stringList(occurrence.relationshipIds).length
        ? {}
        : {
            ...(typeof occurrence.placeId === "string" && occurrence.placeId
              ? { placeId: occurrence.placeId }
              : {}),
            participantEntityIds: (Array.isArray(occurrence.participantContexts)
              ? occurrence.participantContexts
              : []
            )
              .map((context) => String(record(context).entityId ?? ""))
              .filter(Boolean),
          },
    );
    for (const relationshipIdValue of stringList(occurrence.relationshipIds)) {
      linkRelationship(relationshipIdValue, id);
    }
  }

  const storyMemberIds = new Set(stories.flatMap((story) => stringList(story.occurrenceIds)));
  for (const relationship of relationships) {
    const id = String(relationship.id);
    for (const itemIdValue of stringList(relationship.itemIds)) linkRelationship(id, itemIdValue);
    if (!storyMemberIds.has(id) || !relationship.time) continue;
    // Workspace IDs are unique across items and relationships, so the timed relationship's
    // timeline position gets its own derived item ID that points back at the relationship.
    const itemId = relationshipItemId(id);
    if (itemIds.has(itemId)) continue;
    const subject =
      entityNames.get(String(relationship.subjectId)) ?? String(relationship.subjectId);
    const object = entityNames.get(String(relationship.objectId)) ?? String(relationship.objectId);
    pushItem(
      itemId,
      `${subject} ${String(relationship.predicate)} ${object}`,
      relationship.time,
      record(relationship.attributes),
      stringList(relationship.sourceIds),
      relationship.confidence,
      "relationship",
    );
    linkRelationship(id, itemId);
  }

  const timelineRelationships = relationships.map((relationship) => {
    const id = String(relationship.id);
    const { itemIds: _ignored, ...rest } = relationship;
    return {
      ...structuredClone(rest),
      itemIds: (relationshipItemIds.get(id) ?? []).filter((itemIdValue) =>
        itemIds.has(itemIdValue),
      ),
    };
  });

  const timelineStories = stories.map((story) => {
    const members = stringList(story.occurrenceIds).map((member) =>
      itemIds.has(member) ? member : relationshipItemId(member),
    );
    const missing = members.filter((member) => !itemIds.has(member));
    if (missing.length) {
      warnings.push(
        `Story ${String(story.id)} lists members without a timeline position: ${missing.join(", ")}.`,
      );
    }
    return {
      id: String(story.id),
      title: String(story.title ?? story.id),
      description: typeof story.description === "string" ? story.description : "",
      itemIds: members.filter((member) => itemIds.has(member)),
      placeIds: stringList(story.placeIds),
      ...(Object.keys(record(story.attributes)).length
        ? { extensions: structuredClone(record(story.attributes)) }
        : {}),
    };
  });

  const evidence = sources.map((source) => ({
    id: String(source.id),
    type: typeof source.kind === "string" ? source.kind : "document",
    title: String(source.title ?? source.id),
    ...(typeof source.sourceName === "string" ? { sourceName: source.sourceName } : {}),
    ...(typeof source.url === "string" ? { url: source.url } : {}),
    ...(typeof source.publishedAt === "string" ? { publishedAt: source.publishedAt } : {}),
    note: typeof source.note === "string" ? source.note : "",
    file: null,
  }));

  // The workspace graph only holds entities that take part in a relationship. Entities that
  // appear only as occurrence participants are listed in the project extension instead of
  // being dropped silently, and the caller surfaces the warning.
  const connected = new Set(
    relationships.flatMap((relationship) => [
      String(relationship.subjectId),
      String(relationship.objectId),
    ]),
  );
  const participantOnlyEntities = entities
    .filter((entity) => !connected.has(String(entity.id)))
    .map((entity) => ({
      id: String(entity.id),
      name: String(entity.name ?? entity.id),
      occurrenceIds: occurrences
        .filter((occurrence) =>
          (Array.isArray(occurrence.participantContexts)
            ? occurrence.participantContexts
            : []
          ).some((context) => String(record(context).entityId) === String(entity.id)),
        )
        .map((occurrence) => String(occurrence.id)),
    }));
  for (const entity of participantOnlyEntities) {
    warnings.push(
      `Entity ${entity.id} (${entity.name}) has no relationship, so it is listed as a participant only and not drawn in the graph.`,
    );
  }

  const firstStory = stories[0];
  const title =
    stories.length === 1 && firstStory && typeof firstStory.title === "string"
      ? firstStory.title
      : String(snapshot.projectKey);

  return Object.freeze({
    timeline: {
      title,
      categories: categories.map((category) => ({
        id: String(category.id),
        name: String(category.name ?? category.id),
        ...(typeof category.color === "string" ? { color: category.color } : {}),
      })),
      items,
      stories: timelineStories,
      entities: structuredClone(entities.filter((entity) => connected.has(String(entity.id)))),
      places: structuredClone(places),
      relationships: timelineRelationships,
      evidence,
      extensions: {
        lumProject: {
          projectKey: snapshot.projectKey,
          revision: snapshot.revision,
          ...(participantOnlyEntities.length ? { participantOnlyEntities } : {}),
        },
      },
    },
    warnings: Object.freeze(warnings),
  });
}

// Export public API as frozen object for backward compatibility
const TimelineInterchangeAdapterObj = {
  FORMAT,
  SCHEMA_VERSION,
  importData,
  exportData,
  isLikelyInterchange,
  toLumInterchange,
  timelineToLumInterchange,
  isLumProjectInterchange,
  lumInterchangeToTimeline,
} as const;

export const TimelineInterchangeAdapter = Object.freeze(TimelineInterchangeAdapterObj);
