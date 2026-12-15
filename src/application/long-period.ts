/** A range this long or longer is a period, not an event: it is kept off the timeline by default. */
export const LONG_PERIOD_MS = 365 * 86_400_000;

export function isLongPeriod(span: {
  readonly start: number;
  readonly end: number | null | undefined;
}): boolean {
  if (span.end === null || span.end === undefined) return false;
  if (!Number.isFinite(span.start) || !Number.isFinite(span.end)) return false;
  return Math.abs(span.end - span.start) >= LONG_PERIOD_MS;
}
