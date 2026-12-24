import type { RouteCoordinate, StoryRoute } from "./story-routes.ts";
import {
  type PlaybackInterval,
  type PlaybackStep,
  playbackAnchorIndex,
  playbackEase,
  playbackReferenceClock,
} from "./timeline-playback.ts";

interface MapPlace {
  readonly id: string;
  readonly name: string;
  readonly geometry?: { readonly type: string; readonly coordinates: unknown } | null;
}

export interface StoryPlaybackCamera {
  readonly regional?: boolean;
  readonly coordinate: RouteCoordinate;
  readonly travel?: {
    readonly from: RouteCoordinate;
    readonly to: RouteCoordinate;
    readonly flight: boolean;
    readonly progress: number;
    readonly cruise: number;
  };
  readonly opening?: { readonly zoom: number; readonly progress: number };
}

export interface StoryPlaybackPosition extends StoryPlaybackCamera {
  readonly label: string;
  readonly mode: "stop" | "route" | "gap";
}

interface RouteSegment {
  readonly from: RouteCoordinate;
  readonly to: RouteCoordinate;
  readonly distance: number;
  readonly length: number;
  readonly gap: boolean;
}

interface RecordedTrack {
  readonly paths: StoryRoute["paths"];
  readonly times: readonly (readonly number[])[];
}

export interface StoryPlaybackTrail {
  readonly paths: StoryRoute["paths"];
  readonly coverageGap: boolean;
  readonly track: RecordedTrack;
  readonly pathIndex: number;
  readonly pointCount: number;
}

interface MapLeg {
  readonly start: number;
  readonly end: number;
  readonly from: StoryPlaybackPosition;
  readonly to: StoryPlaybackPosition;
  readonly label: string;
  readonly segments: readonly RouteSegment[];
  readonly flight: boolean;
  readonly track?: RecordedTrack;
}

interface MapHold {
  readonly start: number;
  readonly end: number;
  readonly position: StoryPlaybackPosition;
}

export interface StoryPlaybackMap {
  readonly legs: readonly MapLeg[];
  readonly holds: readonly MapHold[];
}

const ZOOM_TRANSITION_FRACTION = 0.34;

export function storyPlaybackStop(place: MapPlace): StoryPlaybackPosition | null {
  const coordinates = place.geometry?.coordinates;
  if (place.geometry?.type !== "Point" || !Array.isArray(coordinates)) return null;
  const [longitude, latitude] = coordinates;
  if (
    !Number.isFinite(longitude) ||
    Math.abs(longitude) > 180 ||
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > 90
  )
    return null;
  return { coordinate: [longitude, latitude], label: place.name, mode: "stop" };
}

function wrapLongitude(value: number): number {
  return value >= -180 && value <= 180 ? value : ((value + 540) % 360) - 180;
}

/** Move the viewport between known stops without drawing or claiming a route. */
export function previewPlaybackStops(
  from: RouteCoordinate | undefined,
  to: RouteCoordinate | undefined,
  progress: number,
): StoryPlaybackCamera | null {
  if (!from) return null;
  if (!to || progress === 0) return { coordinate: from, regional: true };
  const [longitude, latitude] = from;
  return {
    regional: true,
    coordinate: [
      wrapLongitude(longitude + wrapLongitude(to[0] - longitude) * progress),
      latitude + (to[1] - latitude) * progress,
    ],
    travel: { from, to, flight: false, progress, cruise: 0 },
  };
}

function angularDistance(from: RouteCoordinate, to: RouteCoordinate): number {
  const radians = Math.PI / 180;
  const y = Math.sin(((to[1] - from[1]) * radians) / 2);
  const x = Math.sin((wrapLongitude(to[0] - from[0]) * radians) / 2);
  return Math.asin(
    Math.min(1, Math.sqrt(y * y + Math.cos(from[1] * radians) * Math.cos(to[1] * radians) * x * x)),
  );
}

function samePoint(a: RouteCoordinate, b: RouteCoordinate): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

