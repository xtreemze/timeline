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
): WorldCameraState | null {
  const finite = positions.filter(
    (position) => Number.isFinite(position[0]) && Number.isFinite(position[1]),
  );
  if (finite.length === 0) return null;

  const { center: longitude, span: longitudeSpan } = smallestLongitudeArc(
    finite.map((position) => position[0]),
  );
  let south = Number.POSITIVE_INFINITY;
  let north = Number.NEGATIVE_INFINITY;
  for (const position of finite) {
    south = Math.min(south, position[1]);
    north = Math.max(north, position[1]);
  }
  const latitude = (south + north) / 2;
  const latitudeScale = Math.max(0.2, Math.cos((latitude * Math.PI) / 180));
  // deck.gl's GlobeView matches Web Mercator scale at the camera latitude:
  // a degree of longitude spans the zoom's base pixels, a degree of
  // latitude that divided by cos(latitude). Fit each axis to its own side.
  const pixelsPerDegreeAtZoom0 = TILE_SIZE_PX / 360;
  const zoomFor = (degrees: number, pixels: number) =>
    Math.log2((Math.max(1, pixels) * FILL_RATIO) / (pixelsPerDegreeAtZoom0 * degrees));
  const zoom = Math.min(
    zoomFor(Math.max(minimumSpanDegrees, longitudeSpan), viewport.width),
    zoomFor(Math.max(minimumSpanDegrees, north - south) / latitudeScale, viewport.height),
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

/** Camera zoom is already logarithmic. Wrap longitude and heading across the nearest meridian. */
export function interpolateWorldCamera(
  from: WorldCameraState,
  to: WorldCameraState,
  progress: number,
): WorldCameraState {
  if (progress <= 0) return from;
  if (progress >= 1) return to;
  const interpolate = (a: number, b: number): number => a + (b - a) * progress;
  const angular = (a: number, b: number): number => {
    const delta = ((((b - a + 180) % 360) + 360) % 360) - 180;
    return ((((a + delta * progress + 180) % 360) + 360) % 360) - 180;
  };
  return {
    longitude: angular(from.longitude, to.longitude),
    latitude: interpolate(from.latitude, to.latitude),
    zoom: interpolate(from.zoom, to.zoom),
    bearing: angular(from.bearing, to.bearing),
    pitch: interpolate(from.pitch, to.pitch),
  };
}
