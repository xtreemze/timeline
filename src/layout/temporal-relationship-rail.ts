import type { GuidedOverview } from "../application/guided-overview.ts";
import {
  describeTemporalExtent,
  precisionRank,
  type TemporalExtentLike,
  type TemporalPointLike,
  temporalLowerBound,
  temporalUpperBound,
} from "../application/temporal-notation.ts";

export interface RailExtent {
  readonly id: string;
  readonly start: number;
  readonly end: number;
}

/** Every scoped member intersecting the actual viewport, not merely its retention buffer. */
export function visibleRelationshipRailIds(
  input: readonly RailExtent[],
  window: Pick<RailExtent, "start" | "end">,
): string[] {
  return [...input]
    .filter((extent) => extent.start <= window.end && extent.end >= window.start)
    .sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id))
    .map((extent) => extent.id);
}

export type RelationshipRailKind = "point" | "precision-window" | "interval" | "open-end";

export interface RelationshipRailMark {
  readonly kind: RelationshipRailKind;
  readonly start: number;
  readonly end: number;
  readonly label: string;
}

function point(value: unknown): TemporalPointLike | null {
  if (typeof value === "string") return { value };
  return value && typeof value === "object" ? (value as TemporalPointLike) : null;
}

/**
 * Presentation geometry only. Keep the normalized occurrence extent and
 * activation untouched. An imprecisely recorded instant gets its precision
 * window, never an asserted interval. An unknown end gets a continuation
 * marker rather than an invented end date.
 */
export function relationshipRailMark(
  value: unknown,
  start: number,
  end: number,
): RelationshipRailMark | null {
  if (!value || typeof value !== "object" || !Number.isFinite(start) || !Number.isFinite(end))
    return null;
  const raw = value as Record<string, unknown>;
  if (raw["openStart"] === true) return null;
  const first = point(raw["start"]);
  const last = point(raw["end"]);
  if (!first) return null;
  const extent: TemporalExtentLike = {
    type: raw["type"],
    start: first,
    end: last,
    openEnd: raw["openEnd"] === true,
  };
  const description = describeTemporalExtent(extent);
  if (!description.start) return null;
  const label = description.edtf ?? "";
  if (raw["type"] === "interval") {
    return raw["openEnd"] === true || !description.end
      ? { kind: "open-end", start, end: start, label }
      : { kind: "interval", start, end, label };
  }
  if (raw["type"] !== "instant") return null;
  const coarse =
    description.precision !== null &&
    precisionRank(description.precision) < precisionRank("second");
  const qualified = first.certainty === "approximate" || first.certainty === "uncertain";
  if (coarse || qualified) {
    // Measure the stated calendar bucket, then anchor it to the existing
    // normalized time (including its original offset). No new factual time.
    const lo = temporalLowerBound(description.start);
    const hi = temporalUpperBound(description.start);
    return {
      kind: "precision-window",
      start,
      end: start + (lo !== null && hi !== null ? Math.max(0, hi - lo) : 0),
      label,
    };
  }
  return { kind: "point", start, end: start, label };
}

export interface ContextualMoment {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly start: number;
  readonly end?: number;
  readonly kind?: RelationshipRailKind;
  readonly label?: string;
}

/** Contextual ticks never pin an offscreen moment to the nearest visible boundary. */
export function contextualMomentMarks<Moment extends ContextualMoment>(
  moments: readonly Moment[],
  window: Pick<RailExtent, "start" | "end">,
): (Moment & { readonly end: number })[] {
  return moments
    .flatMap((moment) => {
      const end = moment.end ?? moment.start;
      if (moment.start > window.end || end < window.start || end < moment.start) return [];
      return [
        { ...moment, start: Math.max(moment.start, window.start), end: Math.min(end, window.end) },
      ];
    })
    .sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id));
}

/** Groups coincident origins and intersecting visible extents without changing recorded time. */
export function groupContextualMomentMarks<Moment extends ContextualMoment>(
  marks: readonly Moment[],
  offsetFor: (time: number) => number,
): Moment[][] {
  const groups: Moment[][] = [];
  let groupEnd = -Infinity;
  const ordered = [...marks].sort(
    (a, b) =>
      a.start - b.start || (a.end ?? a.start) - (b.end ?? b.start) || a.id.localeCompare(b.id),
  );
  for (const mark of ordered) {
    const current = groups.at(-1);
    const previous = current?.at(-1);
    if (
      current &&
      previous &&
      (mark.start <= groupEnd || offsetFor(mark.start) - offsetFor(previous.start) < 24)
    ) {
      current.push(mark);
      groupEnd = Math.max(groupEnd, mark.end ?? mark.start);
    } else {
      groups.push([mark]);
      groupEnd = mark.end ?? mark.start;
    }
  }
  return groups;
}

export interface RailBand extends RailExtent {
  readonly lane: number;
}

export interface RailOverflow extends RailBand {
  readonly memberIds: readonly string[];
}

export interface RelationshipRailPlan {
  readonly bands: readonly RailBand[];
  readonly overflow: readonly RailOverflow[];
}

