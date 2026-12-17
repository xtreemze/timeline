/**
 * Guided overview: how a reader is led through a project from a simple overview down to detail.
 * Pure functions; the guidance is docs/GUIDED-OVERVIEW.md.
 *
 *  - planGuidedOverview: turns stories into ordered chapters, each with a share of the time axis
 *    and a few lead events, plus one flat start-to-end path through the lead events.
 *  - guideNeighbour: the previous or next waypoint on that path, crossing chapter boundaries.
 *
 * Curation lives in the story's `attributes.guide`: `order`, `summary`, `leadIds`, `leads`,
 * `skip`. Without it the plan is computed from dates and `eventSignificance`, so every project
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
  readonly walkthrough?: GuideWalkthroughStop;
}

export interface GuideRecord {
  readonly eventId: string;
  readonly momentId?: string;
  readonly label?: string;
}

export interface GuideExploration {
  readonly label: string;
  readonly storyIds: readonly string[];
}

export interface GuideWalkthroughStop {
  readonly records: readonly GuideRecord[];
  readonly compareIds: readonly string[];
  readonly frame: { readonly from: number; readonly to: number } | null;
  readonly fitComparison?: boolean;
  readonly routeStoryId?: string;
  readonly explore: readonly GuideExploration[];
}

export interface GuideWaypoint {
  readonly chapterId: string;
  readonly eventId: string;
  /** Precision-aware extent of this event, independent of the chapter. */
  readonly extent: { readonly from: number; readonly to: number };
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

export function isWalkthroughGuideStory(attributes: Rec | undefined): boolean {
  const guide = rec(rec(attributes)["guide"]);
  const stop = guide["walkthrough"];
  return guide["skip"] !== true && Boolean(stop && typeof stop === "object" && !Array.isArray(stop));
}

function bounds(time: unknown): { from: number; to: number } | null {
  const edtf = describeTemporalExtent(time as never).edtf;
  if (!edtf) return null;
  const span = parseTemporalSpan(edtf);
  if (!span || span.from === null || span.to === null) return null;
  return { from: span.from, to: span.to };
}

export function planGuidedOverview(
  input: GuidedOverviewInput,
  edition: "walkthrough" | "chronology" = "walkthrough",
): GuidedOverview {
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

  // Once an editor curates one chapter, the tour is exactly the curated chapters.
  const isWalkthrough = (story: GuideStoryInput) => isWalkthroughGuideStory(story.attributes);
  const walkthroughOnly = edition === "walkthrough" && input.stories.some(isWalkthrough);
  const stories = input.stories.filter((story) => isWalkthrough(story) === walkthroughOnly);
  const storyIds = new Set(input.stories.map((story) => story.id));
  const curatedOnly = stories.some((story) => {
    const guide = rec(rec(story.attributes)["guide"]);
    return Object.keys(guide).length > 0 && guide["skip"] !== true;
  });
  const drafts = stories.flatMap((story) => {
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
    const end = Math.max(...members.map((m) => m.to));
    const memberIds = new Set(members.map((m) => m.id));
    const curated = Array.isArray(guide["leadIds"])
      ? [
          ...new Set(
            (guide["leadIds"] as unknown[]).filter(
              (id): id is string => typeof id === "string" && memberIds.has(id),
            ),
          ),
        ]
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
    const walkthrough = rec(guide["walkthrough"]);
    const records = (Array.isArray(walkthrough["records"]) ? walkthrough["records"] : [])
      .flatMap((value): GuideRecord[] => {
        const record = rec(value);
        const eventId = str(record["eventId"]);
        const momentId = str(record["momentId"]);
        const label = str(record["label"]);
        if (!memberIds.has(eventId)) return [];
        return [{ eventId, ...(momentId ? { momentId } : {}), ...(label ? { label } : {}) }];
      });
    const compareIds = [...new Set(
      (Array.isArray(walkthrough["compareIds"]) ? walkthrough["compareIds"] : [])
        .map(str).filter((id) => memberIds.has(id)),
    )];
    const compared = members.filter(({ id }) => compareIds.includes(id));
    const routeStoryId = str(walkthrough["routeStoryId"]);
    const explore = (Array.isArray(walkthrough["explore"]) ? walkthrough["explore"] : [])
      .flatMap((value): GuideExploration[] => {
        const link = rec(value);
        const label = str(link["label"]);
        const targets = Array.isArray(link["storyIds"])
          ? [...new Set(link["storyIds"].map(str).filter((id) => storyIds.has(id)))]
          : [];
        return label && targets.length ? [{ label, storyIds: targets }] : [];
      });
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
          ...(walkthroughOnly ? { walkthrough: {
            records,
            compareIds,
            frame: compared.length ? {
              from: Math.min(...compared.map((member) => member.from)),
              to: Math.max(...compared.map((member) => member.to)),
            } : null,
            ...(walkthrough["fitComparison"] === true ? { fitComparison: true } : {}),
            ...(storyIds.has(routeStoryId) ? { routeStoryId } : {}),
            explore,
          } } : {}),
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
  // One waypoint per chapter and lead; an event that ends one chapter and opens the next is not
  // visited twice in a row.
  const path: GuideWaypoint[] = [];
  for (const chapter of chapters) {
    for (const eventId of chapter.leadIds) {
      if (path[path.length - 1]?.eventId === eventId) continue;
      const event = dated.get(eventId);
      if (!event) continue;
      path.push({
        chapterId: chapter.id,
        eventId,
        extent: { from: event.from, to: event.to },
        index: path.length,
      });
    }
  }
  return {
    span: { from, to },
    totals: { events: all.length, chapters: chapters.length },
    chapters,
    path,
  };
}

/** The waypoint before or after `index` on the path; identity is the waypoint, not the event. */
export function guideNeighbour(
  plan: GuidedOverview,
  index: number,
  direction: 1 | -1,
): GuideWaypoint | null {
  return plan.path[index + direction] ?? null;
}

/** Index of the waypoint for an event, preferring the chapter the reader is already in. */
export function guideWaypointIndex(
  plan: GuidedOverview,
  eventId: string,
  chapterId?: string,
): number {
  const inChapter = chapterId
    ? plan.path.findIndex((w) => w.eventId === eventId && w.chapterId === chapterId)
    : -1;
  return inChapter >= 0 ? inChapter : plan.path.findIndex((w) => w.eventId === eventId);
}

/** Everything that can change a plan; used to invalidate a cached one. FNV-1a over a canonical string. */
export function guideInputSignature(
  input: Pick<GuidedOverviewInput, "occurrences" | "stories">,
): string {
  const canonical = JSON.stringify([
    input.occurrences.map((o) => [
      o["id"],
      o["title"],
      o["time"],
      rec(o["attributes"])["significance"],
      rec(o["attributes"])["moments"],
      Array.isArray(o["sourceIds"]) ? o["sourceIds"].length : 0,
    ]),
    input.stories.map((s) => [s.id, s.title, s.description, s.occurrenceIds, s.attributes]),
  ]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${canonical.length}:${hash.toString(16)}`;
}
