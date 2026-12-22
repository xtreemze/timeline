import type { WorldRenderPosition } from "./world-geographic-position.ts";
import { createWorldCameraState, type WorldCameraState } from "./world-surface.ts";

/**
 * Renderer-neutral initial camera fit for the WorldSurface: centres on the
 * projected content and picks a zoom at which its angular extent fills a
 * comfortable share of the viewport. Pure; camera state stays derived.
 */

/** deck.gl-compatible world tile size used by the zoom scale. */
const TILE_SIZE_PX = 512;
/** Share of the smaller viewport dimension the content should occupy. */
const FILL_RATIO = 0.7;
const MIN_FIT_ZOOM = 0.6;
const MAX_FIT_ZOOM = 6;
/**
 * Narrowest area an automatic fit frames, in degrees. About a country across,
 * so a project set in one city still opens showing the whole country around
 * it; the reader zooms in to the city or district themselves.
 */
const MIN_SPAN_DEGREES = 5;

/** Below this fit zoom the content spans more than one country, so the opening frame picks one. */
export const COUNTRY_SCALE_MIN_FIT_ZOOM = 3;
/** Half-width, in degrees, of the area around the busiest place that the opening frame covers. */
const COUNTRY_REGION_DEGREES = 12;

/**
 * Content that spans several countries opens on the busiest one, never on the
 * whole globe. Returns the positions near the densest part of the content
 * (deterministic: the 12 degree cell with strictly the most places), or all of
 * them when they already sit within one region or no region clearly leads.
 */
export function densestRegionPositions(
  positions: readonly WorldRenderPosition[],
): readonly WorldRenderPosition[] {
  const finite = positions.filter(
    (position) => Number.isFinite(position[0]) && Number.isFinite(position[1]),
  );
  if (finite.length === 0) return finite;
  const cells = new Map<string, { count: number; lng: number; lat: number }>();
  const cellOf = (position: WorldRenderPosition) =>
    `${String(Math.floor((position[0] + 180) / COUNTRY_REGION_DEGREES)).padStart(3, "0")}:${String(
      Math.floor((position[1] + 90) / COUNTRY_REGION_DEGREES),
    ).padStart(3, "0")}`;
  for (const position of finite) {
    const key = cellOf(position);
    const cell = cells.get(key) ?? { count: 0, lng: 0, lat: 0 };
    cell.count += 1;
    cell.lng += position[0];
    cell.lat += position[1];
    cells.set(key, cell);
  }
  let best: { count: number; lng: number; lat: number } | null = null;
  let second = 0;
  for (const key of [...cells.keys()].sort()) {
    const cell = cells.get(key) as { count: number; lng: number; lat: number };
    if (!best || cell.count > best.count) {
      second = best?.count ?? second;
      best = cell;
    } else {
      second = Math.max(second, cell.count);
    }
  }
  // With no clear winner the whole content stays in frame.
  if (!best || best.count <= second) return finite;
  const centreLng = best.lng / best.count;
  const centreLat = best.lat / best.count;
  const near = finite.filter(
    (position) =>
      Math.abs(((position[0] - centreLng + 540) % 360) - 180) <= COUNTRY_REGION_DEGREES &&
      Math.abs(position[1] - centreLat) <= COUNTRY_REGION_DEGREES,
  );
  return near.length > 0 ? near : finite;
}

export interface WorldViewportSize {
  readonly width: number;
  readonly height: number;
}

function smallestLongitudeArc(longitudes: readonly number[]): {
  readonly center: number;
  readonly span: number;
} {
  const sorted = [...longitudes].sort((left, right) => left - right);
  let largestGap = -1;
  let gapEnd = 0;
  for (let index = 0; index < sorted.length; index += 1) {
    const current = sorted[index] as number;
    const next =
      index + 1 < sorted.length ? (sorted[index + 1] as number) : (sorted[0] as number) + 360;
    const gap = next - current;
    if (gap > largestGap) {
      largestGap = gap;
      gapEnd = index + 1 < sorted.length ? index + 1 : 0;
    }
  }
  const span = sorted.length > 1 ? 360 - largestGap : 0;
  const start = sorted[gapEnd] as number;
  const center = ((((start + span / 2 + 180) % 360) + 360) % 360) - 180;
  return { center, span };
}

