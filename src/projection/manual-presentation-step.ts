import {
  previewPlaybackStops,
  type StoryPlaybackCamera,
  type StoryPlaybackMap,
  type StoryPlaybackPosition,
  storyPlaybackPosition,
} from "./story-playback-map.ts";
import type { RouteCoordinate } from "./story-routes.ts";
import { type PlaybackStep, playbackTransition } from "./timeline-playback.ts";

export interface ManualPresentationSegment {
  readonly from: PlaybackStep;
  readonly to: PlaybackStep;
  readonly map: StoryPlaybackMap;
  readonly visibleFrom?: RouteCoordinate;
  readonly fromStop?: RouteCoordinate;
  readonly toStop?: RouteCoordinate;
}

/** Do not mistake the map's outside-leg fallback for recorded travel. */
function coversInterval(map: StoryPlaybackMap, first: number, last: number): boolean {
  const start = Math.min(first, last);
  const end = Math.max(first, last);
  // Only a single authored coverage interval is followed. Touching time intervals
  // can have different geography; joining them would infer an unsupported connector.
  return [...map.legs, ...map.holds].some(
    (interval) => interval.start <= start && interval.end >= end,
  );
}

const CAMERA_COORDINATE_TOLERANCE = 0.000_001;

function sameCoordinate(a: RouteCoordinate, b: RouteCoordinate): boolean {
  return (
    Math.abs(a[0] - b[0]) < CAMERA_COORDINATE_TOLERANCE &&
    Math.abs(a[1] - b[1]) < CAMERA_COORDINATE_TOLERANCE
  );
}

/** Prepare once per command; this sampler has no timer, selection or persistence authority. */
export function prepareManualPresentationStep(segment: ManualPresentationSegment) {
  const { from, to, map, visibleFrom, fromStop, toStop } = segment;
  const exact = playbackTransition(from, to, 0, "manual").instant !== null;
  const covered = exact && coversInterval(map, from.instant, to.instant);
  const authoredFrom = covered ? storyPlaybackPosition(map, from.instant)?.coordinate : undefined;
  const authoredTo = covered ? storyPlaybackPosition(map, to.instant)?.coordinate : undefined;
  const fromCoordinate = visibleFrom ?? authoredFrom ?? fromStop;
  const toCoordinate = authoredTo ?? toStop;
  // If a gesture or superseding command left the camera off the recorded route,
  // move only the regional viewport from the actual displayed camera. Never
  // fabricate a line from that transient view position to a canonical place.
  const followAuthored =
    covered && authoredFrom && (!visibleFrom || sameCoordinate(visibleFrom, authoredFrom));
  return (
    progress: number,
    reducedMotion = false,
  ): {
    ratio: number;
    instant: number | null;
    position: StoryPlaybackCamera | StoryPlaybackPosition | null;
  } => {
    const transition = playbackTransition(from, to, reducedMotion ? 1 : progress, "manual");
    const position =
      followAuthored && transition.instant !== null
        ? storyPlaybackPosition(map, transition.instant)
        : fromCoordinate && toCoordinate
          ? previewPlaybackStops(fromCoordinate, toCoordinate, transition.ratio)
          : null;
    return { ...transition, position };
  };
}

/** Driven exclusively by the existing presentation frame owner; owns no timer or RAF. */
export function createManualPresentationTransaction(options: {
  startedAt: number;
  durationMs: number;
  reducedMotion?: boolean;
  paint(progress: number): void;
  commit(): void;
}) {
  if (
    !(Number.isFinite(options.startedAt) && Number.isFinite(options.durationMs)) ||
    options.durationMs <= 0
  ) {
    throw new RangeError("Manual presentation requires a finite positive duration and start time");
  }
  let active = true;
  let painting = false;
  let progress = 0;
  return {
    tick(now: number): boolean {
      if (!active) return false;
      if (painting || !Number.isFinite(now)) return true;
      progress = options.reducedMotion
        ? 1
        : Math.max(progress, Math.min(1, (now - options.startedAt) / options.durationMs));
      painting = true;
      try {
        options.paint(progress);
      } finally {
        painting = false;
      }
      if (!active) return false;
      if (progress === 1) {
        active = false;
        options.commit();
      }
      return active;
    },
    cancel(): void {
      active = false;
    },
  };
}
