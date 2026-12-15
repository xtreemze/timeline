/**
 * Event composition: what counts as one event, and how compound events and a dense
 * chronology are shown. Pure functions; the guidance is docs/EVENT-COMPOSITION.md.
 *
 *  - auditEventComposition: cards that look like one event drawn twice (same day, same place or
 *    person), and malformed moments inside a compound event.
 *  - eventSignificance: the 1 to 5 weight used to decide what survives zooming out.
 *  - planEventDisplay: given a viewport, which events show, which compound events expand into
 *    their moments, and how many are hidden.
 */

import type { AuditFinding } from "./project-fact-audit.ts";
import { describeTemporalExtent, parseTemporalSpan } from "./temporal-notation.ts";

type Rec = Readonly<Record<string, unknown>>;

/** A dated sub-moment of a compound event, kept on the parent as `attributes.moments`. */
export interface EventMoment {
  readonly id: string;
  readonly name: string;
  readonly time: unknown;
  readonly sourceIds?: readonly string[];
}

export interface DisplayEntry {
  readonly id: string;
  readonly start: number;
  readonly end: number;
  readonly significance: number;
  readonly mode: "single" | "collapsed" | "expanded";
  readonly moments: readonly (EventMoment & { readonly start: number; readonly end: number })[];
}

export interface DisplayPlan {
  readonly entries: readonly DisplayEntry[];
  readonly hiddenCount: number;
}

export interface DisplayViewport {
  readonly start: number;
  readonly end: number;
  readonly widthPx: number;
  /** Width one card needs. Default 120. */
  readonly minCardPx?: number;
  /**
   * How many events one card slot can stand for. Clusters, led by their most significant member,
   * absorb ordinary density, so events are only hidden beyond this many per card slot. Default 3.
   */
  readonly clusterReach?: number;
  /** Width one moment tick needs inside an expanded event. Default 30. */
  readonly minMomentPx?: number;
  readonly selectedId?: string;
}

/** Longer spans are phases or periods, not one compound event; nothing is nested into them. */
export const MAX_COMPOUND_MS = 60 * 86_400_000;

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): readonly Rec[] => (Array.isArray(value) ? (value as readonly Rec[]) : []);

function bounds(time: unknown): { from: number; to: number } | null {
  const edtf = describeTemporalExtent(time as never).edtf;
  if (!edtf) return null;
  const span = parseTemporalSpan(edtf);
  if (!span || span.from === null || span.to === null) return null;
  return { from: span.from, to: span.to };
}

export function momentsOf(occurrence: Rec): readonly Rec[] {
  return list((occurrence["attributes"] as Rec | undefined)?.["moments"]);
}

const structured = (o: Rec): boolean => {
  const a = (o["attributes"] ?? {}) as Rec;
  return Boolean(str(a["partOf"]) || str(a["cluster"]));
};

function dayOf(time: unknown): string | null {
  const extent = time as { type?: unknown; start?: { value?: unknown; precision?: unknown }; end?: unknown } | null;
  if (!extent || extent.end || extent.type === "range" || extent.type === "interval") return null;
  const value = str(extent.start?.value);
  const precision = str(extent.start?.precision);
  if (!["day", "hour", "minute", "second"].includes(precision)) return null;
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
}

function participants(occurrence: Rec): Set<string> {
  return new Set(list(occurrence["participantContexts"]).map((p) => str(p["entityId"])).filter(Boolean));
}

