import { WORLD_FORCE_COLLISION_METERS_PER_PX } from "./world-force-simulation.ts";
import type { WorldRenderPosition } from "./world-geographic-position.ts";

/**
 * Renderer-neutral semantic presentation rules for the WorldSurface: label
 * level-of-detail and directed relationship markers. Nothing here touches
 * canonical data or renderer state; every rule is a pure function of the
 * projection-derived render positions, weights and the current camera zoom.
 */

/** Minimum Mercator-like zoom at which each label budget applies. */
// Tuned on real projects: co-located occurrences stack their labels at one
// anchor, so regional zooms keep only a handful of the most important ones.
const LABEL_BUDGETS: readonly (readonly [minimumZoom: number, budget: number])[] = [
  [9, 4_000],
  [7, 2_000],
  [5, 240],
  [3, 48],
  [1.5, 24],
];
const OVERVIEW_LABEL_BUDGET = 12;

/**
 * Ordinary place labels stay hidden in overview/regional views. At those
 * scales declutter can move text far enough from its geographic marker that
 * the label no longer communicates a reliable place association. Direct
 * interaction may still reveal a specific place label.
 */
export const WORLD_PLACE_LABEL_DETAIL_ZOOM = 5;

export function worldShowsOrdinaryPlaceLabels(zoom: number): boolean {
  return Number.isFinite(zoom) && zoom >= WORLD_PLACE_LABEL_DETAIL_ZOOM;
}

/**
 * How many optional labels of one kind may be drawn at a zoom level. Pinned
 * (selected/focused) labels never count against this budget.
 */
export function worldLabelBudget(zoom: number): number {
  if (!Number.isFinite(zoom)) return OVERVIEW_LABEL_BUDGET;
  for (const [minimumZoom, budget] of LABEL_BUDGETS) {
    if (zoom >= minimumZoom) return budget;
  }
  return OVERVIEW_LABEL_BUDGET;
}

/**
 * How many of a selected node's or place's incident edge labels may be
 * *required* (placed even when every slot conflicts). Overview shows only a
 * few; the cap grows 1.6x per zoom level so more appear as space opens up.
 * Edges past the cap still get a label when a free slot exists.
 */
export function worldRequiredEdgeLabelCap(zoom: number): number {
  if (!Number.isFinite(zoom)) return 4;
  return Math.min(4_000, Math.max(4, Math.floor(4 * 1.6 ** Math.max(0, zoom - 1))));
}

export interface WorldLabelPriority<T> {
  readonly budget: number;
  isPinned(candidate: T): boolean;
  importance(candidate: T): number;
  key(candidate: T): string;
}

/**
 * Keeps every pinned candidate plus the most important remaining ones up to
 * `budget`. Ties break on the stable key, and the result is returned in the
 * candidates' original order so memoized downstream data stays stable.
 */
export function selectPrioritizedLabels<T>(
  candidates: readonly T[],
  priority: WorldLabelPriority<T>,
): readonly T[] {
  const budget = Math.max(0, Math.floor(priority.budget));
  if (candidates.length <= budget) return candidates;

  const optional: T[] = [];
  const kept = new Set<T>();
  for (const candidate of candidates) {
    if (priority.isPinned(candidate)) kept.add(candidate);
    else optional.push(candidate);
  }

  optional.sort(
    (left, right) =>
      priority.importance(right) - priority.importance(left) ||
      priority.key(left).localeCompare(priority.key(right)),
  );
  for (let index = 0; index < budget && index < optional.length; index += 1) {
    const candidate = optional[index];
    if (candidate !== undefined) kept.add(candidate);
  }

  return Object.freeze(candidates.filter((candidate) => kept.has(candidate)));
}

/** Arrowhead apex position along the edge, as a fraction from the source. */
const ARROW_APEX_FRACTION = 0.82;
/** Arrowhead length as a fraction of the edge length. */
const ARROW_LENGTH_FRACTION = 0.1;
/** Half of the arrowhead base width relative to its length. */
const ARROW_HALF_WIDTH_RATIO = 0.55;
const MINIMUM_EDGE_LENGTH_DEGREES = 1e-9;
const MINIMUM_LONGITUDE_SCALE = 1e-3;

