/**
 * Standards notation for Lūm temporal values.
 *
 * Lūm stores a point as `{ value, precision }` where `value` is a truncated
 * ISO 8601-1 calendar string. This module renders points and extents in
 * ISO 8601-1 / ISO 8601-2 (EDTF level 0/1) notation, and reports how coarse a
 * point is so agents can tell an exact date from a year-only statement.
 *
 * Lūm does not guess uncertainty. A point is only marked approximate or
 * uncertain when the record says so with `certainty: "approximate" | "uncertain"`
 * (EDTF `~` and `?`).
 */

export type TemporalPrecision = "year" | "month" | "day" | "hour" | "minute" | "second";

const PRECISION_RANK: Readonly<Record<TemporalPrecision, number>> = Object.freeze({
  year: 1,
  month: 2,
  day: 3,
  hour: 4,
  minute: 5,
  second: 6,
});

const PRECISION_LENGTH: Readonly<Record<TemporalPrecision, number>> = Object.freeze({
  year: 4,
  month: 7,
  day: 10,
  hour: 13,
  minute: 16,
  second: 19,
});

export interface TemporalPointLike {
  readonly value?: unknown;
  readonly precision?: unknown;
  readonly certainty?: unknown;
}

export interface TemporalExtentLike {
  readonly type?: unknown;
  readonly start?: TemporalPointLike | null;
  readonly end?: TemporalPointLike | null;
  readonly openStart?: boolean;
  readonly openEnd?: boolean;
}

export interface TemporalDescription {
  /** ISO 8601-1 / EDTF string, for example `2010-05-06`, `2010-05/2010-06`, `2010-05-06T14:30`. */
  readonly edtf: string | null;
  readonly start: string | null;
  readonly end: string | null;
  /** Coarsest precision of the start and end points. */
  readonly precision: TemporalPrecision | null;
  /** True when the extent is coarser than a day: the exact day is not recorded. */
  readonly weakPrecision: boolean;
  /** True when the extent is a range rather than a single point in time. */
  readonly isRange: boolean;
}

function isPrecision(value: unknown): value is TemporalPrecision {
  return typeof value === "string" && value in PRECISION_RANK;
}

export function precisionRank(precision: unknown): number {
  return isPrecision(precision) ? PRECISION_RANK[precision] : 0;
}

function inferPrecision(value: string): TemporalPrecision | null {
  if (/^\d{4}$/.test(value)) return "year";
  if (/^\d{4}-\d{2}$/.test(value)) return "month";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return "day";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}$/.test(value)) return "hour";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return "minute";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) return "second";
  return null;
}

/** Render one point as an ISO 8601 string truncated to its stated precision. */
export function formatTemporalPoint(point: TemporalPointLike | null | undefined): string | null {
  if (!point || typeof point.value !== "string" || !point.value.trim()) return null;
  const value = point.value.trim();
  const precision = isPrecision(point.precision) ? point.precision : inferPrecision(value);
  if (!precision) return null;
  const truncated = value.slice(0, PRECISION_LENGTH[precision]);
  if (inferPrecision(truncated) !== precision) return null;
  if (point.certainty === "approximate") return `${truncated}~`;
  if (point.certainty === "uncertain") return `${truncated}?`;
  return truncated;
}

function pointPrecision(point: TemporalPointLike | null | undefined): TemporalPrecision | null {
  if (!point || typeof point.value !== "string") return null;
  return isPrecision(point.precision) ? point.precision : inferPrecision(point.value.trim());
}

/** Describe a Lūm temporal extent in ISO 8601 / EDTF notation. */
export function describeTemporalExtent(
  extent: TemporalExtentLike | null | undefined,
): TemporalDescription {
  const empty: TemporalDescription = {
    edtf: null,
    start: null,
    end: null,
    precision: null,
    weakPrecision: false,
    isRange: false,
  };
  if (!extent) return empty;
  const start = formatTemporalPoint(extent.start);
  const end = formatTemporalPoint(extent.end);
  const precisions = [pointPrecision(extent.start), pointPrecision(extent.end)].filter(
    (entry): entry is TemporalPrecision => entry !== null,
  );
  const coarsest = precisions.reduce<TemporalPrecision | null>(
    (current, entry) => (current === null || precisionRank(entry) < precisionRank(current) ? entry : current),
    null,
  );
  const isRange = extent.type === "interval" || end !== null || extent.openEnd === true;
  let edtf: string | null = null;
  if (isRange) {
    const left = extent.openStart ? ".." : (start ?? "..");
    const right = extent.openEnd ? ".." : (end ?? "..");
    edtf = start === null && end === null ? null : `${left}/${right}`;
  } else {
    edtf = start;
  }
  return {
    edtf,
    start,
    end,
    precision: coarsest,
    weakPrecision: coarsest !== null && precisionRank(coarsest) < PRECISION_RANK.day,
    isRange,
  };
}

/** Lower bound of an EDTF/ISO point as a UTC millisecond timestamp. */
export function temporalLowerBound(text: string | null | undefined): number | null {
  if (!text) return null;
  const clean = text.replace(/[~?]$/, "");
  const match = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?(?:T(\d{2})(?::(\d{2}))?(?::(\d{2}))?)?/.exec(clean);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  return Date.UTC(
    Number(year),
    Number(month ?? 1) - 1,
    Number(day ?? 1),
    Number(hour ?? 0),
    Number(minute ?? 0),
    Number(second ?? 0),
  );
}

/** Upper bound (exclusive-ish, last instant) of an EDTF/ISO point in UTC milliseconds. */
export function temporalUpperBound(text: string | null | undefined): number | null {
  const lower = temporalLowerBound(text);
  if (lower === null || !text) return null;
  const clean = text.replace(/[~?]$/, "");
  const precision = inferPrecision(clean);
  const date = new Date(lower);
  switch (precision) {
    case "year":
      date.setUTCFullYear(date.getUTCFullYear() + 1);
      break;
    case "month":
      date.setUTCMonth(date.getUTCMonth() + 1);
      break;
    case "day":
      date.setUTCDate(date.getUTCDate() + 1);
      break;
    case "hour":
      date.setUTCHours(date.getUTCHours() + 1);
      break;
    case "minute":
      date.setUTCMinutes(date.getUTCMinutes() + 1);
      break;
    default:
      date.setUTCSeconds(date.getUTCSeconds() + 1);
  }
  return date.getTime() - 1;
}

/**
 * Parse an agent-supplied range: `2010`, `2010-05/2011-02`, `../2011`, `2010/..`.
 * Returns an inclusive millisecond span; open sides are null.
 */
export function parseTemporalSpan(
  text: string,
): { readonly from: number | null; readonly to: number | null } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const [left, right, ...rest] = trimmed.split("/");
  if (rest.length > 0) return null;
  const leftOpen = left === ".." || left === "";
  const rightOpen = right === undefined ? false : right === ".." || right === "";
  const from = leftOpen ? null : temporalLowerBound(left);
  const to =
    right === undefined ? temporalUpperBound(left) : rightOpen ? null : temporalUpperBound(right);
  if (!leftOpen && from === null) return null;
  if (right !== undefined && !rightOpen && to === null) return null;
  return { from, to };
}