export function auditEventComposition(occurrences: readonly unknown[]): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const all = occurrences as readonly Rec[];
  const byDay = new Map<string, Rec[]>();
  for (const occurrence of all) {
    if (structured(occurrence)) continue;
    const day = dayOf(occurrence["time"]);
    if (day) byDay.set(day, [...(byDay.get(day) ?? []), occurrence]);
  }
  for (const [day, group] of byDay) {
    const linked = new Set<string>();
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        const a = group[i] as Rec;
        const b = group[j] as Rec;
        const samePlace = Boolean(str(a["placeId"])) && str(a["placeId"]) === str(b["placeId"]);
        const pa = participants(a);
        const shared = [...participants(b)].some((id) => pa.has(id));
        if (samePlace || shared) {
          linked.add(str(a["id"]));
          linked.add(str(b["id"]));
        }
      }
    }
    if (linked.size >= 2) {
      const ids = [...linked];
      findings.push({
        kind: "same-day-cluster",
        severity: "warning",
        recordKind: "occurrence",
        id: ids[0] as string,
        related: ids,
        message: `${ids.length} cards on ${day} share a place or a person; review whether they represent one episode. Merge only if independently supported as the same event; otherwise preserve distinct material actions and dates.`,
      });
    }
  }
  const compounds = all.filter((o) => {
    const span = dayOf(o["time"]) ? null : bounds(o["time"]);
    return span !== null && span.to - span.from <= MAX_COMPOUND_MS;
  });
  for (const parent of compounds) {
    const span = bounds(parent["time"]) as { from: number; to: number };
    const pp = participants(parent);
    for (const child of all) {
      const at = child === parent || structured(child) ? null : bounds(child["time"]);
      if (!at || !dayOf(child["time"]) || at.from < span.from || at.to > span.to) continue;
      const samePlace = Boolean(str(child["placeId"])) && str(child["placeId"]) === str(parent["placeId"]);
      if (samePlace || [...participants(child)].some((id) => pp.has(id))) {
        findings.push({
          kind: "nested-event",
          severity: "warning",
          recordKind: "occurrence",
          id: str(child["id"]),
          related: [str(parent["id"]), str(child["id"])],
          message: `${str(child["id"])} lies inside ${str(parent["id"])} and shares its place or a person; review whether it is genuinely a moment of that event, rather than a separate material action.`,
        });
      }
    }
  }
  auditAuthoredStructure(all, findings);
  auditCrowdedRegions(all, findings);
  for (const occurrence of all) {
    const moments = momentsOf(occurrence);
    if (moments.length === 0) continue;
    const id = str(occurrence["id"]);
    const parent = bounds(occurrence["time"]);
    const seen = new Set<string>();
    const bad = (message: string): void => {
      findings.push({ kind: "invalid-moment", severity: "error", recordKind: "occurrence", id, message });
    };
    for (const moment of moments) {
      const mid = str(moment["id"]);
      const label = mid || "(no id)";
      if (!mid) bad(`A moment of ${id} has no id.`);
      else if (seen.has(mid)) bad(`Moment ${mid} of ${id} is a duplicate id.`);
      seen.add(mid);
      if (!str(moment["name"]).trim()) bad(`Moment ${label} of ${id} has no name.`);
      const at = bounds(moment["time"]);
      if (!at) bad(`Moment ${label} of ${id} has no usable date.`);
      else if (parent && (at.from < parent.from || at.to > parent.to)) {
        bad(`Moment ${label} falls outside the dates of ${id}.`);
      }
    }
  }
  return findings;
}

/** Events needed within one time span to call a stretch crowded. */
export const CROWDED_COUNT = 6;
export const CROWDED_WINDOW_MS = 7 * 86_400_000;

/** Structure errors only, for the typed import boundary. */
export function authoredStructureErrors(
  occurrences: readonly unknown[],
): Array<{ id: string; message: string }> {
  const findings: AuditFinding[] = [];
  auditAuthoredStructure(occurrences as readonly Rec[], findings);
  return findings.map((finding) => ({ id: finding.id, message: finding.message }));
}

function auditAuthoredStructure(all: readonly Rec[], findings: AuditFinding[]): void {
  const byId = new Map(all.map((o) => [str(o["id"]), o]));
  const attr = (o: Rec): Rec => (o["attributes"] ?? {}) as Rec;
  const bad = (id: string, message: string): void => {
    findings.push({ kind: "invalid-structure", severity: "error", recordKind: "occurrence", id, message });
  };
  const groups = new Map<string, Rec[]>();
  for (const o of all) {
    const id = str(o["id"]);
    const a = attr(o);
    const parent = str(a["partOf"]);
    const cluster = str(a["cluster"]);
    if (parent && cluster) bad(id, `${id} sets both partOf and cluster; use one.`);
    if (parent) {
      if (parent === id) bad(id, `${id} is partOf itself.`);
      else if (!byId.has(parent)) bad(id, `partOf names ${parent}, which is not an occurrence.`);
      else if (str(attr(byId.get(parent) as Rec)["partOf"])) {
        bad(id, `${id} nests deeper than one level: its parent ${parent} is itself part of another event.`);
      }
    }
    if (cluster) {
      const bucket = groups.get(cluster);
      if (bucket) bucket.push(o);
      else groups.set(cluster, [o]);
    }
  }
  for (const [name, members] of groups) {
    if (members.length < 2) {
      bad(str((members[0] as Rec)["id"]), `Cluster ${name} has one member; a cluster needs at least two.`);
    }
    const leads = members.filter((m) => attr(m)["clusterLead"] === true);
    if (leads.length > 1) {
      for (const lead of leads) bad(str(lead["id"]), `Cluster ${name} has more than one lead.`);
    }
  }
}