function shortestLongitudeDelta(from: number, to: number): number {
  const delta = to - from;
  return ((((delta + 180) % 360) + 360) % 360) - 180;
}

function wrapLongitude(value: number): number {
  return value >= -180 && value <= 180 ? value : ((((value + 180) % 360) + 360) % 360) - 180;
}

function clampLatitude(value: number): number {
  return Math.max(-90, Math.min(90, value));
}

/**
 * A chevron `[wing, apex, wing]` placed on the source→target edge with its
 * apex toward the target, so the direction of every rendered relationship is
 * visible in world space (it rotates with the camera instead of relying on
 * screen-space glyph orientation). Returns null for a zero-length edge,
 * which has no visible direction to mark.
 */
export function directedEdgeArrowhead(
  source: WorldRenderPosition,
  target: WorldRenderPosition,
): readonly [WorldRenderPosition, WorldRenderPosition, WorldRenderPosition] | null {
  const midLatitude = ((source[1] + target[1]) / 2) * (Math.PI / 180);
  const longitudeScale = Math.max(MINIMUM_LONGITUDE_SCALE, Math.cos(midLatitude));
  const dx = shortestLongitudeDelta(source[0], target[0]) * longitudeScale;
  const dy = target[1] - source[1];
  const length = Math.hypot(dx, dy);
  if (!(length > MINIMUM_EDGE_LENGTH_DEGREES)) return null;

  const ux = dx / length;
  const uy = dy / length;
  const head = length * ARROW_LENGTH_FRACTION;
  const halfWidth = head * ARROW_HALF_WIDTH_RATIO;
  const apexX = dx * ARROW_APEX_FRACTION;
  const apexY = dy * ARROW_APEX_FRACTION;
  const baseX = apexX - ux * head;
  const baseY = apexY - uy * head;
  const baseFraction = ARROW_APEX_FRACTION - ARROW_LENGTH_FRACTION;
  const altitudeAt = (fraction: number) => source[2] + (target[2] - source[2]) * fraction;

  const point = (x: number, y: number, fraction: number): WorldRenderPosition =>
    Object.freeze([
      wrapLongitude(source[0] + x / longitudeScale),
      clampLatitude(source[1] + y),
      altitudeAt(fraction),
    ]) as WorldRenderPosition;

  return Object.freeze([
    point(baseX - uy * halfWidth, baseY + ux * halfWidth, baseFraction),
    point(apexX, apexY, ARROW_APEX_FRACTION),
    point(baseX + uy * halfWidth, baseY - ux * halfWidth, baseFraction),
  ]) as readonly [WorldRenderPosition, WorldRenderPosition, WorldRenderPosition];
}

/** Geographic midpoint of an edge, used to anchor its relationship label. */
export function edgeMidpoint(
  source: WorldRenderPosition,
  target: WorldRenderPosition,
): WorldRenderPosition {
  return Object.freeze([
    wrapLongitude(source[0] + shortestLongitudeDelta(source[0], target[0]) / 2),
    (source[1] + target[1]) / 2,
    (source[2] + target[2]) / 2,
  ]) as WorldRenderPosition;
}

/** Fixed topology keeps straight/curved relationship lanes structurally stable. */
const WORLD_RELATIONSHIP_PATH_SEGMENTS = 8;
/**
 * Quadratic control-point displacement relative to endpoint distance. The
 * visible maximum bend is half this value at t=.5 (14% for lane 1).
 */
const WORLD_PARALLEL_EDGE_CONTROL_OFFSET_RATIO = 0.28;