// Only an unambiguous, endpoint-exact reference line can shape a coverage gap.
function gapInterior(paths: StoryRoute["paths"], from: RouteCoordinate, to: RouteCoordinate) {
  let match: RouteCoordinate[] | undefined;
  for (const path of paths) {
    const first = path[0];
    const last = path.at(-1);
    if (!(first && last)) continue;
    const forward = samePoint(first, from) && samePoint(last, to);
    if (!(forward || (samePoint(first, to) && samePoint(last, from)))) continue;
    if (match) return [];
    match = path.slice(1, -1);
    if (!forward) match.reverse();
  }
  return match ?? [];
}

function routeSegments(
  route: StoryRoute,
  from: RouteCoordinate,
  to: RouteCoordinate,
  connectors: StoryRoute["paths"],
): RouteSegment[] {
  const first = route.paths[0]?.[0];
  const last = route.paths.at(-1)?.at(-1);
  if (!(first && last)) return [];
  const reverse =
    angularDistance(from, last) + angularDistance(to, first) <
    angularDistance(from, first) + angularDistance(to, last);
  const paths = reverse
    ? [...route.paths].reverse().map((path) => [...path].reverse())
    : route.paths;
  const segments: RouteSegment[] = [];
  let previous = from;
  let distance = 0;
  const append = (coordinate: RouteCoordinate, gap: boolean) => {
    const length = angularDistance(previous, coordinate);
    if (length > 0) {
      distance += length;
      segments.push({ from: previous, to: coordinate, distance, length, gap });
    }
    previous = coordinate;
  };
  const connect = (coordinate: RouteCoordinate) => {
    const gap = route.status === "observed";
    if (gap && !samePoint(previous, coordinate)) {
      for (const point of gapInterior(connectors, previous, coordinate)) append(point, true);
    }
    append(coordinate, gap);
  };
  for (const path of paths) {
    if (path[0]) connect(path[0]);
    for (const point of path.slice(1)) append(point, false);
  }
  connect(to);
  return segments;
}

export function storyPlaybackMap(
  steps: readonly PlaybackStep[],
  routes: readonly StoryRoute[],
  places: readonly MapPlace[],
  authoredLegs: unknown,
  intervals: readonly PlaybackInterval[],
): StoryPlaybackMap {
  const stops = new Map(places.map((place) => [place.id, storyPlaybackStop(place)]));
  const routesById = new Map(routes.map((route) => [route.id, route]));
  const connectors = routes.flatMap((route) =>
    route.status === "estimated" && route.untrackedConnector ? route.paths : [],
  );
  const legs: MapLeg[] = [];
  if (Array.isArray(authoredLegs)) {
    for (const leg of authoredLegs as unknown[]) {
      if (
        !leg ||
        typeof leg !== "object" ||
        !("routeId" in leg) ||
        typeof leg.routeId !== "string" ||
        !("fromPlaceId" in leg) ||
        typeof leg.fromPlaceId !== "string" ||
        !("toPlaceId" in leg) ||
        typeof leg.toPlaceId !== "string" ||
        !("start" in leg) ||
        !("end" in leg)
      )
        continue;
      const route = routesById.get(leg.routeId);
      const from = stops.get(leg.fromPlaceId);
      const to = stops.get(leg.toPlaceId);
      const startStep = steps[playbackAnchorIndex(steps, leg.start)];
      const endStep = steps[playbackAnchorIndex(steps, leg.end)];
      const start = startStep?.instant;
      const end = endStep?.instant;
      if (
        !route ||
        route.status === "missed" ||
        !from ||
        !to ||
        start === undefined ||
        end === undefined ||
        end <= start
      )
        continue;

      const segments = routeSegments(route, from.coordinate, to.coordinate, connectors);
      const flight = "travelMode" in leg && leg.travelMode === "flight";
      const times = route.waypointTimes;
      const firstSample = times?.[0]?.[0];
      const lastSample = times?.at(-1)?.at(-1);
      const track =
        times &&
        firstSample !== undefined &&
        lastSample !== undefined &&
        start <= firstSample &&
        lastSample <= end &&
        startStep &&
        endStep &&
        startStep.point.certainty !== "approximate" &&
        endStep.point.certainty !== "approximate" &&
        playbackReferenceClock(startStep.point, start) &&
        playbackReferenceClock(endStep.point, end)
          ? { paths: route.paths, times }
          : undefined;
      if (segments.length) {
        legs.push({
          start,
          end,
          from,
          to,
          label: route.name,
          segments,
          flight,
          ...(track ? { track } : {}),
        });
      }
    }
  }
  legs.sort((left, right) => left.start - right.start);
  const holds = intervals.flatMap(({ placeId, firstStep, lastStep }) => {
    const position = placeId ? stops.get(placeId) : null;
    const start = steps[firstStep]?.instant;
    const end = steps[lastStep]?.instant;
    return position && start !== undefined && end !== undefined ? [{ start, end, position }] : [];
  });
  return { legs, holds };
}