function auditCrowdedRegions(all: readonly Rec[], findings: AuditFinding[]): void {
  const loose = all
    .filter((o) => {
      const a = (o["attributes"] ?? {}) as Rec;
      return !str(a["partOf"]) && !str(a["cluster"]) && a["significance"] === undefined;
    })
    .map((o) => ({ id: str(o["id"]), span: bounds(o["time"]) }))
    .filter((e): e is { id: string; span: { from: number; to: number } } => e.span !== null)
    .sort((a, b) => a.span.from - b.span.from || a.id.localeCompare(b.id));
  let i = 0;
  while (i < loose.length) {
    let j = i;
    while (j + 1 < loose.length && (loose[j + 1] as { span: { from: number } }).span.from - (loose[i] as { span: { from: number } }).span.from <= CROWDED_WINDOW_MS) j += 1;
    if (j - i + 1 >= CROWDED_COUNT) {
      const ids = loose.slice(i, j + 1).map((e) => e.id);
      findings.push({
        kind: "crowded-region",
        severity: "info",
        recordKind: "occurrence",
        id: ids[0] as string,
        related: ids,
        message: `${ids.length} events within a week have no rating or authored structure; zoomed out they will cluster by distance alone.`,
        suggestion:
          "Rate the defining events with attributes.significance (1 to 5), group related ones with a shared attributes.cluster id (optionally clusterLead: true on the lead), or make a compound event the parent of its parts with attributes.partOf.",
      });
      i = j + 1;
    } else {
      i += 1;
    }
  }
}

export function eventSignificance(occurrence: unknown): number {
  const record = occurrence as Rec;
  const explicit = Number((record["attributes"] as Rec | undefined)?.["significance"]);
  if (Number.isFinite(explicit) && explicit > 0) return Math.min(5, Math.max(1, Math.round(explicit)));
  const sources = Array.isArray(record["sourceIds"]) ? record["sourceIds"].length : 0;
  const score = 1 + Math.min(2, Math.floor(sources / 2)) + (momentsOf(record).length > 0 ? 1 : 0);
  return Math.min(5, score);
}

export function planEventDisplay(occurrences: readonly unknown[], viewport: DisplayViewport): DisplayPlan {
  const minMoment = viewport.minMomentPx ?? 30;
  const visibleDuration = Math.max(1, viewport.end - viewport.start);
  const pxPerMs = viewport.widthPx / visibleDuration;
  const visible = (occurrences as readonly Rec[])
    .map((occurrence) => ({ occurrence, span: bounds(occurrence["time"]) }))
    .filter(
      (entry): entry is { occurrence: Rec; span: { from: number; to: number } } =>
        entry.span !== null && entry.span.to >= viewport.start && entry.span.from <= viewport.end,
    );
  const entries = visible
    .map(({ occurrence, span }): DisplayEntry => {
      const id = str(occurrence["id"]);
      const moments = momentsOf(occurrence).flatMap((moment) => {
        const at = bounds(moment["time"]);
        return at
          ? [{
              ...moment,
              id: str(moment["id"]),
              name: str(moment["name"]),
              time: moment["time"],
              ...(Array.isArray(moment["sourceIds"])
                ? { sourceIds: moment["sourceIds"].filter((source): source is string => typeof source === "string") }
                : {}),
              start: at.from,
              end: at.to,
            }]
          : [];
      });
      const widthOfEvent = (span.to - span.from) * pxPerMs;
      const expanded =
        moments.length > 0 && (id === viewport.selectedId || widthOfEvent >= moments.length * minMoment);
      return {
        id,
        start: span.from,
        end: span.to,
        significance: eventSignificance(occurrence),
        mode: moments.length === 0 ? "single" : expanded ? "expanded" : "collapsed",
        moments: expanded ? moments : [],
      };
    })
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  return { entries, hiddenCount: 0 };
}

/** Read-only timeline projections, not new canonical events. */
export interface TimelineMoment {
  readonly id: string;
  readonly name: string;
  readonly start: number;
  readonly dateLabel?: string;
  readonly kind?: "moment" | "relationship";
}