export function edgePathPointAtFraction(
  path: readonly WorldRenderPosition[],
  fraction: number,
): WorldRenderPosition {
  if (path.length === 0) {
    return Object.freeze([0, 0, 0]) as WorldRenderPosition;
  }
  if (path.length === 1) {
    const [onlyPoint] = path;
    if (onlyPoint) return onlyPoint;
  }
  const clamped = Math.max(0, Math.min(1, fraction));
  const scaled = clamped * (path.length - 1);
  const index = Math.min(path.length - 2, Math.floor(scaled));
  const local = scaled - index;
  const left = path[index];
  const right = path[index + 1];
  if (!left || !right) return Object.freeze([0, 0, 0]) as WorldRenderPosition;
  return Object.freeze([
    wrapLongitude(left[0] + shortestLongitudeDelta(left[0], right[0]) * local),
    left[1] + (right[1] - left[1]) * local,
    left[2] + (right[2] - left[2]) * local,
  ]) as WorldRenderPosition;
}

/**
 * Stable world-space relationship geometry. lane=0 is visually straight;
 * non-zero lanes bend in the tangent plane while preserving both endpoints.
 * All paths contain the same point count so downstream geometry stays stable
 * when parallel topology changes.
 */
export function relationshipEdgePath(
  source: WorldRenderPosition,
  target: WorldRenderPosition,
  lane = 0,
): readonly WorldRenderPosition[] {
  const midLatitude = ((source[1] + target[1]) / 2) * (Math.PI / 180);
  const longitudeScale = Math.max(MINIMUM_LONGITUDE_SCALE, Math.cos(midLatitude));
  const dx = shortestLongitudeDelta(source[0], target[0]) * longitudeScale;
  const dy = target[1] - source[1];
  const length = Math.hypot(dx, dy);
  const finiteLane = Number.isFinite(lane) ? lane : 0;
  const perpendicularX = length > MINIMUM_EDGE_LENGTH_DEGREES ? -dy / length : 0;
  const perpendicularY = length > MINIMUM_EDGE_LENGTH_DEGREES ? dx / length : 0;
  const controlOffset = length * WORLD_PARALLEL_EDGE_CONTROL_OFFSET_RATIO * finiteLane;
  const controlX = dx / 2 + perpendicularX * controlOffset;
  const controlY = dy / 2 + perpendicularY * controlOffset;
  const points: WorldRenderPosition[] = [];

  for (let index = 0; index <= WORLD_RELATIONSHIP_PATH_SEGMENTS; index += 1) {
    const t = index / WORLD_RELATIONSHIP_PATH_SEGMENTS;
    const oneMinusT = 1 - t;
    const x = 2 * oneMinusT * t * controlX + t * t * dx;
    const y = 2 * oneMinusT * t * controlY + t * t * dy;
    points.push(
      Object.freeze([
        wrapLongitude(source[0] + x / longitudeScale),
        clampLatitude(source[1] + y),
        source[2] + (target[2] - source[2]) * t,
      ]) as WorldRenderPosition,
    );
  }

  return Object.freeze(points);
}

/** Midpoint on the rendered path, used by relationship labels. */
export function edgePathMidpoint(path: readonly WorldRenderPosition[]): WorldRenderPosition {
  return edgePathPointAtFraction(path, 0.5);
}

/**
 * Direction chevron aligned to the local tangent of a rendered path, so
 * parallel curved relationships retain unambiguous source→target direction.
 */