/** Stable, bounded lane packing over scoped extents; no camera/zoom input. */
export function packRelationshipRail(
  input: readonly RailExtent[],
  laneLimit = 4,
): RelationshipRailPlan {
  const limit = Math.max(2, Math.floor(laneLimit));
  const ordered = [...input].sort(
    (a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id),
  );
  function pack(count: number) {
    const ends = Array<number>(count).fill(-Infinity);
    const bands: RailBand[] = [];
    const excess: RailExtent[] = [];
    for (const extent of ordered) {
      const lane = ends.findIndex((end) => end < extent.start);
      if (lane === -1) excess.push(extent);
      else {
        ends[lane] = extent.end;
        bands.push({ ...extent, lane });
      }
    }
    return { bands, excess };
  }
  const attempt = pack(limit);
  if (!attempt.excess.length) return { bands: attempt.bands, overflow: [] };
  const packed = pack(limit - 1);
  const overflow: RailOverflow[] = [];
  let members: string[] = [];
  let start = 0;
  let end = -Infinity;
  function flush() {
    const first = members[0];
    if (first) overflow.push({ id: first, start, end, lane: limit - 1, memberIds: members });
    members = [];
  }
  for (const extent of packed.excess) {
    if (members.length && extent.start > end) flush();
    if (!members.length) {
      start = extent.start;
      end = extent.end;
    } else {
      end = Math.max(end, extent.end);
    }
    members.push(extent.id);
  }
  flush();
  return { bands: packed.bands, overflow };
}

export interface GuideRailContext {
  readonly id: string;
  readonly title: string;
  readonly start: number;
  readonly end: number;
  readonly leads: readonly (RailExtent & { readonly current: boolean })[];
  readonly comparison?: {
    readonly ids: readonly string[];
    readonly window: { readonly start: number; readonly end: number };
  };
}

export function guideRailContext(
  guide: Pick<GuidedOverview, "chapters" | "path"> | null,
  index: number | null,
): GuideRailContext | null {
  if (!guide || index === null) return null;
  const waypoint = guide.path[index];
  if (!waypoint) return null;
  const chapter = guide.chapters.find((entry) => entry.id === waypoint.chapterId);
  if (!chapter) return null;
  const ids = new Set(chapter.leadIds);
  const stop = chapter.walkthrough;
  return {
    id: chapter.id,
    title: chapter.title,
    start: chapter.from,
    end: chapter.to,
    ...(stop?.frame
      ? {
          comparison: {
            ids: stop.compareIds,
            window: { start: stop.frame.from, end: stop.frame.to },
          },
        }
      : {}),
    leads: guide.path
      .filter((entry) => entry.chapterId === chapter.id && ids.has(entry.eventId))
      .map((entry) => ({
        id: entry.eventId,
        start: entry.extent.from,
        end: entry.extent.to,
        current: entry.index === index,
      })),
  };
}

export interface RelationshipOverflowChip extends RailOverflow {
  readonly position: number;
  readonly length: number;
}

/**
 * Overflow is a chooser, not another temporal duration mark. Project compact
 * targets at the centre of each visible group, and combine targets that would
 * collide in screen space. Counts and lists contain only visible members.
 */
export function planRelationshipOverflowChips(
  groups: readonly RailOverflow[],
  extents: readonly RailExtent[],
  viewport: Pick<RailExtent, "start" | "end">,
  coordinate: (time: number) => number,
  minPosition: number,
  maxPosition: number,
): RelationshipOverflowChip[] {
  const length = Math.min(44, Math.max(0, maxPosition - minPosition));
  if (!length || !groups.length) return [];
  const visible = new Map(
    extents
      .filter((extent) => extent.start <= viewport.end && extent.end >= viewport.start)
      .map((extent) => [extent.id, extent]),
  );
  const rank = new Map(
    visibleRelationshipRailIds(extents, viewport).map((id, index) => [id, index]),
  );
  const candidates = groups
    .flatMap((group): RelationshipOverflowChip[] => {
      const members = group.memberIds
        .map((id) => visible.get(id))
        .filter((extent): extent is RailExtent => extent !== undefined);
      if (!members.length) return [];
      const start = Math.max(viewport.start, Math.min(...members.map((extent) => extent.start)));
      const end = Math.min(viewport.end, Math.max(...members.map((extent) => extent.end)));
      const midpoint = (coordinate(start) + coordinate(end)) / 2;
      return [
        {
          ...group,
          start,
          end,
          memberIds: members.map((extent) => extent.id),
          position: Math.max(minPosition, Math.min(maxPosition - length, midpoint - length / 2)),
          length,
        },
      ];
    })
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  const result: RelationshipOverflowChip[] = [];
  let previous: RelationshipOverflowChip | undefined;
  let collisionEnd = -Infinity;
  for (const candidate of candidates) {
    if (previous && candidate.position < collisionEnd + 4) {
      // Keep the first target's identity and anchor while nearby groups merge.
      const ids = [...previous.memberIds, ...candidate.memberIds];
      previous = {
        ...previous,
        start: Math.min(previous.start, candidate.start),
        end: Math.max(previous.end, candidate.end),
        memberIds: ids,
      };
      result[result.length - 1] = previous;
    } else {
      previous = candidate;
      result.push(candidate);
    }
    collisionEnd = candidate.position + candidate.length;
  }
  return result.map((chip) => ({
    ...chip,
    memberIds: [...chip.memberIds].sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0)),
  }));
}