export function storyPlaybackPosition(
  map: StoryPlaybackMap,
  instant: number,
  trail = storyPlaybackTrail(map, instant, null),
): StoryPlaybackPosition | null {
  const hold = map.holds.find(({ start, end }) => instant >= start && instant <= end);
  if (hold) return hold.position;

  const leg = map.legs.find(({ start, end }) => instant >= start && instant < end);
  if (!leg) {
    const arrived = map.legs.findLast(({ end }) => instant >= end);
    return arrived?.to ?? map.legs[0]?.from ?? null;
  }
  if (instant === leg.start) return leg.from;
  if (leg.track) {
    const sample =
      trail?.track === leg.track
        ? leg.track.paths[trail.pathIndex]?.[trail.pointCount - 1]
        : undefined;
    return {
      coordinate: sample ?? leg.from.coordinate,
      regional: true,
      label: sample ? leg.label : leg.from.label,
      mode: !sample || trail?.coverageGap ? "gap" : "route",
    };
  }
  const last = leg.segments.at(-1);
  if (!last) return leg.from;
  const progress = (instant - leg.start) / (leg.end - leg.start);
  const distance = last.distance * progress;
  const segment = leg.segments.find((candidate) => distance <= candidate.distance) ?? last;
  const ratio = 1 - (segment.distance - distance) / segment.length;
  const [startLon, startLat] = segment.from;
  const [endLon, endLat] = segment.to;
  // Ease between the endpoint scale and the cruise scale resolved by the renderer.
  const zoomProgress = playbackEase(Math.min(progress, 1 - progress) / ZOOM_TRANSITION_FRACTION);
  return {
    coordinate: [
      wrapLongitude(startLon + wrapLongitude(endLon - startLon) * ratio),
      startLat + (endLat - startLat) * ratio,
    ],
    label: leg.label,
    mode: segment.gap ? "gap" : "route",
    travel: {
      from: leg.from.coordinate,
      to: leg.to.coordinate,
      flight: leg.flight,
      progress: playbackEase(progress),
      cruise: zoomProgress,
    },
  };
}

/** Reveal positions only when their explicit source timestamps are reached. */
export function storyPlaybackTrail(
  map: StoryPlaybackMap,
  instant: number,
  previous: StoryPlaybackTrail | null,
): StoryPlaybackTrail | null {
  const track = map.legs.find(({ start, end }) => instant >= start && instant <= end)?.track;
  if (!track) return null;
  const pathIndex = track.times.findLastIndex(
    (row) => instant >= (row[0] ?? Number.POSITIVE_INFINITY),
  );
  const times = track.times[pathIndex];
  const path = track.paths[pathIndex];
  if (!(times && path)) return null;
  let first = 0;
  let last = times.length;
  while (first < last) {
    const middle = (first + last) >>> 1;
    if (instant >= (times[middle] ?? Number.POSITIVE_INFINITY)) first = middle + 1;
    else last = middle;
  }
  const pointCount = first;
  const coverageGap =
    pathIndex + 1 < track.times.length && instant > (times.at(-1) ?? Number.POSITIVE_INFINITY);
  if (
    previous?.track === track &&
    previous.pathIndex === pathIndex &&
    previous.pointCount === pointCount &&
    previous.coverageGap === coverageGap
  )
    return previous;
  const paths = track.paths.slice(0, pathIndex);
  if (pointCount >= 2) paths.push(pointCount === path.length ? path : path.slice(0, pointCount));
  return { paths, track, pathIndex, pointCount, coverageGap };
}