export function directedEdgePathArrowhead(
  path: readonly WorldRenderPosition[],
  headLengthDegrees?: number,
  targetClearanceDegrees = 0,
): readonly [WorldRenderPosition, WorldRenderPosition, WorldRenderPosition] | null {
  if (path.length < 2) return null;
  const source = path[0];
  const target = path[path.length - 1];
  if (!source || !target) return null;
  const chordLatitude = ((source[1] + target[1]) / 2) * (Math.PI / 180);
  const chordLongitudeScale = Math.max(MINIMUM_LONGITUDE_SCALE, Math.cos(chordLatitude));
  const chordX = shortestLongitudeDelta(source[0], target[0]) * chordLongitudeScale;
  const chordY = target[1] - source[1];
  const chordLength = Math.hypot(chordX, chordY);
  if (!(chordLength > MINIMUM_EDGE_LENGTH_DEGREES)) return null;

  const clearance =
    Number.isFinite(targetClearanceDegrees) && targetClearanceDegrees > 0
      ? targetClearanceDegrees
      : 0;
  const apexFraction = Math.max(
    0.2,
    Math.min(ARROW_APEX_FRACTION, 1 - Math.min(clearance / chordLength, 0.45)),
  );
  const tangentSample = Math.min(0.06, apexFraction / 2, (1 - apexFraction) / 2);
  const apex = edgePathPointAtFraction(path, apexFraction);
  const before = edgePathPointAtFraction(path, apexFraction - tangentSample);
  const after = edgePathPointAtFraction(path, apexFraction + tangentSample);

  const tangentLatitude = ((before[1] + after[1]) / 2) * (Math.PI / 180);
  const tangentLongitudeScale = Math.max(MINIMUM_LONGITUDE_SCALE, Math.cos(tangentLatitude));
  const tangentX = shortestLongitudeDelta(before[0], after[0]) * tangentLongitudeScale;
  const tangentY = after[1] - before[1];
  const tangentLength = Math.hypot(tangentX, tangentY);

  if (!(tangentLength > MINIMUM_EDGE_LENGTH_DEGREES)) return null;

  const ux = tangentX / tangentLength;
  const uy = tangentY / tangentLength;
  const requestedHead =
    typeof headLengthDegrees === "number" &&
    Number.isFinite(headLengthDegrees) &&
    headLengthDegrees > 0
      ? headLengthDegrees
      : chordLength * ARROW_LENGTH_FRACTION;
  // Short edges cap the marker before its wings can overrun the endpoints.
  // Otherwise the renderer supplies a node-relative screen-space length.
  const head = Math.min(requestedHead, chordLength * 0.4);
  const halfWidth = head * ARROW_HALF_WIDTH_RATIO;
  const baseX = -ux * head;
  const baseY = -uy * head;
  // The chevron can be much shorter than the historical 10% edge-relative
  // fallback at close zoom. Keep its altitude displacement tied to the actual
  // rendered head length as well, otherwise a short x/y marker retains a tall
  // z-span and projects as an oversized V/hourglass on sloped relationships.
  const baseFraction = Math.max(0, apexFraction - head / chordLength);
  const baseAltitude = edgePathPointAtFraction(path, baseFraction)[2];
  const apexLongitudeScale = Math.max(MINIMUM_LONGITUDE_SCALE, Math.cos((apex[1] * Math.PI) / 180));
  const point = (x: number, y: number): WorldRenderPosition =>
    Object.freeze([
      wrapLongitude(apex[0] + x / apexLongitudeScale),
      clampLatitude(apex[1] + y),
      baseAltitude,
    ]) as WorldRenderPosition;

  return Object.freeze([
    point(baseX - uy * halfWidth, baseY + ux * halfWidth),
    apex,
    point(baseX + uy * halfWidth, baseY - ux * halfWidth),
  ]) as readonly [WorldRenderPosition, WorldRenderPosition, WorldRenderPosition];
}

/** Most zoomed-out zoom of the LOD tier containing `zoom`. */
export function worldLabelTierFloor(zoom: number): number {
  if (!Number.isFinite(zoom)) return 0;
  for (const [minimumZoom] of LABEL_BUDGETS) {
    if (zoom >= minimumZoom) return minimumZoom;
  }
  return 0;
}

export interface WorldLabelFootprint {
  readonly longitude: number;
  readonly latitude: number;
  /** Estimated on-screen size in pixels. */
  readonly width: number;
  readonly height: number;
  /** Pixel offset of the label box centre from its anchor (y down). */
  readonly offsetX?: number;
  readonly offsetY?: number;
}

export interface WorldLabelDeclutterOptions<T> {
  readonly zoom: number;
  measure(candidate: T): WorldLabelFootprint;
  isPinned(candidate: T): boolean;
}

const WORLD_PIXELS_PER_DEGREE_AT_ZOOM_0 = 512 / 360;
const DECLUTTER_CELL_PX = 96;

/**
 * Greedy screen-space declutter: walks candidates in priority order and
 * drops a label whose estimated screen box would overlap one already kept.
 * Pinned (selected/focused) labels are always kept. Screen positions are
 * approximated from geography at `zoom` (callers pass the LOD tier floor so
 * labels cannot collide anywhere within the tier). A spatial grid keeps the
 * pass near-linear for large label sets.
 */
