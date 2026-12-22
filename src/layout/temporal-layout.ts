export interface TemporalLayoutWindow {
  readonly start: number;
  readonly end: number;
}

export interface TemporalLayoutOccurrence {
  readonly id: string;
  readonly start: number;
  readonly end?: number | null;
  /** 1 (minor) to 5 (defining). The most significant member leads a cluster. */
  readonly significance?: number;
  /**
   * An authored group id declared by the project file. Members of one group collapse into one
   * tile unless there is room for a card each; authored groups take precedence over automatic
   * clustering. The view omits it for a group with a selected member.
   */
  readonly group?: string;
  /** Declared lead of its authored group (the parent of a compound event); it leads whatever the ratings. */
  readonly lead?: boolean;
}

export interface TemporalLayoutMeasurement {
  readonly inlineSize: number;
  readonly blockSize: number;
}

export interface ClusterThresholds {
  readonly enterPx: number;
  readonly exitPx: number;
}

export interface TemporalLayoutPrevious {
  readonly lanes?: Readonly<Record<string, number>>;
  readonly anchorRatios?: Readonly<Record<string, number>>;
  readonly clusters?: readonly {
    readonly id?: string;
    readonly itemIds?: readonly string[];
  }[];
}

export interface TemporalCommittedLayoutInput {
  readonly viewport: TemporalLayoutWindow;
  readonly occurrences: readonly TemporalLayoutOccurrence[];
  readonly previous?: TemporalLayoutPrevious;
  readonly measurements?: Readonly<Record<string, TemporalLayoutMeasurement>>;
  readonly pixelLength?: number;
  readonly maxLanes?: number;
  readonly laneGapPx?: number;
  readonly clusterThresholds?: ClusterThresholds;
  /**
   * When set, cards hang to one side of their anchor (after it in the first
   * half of the axis, before it in the second), offset by this inset, instead
   * of being centred on it.
   */
  readonly cardAnchorInsetPx?: number;
  /** Cards can slide along the rail while their time anchor stays inside the card. */
  readonly allowPrimaryShift?: boolean;
  /** Pixels one member of an authored group needs to stand as its own card. Default 120. */
  readonly groupMemberPx?: number;
  /** Explicitly expanded members participate in card packing, not clustering. */
  readonly unclusteredIds?: ReadonlySet<string>;
}

/** The pixel interval a card occupies along the primary axis. */
type CardExtent = (position: number, inlineSize: number) => { start: number; end: number };

function cardExtentFor(pixelLength: number, insetPx: number | null): CardExtent {
  if (insetPx === null) {
    return (position, inlineSize) => ({
      start: position - inlineSize / 2,
      end: position + inlineSize / 2,
    });
  }
  return (position, inlineSize) =>
    position / pixelLength > 0.5
      ? { start: position - inlineSize + insetPx, end: position + insetPx }
      : { start: position - insetPx, end: position + inlineSize - insetPx };
}

export interface TemporalLayoutCluster {
  readonly id: string;
  readonly itemIds: readonly string[];
  readonly start: number;
  readonly end: number;
  readonly position: number;
  /**
   * Time the aggregate tile is drawn at. It is the mean of the members' visible
   * anchors, so it always lies inside the window the layout was planned for even
   * when the members are long ranges that start and end far outside it.
   */
  readonly anchorTime: number;
  /** The most significant member (earliest on a tie); the tile is drawn as this event. */
  readonly leaderId: string;
  /** True when the project file declared this group, false when density formed it. */
  readonly authored: boolean;
  /** Members by significance, then earlier start, then id. `itemIds` stays alphabetical for stable identity. */
  readonly rankedItemIds: readonly string[];
}

export interface TemporalLayoutPlacement {
  readonly id: string;
  readonly lane: number;
  readonly position: number;
  readonly anchorRatio: number;
  readonly primaryOffset: number;
  readonly inlineSize: number;
  readonly blockSize: number;
  readonly clustered: boolean;
}

export interface TemporalCommittedLayoutPlan {
  readonly lanes: Readonly<Record<string, number>>;
  readonly anchorRatios: Readonly<Record<string, number>>;
  readonly clusters: readonly TemporalLayoutCluster[];
  readonly placements: readonly TemporalLayoutPlacement[];
}

const DEFAULT_PIXEL_LENGTH = 1_000;
const DEFAULT_MAX_LANES = 3;
const DEFAULT_LANE_GAP_PX = 16;
const DEFAULT_CLUSTER_THRESHOLDS: ClusterThresholds = {
  enterPx: 80,
  exitPx: 120,
};

const RANGE_ANCHOR_START_RATIO = 0.24;
const RANGE_ANCHOR_END_RATIO = 0.76;
const RANGE_ANCHOR_CENTER_RATIO = 0.5;
const RANGE_ANCHOR_MIN_PROJECTED_SPAN_PX = 96;
const RANGE_ANCHOR_MIN_CARD_RATIO = 0.62;
const RANGE_ANCHOR_HYSTERESIS_SCORE_RATIO = 1.12;
const RANGE_ANCHOR_HYSTERESIS_ALLOWANCE_PX = 8;

