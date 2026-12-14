/**
 * Guided overview: how a reader is led through a project from a simple overview down to detail.
 * Pure functions; the guidance is docs/GUIDED-OVERVIEW.md.
 *
 *  - planGuidedOverview: turns stories into ordered chapters, each with a share of the time axis
 *    and a few lead events, plus one flat start-to-end path through the lead events.
 *  - guideNeighbour: the previous or next waypoint on that path, crossing chapter boundaries.
 *
 * Curation lives in the story's `attributes.guide`: `order`, `summary`, `leadIds`, `leads`,
 * `skip`. Without it the plan is computed from dates and `eventSignificance`, so any project
 * gets a sensible tour. Chart stories (`attributes.graph`) are structure, not chapters.
 */

import { eventSignificance } from "./event-composition.ts";
import { describeTemporalExtent, parseTemporalSpan } from "./temporal-notation.ts";

type Rec = Readonly<Record<string, unknown>>;

export interface GuideStoryInput {
  readonly id: string;
  readonly title?: string;
  readonly description?: string;
  readonly occurrenceIds?: readonly string[];
  readonly attributes?: Rec;
}

export interface GuidedOverviewInput {
  readonly occurrences: readonly Rec[];
  readonly stories: readonly GuideStoryInput[];
  /** Number of lead events per chapter when a story does not set `guide.leads`. */
  readonly defaultLeads?: number;
}

export interface GuideChapter {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly eventCount: number;
  readonly from: number;
  readonly to: number;
  /** Position on the whole-project axis, 0 to 1. */
  readonly axis: { readonly start: number; readonly end: number };
  readonly leadIds: readonly string[];
}

export interface GuideWaypoint {
  readonly chapterId: string;
  readonly eventId: string;
  /** 0-based index of the waypoint inside the whole path. */
  readonly index: number;
}

export interface GuidedOverview {
  readonly span: { readonly from: number; readonly to: number };
  readonly totals: { readonly events: number; readonly chapters: number };
  readonly chapters: readonly GuideChapter[];
  readonly path: readonly GuideWaypoint[];
}

const DEFAULT_LEADS = 5;
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const rec = (value: unknown): Rec => (value && typeof value === "object" ? (value as Rec) : {});

function bounds(time: unknown): { from: number; to: number } | null {
  const edtf = describeTemporalExtent(time as never).edtf;
  if (!edtf) return null;
  const span = parseTemporalSpan(edtf);
  if (!span || span.from === null || span.to === null) return null;
  return { from: span.from, to: span.to };
}

export function planGuidedOverview(input: GuidedOverviewInput): GuidedOverview {
  const dated = new Map<string, { occurrence: Rec; from: number; to: number }>();
  for (const occurrence of input.occurrences) {
    const at = bounds(occurrence["time"]);
    const id = str(occurrence["id"]);
    if (id && at) dated.set(id, { occurrence, ...at });
  }
  const all = [...dated.values()];
  const from = all.length ? Math.min(...all.map((e) => e.from)) : 0;
  const to = all.length ? Math.max(...all.map((e) => e.to)) : 0;
  const width = Math.max(1, to - from);
  const fallbackLeads = input.defaultLeads ?? DEFAULT_LEADS;

  // Once an editor curates any chapter, the tour is exactly the curated chapters.
  const curatedOnly = input.stories.some((story) => {
    const guide = rec(rec(story.attributes)["guide"]);
    return Object.keys(guide).length > 0 && guide["skip"] !== true;
  });
  const drafts = input.stories.flatMap((story) => {
    const attributes = rec(story.attributes);
    const guide = rec(attributes["guide"]);
    if (attributes["graph"] || guide["skip"] === true) return [];
    if (curatedOnly && Object.keys(guide).length === 0) return [];
    const members = (story.occurrenceIds ?? []).flatMap((id) => {
      const entry = dated.get(id);
      return entry ? [{ id, ...entry }] : [];
    });
    if (!members.length) return [];
    const start = Math.min(...members.map((m) => m.from));
    const end = Math.max(...members.map((m) => m.from));
    const curated = Array.isArray(guide["leadIds"])
      ? (guide["leadIds"] as unknown[]).filter(
          (id): id is string => typeof id === "string" && dated.has(id),
        )
      : null;
    const count =
      Number.isFinite(Number(guide["leads"])) && Number(guide["leads"]) > 0
        ? Math.floor(Number(guide["leads"]))
        : fallbackLeads;
    const computed = [...members]
      .sort(
        (a, b) =>
          eventSignificance(b.occurrence) - eventSignificance(a.occurrence) ||
          a.from - b.from ||
          a.id.localeCompare(b.id),
      )
      .slice(0, count)
      .sort((a, b) => a.from - b.from || a.id.localeCompare(b.id))
      .map((m) => m.id);
    const order = Number(guide["order"]);
    return [
      {
        order: Number.isFinite(order) ? order : null,
        chapter: {
          id: story.id,
          title: story.title || story.id,
          summary: str(guide["summary"]) || str(story.description),
          eventCount: members.length,
          from: start,
          to: end,
          axis: {
            start: (start - from) / width,
            end: Math.max((end - from) / width, (start - from) / width + 0.004),
          },
          leadIds: curated ?? computed,
        } satisfies GuideChapter,
      },
    ];
  });

  drafts.sort((a, b) => {
    if (a.order !== null || b.order !== null) {
      if (a.order === null) return 1;
      if (b.order === null) return -1;
      if (a.order !== b.order) return a.order - b.order;
    }
    return a.chapter.from - b.chapter.from || a.chapter.id.localeCompare(b.chapter.id);
  });

  const chapters = drafts.map((d) => d.chapter);
  const path: GuideWaypoint[] = chapters.flatMap((chapter) =>
    chapter.leadIds.map((eventId) => ({ chapterId: chapter.id, eventId, index: 0 })),
  );
  const indexed = path.map((waypoint, index) => ({ ...waypoint, index }));
  return {
    span: { from, to },
    totals: { events: all.length, chapters: chapters.length },
    chapters,
    path: indexed,
  };
}

export function guideNeighbour(
  plan: GuidedOverview,
  eventId: string,
  direction: 1 | -1,
): GuideWaypoint | null {
  const at = plan.path.findIndex((waypoint) => waypoint.eventId === eventId);
  if (at < 0) return null;
  return plan.path[at + direction] ?? null;
}