export function declutterWorldLabels<T>(
  candidates: readonly T[],
  options: WorldLabelDeclutterOptions<T>,
): readonly T[] {
  const scale = WORLD_PIXELS_PER_DEGREE_AT_ZOOM_0 * 2 ** Math.max(0, options.zoom);
  interface Box {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
  }
  const grid = new Map<string, Box[]>();
  const cells = (box: Box) => {
    const keys: string[] = [];
    for (
      let x = Math.floor(box.left / DECLUTTER_CELL_PX);
      x <= Math.floor(box.right / DECLUTTER_CELL_PX);
      x += 1
    ) {
      for (
        let y = Math.floor(box.top / DECLUTTER_CELL_PX);
        y <= Math.floor(box.bottom / DECLUTTER_CELL_PX);
        y += 1
      ) {
        keys.push(`${x}:${y}`);
      }
    }
    return keys;
  };
  const overlaps = (a: Box, b: Box) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  const kept: T[] = [];
  for (const candidate of candidates) {
    const footprint = options.measure(candidate);
    const latitudeScale = Math.max(0.2, Math.cos((footprint.latitude * Math.PI) / 180));
    const x = footprint.longitude * scale * latitudeScale + (footprint.offsetX ?? 0);
    const y = -footprint.latitude * scale + (footprint.offsetY ?? 0);
    const box: Box = {
      left: x - footprint.width / 2,
      right: x + footprint.width / 2,
      top: y - footprint.height / 2,
      bottom: y + footprint.height / 2,
    };
    const keys = cells(box);
    const pinned = options.isPinned(candidate);
    if (!pinned && keys.some((key) => grid.get(key)?.some((other) => overlaps(box, other)))) {
      continue;
    }
    kept.push(candidate);
    for (const key of keys) {
      const bucket = grid.get(key);
      if (bucket) bucket.push(box);
      else grid.set(key, [box]);
    }
  }
  return Object.freeze(kept);
}

/**
 * Semantic-zoom magnification of local layout offsets. Local graphs are laid
 * out in metres around a place, which can become sub-pixel at regional zoom.
 * Magnification may compensate for camera scale so the stored offsets stay
 * untouched, but it must preserve the force body's screen-space contract:
 * the default physical collision radius may never project larger than the
 * rendered node radius. Sugiyama/D3 own graph spacing; the camera owns zoom.
 */
export const WORLD_LOCAL_GRAPH_RADIUS_PX = 320;
/** Drawn spacing relative to the force layout's edge-to-edge packing. */
export const WORLD_NODE_SPACING_SCALE = 2.6;
const WORLD_METERS_PER_PIXEL_AT_ZOOM_0 = 40_075_016.686 / 512;

/** Zoom at which a local graph starts to gain extra room. */
const WORLD_GRAPH_ROOM_START_ZOOM = 3;
/** Extra readable radius gained per zoom level past the start, as a share of the base. */
const WORLD_GRAPH_ROOM_PER_ZOOM = 0.1;
/** The graph never claims more than this multiple of the base radius. */
const WORLD_GRAPH_ROOM_MAX_SCALE = 2;

/**
 * Readable radius of one place-local graph. Zoom is allowed a small, bounded
 * effect: zooming into a dense neighbourhood gives its graph extra room, so
 * the 2D graph is not frozen while the map magnifies beneath it. Overlap that
 * remains between neighbouring places is a separate, later concern.
 */
export function worldFloatingGraphRadiusPx(zoom: number): number {
  if (!Number.isFinite(zoom)) return WORLD_LOCAL_GRAPH_RADIUS_PX;
  const extra = Math.max(0, zoom - WORLD_GRAPH_ROOM_START_ZOOM) * WORLD_GRAPH_ROOM_PER_ZOOM;
  return WORLD_LOCAL_GRAPH_RADIUS_PX * Math.min(WORLD_GRAPH_ROOM_MAX_SCALE, 1 + extra);
}