interface DatedMomentInput {
  readonly id: string;
  readonly name: string;
  readonly time: unknown;
}

/** Only explicitly linked, dated actions within the parent belong on its range. */
export function projectEventMoments(
  parentTime: unknown,
  authored: readonly DatedMomentInput[],
  relationships: readonly DatedMomentInput[],
  coordinateFor?: (point: unknown) => number,
): TimelineMoment[] {
  const parent = bounds(parentTime);
  if (!parent) return [];
  const result = new Map<string, TimelineMoment>();
  for (const [kind, entries] of [["moment", authored], ["relationship", relationships]] as const) {
    for (const entry of entries) {
      const extent = entry.time as Parameters<typeof describeTemporalExtent>[0];
      if (!extent || extent.openStart) continue;
      const dateLabel = describeTemporalExtent(extent).edtf;
      const at = bounds(extent);
      if (!dateLabel || !at || at.from < parent.from || at.to > parent.to || !entry.id || !entry.name) continue;
      const start = coordinateFor ? coordinateFor(extent.start) : at.from;
      if (!Number.isFinite(start)) continue;
      const id = kind === "relationship" ? `relationship:${entry.id}` : entry.id;
      result.set(id, { id, name: entry.name, start, dateLabel, kind });
    }
  }
  return [...result.values()].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
}

/** Group only label space; never adjust or merge the underlying coordinates. */
export function groupMomentLabels<T extends TimelineMoment>(
  moments: readonly T[],
  offsetFor: (time: number) => number,
  minimumGap: number,
): T[][] {
  const groups: T[][] = [];
  for (const moment of [...moments].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))) {
    const group = groups.at(-1);
    const previous = group?.at(-1);
    if (group && previous && Math.abs(offsetFor(moment.start) - offsetFor(previous.start)) < minimumGap) {
      group.push(moment);
    } else {
      groups.push([moment]);
    }
  }
  return groups;
}

export interface FlatItem {
  readonly id: string;
  readonly start: number;
  readonly end?: number | null;
  readonly significance?: number;
  readonly moments?: readonly TimelineMoment[];
}
export interface ItemDisplayPlan {
  readonly visibleIds: ReadonlySet<string>;
  readonly expanded: ReadonlyMap<string, FlatItem["moments"]>;
  readonly hiddenCount: number;
}
/**
 * Every event remains available to the collision/cluster layout, regardless of rating.
 * Zoom controls moment disclosure, not the existence of cards.
 */
export function planItemDisplay(items: readonly FlatItem[], viewport: DisplayViewport): ItemDisplayPlan {
  const minMoment = viewport.minMomentPx ?? 30;
  const pxPerMs = viewport.widthPx / Math.max(1, viewport.end - viewport.start);
  const endOf = (item: FlatItem): number => (Number.isFinite(item.end) ? (item.end as number) : item.start);
  const inWindow = items.filter((item) => endOf(item) >= viewport.start && item.start <= viewport.end);
  const expanded = new Map<string, FlatItem["moments"]>();
  for (const item of inWindow) {
    if (!item.moments?.length) continue;
    const room = (endOf(item) - item.start) * pxPerMs >= new Set(item.moments.map((moment) => moment.start)).size * minMoment;
    if (room || item.id === viewport.selectedId) expanded.set(item.id, item.moments);
  }
  return {
    visibleIds: new Set(items.map((item) => item.id)),
    expanded,
    hiddenCount: 0,
  };
}

export interface ClusterMemberFacts {
  readonly id: string;
  readonly placeKey?: string;
  readonly participantIds?: readonly string[];
}

/**
 * Splits a cluster's members (already ranked by significance) into those that relate to its
 * leader, by sharing its place or a participant, and the rest. Order is kept inside each group.
 */
export function splitClusterMembers<T extends ClusterMemberFacts>(
  leader: ClusterMemberFacts,
  members: readonly T[],
): { related: T[]; other: T[] } {
  const people = new Set(leader.participantIds ?? []);
  const related: T[] = [];
  const other: T[] = [];
  for (const member of members) {
    const samePlace = Boolean(leader.placeKey) && member.placeKey === leader.placeKey;
    const sharesPerson = (member.participantIds ?? []).some((id) => people.has(id));
    (samePlace || sharesPerson ? related : other).push(member);
  }
  return { related, other };
}
