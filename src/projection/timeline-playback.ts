export interface PlaybackPoint {
  readonly value: string;
  readonly precision?: string;
  readonly certainty?: string;
  readonly timeZone?: string;
  readonly sortKey?: number;
}

export interface PlaybackOccurrence {
  readonly id: string;
  readonly title: string;
  readonly point: PlaybackPoint;
  readonly moments?: readonly {
    readonly id: string;
    readonly name: string;
    readonly point: PlaybackPoint;
  }[];
}

export interface PlaybackStep {
  readonly occurrenceId: string;
  readonly momentId?: string;
  readonly waypointIndex?: number;
  readonly title: string;
  readonly point: PlaybackPoint;
  readonly instant: number;
}

const clockPrecisions = new Set(["hour", "minute", "second", "millisecond"]);

function hasClock(point: PlaybackPoint): boolean {
  return clockPrecisions.has(point.precision ?? "") && point.value.includes("T");
}

function instant(point: PlaybackPoint): number {
  return point.sortKey ?? Date.parse(point.value);
}

export function timelinePlayback(occurrences: readonly PlaybackOccurrence[]): PlaybackStep[] {
  return occurrences
    .flatMap(({ id, title, point, moments = [] }) => {
      const children = moments.flatMap((moment) => {
        const time = instant(moment.point);
        return Number.isFinite(time)
          ? [
              {
                occurrenceId: id,
                momentId: moment.id,
                title: moment.name,
                point: moment.point,
                instant: time,
              },
            ]
          : [];
      });
      const time = instant(point);
      const headerIsRedundant = children.some(
        (child) => child.instant === time || (!hasClock(point) && hasClock(child.point)),
      );
      const opening =
        Number.isFinite(time) && !headerIsRedundant
          ? [{ occurrenceId: id, title, point, instant: time }]
          : [];
      return [...opening, ...children];
    })
    .sort((a, b) => a.instant - b.instant);
}

export function guidedTimelinePlayback(
  occurrences: readonly PlaybackOccurrence[],
  path: readonly { readonly eventId: string; readonly index: number }[],
): PlaybackStep[] {
  const occurrenceById = new Map(occurrences.map((entry) => [entry.id, entry]));
  return path.flatMap(({ eventId, index }) => {
    const occurrence = occurrenceById.get(eventId);
    return occurrence
      ? timelinePlayback([occurrence]).map((step) => ({ ...step, waypointIndex: index }))
      : [];
  });
}

function durationLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours}h` : "", rest ? `${rest}m` : ""].filter(Boolean).join(" ");
}

export function playbackGap(previous: PlaybackStep, next: PlaybackStep): string {
  if (!hasClock(previous.point) || !hasClock(next.point)) return "";
  const minutes = Math.round((next.instant - previous.instant) / 60_000);
  return minutes >= 30 ? `${durationLabel(minutes)} between timestamps` : "";
}

function hasReferenceClock(point: PlaybackPoint): boolean {
  return hasClock(point) && /(?:Z|[+-]\d{2}:\d{2})$/i.test(point.value);
}

export function playbackReferenceClock(point: PlaybackPoint, time: number): string | null {
  if (!hasReferenceClock(point) || !Number.isFinite(time)) {
    return null;
  }
  const clock = new Date(time).toISOString();
  const fraction = point.precision === "millisecond";
  const seconds = point.precision === "second";
  return clock.slice(0, fraction ? -1 : seconds ? -5 : -8);
}

export function playbackEase(progress: number): number {
  const phase = Math.max(0, Math.min(1, progress));
  return phase * phase * (3 - 2 * phase);
}

export const PLAYBACK_DWELL_FRACTION = 0.25;

/** Auto playback dwells briefly; manual steps use the same easing without dwell. */
export function playbackTransition(
  from: PlaybackStep,
  to: PlaybackStep,
  progress: number,
  mode: "auto" | "manual" = "auto",
): { ratio: number; instant: number | null } {
  const phase =
    mode === "manual"
      ? progress
      : (progress - PLAYBACK_DWELL_FRACTION) / (1 - PLAYBACK_DWELL_FRACTION);
  const ratio = playbackEase(phase);
  const instant =
    hasReferenceClock(from.point) && hasReferenceClock(to.point)
      ? Math.round(from.instant + (to.instant - from.instant) * ratio)
      : null;
  return { ratio, instant };
}

export interface PlaybackInterval {
  readonly label: string;
  readonly placeId?: string;
  readonly firstStep: number;
  readonly lastStep: number;
  readonly duration: string;
  readonly startUtc: string;
  readonly endUtc: string;
}

function matchesAnchor(step: PlaybackStep, anchor: unknown): boolean {
  return (
    !!anchor &&
    typeof anchor === "object" &&
    "occurrenceId" in anchor &&
    anchor.occurrenceId === step.occurrenceId &&
    ("momentId" in anchor ? anchor.momentId === step.momentId : step.momentId === undefined)
  );
}

export function playbackAnchorIndex(steps: readonly PlaybackStep[], anchor: unknown): number {
  return steps.findIndex((step) => matchesAnchor(step, anchor));
}

export function playbackIntervals(
  steps: readonly PlaybackStep[],
  authored: unknown,
): PlaybackInterval[] {
  if (!Array.isArray(authored)) return [];
  return authored.flatMap((interval: unknown) => {
    if (
      !interval ||
      typeof interval !== "object" ||
      !("label" in interval) ||
      typeof interval.label !== "string" ||
      !interval.label.trim() ||
      !("start" in interval) ||
      !("end" in interval)
    )
      return [];

    const firstStep = playbackAnchorIndex(steps, interval.start);
    const lastStep = playbackAnchorIndex(steps, interval.end);
    const start = steps[firstStep];
    const end = steps[lastStep];
    if (!start || !end || end.instant <= start.instant) return [];

    const startUtc = playbackReferenceClock(start.point, start.instant);
    const endUtc = playbackReferenceClock(end.point, end.instant);
    if (!startUtc || !endUtc) return [];
    const minutes = Math.round((end.instant - start.instant) / 60_000);
    const duration = minutes ? durationLabel(minutes) : "<1m";
    const placeId =
      "placeId" in interval && typeof interval.placeId === "string" ? interval.placeId : null;
    return [
      {
        label: interval.label.trim(),
        firstStep,
        lastStep,
        duration,
        startUtc,
        endUtc,
        ...(placeId ? { placeId } : {}),
      },
    ];
  });
}