export function worldPresentationOffsetScale(
  zoom: number,
  entityCount: number,
  typicalOffsetMeters: number,
  latitude = 0,
  maxRadiusPx = Number.POSITIVE_INFINITY,
): number {
  if (!Number.isFinite(zoom) || !Number.isFinite(typicalOffsetMeters) || typicalOffsetMeters <= 0) {
    return 1;
  }
  // Dense scenes may skip expensive/readability-oriented LOD work, but that
  // cannot disable collision normalization: a fixed metre force body would
  // otherwise grow beyond its fixed-pixel marker as the camera zooms in.
  void entityCount;
  const cosine = Math.max(0.05, Math.cos((latitude * Math.PI) / 180));
  const metersPerPixel = (WORLD_METERS_PER_PIXEL_AT_ZOOM_0 * cosine) / 2 ** zoom;
  const viewportRadius =
    Number.isFinite(maxRadiusPx) && maxRadiusPx > 0 ? maxRadiusPx : Number.POSITIVE_INFINITY;
  // The force layout packs markers edge to edge; draw it a little looser so
  // neighbouring markers keep a visible gap and their labels do not collide.
  const collisionMatchedRadiusPx =
    (typicalOffsetMeters / WORLD_FORCE_COLLISION_METERS_PER_PX) * WORLD_NODE_SPACING_SCALE;
  const targetRadiusPx = Math.min(
    worldFloatingGraphRadiusPx(zoom),
    viewportRadius,
    collisionMatchedRadiusPx,
  );
  return (targetRadiusPx * metersPerPixel) / typicalOffsetMeters;
}

/** 90th-percentile distance of local offsets from their anchors, in metres. */
export function typicalLocalOffsetMeters(
  offsets: readonly { readonly eastMeters: number; readonly northMeters: number }[],
): number {
  const distances = offsets
    .map((offset) => Math.hypot(offset.eastMeters, offset.northMeters))
    .filter((distance) => Number.isFinite(distance) && distance > 0)
    .sort((left, right) => left - right);
  if (distances.length === 0) return 0;
  return distances[Math.min(distances.length - 1, Math.floor(distances.length * 0.9))] ?? 0;
}

const EARTH_RADIUS_M = 6_371_008.8;

