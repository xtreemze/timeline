import type { RouteCoordinate, StoryRoute } from "./story-routes.ts";
import {
  playbackAnchorIndex,
  playbackEase,
  type PlaybackInterval,
  type PlaybackStep,
} from "./timeline-playback.ts";

interface MapPlace {
  readonly id: string;
  readonly name: string;
  readonly geometry?: { readonly type: string; readonly coordinates: unknown } | null;
}

export interface StoryPlaybackCamera {
  readonly coordinate: RouteCoordinate;
  readonly zoom: number;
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

interface MapLeg {
  readonly start: number;
  readonly end: number;
  readonly from: StoryPlaybackPosition;
  readonly to: StoryPlaybackPosition;
  readonly label: string;
  readonly segments: readonly RouteSegment[];
  readonly travelZoom: number;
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

const STOP_ZOOM = 8.25;
const ROAD_ZOOM = 6.65;
const FLIGHT_ZOOM = 3.25;
const REGIONAL_ZOOM = 4;
const ZOOM_TRANSITION_FRACTION = 0.34;

function pointPlace(place: MapPlace): StoryPlaybackPosition | null {
  const coordinates = place.geometry?.coordinates;
  if (place.geometry?.type !== "Point" || !Array.isArray(coordinates)) return null;
  const [longitude, latitude] = coordinates;
  if (!Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
      !Number.isFinite(latitude) || Math.abs(latitude) > 90) return null;
  return { coordinate: [longitude, latitude], label: place.name, mode: "stop", zoom: STOP_ZOOM };
}

function wrapLongitude(value: number): number {
  return value >= -180 && value <= 180 ? value : ((value + 540) % 360) - 180;
}

function angularDistance(from: RouteCoordinate, to: RouteCoordinate): number {
  const radians = Math.PI / 180;
  const y = Math.sin((to[1] - from[1]) * radians / 2);
  const x = Math.sin(wrapLongitude(to[0] - from[0]) * radians / 2);
  return Math.asin(Math.min(1, Math.sqrt(y * y +
    Math.cos(from[1] * radians) * Math.cos(to[1] * radians) * x * x)));
}

function routeSegments(route: StoryRoute, from: RouteCoordinate, to: RouteCoordinate): RouteSegment[] {
  const first = route.paths[0]?.[0];
  const last = route.paths.at(-1)?.at(-1);
  if (!first || !last) return [];
  const reverse = angularDistance(from, last) + angularDistance(to, first) <
    angularDistance(from, first) + angularDistance(to, last);
  const paths = reverse ? [...route.paths].reverse().map((path) => [...path].reverse()) : route.paths;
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
  for (const path of paths) {
    for (const [index, coordinate] of path.entries()) {
      append(coordinate, index === 0 && route.status === "observed");
    }
  }
  append(to, route.status === "observed");
  return segments;
}

export function storyPlaybackMap(
  steps: readonly PlaybackStep[],
  routes: readonly StoryRoute[],
  places: readonly MapPlace[],
  authoredLegs: unknown,
  intervals: readonly PlaybackInterval[],
): StoryPlaybackMap {
  const stops = new Map(places.map((place) => [place.id, pointPlace(place)]));
  const routesById = new Map(routes.map((route) => [route.id, route]));
  const legs: MapLeg[] = [];
  if (Array.isArray(authoredLegs)) {
    for (const leg of authoredLegs as unknown[]) {
      if (!leg || typeof leg !== "object" ||
          !("routeId" in leg) || typeof leg.routeId !== "string" ||
          !("fromPlaceId" in leg) || typeof leg.fromPlaceId !== "string" ||
          !("toPlaceId" in leg) || typeof leg.toPlaceId !== "string" ||
          !("start" in leg) || !("end" in leg)) continue;
      const route = routesById.get(leg.routeId);
      const from = stops.get(leg.fromPlaceId);
      const to = stops.get(leg.toPlaceId);
      const start = steps[playbackAnchorIndex(steps, leg.start)]?.instant;
      const end = steps[playbackAnchorIndex(steps, leg.end)]?.instant;
      if (!route || route.status === "missed" || !from || !to ||
          start === undefined || end === undefined || end <= start) continue;

      const segments = routeSegments(route, from.coordinate, to.coordinate);
      const travelMode = "travelMode" in leg ? leg.travelMode : null;
      const travelZoom = travelMode === "road" ? ROAD_ZOOM : travelMode === "flight" ? FLIGHT_ZOOM : REGIONAL_ZOOM;
      if (segments.length) legs.push({ start, end, from, to, label: route.name, segments, travelZoom });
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

export function storyPlaybackPosition(map: StoryPlaybackMap, instant: number): StoryPlaybackPosition | null {
  const hold = map.holds.find(({ start, end }) => instant >= start && instant <= end);
  if (hold) return hold.position;

  const leg = map.legs.find(({ start, end }) => instant >= start && instant < end);
  if (!leg) {
    const arrived = map.legs.findLast(({ end }) => instant >= end);
    return arrived?.to ?? map.legs[0]?.from ?? null;
  }
  if (instant === leg.start) return leg.from;
  const last = leg.segments.at(-1);
  if (!last) return leg.from;
  const progress = (instant - leg.start) / (leg.end - leg.start);
  const distance = last.distance * progress;
  const segment = leg.segments.find((candidate) => distance <= candidate.distance) ?? last;
  const ratio = 1 - (segment.distance - distance) / segment.length;
  const [startLon, startLat] = segment.from;
  const [endLon, endLat] = segment.to;
  // Frame the route at cruise zoom and return smoothly to the same stop scale.
  const zoomProgress = playbackEase(Math.min(progress, 1 - progress) / ZOOM_TRANSITION_FRACTION);
  return {
    coordinate: [
      wrapLongitude(startLon + wrapLongitude(endLon - startLon) * ratio),
      startLat + (endLat - startLat) * ratio,
    ],
    label: leg.label,
    mode: segment.gap ? "gap" : "route",
    zoom: STOP_ZOOM + (leg.travelZoom - STOP_ZOOM) * zoomProgress,
  };
}
