/**
 * Framing for an opened group: how far to zoom out, and where the view must
 * move, so every member marker sits inside the part of the map the viewer can
 * actually see (not under the top bar, the back control or the timeline).
 * Pure; the surface supplies projected member positions and applies the result.
 */

export interface WorldGroupFramePoint {
  readonly x: number;
  readonly y: number;
}

export interface WorldViewInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface WorldGroupFrameInput {
  /** Member anchors in screen pixels at the current camera. */
  readonly points: readonly WorldGroupFramePoint[];
  readonly viewport: { readonly width: number; readonly height: number };
  readonly insets: WorldViewInsets;
  /** Radius of one marker, which does not shrink when the map zooms out. */
  readonly markerRadiusPx: number;
  /** Radius of the disc the spacing solver packs the markers into. */
  readonly packRadiusPx: number;
}

export interface WorldGroupFrame {
  /** 1 keeps the zoom; below 1 the map zooms out by log2(scale) levels. */
  readonly scale: number;
  /** Centre of the member anchors, in screen pixels at the current camera. */
  readonly centre: WorldGroupFramePoint;
  /** Where that centre must land on screen: the middle of the visible area. */
  readonly target: WorldGroupFramePoint;
  /** False when the group is too large to be legible even at the smallest scale allowed. */
  readonly fits: boolean;
  /** Echo of the packing radius, so callers can test the group's reach. */
  readonly packRadiusPx: number;
}

/** Smallest share the map is zoomed to, about two levels out. */
export const WORLD_GROUP_FRAME_MIN_SCALE = 0.25;

/** Opened groups keep clear of the top bar and the back control above them. */
export const WORLD_GROUP_VIEW_INSETS_PX: WorldViewInsets = Object.freeze({
  top: 128,
  right: 16,
  bottom: 16,
  left: 16,
});

export function frameWorldGroup(input: WorldGroupFrameInput): WorldGroupFrame {
  const { viewport, insets, markerRadiusPx, packRadiusPx } = input;
  const points = input.points.filter(
    (point) => Number.isFinite(point.x) && Number.isFinite(point.y),
  );
  const visibleWidth = Math.max(1, viewport.width - insets.left - insets.right);
  const visibleHeight = Math.max(1, viewport.height - insets.top - insets.bottom);
  const target = Object.freeze({
    x: insets.left + visibleWidth / 2,
    y: insets.top + visibleHeight / 2,
  });
  if (points.length === 0) {
    return Object.freeze({
      scale: 1,
      centre: target,
      target,
      fits: true,
      packRadiusPx,
    });
  }
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  const centre = Object.freeze({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 });
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const roomX = Math.max(0, visibleWidth - 2 * markerRadiusPx);
  const roomY = Math.max(0, visibleHeight - 2 * markerRadiusPx);
  let scale = 1;
  if (spanX > roomX) scale = Math.min(scale, roomX / spanX);
  if (spanY > roomY) scale = Math.min(scale, roomY / spanY);
  scale = Math.max(WORLD_GROUP_FRAME_MIN_SCALE, scale);
  const reachX = Math.max(spanX * scale + 2 * markerRadiusPx, 2 * packRadiusPx);
  const reachY = Math.max(spanY * scale + 2 * markerRadiusPx, 2 * packRadiusPx);
  return Object.freeze({
    scale,
    centre,
    target,
    fits: reachX <= visibleWidth + 0.5 && reachY <= visibleHeight + 0.5,
    packRadiusPx,
  });
}

/** Share of the visible area that markers cover; the rest is left for edges to be followed. */
const WORLD_SUBGROUP_PACKING_DENSITY = 0.25;

/** Empty pixels between markers while a group is open, wider than the ordinary gap so edges can pass between them. */
export const WORLD_OPEN_GROUP_GAP_PX = 14;

/** Sub-groups never get smaller than this, however small the screen. */
export const WORLD_SUBGROUP_MIN_CAPACITY = 12;

/**
 * How many markers an opened group can hold in the visible area and still keep
 * each its own space: the area, at a 25% packing density (the solver settles near 35%, and edges
 * need the empty space left over), divided by the disc one marker claims (radius plus half the gap).
 */
export function worldSubgroupCapacity(
  viewport: { readonly width: number; readonly height: number },
  insets: WorldViewInsets,
  markerRadiusPx: number,
  gapPx: number,
  maximum: number,
): number {
  const width = Math.max(0, viewport.width - insets.left - insets.right);
  const height = Math.max(0, viewport.height - insets.top - insets.bottom);
  const pitch = markerRadiusPx + gapPx / 2;
  const capacity = Math.floor(
    (width * height * WORLD_SUBGROUP_PACKING_DENSITY) / (Math.PI * pitch * pitch),
  );
  if (!Number.isFinite(capacity)) return maximum;
  return Math.min(maximum, Math.max(WORLD_SUBGROUP_MIN_CAPACITY, capacity));
}
