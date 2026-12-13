/**
 * Precision audit: names the items whose date, span or sourcing is weaker than
 * Lūm's rigour bar, so a reader or author can sharpen them. It never changes
 * the project. A day is the coarsest acceptable date precision; a range is
 * only warranted where no specific date exists; anything other than exact
 * certainty, or without evidence, is flagged.
 */
export type PrecisionReason = "coarse-date" | "range" | "approximate" | "unsourced";

export interface PrecisionFlag {
  readonly itemId: string;
  readonly reasons: readonly PrecisionReason[];
}

export interface PrecisionAudit {
  readonly checked: number;
  readonly flags: readonly PrecisionFlag[];
  readonly summary: Readonly<Record<PrecisionReason, number>>;
}

const PRECISE_PRECISIONS = new Set(["day", "hour", "minute", "second", "millisecond"]);

interface TimePoint {
  readonly precision?: unknown;
  readonly certainty?: unknown;
}

function isImprecise(point: TimePoint | null | undefined): boolean {
  return Boolean(point?.precision) && !PRECISE_PRECISIONS.has(String(point?.precision));
}

function isUncertain(point: TimePoint | null | undefined): boolean {
  const certainty = point?.certainty;
  return certainty !== undefined && certainty !== null && certainty !== "exact";
}

export function auditTimelinePrecision(project: {
  readonly items?: readonly unknown[];
}): PrecisionAudit {
  const items = Array.isArray(project?.items) ? project.items : [];
  const summary: Record<PrecisionReason, number> = {
    "coarse-date": 0,
    range: 0,
    approximate: 0,
    unsourced: 0,
  };
  const flags: PrecisionFlag[] = [];
  for (const raw of items) {
    const item = raw as {
      id?: unknown;
      evidenceIds?: unknown;
      time?: { type?: unknown; start?: TimePoint; end?: TimePoint | null };
    };
    const reasons: PrecisionReason[] = [];
    const time = item.time;
    if (isImprecise(time?.start) || isImprecise(time?.end)) reasons.push("coarse-date");
    if (time && (time.type === "range" || (time.type !== "instant" && time.end))) reasons.push("range");
    if (isUncertain(time?.start) || isUncertain(time?.end)) reasons.push("approximate");
    if (!Array.isArray(item.evidenceIds) || item.evidenceIds.length === 0) reasons.push("unsourced");
    if (reasons.length === 0) continue;
    for (const reason of reasons) summary[reason] += 1;
    flags.push({ itemId: String(item.id ?? ""), reasons });
  }
  return { checked: items.length, flags, summary };
}

export const PRECISION_REASON_LABELS: Readonly<Record<PrecisionReason, string>> = Object.freeze({
  "coarse-date": "Date coarser than a day",
  range: "Spans a period",
  approximate: "Approximate date",
  unsourced: "No source attached",
});

/** One plain sentence naming every weakness, or "" when the item is rigorous. */
export function describePrecisionReasons(reasons: readonly PrecisionReason[]): string {
  return reasons.map((reason) => PRECISION_REASON_LABELS[reason]).join("; ");
}