function finite(value: unknown, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function canonicalId(value: unknown): string {
  return String(value ?? "").trim();
}

function normalizedWindow(viewport: TemporalLayoutWindow): TemporalLayoutWindow {
  const start = finite(viewport?.start, 0);
  const end = finite(viewport?.end, start + 1);
  return end > start ? { start, end } : { start: end, end: start + 1 };
}

function normalizedThresholds(thresholds: ClusterThresholds | undefined): ClusterThresholds {
  const enterPx = Math.max(1, finite(thresholds?.enterPx, DEFAULT_CLUSTER_THRESHOLDS.enterPx));
  const exitPx = Math.max(
    enterPx + 1,
    finite(thresholds?.exitPx, DEFAULT_CLUSTER_THRESHOLDS.exitPx),
  );
  return { enterPx, exitPx };
}

export function clusterMembershipWithHysteresis(
  wasClustered: boolean,
  distancePx: number,
  thresholds: ClusterThresholds,
): boolean {
  const distance = Math.max(0, finite(distancePx, Number.POSITIVE_INFINITY));
  const normalized = normalizedThresholds(thresholds);
  return wasClustered ? distance <= normalized.exitPx : distance < normalized.enterPx;
}

export interface TemporalLaneCrossOffsetsOptions {
  readonly axisOffsetPx?: number;
  readonly laneGapPx?: number;
  readonly routingSlackPx?: number;
  /** Portrait cards share a trailing-edge inset. Landscape cards are centered across the rail. */
  readonly crossAlignment?: "center" | "end";
}

interface LaneCrossPlacement {
  readonly lane: number;
  readonly blockSize: number;
  readonly routingOffsetPx?: number;
}

function cardCrossEdges(placement: LaneCrossPlacement, alignment: "center" | "end" = "center") {
  const size = Math.max(1, finite(placement.blockSize, 1));
  const nearSize = alignment === "end" ? 0 : size / 2;
  const route = Math.max(0, finite(placement.routingOffsetPx, 0));
  return { near: nearSize + route, far: size - nearSize + route };
}

/**
 * Packs zero-based temporal lanes away from their shared axis.
 *
 * The planner keeps lane identity stable; this helper turns those identities into
 * measured cross-axis offsets. The distance between lanes follows the measured
 * card edges and includes space for any connector bends.
 */
export function planLaneCrossOffsets(
  placements: readonly LaneCrossPlacement[],
  options: TemporalLaneCrossOffsetsOptions = {},
): Readonly<Record<number, number>> {
  const axisOffsetPx = Math.max(0, finite(options.axisOffsetPx, 0));
  const laneGapPx = Math.max(0, finite(options.laneGapPx, DEFAULT_LANE_GAP_PX));
  const routingSlackPx = Math.max(0, finite(options.routingSlackPx, 0));
  const laneEdges = new Map<number, { near: number; far: number }>();

  for (const placement of placements) {
    const lane = Math.trunc(finite(placement.lane, -1));
    if (lane < 0) continue;
    const edges = laneEdges.get(lane);
    const card = cardCrossEdges(placement, options.crossAlignment);
    laneEdges.set(lane, {
      near: Math.max(edges?.near ?? 0, card.near),
      far: Math.max(edges?.far ?? 0, card.far),
    });
  }

  const occupiedLanes = [...laneEdges].sort(([left], [right]) => left - right);
  const offsets: Record<number, number> = {};
  let offset = axisOffsetPx;
  let previousEdges: { near: number; far: number } | undefined;
  for (const [lane, edges] of occupiedLanes) {
    if (previousEdges) {
      offset += previousEdges.far + edges.near + laneGapPx + routingSlackPx;
    }
    offsets[lane] = offset;
    previousEdges = edges;
  }

  return Object.freeze(offsets);
}

interface CardCrossPlacement extends LaneCrossPlacement {
  readonly id: string;
  readonly position: number;
  readonly inlineSize: number;
  readonly primaryOffset?: number;
  readonly fixedLane?: boolean;
}

/**
 * Lane order determines who claims space first, not how far each automatic card
 * is pushed. Reuse the first gap between locally intersecting rectangles.
 */
export function planCardCrossOffsets(
  placements: readonly CardCrossPlacement[],
  options: TemporalLaneCrossOffsetsOptions & { pixelLength: number; cardAnchorInsetPx?: number },
): Readonly<Record<string, number>> {
  const axisOffset = Math.max(0, finite(options.axisOffsetPx, 0));
  const gap = Math.max(0, finite(options.laneGapPx, DEFAULT_LANE_GAP_PX));
  const extentOf = cardExtentFor(options.pixelLength, options.cardAnchorInsetPx ?? null);
  const fixedOffsets = placements.some((placement) => placement.fixedLane)
    ? planLaneCrossOffsets(placements, options)
    : {};
  const offsets: Record<string, number> = {};
  const occupied: { lane: number; interval: CardInterval; nearEdge: number; farEdge: number }[] =
    [];
  const order = [...placements].sort(
    (a, b) => a.lane - b.lane || a.position - b.position || a.id.localeCompare(b.id),
  );

  for (const placement of order) {
    const start = placement.position + (placement.primaryOffset ?? 0);
    const interval =
      placement.primaryOffset === undefined
        ? extentOf(placement.position, placement.inlineSize)
        : { start, end: start + placement.inlineSize };
    const edges = cardCrossEdges(placement, options.crossAlignment);
    const obstacles = occupied.filter(
      (obstacle) =>
        obstacle.lane < placement.lane && cardOverlaps(interval, obstacle.interval, gap),
    );
    let offset = axisOffset;
    if (placement.fixedLane) {
      // Preserve the aligned minimum and outward clearance of authored lanes.
      offset = fixedOffsets[placement.lane] ?? axisOffset;
      for (const obstacle of obstacles) {
        offset = Math.max(offset, obstacle.farEdge + gap + edges.near);
      }
    } else {
      obstacles.sort((a, b) => a.nearEdge - b.nearEdge);
      for (const obstacle of obstacles) {
        if (offset + edges.far + gap <= obstacle.nearEdge) break;
        offset = Math.max(offset, obstacle.farEdge + gap + edges.near);
      }
    }
    offsets[placement.id] = offset;
    occupied.push({
      lane: placement.lane,
      interval,
      nearEdge: offset - edges.near,
      farEdge: offset + edges.far,
    });
  }
  return Object.freeze(offsets);
}

/** Lanes an aggregate tile may open beyond `maxLanes` before it accepts an overlap. */
const EXTRA_AGGREGATE_LANES = 3;

export interface TemporalAggregateLaneItem {
  readonly id: string;
  readonly position: number;
  readonly inlineSize: number;
}

export interface TemporalAggregateLaneObstacle {
  readonly lane: number;
  readonly position: number;
  readonly inlineSize: number;
  readonly primaryOffset?: number;
}

export interface TemporalAggregateLaneOptions {
  readonly maxLanes?: number;
  readonly laneGapPx?: number;
  /** With `cardAnchorInsetPx`, cards and aggregates hang to one side of their anchor. */
  readonly pixelLength?: number;
  readonly cardAnchorInsetPx?: number;
}

/**
 * Packs aggregate terminals, such as timeline clusters, independently from the
 * lanes of the items they summarize. Aggregates always reclaim the nearest legal
 * lane to the chronology axis instead of inheriting an arbitrary member lane.
 */
export function planAggregateLanes(
  aggregates: readonly TemporalAggregateLaneItem[],
  obstacles: readonly TemporalAggregateLaneObstacle[],
  options: TemporalAggregateLaneOptions = {},
): Readonly<Record<string, number>> {
  const maxLanes = Math.max(1, Math.trunc(finite(options.maxLanes, DEFAULT_MAX_LANES)));
  const laneGapPx = Math.max(0, finite(options.laneGapPx, DEFAULT_LANE_GAP_PX));
  // Cards may already sit in lanes beyond the cap; a tile has to see them too.
  const obstacleLaneCount = obstacles.reduce(
    (count, obstacle) => Math.max(count, Math.trunc(finite(obstacle.lane, -1)) + 1),
    0,
  );
  const laneIntervals = Array.from(
    { length: Math.max(maxLanes, obstacleLaneCount) },
    () => [] as Array<{ start: number; end: number }>,
  );

  const sided =
    Number.isFinite(options.cardAnchorInsetPx) && Number(options.pixelLength) > 0
      ? cardExtentFor(Number(options.pixelLength), Math.max(0, Number(options.cardAnchorInsetPx)))
      : cardExtentFor(1, null);
  // Both ordinary cards and cluster terminals use the same rendered anchor.
  const normalizedInterval = (position: number, inlineSize: number) =>
    sided(finite(position, 0), Math.max(1, finite(inlineSize, 1)));
  const overlaps = (
    candidate: { start: number; end: number },
    interval: { start: number; end: number },
  ) => candidate.end + laneGapPx > interval.start && candidate.start < interval.end + laneGapPx;

  for (const obstacle of obstacles) {
    const lane = Math.trunc(finite(obstacle.lane, -1));
    if (lane < 0 || lane >= laneIntervals.length) continue;
    const start = obstacle.position + (obstacle.primaryOffset ?? 0);
    laneIntervals[lane]?.push(
      obstacle.primaryOffset === undefined
        ? normalizedInterval(obstacle.position, obstacle.inlineSize)
        : { start, end: start + obstacle.inlineSize },
    );
  }

  const result: Record<string, number> = {};
  const ordered = [...aggregates].sort(
    (left, right) => left.position - right.position || left.id.localeCompare(right.id),
  );

  for (const aggregate of ordered) {
    const interval = normalizedInterval(aggregate.position, aggregate.inlineSize);
    const legalLanes = laneIntervals
      .map((intervals, lane) => ({ intervals, lane }))
      .filter(({ intervals }) => intervals.every((occupied) => !overlaps(interval, occupied)))
      .map(({ lane }) => lane);

    let lane = legalLanes[0] ?? -1;
    if (lane < 0) {
      // A tile never sits on top of a card. When every lane is taken, open the next
      // lane outward (kept below the cap so the stage cannot grow without bound);
      // only past that cap does the least-pressured lane take the overlap.
      if (laneIntervals.length < Math.max(maxLanes, obstacleLaneCount) + EXTRA_AGGREGATE_LANES) {
        laneIntervals.push([]);
        lane = laneIntervals.length - 1;
      } else {
        const pressure = laneIntervals.map((intervals, candidateLane) => ({
          lane: candidateLane,
          pressure: intervals.reduce((sum, occupied) => {
            const overlap =
              Math.min(interval.end, occupied.end + laneGapPx) -
              Math.max(interval.start, occupied.start - laneGapPx);
            return sum + Math.max(0, overlap);
          }, 0),
        }));
        pressure.sort((left, right) => left.pressure - right.pressure || left.lane - right.lane);
        lane = pressure[0]?.lane ?? 0;
      }
    }

    result[aggregate.id] = lane;
    laneIntervals[lane]?.push(interval);
  }

  return Object.freeze({ ...result });
}

export function geometryMeasurementKey(sceneKey: string, contentRevision: string | number): string {
  const key = canonicalId(sceneKey);
  if (!key) throw new Error("Geometry measurement keys require a stable scene identity.");
  return `${key}@${String(contentRevision)}`;
}

function previousClusterPairs(previous: TemporalLayoutPrevious | undefined): Set<string> {
  const pairs = new Set<string>();
  for (const cluster of previous?.clusters ?? []) {
    const ids = [...new Set((cluster.itemIds ?? []).map(canonicalId).filter(Boolean))].sort();
    for (let left = 0; left < ids.length; left += 1) {
      for (let right = left + 1; right < ids.length; right += 1) {
        pairs.add(`${ids[left]}\u0000${ids[right]}`);
      }
    }
  }
  return pairs;
}

function pairKey(left: string, right: string): string {
  return left < right ? `${left}\u0000${right}` : `${right}\u0000${left}`;
}

function visibleExtent(
  occurrence: TemporalLayoutOccurrence,
  viewport: TemporalLayoutWindow,
): { start: number; end: number } {
  const end = Number.isFinite(occurrence.end) ? Number(occurrence.end) : occurrence.start;
  return {
    start: Math.max(occurrence.start, viewport.start),
    end: Math.min(end, viewport.end),
  };
}

function projectedPosition(
  occurrence: TemporalLayoutOccurrence,
  viewport: TemporalLayoutWindow,
  pixelLength: number,
  anchorRatio = RANGE_ANCHOR_CENTER_RATIO,
): number {
  const visible = visibleExtent(occurrence, viewport);
  const ratio = Math.min(1, Math.max(0, finite(anchorRatio, RANGE_ANCHOR_CENTER_RATIO)));
  const anchor = visible.start + Math.max(0, visible.end - visible.start) * ratio;
  return ((anchor - viewport.start) / (viewport.end - viewport.start)) * pixelLength;
}

type CardInterval = ReturnType<CardExtent>;

function stableRangeSide(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 2 === 0 ? RANGE_ANCHOR_START_RATIO : RANGE_ANCHOR_END_RATIO;
}

function collisionPressure(
  card: CardInterval,
  obstacles: readonly CardInterval[],
  gapPx: number,
): number {
  let pressure = 0;
  for (const obstacle of obstacles) {
    const clearance = Math.min(card.end - obstacle.start, obstacle.end - card.start);
    pressure += Math.max(0, clearance + gapPx);
  }
  return pressure;
}

function scoreAnchorCandidate(
  ratio: number,
  occurrence: TemporalLayoutOccurrence,
  viewport: TemporalLayoutWindow,
  pixelLength: number,
  measurement: TemporalLayoutMeasurement,
  extentOf: CardExtent,
  pointObstacles: readonly CardInterval[],
  rangeObstacles: readonly CardInterval[],
  laneGapPx: number,
  offCenterEligible: boolean,
  preferredSide: number,
) {
  const position = projectedPosition(occurrence, viewport, pixelLength, ratio);
  const card = extentOf(position, measurement.inlineSize);
  const overflow = Math.max(0, -card.start) + Math.max(0, card.end - pixelLength);
  const pointPressure = collisionPressure(card, pointObstacles, laneGapPx);
  const rangePressure = collisionPressure(card, rangeObstacles, laneGapPx);
  const centerPenalty =
    offCenterEligible && Math.abs(ratio - RANGE_ANCHOR_CENTER_RATIO) < 0.01
      ? Math.min(56, measurement.inlineSize * 0.3)
      : 0;
  const stableSidePenalty =
    offCenterEligible &&
    Math.abs(ratio - RANGE_ANCHOR_CENTER_RATIO) >= 0.01 &&
    Math.abs(ratio - preferredSide) >= 0.01
      ? 0.5
      : 0;

  // Exact instants are the scarce coordinates in the chronology, so collisions
  // with them carry much more weight than collisions between flexible ranges.
  return {
    ratio,
    fits: overflow === 0 && pointPressure === 0 && rangePressure === 0,
    score:
      overflow * 20 + pointPressure * 8 + rangePressure * 3 + centerPenalty + stableSidePenalty,
  };
}

function planAnchorRatios(
  occurrences: readonly TemporalLayoutOccurrence[],
  viewport: TemporalLayoutWindow,
  pixelLength: number,
  measurements: Readonly<Record<string, TemporalLayoutMeasurement>> | undefined,
  previous: TemporalLayoutPrevious | undefined,
  laneGapPx: number,
  extentOf: CardExtent,
): Readonly<Record<string, number>> {
  const anchorRatios: Record<string, number> = {};
  const pointObstacles: CardInterval[] = [];
  const ranges: TemporalLayoutOccurrence[] = [];

  for (const occurrence of occurrences) {
    if (Number.isFinite(occurrence.end) && Number(occurrence.end) > occurrence.start) {
      ranges.push(occurrence);
      continue;
    }
    const measurement = measurementFor(occurrence.id, measurements);
    const position = projectedPosition(
      occurrence,
      viewport,
      pixelLength,
      RANGE_ANCHOR_CENTER_RATIO,
    );
    anchorRatios[occurrence.id] = RANGE_ANCHOR_CENTER_RATIO;
    pointObstacles.push(extentOf(position, measurement.inlineSize));
  }

  // Shorter ranges have less freedom, so reserve their useful positions first;
  // longer ranges then adapt around those fixed/less-flexible obstacles.
  ranges.sort((left, right) => {
    const leftVisible = visibleExtent(left, viewport);
    const rightVisible = visibleExtent(right, viewport);
    const leftSpan = Math.max(0, leftVisible.end - leftVisible.start);
    const rightSpan = Math.max(0, rightVisible.end - rightVisible.start);
    return leftSpan - rightSpan || left.start - right.start || left.id.localeCompare(right.id);
  });

  const rangeObstacles: CardInterval[] = [];
  for (const occurrence of ranges) {
    const measurement = measurementFor(occurrence.id, measurements);
    const visible = visibleExtent(occurrence, viewport);
    const visibleTemporalSpan = Math.max(0, visible.end - visible.start);
    const projectedSpan =
      (visibleTemporalSpan / Math.max(1, viewport.end - viewport.start)) * pixelLength;
    const offCenterEligible =
      projectedSpan >=
      Math.max(
        RANGE_ANCHOR_MIN_PROJECTED_SPAN_PX,
        measurement.inlineSize * RANGE_ANCHOR_MIN_CARD_RATIO,
      );
    const preferredSide = stableRangeSide(occurrence.id);
    const oppositeSide =
      preferredSide === RANGE_ANCHOR_START_RATIO
        ? RANGE_ANCHOR_END_RATIO
        : RANGE_ANCHOR_START_RATIO;
    const candidates = offCenterEligible
      ? [preferredSide, oppositeSide, RANGE_ANCHOR_CENTER_RATIO]
      : [RANGE_ANCHOR_CENTER_RATIO];

    const scored = candidates
      .map((ratio) =>
        scoreAnchorCandidate(
          ratio,
          occurrence,
          viewport,
          pixelLength,
          measurement,
          extentOf,
          pointObstacles,
          rangeObstacles,
          laneGapPx,
          offCenterEligible,
          preferredSide,
        ),
      )
      .sort(
        (left, right) =>
          Number(right.fits) - Number(left.fits) ||
          left.score - right.score ||
          left.ratio - right.ratio,
      );
    const best = scored[0] ?? { ratio: RANGE_ANCHOR_CENTER_RATIO, fits: false, score: 0 };

    const previousRatio = previous?.anchorRatios?.[occurrence.id];
    const previousCandidate = scored.find(
      (candidate) =>
        Number.isFinite(previousRatio) && Math.abs(candidate.ratio - Number(previousRatio)) < 0.01,
    );
    const selected =
      previousCandidate &&
      previousCandidate.fits === best.fits &&
      previousCandidate.score <=
        best.score * RANGE_ANCHOR_HYSTERESIS_SCORE_RATIO + RANGE_ANCHOR_HYSTERESIS_ALLOWANCE_PX
        ? previousCandidate
        : best;

    anchorRatios[occurrence.id] = selected.ratio;
    const position = projectedPosition(occurrence, viewport, pixelLength, selected.ratio);
    rangeObstacles.push(extentOf(position, measurement.inlineSize));
  }

  return Object.freeze({ ...anchorRatios });
}

function measurementFor(
  id: string,
  measurements: Readonly<Record<string, TemporalLayoutMeasurement>> | undefined,
): TemporalLayoutMeasurement {
  const measurement = measurements?.[id];
  return {
    inlineSize: Math.max(1, finite(measurement?.inlineSize, 120)),
    blockSize: Math.max(1, finite(measurement?.blockSize, 52)),
  };
}

function cardOverlaps(card: CardInterval, obstacle: CardInterval, gap: number): boolean {
  return card.end + gap > obstacle.start && card.start < obstacle.end + gap;
}

/** Find the closest legal leading edge in this lane while keeping the stem under the card. */
function fitCardInLane(
  preferred: CardInterval,
  obstacles: readonly CardInterval[],
  gap: number,
  anchor: number,
  railLength: number | null,
): CardInterval | null {
  if (obstacles.every((obstacle) => !cardOverlaps(preferred, obstacle, gap))) return preferred;
  if (railLength === null) return null;

  const size = preferred.end - preferred.start;
  const anchorInset = Math.min(8, size / 2);
  const minStart = Math.max(0, anchor - size + anchorInset);
  const maxStart = Math.min(anchor - anchorInset, railLength - size);
  let nearest: CardInterval | null = null;
  let distance = Number.POSITIVE_INFINITY;
  let left = minStart;
  for (const obstacle of [...obstacles].sort((a, b) => a.start - b.start)) {
    const right = Math.min(maxStart, obstacle.start - gap - size);
    if (left <= right) {
      const start = Math.max(left, Math.min(preferred.start, right));
      const shift = Math.abs(start - preferred.start);
      if (shift < distance) {
        nearest = { start, end: start + size };
        distance = shift;
      }
    }
    left = Math.max(left, obstacle.end + gap);
    if (left > maxStart) return nearest;
  }
  const last = Math.max(left, Math.min(preferred.start, maxStart));
  return left <= maxStart && Math.abs(last - preferred.start) < distance
    ? { start: last, end: last + size }
    : nearest;
}

function nearestCardLane(
  lanes: readonly (readonly CardInterval[])[],
  preferred: CardInterval,
  gap: number,
  anchor: number,
  railLength: number | null,
): { lane: number; interval: CardInterval } | null {
  for (const [lane, intervals] of lanes.entries()) {
    const interval = fitCardInLane(preferred, intervals, gap, anchor, railLength);
    if (interval) return { lane, interval };
  }
  return null;
}

function requiredLaneCount(
  group: readonly TemporalLayoutOccurrence[],
  positions: ReadonlyMap<string, number>,
  measurements: Readonly<Record<string, TemporalLayoutMeasurement>> | undefined,
  laneGapPx: number,
  extentOf: CardExtent,
  shiftRailLength: number | null,
): number {
  if (shiftRailLength !== null) {
    const lanes: CardInterval[][] = [];
    for (const occurrence of laneClaimOrder(group, positions)) {
      const position = positions.get(occurrence.id) ?? 0;
      const preferred = extentOf(position, measurementFor(occurrence.id, measurements).inlineSize);
      const placement = nearestCardLane(lanes, preferred, laneGapPx, position, shiftRailLength);
      if (placement) lanes[placement.lane]?.push(placement.interval);
      else lanes.push([preferred]);
    }
    return lanes.length;
  }
  const intervals = group
    .map((occurrence) => {
      const measurement = measurementFor(occurrence.id, measurements);
      const position = positions.get(occurrence.id) ?? 0;
      return { id: occurrence.id, ...extentOf(position, measurement.inlineSize) };
    })
    .sort(
      (left, right) =>
        left.start - right.start || left.end - right.end || left.id.localeCompare(right.id),
    );

  const laneEnds: number[] = [];
  for (const interval of intervals) {
    const legalLane = laneEnds.findIndex((lastEnd) => interval.start >= lastEnd + laneGapPx);
    if (legalLane >= 0) laneEnds[legalLane] = interval.end;
    else laneEnds.push(interval.end);
  }
  return laneEnds.length;
}

/**
 * Order in which cards claim lanes: exact dates first, then ranges, each by
 * anchor position. Placement and the overflow sweep share it so a card the
 * sweep finds room for is guaranteed room at placement.
 */
function laneClaimOrder(
  occurrences: readonly TemporalLayoutOccurrence[],
  positions: ReadonlyMap<string, number>,
): TemporalLayoutOccurrence[] {
  const isRange = (candidate: TemporalLayoutOccurrence): boolean =>
    Number.isFinite(candidate.end) && Number(candidate.end) > candidate.start;
  return [...occurrences].sort(
    (left, right) =>
      Number(isRange(left)) - Number(isRange(right)) ||
      (positions.get(left.id) ?? 0) - (positions.get(right.id) ?? 0) ||
      left.start - right.start ||
      left.id.localeCompare(right.id),
  );
}

/**
 * Cards wider than their spacing can overlap even when their centres are
 * outside the cluster threshold (phone-width cards). Claim lanes in placement
 * order and, when a card fits none, gather it with the nearest card blocking it
 * into a cluster. A clustered card gives its lane space back.
 */
function overflowGroups(
  occurrences: readonly TemporalLayoutOccurrence[],
  positions: ReadonlyMap<string, number>,
  measurements: Readonly<Record<string, TemporalLayoutMeasurement>> | undefined,
  laneCapacity: number,
  laneGapPx: number,
  extentOf: CardExtent,
  shiftRailLength: number | null,
): TemporalLayoutOccurrence[][] {
  type Claim = { occurrence: TemporalLayoutOccurrence; start: number; end: number };
  const lanes: Claim[][] = Array.from({ length: laneCapacity }, () => []);
  const groupOf = new Map<string, TemporalLayoutOccurrence[]>();
  const groups: TemporalLayoutOccurrence[][] = [];
  for (const occurrence of laneClaimOrder(occurrences, positions)) {
    const position = positions.get(occurrence.id) ?? 0;
    const preferred = extentOf(position, measurementFor(occurrence.id, measurements).inlineSize);
    const placement = nearestCardLane(lanes, preferred, laneGapPx, position, shiftRailLength);
    if (placement) {
      lanes[placement.lane]?.push({ occurrence, ...placement.interval });
      continue;
    }

    const blockers = lanes
      .flat()
      .filter((claim) => cardOverlaps(preferred, claim, laneGapPx))
      .sort(
        (left, right) =>
          Math.abs((positions.get(left.occurrence.id) ?? 0) - position) -
          Math.abs((positions.get(right.occurrence.id) ?? 0) - position),
      );
    const home = blockers[0];
    if (!home) continue;
    const members = groupOf.get(home.occurrence.id) ?? [home.occurrence];
    if (!groupOf.has(home.occurrence.id)) {
      groupOf.set(home.occurrence.id, members);
      groups.push(members);
    }
    members.push(occurrence);
    groupOf.set(occurrence.id, members);
    for (const lane of lanes) {
      const index = lane.findIndex((claim) => claim.occurrence.id === home.occurrence.id);
      if (index >= 0) lane.splice(index, 1);
    }
  }
  return groups.filter((members) => members.length > 1);
}

function coincidentLaneCapacityOf(occurrences: readonly TemporalLayoutOccurrence[]): number {
  const counts = new Map<number, number>();
  for (const occurrence of occurrences) {
    counts.set(occurrence.start, (counts.get(occurrence.start) ?? 0) + 1);
  }
  return Math.max(0, ...counts.values());
}

function clusterGroups(
  occurrences: readonly TemporalLayoutOccurrence[],
  positions: ReadonlyMap<string, number>,
  previous: TemporalLayoutPrevious | undefined,
  thresholds: ClusterThresholds,
  maxLanes: number,
  measurements: Readonly<Record<string, TemporalLayoutMeasurement>> | undefined,
  laneGapPx: number,
  extentOf: CardExtent,
  viewport: TemporalLayoutWindow,
  pixelLength: number,
  shiftRailLength: number | null,
): TemporalLayoutCluster[] {
  const previousPairs = previousClusterPairs(previous);
  const groups: TemporalLayoutOccurrence[][] = [];
  let current: TemporalLayoutOccurrence[] = [];

  for (const occurrence of occurrences) {
    if (!current.length) {
      current = [occurrence];
      continue;
    }
    const previousOccurrence = current.at(-1);
    if (!previousOccurrence) {
      current = [occurrence];
      continue;
    }
    const previousPosition = positions.get(previousOccurrence.id) ?? 0;
    const position = positions.get(occurrence.id) ?? 0;
    const wasClustered = previousPairs.has(pairKey(previousOccurrence.id, occurrence.id));
    if (
      clusterMembershipWithHysteresis(
        wasClustered,
        Math.abs(position - previousPosition),
        thresholds,
      )
    ) {
      current.push(occurrence);
      continue;
    }
    groups.push(current);
    current = [occurrence];
  }
  if (current.length) groups.push(current);

  const thresholdGroups = groups.filter((group) => {
    if (group.length <= 1) return false;
    const allCoincident = group.every((occurrence) => occurrence.start === group[0]?.start);
    if (allCoincident) return false;

    const retainedByHysteresis = group.some((occurrence, index) =>
      group
        .slice(index + 1)
        .some((candidate) => previousPairs.has(pairKey(occurrence.id, candidate.id))),
    );
    if (retainedByHysteresis) return true;

    return (
      requiredLaneCount(group, positions, measurements, laneGapPx, extentOf, shiftRailLength) >
      maxLanes
    );
  });
  const thresholdIds = new Set(thresholdGroups.flat().map((occurrence) => occurrence.id));
  const overflow = overflowGroups(
    occurrences.filter((occurrence) => !thresholdIds.has(occurrence.id)),
    positions,
    measurements,
    Math.max(maxLanes, coincidentLaneCapacityOf(occurrences)),
    laneGapPx,
    extentOf,
    shiftRailLength,
  );

  return [...thresholdGroups, ...overflow].map((group) =>
    buildCluster(group, positions, viewport, pixelLength, false),
  );
}

function buildCluster(
  group: readonly TemporalLayoutOccurrence[],
  positions: ReadonlyMap<string, number>,
  viewport: TemporalLayoutWindow,
  pixelLength: number,
  authored: boolean,
): TemporalLayoutCluster {
  const itemIds = group.map((occurrence) => occurrence.id).sort();
  const rankedItemIds = [...group]
    .sort(
      (left, right) =>
        Number(Boolean(right.lead)) - Number(Boolean(left.lead)) ||
        finite(right.significance, 0) - finite(left.significance, 0) ||
        left.start - right.start ||
        left.id.localeCompare(right.id),
    )
    .map((occurrence) => occurrence.id);
  const start = Math.min(...group.map((occurrence) => occurrence.start));
  const end = Math.max(
    ...group.map((occurrence) =>
      Number.isFinite(occurrence.end) ? Number(occurrence.end) : occurrence.start,
    ),
  );
  const position =
    group.reduce((sum, occurrence) => sum + (positions.get(occurrence.id) ?? 0), 0) / group.length;
  const anchorTime = viewport.start + (position / pixelLength) * (viewport.end - viewport.start);
  return Object.freeze({
    id: `cluster:${itemIds.join("|")}`,
    itemIds: Object.freeze(itemIds),
    start,
    end,
    position,
    anchorTime: Math.min(viewport.end, Math.max(viewport.start, anchorTime)),
    leaderId: rankedItemIds[0] as string,
    authored,
    rankedItemIds: Object.freeze(rankedItemIds),
  });
}

/**
 * Authored groups: members that share a `group` id collapse into one tile while their spread on
 * screen is under `memberPx` per member. Returns the forced groups; the rest cluster by density.
 */
function authoredGroups(
  occurrences: readonly TemporalLayoutOccurrence[],
  positions: ReadonlyMap<string, number>,
  memberPx: number,
): TemporalLayoutOccurrence[][] {
  const byGroup = new Map<string, TemporalLayoutOccurrence[]>();
  for (const occurrence of occurrences) {
    const key = canonicalId(occurrence.group);
    if (!key) continue;
    const bucket = byGroup.get(key);
    if (bucket) bucket.push(occurrence);
    else byGroup.set(key, [occurrence]);
  }
  return [...byGroup.values()].filter((members) => {
    if (members.length < 2) return false;
    let low = Infinity;
    let high = -Infinity;
    for (const member of members) {
      const spot = positions.get(member.id) ?? 0;
      if (spot < low) low = spot;
      if (spot > high) high = spot;
    }
    return high - low < members.length * memberPx;
  });
}

/**
 * A tile that merely gains or loses a few members while the reader pans or zooms
 * is the same tile. Reuse the previous identity when at least half of the smaller
 * group is shared, so the view moves the existing tile instead of rebuilding it.
 */
function withStableClusterIds(
  clusters: readonly TemporalLayoutCluster[],
  previousClusters: TemporalLayoutPrevious["clusters"],
): TemporalLayoutCluster[] {
  const previous = (previousClusters ?? []).filter(
    (cluster): cluster is { readonly id: string; readonly itemIds: readonly string[] } =>
      typeof cluster.id === "string" && Array.isArray(cluster.itemIds),
  );
  if (!previous.length) return [...clusters];
  const pairs: Array<{ next: number; prior: number; shared: number }> = [];
  clusters.forEach((cluster, next) => {
    const members = new Set(cluster.itemIds);
    previous.forEach((prior, priorIndex) => {
      let shared = 0;
      for (const id of prior.itemIds) if (members.has(id)) shared += 1;
      const smaller = Math.min(members.size, prior.itemIds.length);
      if (shared > 0 && shared * 2 >= smaller) pairs.push({ next, prior: priorIndex, shared });
    });
  });
  pairs.sort((left, right) => right.shared - left.shared || left.prior - right.prior);
  const takenNext = new Set<number>();
  const takenPrior = new Set<number>();
  const result = [...clusters];
  for (const pair of pairs) {
    if (takenNext.has(pair.next) || takenPrior.has(pair.prior)) continue;
    takenNext.add(pair.next);
    takenPrior.add(pair.prior);
    const prior = previous[pair.prior];
    const cluster = clusters[pair.next];
    if (!prior || !cluster) continue;
    result[pair.next] = Object.freeze({ ...cluster, id: prior.id });
  }
  return result;
}

export function planCommittedTemporalLayout(
  input: TemporalCommittedLayoutInput,
): TemporalCommittedLayoutPlan {
  const viewport = normalizedWindow(input.viewport);
  const pixelLength = Math.max(1, finite(input.pixelLength, DEFAULT_PIXEL_LENGTH));
  const maxLanes = Math.max(1, Math.trunc(finite(input.maxLanes, DEFAULT_MAX_LANES)));
  const laneGapPx = Math.max(0, finite(input.laneGapPx, DEFAULT_LANE_GAP_PX));
  const thresholds = normalizedThresholds(input.clusterThresholds);
  const insetPx = Number.isFinite(input.cardAnchorInsetPx)
    ? Math.max(0, Number(input.cardAnchorInsetPx))
    : null;
  const extentOf = cardExtentFor(pixelLength, insetPx);

  const occurrences = input.occurrences
    .map((occurrence) => ({
      ...occurrence,
      id: canonicalId(occurrence.id),
    }))
    .filter(
      (occurrence) =>
        occurrence.id &&
        Number.isFinite(occurrence.start) &&
        (!Number.isFinite(occurrence.end) || Number(occurrence.end) >= occurrence.start),
    )
    .sort(
      (left, right) =>
        left.start - right.start ||
        (Number(left.end) || left.start) - (Number(right.end) || right.start) ||
        left.id.localeCompare(right.id),
    );

  const anchorRatios = planAnchorRatios(
    occurrences,
    viewport,
    pixelLength,
    input.measurements,
    input.previous,
    laneGapPx,
    extentOf,
  );
  const positions = new Map(
    occurrences.map((occurrence) => [
      occurrence.id,
      projectedPosition(
        occurrence,
        viewport,
        pixelLength,
        anchorRatios[occurrence.id] ?? RANGE_ANCHOR_CENTER_RATIO,
      ),
    ]),
  );
  const clusteredOrder = [...occurrences].sort(
    (left, right) =>
      (positions.get(left.id) ?? 0) - (positions.get(right.id) ?? 0) ||
      left.start - right.start ||
      left.id.localeCompare(right.id),
  );
  const clusterCandidates = clusteredOrder.filter(
    (occurrence) => !input.unclusteredIds?.has(occurrence.id),
  );
  const forced = authoredGroups(
    clusterCandidates,
    positions,
    Math.max(1, finite(input.groupMemberPx, 120)),
  );
  const forcedIds = new Set(forced.flatMap((group) => group.map((occurrence) => occurrence.id)));
  const shiftRailLength = input.allowPrimaryShift ? pixelLength : null;
  const clusters = withStableClusterIds(
    [
      ...forced.map((group) => buildCluster(group, positions, viewport, pixelLength, true)),
      ...clusterGroups(
        clusterCandidates.filter((occurrence) => !forcedIds.has(occurrence.id)),
        positions,
        input.previous,
        thresholds,
        maxLanes,
        input.measurements,
        laneGapPx,
        extentOf,
        viewport,
        pixelLength,
        shiftRailLength,
      ),
    ],
    input.previous?.clusters,
  );
  const clusteredIds = new Set(clusters.flatMap((cluster) => cluster.itemIds));

  const coincidentCounts = new Map<number, number>();
  for (const occurrence of occurrences) {
    coincidentCounts.set(occurrence.start, (coincidentCounts.get(occurrence.start) ?? 0) + 1);
  }
  const coincidentLaneCapacity = Math.max(0, ...coincidentCounts.values());
  const laneCapacity = Math.max(maxLanes, coincidentLaneCapacity);
  const laneIntervals = Array.from(
    { length: laneCapacity },
    () => [] as Array<{ start: number; end: number }>,
  );
  const lanes: Record<string, number> = {};
  const placements: TemporalLayoutPlacement[] = [];

  // Instants are semantically fixed while range cards have flexible presentation
  // anchors. Place instants first so the lane nearest the axis remains available
  // for exact-date events whenever a range can move around them.
  const placementOrder = laneClaimOrder(occurrences, positions);

  for (const occurrence of placementOrder) {
    const measurement = measurementFor(occurrence.id, input.measurements);
    const position = positions.get(occurrence.id) ?? 0;
    const preferred = extentOf(position, measurement.inlineSize);
    const nearest = nearestCardLane(laneIntervals, preferred, laneGapPx, position, shiftRailLength);
    const interval = nearest?.interval ?? preferred;
    // A card that fits no lane opens one more lane rather than sitting on another card.
    // A clustered card is drawn in its tile, so it holds no lane and may reuse any.
    const needsNewLane =
      !nearest &&
      !clusteredIds.has(occurrence.id) &&
      laneIntervals.length < laneCapacity + EXTRA_AGGREGATE_LANES;
    // Expansion is optional presentation. If the bounded lane budget cannot
    // fit every card, retain its accessible aggregate instead of overlapping.
    if (
      !nearest &&
      !needsNewLane &&
      !clusteredIds.has(occurrence.id) &&
      input.unclusteredIds?.size
    ) {
      return planCommittedTemporalLayout({ ...input, unclusteredIds: undefined });
    }
    if (needsNewLane) laneIntervals.push([]);
    const fallbackLane = input.previous?.lanes?.[occurrence.id] ?? 0;
    const lane = needsNewLane
      ? laneIntervals.length - 1
      : (nearest?.lane ?? Math.min(Math.max(0, fallbackLane), laneIntervals.length - 1));
    lanes[occurrence.id] = lane;
    // A clustered card is drawn as part of its tile, so it holds no lane.
    if (!clusteredIds.has(occurrence.id)) laneIntervals[lane]?.push(interval);
    placements.push(
      Object.freeze({
        id: occurrence.id,
        lane,
        position,
        anchorRatio: anchorRatios[occurrence.id] ?? RANGE_ANCHOR_CENTER_RATIO,
        primaryOffset: interval.start - position,
        inlineSize: measurement.inlineSize,
        blockSize: measurement.blockSize,
        clustered: clusteredIds.has(occurrence.id),
      }),
    );
  }

  placements.sort(
    (left, right) =>
      left.position - right.position || left.lane - right.lane || left.id.localeCompare(right.id),
  );

  return Object.freeze({
    lanes: Object.freeze({ ...lanes }),
    anchorRatios,
    clusters: Object.freeze([...clusters]),
    placements: Object.freeze(placements),
  });
}