export function fitWorldCamera(
  positions: readonly WorldRenderPosition[],
  viewport: WorldViewportSize,
  current: WorldCameraState,
  minimumSpanDegrees = MIN_SPAN_DEGREES,
  anchor?: readonly [longitude: number, latitude: number],
): WorldCameraState | null {
  const finite = positions.filter(
    (position) => Number.isFinite(position[0]) && Number.isFinite(position[1]),
  );
  if (finite.length === 0) return null;

  const longitudes = finite.map((position) => position[0]);
  const arc = smallestLongitudeArc(longitudes);
  const longitude = anchor?.[0] ?? arc.center;
  const longitudeSpan = anchor
    ? 2 *
      longitudes.reduce(
        (radius, value) => Math.max(radius, Math.abs(((value - longitude + 540) % 360) - 180)),
        0,
      )
    : arc.span;
  let south = Number.POSITIVE_INFINITY;
  let north = Number.NEGATIVE_INFINITY;
  for (const position of finite) {
    south = Math.min(south, position[1]);
    north = Math.max(north, position[1]);
  }
  const latitude = anchor?.[1] ?? (south + north) / 2;
  const latitudeSpan = 2 * Math.max(latitude - south, north - latitude);
  const latitudeScale = Math.max(0.2, Math.cos((latitude * Math.PI) / 180));
  // deck.gl's GlobeView matches Web Mercator scale at the camera latitude:
  // a degree of longitude spans the zoom's base pixels, a degree of
  // latitude that divided by cos(latitude). Fit each axis to its own side.
  const pixelsPerDegreeAtZoom0 = TILE_SIZE_PX / 360;
  const zoomFor = (degrees: number, pixels: number) =>
    Math.log2((Math.max(1, pixels) * FILL_RATIO) / (pixelsPerDegreeAtZoom0 * degrees));
  const zoom = Math.min(
    zoomFor(Math.max(minimumSpanDegrees, longitudeSpan), viewport.width),
    zoomFor(Math.max(minimumSpanDegrees, latitudeSpan) / latitudeScale, viewport.height),
  );

  return createWorldCameraState({
    longitude,
    latitude,
    zoom: Math.min(MAX_FIT_ZOOM, Math.max(MIN_FIT_ZOOM, zoom)),
    bearing: current.bearing,
    pitch: current.pitch,
  });
}

/** Globe diameter in screen pixels at zoom 0 on the equator (deck GlobeView). */
const GLOBE_DIAMETER_AT_ZOOM_0_PX = 151;
/** Share of the smaller viewport side the whole globe occupies. */
const GLOBE_FILL_RATIO = 0.86;

/**
 * Whole-globe overview: the full sphere visible and rotatable, turned so the
 * content faces the viewer. GlobeView enlarges the sphere by 1/cos(latitude)
 * at the camera latitude, so the zoom compensates for it.
 */
export function globeOverviewCamera(
  positions: readonly WorldRenderPosition[],
  viewport: WorldViewportSize,
  current: WorldCameraState,
): WorldCameraState {
  const fitted = fitWorldCamera(positions, viewport, current);
  const longitude = fitted?.longitude ?? current.longitude;
  const latitude = Math.max(-60, Math.min(60, fitted?.latitude ?? current.latitude));
  const pixels = Math.max(1, Math.min(viewport.width, viewport.height)) * GLOBE_FILL_RATIO;
  const cosine = Math.cos((latitude * Math.PI) / 180);
  const zoom = Math.log2((pixels * cosine) / GLOBE_DIAMETER_AT_ZOOM_0_PX);
  return createWorldCameraState({
    longitude,
    latitude,
    // Camera state rejects negative zoom; tiny viewports show a slightly
    // cropped globe instead.
    zoom: Math.max(0, zoom),
    bearing: current.bearing,
    pitch: current.pitch,
  });
}
