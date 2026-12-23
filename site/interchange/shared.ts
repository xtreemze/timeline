/**
 * Shared constants and value helpers for the interchange adapter modules.
 */

export const FORMAT = "timeline.interchange";
export const SCHEMA_VERSION = 1;
export const MAX_PRESERVED_RECORD_CHARS = 64_000;
export const DEFAULT_COLOR = "#667085";
export const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function cloneJson(value: unknown): unknown {
  if (value === undefined) return undefined;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return null;
  }
}

export function boundedClone(value: unknown): unknown {
  const cloned = cloneJson(value);
  if (cloned === undefined || cloned === null) return cloned;
  const serialized = JSON.stringify(cloned);
  if (serialized.length <= MAX_PRESERVED_RECORD_CHARS) return cloned;
  return {
    truncated: true,
    originalKeys: cloned && typeof cloned === "object" ? Object.keys(cloned).slice(0, 100) : [],
  };
}

export function clonedArray(value: unknown): unknown[] {
  const cloned = boundedClone(value);
  return Array.isArray(cloned) ? cloned : [];
}

export function clonedRecord(value: unknown): Record<string, unknown> {
  const cloned = boundedClone(value);
  return cloned && typeof cloned === "object" && !Array.isArray(cloned)
    ? (cloned as Record<string, unknown>)
    : {};
}

export function firstDefined(object: unknown, keys: string[]): unknown {
  if (!object || typeof object !== "object") return undefined;
  const obj = object as Record<string, unknown>;
  for (const key of keys) {
    const value = obj[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

export function firstArray(object: unknown, keys: string[]): unknown[] {
  const obj = object as Record<string, unknown>;
  for (const key of keys) {
    if (Array.isArray(obj[key])) return obj[key] as unknown[];
  }
  return [];
}

export function text(value: unknown, max: number = 2000): string {
  if (value === undefined || value === null) return "";
  return String(value).trim().slice(0, max);
}

export function safeToken(value: unknown, fallback: string): string {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  return normalized || fallback;
}

export function normalizeColor(value: unknown): string {
  const candidate = typeof value === "string" ? value.trim() : "";
  return COLOR_PATTERN.test(candidate) ? candidate.toLowerCase() : DEFAULT_COLOR;
}

export function pad(value: unknown, width: number = 2): string {
  return String(value).padStart(width, "0");
}

export function canonicalDateFromDate(date: Date, includeTime: boolean = true): string | null {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return null;
  const day = `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  if (!includeTime) return day;
  return `${day}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

export function normalizeTemporalValue(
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

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function sourceRoot(payload: unknown): Record<string, unknown> {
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

export function extractGroupReference(raw: unknown): unknown {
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