function haversineMeters(a: readonly [number, number], b: readonly [number, number]): number {
  const toRad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toRad;
  const dLon = (b[0] - a[0]) * toRad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Median distance from a place to its nearest other place (metres), from up
 * to `sample` places so very large projects stay cheap. 0 for < 2 places.
 */
export function medianNearestPlaceMeters(
  places: readonly (readonly [number, number])[],
  sample = 400,
): number {
  if (places.length < 2) return 0;
  const step = Math.max(1, Math.floor(places.length / sample));
  const nearest: number[] = [];
  for (let index = 0; index < places.length; index += step) {
    const origin = places[index] as readonly [number, number];
    let best = Number.POSITIVE_INFINITY;
    for (let other = 0; other < places.length; other += 1) {
      if (other === index) continue;
      const distance = haversineMeters(origin, places[other] as readonly [number, number]);
      if (distance > 0 && distance < best) best = distance;
    }
    if (Number.isFinite(best)) nearest.push(best);
  }
  nearest.sort((left, right) => left - right);
  return nearest[Math.floor(nearest.length / 2)] ?? 0;
}

/**
 * Multiple of the median nearest-place distance a magnified local graph may
 * span: neighbouring places' graphs may overlap a little (as in one planar
 * graph), but a place's entities never spread across a region.
 */
export const WORLD_LOCAL_GRAPH_MAX_PLACE_SHARE = 3;
/** Clusters closer than this on screen merge into one bubble. */
export const WORLD_CLUSTER_MERGE_PX = 96;
/**
 * Local graphs at least this large on screen count as readable. The current
 * node baseline is the same >=44px physical footprint used for touch and
 * collision, so this radius must leave room for those full-size markers.
 */
export const WORLD_READABLE_LOCAL_RADIUS_PX = 160;

/** Degrees of longitude spanned by `pixels` at `zoom` (GlobeView scale). */
export function worldPixelsToDegrees(pixels: number, zoom: number): number {
  return (pixels * 360) / (512 * 2 ** zoom);
}

/** Fixed screen-space direction-arrow length. */
export const WORLD_EDGE_ARROW_LENGTH_PX = 8;
/** Fixed screen-space direction-arrow stroke width. */
export const WORLD_EDGE_ARROW_STROKE_WIDTH_PX = 2;

/**
 * Converts the fixed screen-pixel arrow length into the local angular metric
 * used by relationship geometry. The world-space length changes with camera
 * zoom only so the rendered marker remains the same size on screen.
 */
export function worldArrowLengthDegrees(zoom: number, latitude = 0): number {
  const latitudeScale = Math.max(
    0.2,
    Math.cos((Math.max(-89.9, Math.min(89.9, latitude)) * Math.PI) / 180),
  );
  return worldPixelsToDegrees(WORLD_EDGE_ARROW_LENGTH_PX, zoom) * latitudeScale;
}

/** Screen-space node radius converted to the same local angular metric as edge geometry. */
export function worldNodeClearanceDegreesForRadius(
  nodeRadiusPx: number,
  zoom: number,
  latitude = 0,
): number {
  const radiusPx = Number.isFinite(nodeRadiusPx) && nodeRadiusPx > 0 ? nodeRadiusPx : 1;
  const latitudeScale = Math.max(
    0.2,
    Math.cos((Math.max(-89.9, Math.min(89.9, latitude)) * Math.PI) / 180),
  );
  return worldPixelsToDegrees(radiusPx, zoom) * latitudeScale;
}

/** Fixed screen-space line weight for direction chevrons. */
export function worldArrowStrokeWidthPx(): number {
  return WORLD_EDGE_ARROW_STROKE_WIDTH_PX;
}

/**
 * A robust node-footprint radius for global LOD decisions. A single authored
 * outlier must not hold an otherwise readable scene in the overview cluster
 * tier, while small scenes retain exact max-radius behaviour.
 */
export function representativeWorldNodeRadiusPx(radii: readonly number[]): number {
  const sorted = radii
    .filter((radius) => Number.isFinite(radius) && radius > 0)
    .slice()
    .sort((left, right) => left - right);
  if (sorted.length === 0) return 0;
  if (sorted.length < 10) return sorted[sorted.length - 1] ?? 0;
  const index = Math.max(0, Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.9) - 1));
  return sorted[index] ?? 0;
}

/**
 * Below this on-screen local radius a place's entities remain clustered.
 * Align the cluster gate with the readability floor so local topology does
 * not begin resolving before it has enough screen space to be legible.
 */
export const WORLD_PLACE_CLUSTER_RADIUS_PX = WORLD_READABLE_LOCAL_RADIUS_PX;
/** Larger rendered nodes need proportionally more room before declustering. */
export const WORLD_CLUSTER_NODE_RADIUS_MULTIPLIER = 4;

/**
 * Required local graph radius before place members fully resolve. The default
 * preserves the 160px readability floor, large nodes raise it, and
 * narrow viewports may cap it so the graph can actually fit on screen.
 */
export function worldPlaceClusterRadiusPx(
  nodeFootprintRadiusPx: number,
  viewportRadiusLimitPx = Number.POSITIVE_INFINITY,
): number {
  const nodeRadius =
    Number.isFinite(nodeFootprintRadiusPx) && nodeFootprintRadiusPx > 0 ? nodeFootprintRadiusPx : 0;
  const required = Math.max(
    WORLD_PLACE_CLUSTER_RADIUS_PX,
    nodeRadius * WORLD_CLUSTER_NODE_RADIUS_MULTIPLIER,
  );
  const limit =
    Number.isFinite(viewportRadiusLimitPx) && viewportRadiusLimitPx > 0
      ? viewportRadiusLimitPx
      : Number.POSITIVE_INFINITY;
  return Math.min(required, limit);
}

