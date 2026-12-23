/**
 * Legacy JSON/XML interchange import into the workspace timeline shape.
 */

import type { ExportCategory } from "./legacy-export.ts";
import {
  boundedClone,
  clonedArray,
  clonedRecord,
  DEFAULT_COLOR,
  extractGroupReference,
  FORMAT,
  firstArray,
  firstDefined,
  normalizeColor,
  normalizeTemporalValue,
  SCHEMA_VERSION,
  safeToken,
  sourceRoot,
  text,
} from "./shared.ts";

export interface PreservedFields {
  sourceType: string;
  sourceId: string | null;
  media: unknown;
  comments: unknown;
  statistics: unknown;
  raw: unknown;
}

export function collectPreservedFields(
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

export interface TimelineItem {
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

export function extractItem(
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

export interface ImportResult {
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

export function importObject(payload: unknown): ImportResult {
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
    const known =
      reference !== undefined && reference !== null ? groupMap.get(String(reference)) : undefined;
    if (known !== undefined) return known;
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

export function xmlText(node: Element | null, names: string[]): string | undefined {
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

export interface XmlRecord {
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

export function xmlRecord(node: Element | null, kind: string): XmlRecord {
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

export interface ParsedXml {
  title?: string;
  description?: string;
  events: XmlRecord[];
  periods: XmlRecord[];
  groups: Array<Record<string, unknown>>;
}

export function parseXml(xml: string): ParsedXml {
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
