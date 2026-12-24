/**
 * Playback inputs derived from timeline items: timed occurrences and their authored moments.
 */

import type { PlaybackPoint } from "../src/projection/timeline-playback.ts";
import { TimelineTemporal } from "./temporal-standards.ts";
import type { TimelineItemRecord } from "./timeline-state/types.ts";

const temporal = TimelineTemporal;

export function playbackPoint(value: unknown): PlaybackPoint | null {
  if (!value || typeof value !== "object" || !("value" in value) || typeof value.value !== "string")
    return null;
  const point = value as PlaybackPoint;
  return { ...point, sortKey: temporal.sortKey(value) };
}

export function authoredPlaybackMoments(item: TimelineItemRecord): unknown[] {
  const composition = item.extensions?.eventComposition;
  if (!composition || typeof composition !== "object" || !("moments" in composition)) return [];
  return Array.isArray(composition.moments) ? composition.moments : [];
}

/** Items with a timed start, each with the authored moments that carry their own start time. */
export function playbackOccurrences(items: readonly TimelineItemRecord[]) {
  return items.flatMap((item) => {
    const point = playbackPoint(item.time?.start);
    if (!point) return [];
    const moments = authoredPlaybackMoments(item).flatMap((moment) => {
      if (
        !moment ||
        typeof moment !== "object" ||
        !("time" in moment) ||
        !("id" in moment) ||
        !("name" in moment)
      )
        return [];
      const start =
        moment.time && typeof moment.time === "object" && "start" in moment.time
          ? playbackPoint(moment.time.start)
          : null;
      return start && typeof moment.id === "string" && typeof moment.name === "string"
        ? [{ id: moment.id, name: moment.name, point: start }]
        : [];
    });
    return [{ id: item.id, title: item.title, point, moments }];
  });
}
