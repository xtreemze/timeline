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

export function playbackGap(previous: PlaybackStep, next: PlaybackStep): string {
  if (!hasClock(previous.point) || !hasClock(next.point)) return "";
  const minutes = Math.round((next.instant - previous.instant) / 60_000);
  if (minutes < 30) return "";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const duration = [hours ? `${hours}h` : "", rest ? `${rest}m` : ""].filter(Boolean).join(" ");
  return `${duration} between timestamps`;
}