/** On-screen radius (pixels) of a local graph of `meters` at `zoom`. */
export function worldLocalRadiusPx(meters: number, zoom: number, latitude = 0): number {
  const cosine = Math.max(0.05, Math.cos((latitude * Math.PI) / 180));
  const metersPerPixel = (WORLD_METERS_PER_PIXEL_AT_ZOOM_0 * cosine) / 2 ** zoom;
  return meters / metersPerPixel;
}

/**
 * Maximum on-screen height (pixels) entities float above their place's terrain.
 * Overviews keep the stronger separation cue; close detail progressively
 * reduces it so nodes stay visually attached to their geographic anchors.
 */
export const WORLD_ENTITY_FLOAT_PX = 96;
export const WORLD_ENTITY_FLOAT_MIN_PX = 12;
// Entity altitude tapering keeps its own detail threshold. The old floating-graph
// expansion threshold was removed when local graph radius became zoom-invariant;
// coupling these two concerns left a production-only unresolved identifier.
export const WORLD_ENTITY_FLOAT_DETAIL_ZOOM = 7;
const WORLD_ENTITY_FLOAT_HALF_LIFE_ZOOM = 2;

/**
 * Zoom-responsive entity/anchor separation in screen pixels.
 *
 * The overview tier keeps the historical 96px lift. Beyond the detail
 * threshold the lift halves every two zoom levels until the 12px floor,
 * avoiding both abrupt transitions and close-range altitude exaggeration.
 */
export function worldEntityFloatPx(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom <= WORLD_ENTITY_FLOAT_DETAIL_ZOOM) {
    return WORLD_ENTITY_FLOAT_PX;
  }
  const decayed =
    WORLD_ENTITY_FLOAT_PX *
    2 ** (-(zoom - WORLD_ENTITY_FLOAT_DETAIL_ZOOM) / WORLD_ENTITY_FLOAT_HALF_LIFE_ZOOM);
  return Math.max(WORLD_ENTITY_FLOAT_MIN_PX, decayed);
}

/** Direction chevron for a Cartesian hierarchy. Same screen-space size and
 * proportions as the geographic path; no longitude wrapping or latitude scaling. */
export function planarEdgeArrowhead(
  source: WorldRenderPosition,
  target: WorldRenderPosition,
  zoom: number,
  targetRadiusPx: number,
): readonly [WorldRenderPosition, WorldRenderPosition, WorldRenderPosition] | null {
  const dx = target[0] - source[0];
  const dy = target[1] - source[1];
  const length = Math.hypot(dx, dy);
  const scale = 2 ** zoom;
  if (!(length > 0) || !(scale > 0)) return null;
  const head = Math.min(WORLD_EDGE_ARROW_LENGTH_PX / scale, length * 0.4);
  const fraction = Math.max(
    0.2,
    Math.min(ARROW_APEX_FRACTION, 1 - Math.min(targetRadiusPx / scale / length, 0.45)),
  );
  const apex: WorldRenderPosition = [
    source[0] + dx * fraction,
    source[1] + dy * fraction,
    source[2],
  ];
  const ux = dx / length;
  const uy = dy / length;
  const halfWidth = head * ARROW_HALF_WIDTH_RATIO;
  const bx = apex[0] - ux * head;
  const by = apex[1] - uy * head;
  return [
    [bx - uy * halfWidth, by + ux * halfWidth, source[2]],
    apex,
    [bx + uy * halfWidth, by - ux * halfWidth, source[2]],
  ];
}

/** Largest group a tap reveals at any zoom: a phone-width view can pan across it. */
export const WORLD_DENSE_REVEAL_MEMBERS = 32;
/**
 * Zoom a large group needs before a tap reveals its members. Measured on the
 * 105-member real cluster: below this the markers cannot all keep their own
 * space inside the spacing budget (about a third of them sit at the cap and
 * overlap); from about zoom 3 up they settle with no overlap. Until then a tap
 * zooms toward the group and the members stay grouped.
 */
export const WORLD_DENSE_REVEAL_ZOOM = 3;

export function worldDenseRevealMinZoom(memberCount: number): number {
  return Number.isFinite(memberCount) && memberCount > WORLD_DENSE_REVEAL_MEMBERS
    ? WORLD_DENSE_REVEAL_ZOOM
    : 0;
}
