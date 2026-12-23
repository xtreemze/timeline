/**
 * Normalizes an imported or authored timeline record into the workspace TimelineState.
 */

import { TimelineCaseReasoning } from "../case-reasoning.ts";
import { TimelinePresentation } from "../event-presentation.ts";
import { TimelineEvidence } from "../evidence-store.ts";
import { TimelineSpatial } from "../spatial.ts";
import { TimelineTemporal } from "../temporal-standards.ts";
import { TimelineGraph } from "../timeline-graph.ts";
import { TimelineMigration } from "../timeline-migration.ts";
import { clone, newId } from "./ids.ts";
import type {
  CategoryInputRecord,
  CategoryRecord,
  StoryRecord,
  TimelineInputRecord,
  TimelineItemInputRecord,
  TimelineItemRecord,
  TimelineState,
} from "./types.ts";

const graph = TimelineGraph;
const presentation = TimelinePresentation;
const caseReasoning = TimelineCaseReasoning;
const migration = TimelineMigration;
const evidenceStore = TimelineEvidence;
const temporal = TimelineTemporal;
const spatial = TimelineSpatial;

const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

// Application version constant
export const VERSION = 2;

export const DEFAULT_CATEGORIES: ReadonlyArray<CategoryRecord> = Object.freeze([
  { id: "incident", name: "Incident", color: "#b42318" },
  { id: "witness", name: "Witness / Interview", color: "#7a5af8" },
  { id: "communication", name: "Communication", color: "#2563eb" },
  { id: "evidence", name: "Evidence", color: "#027a48" },
  { id: "document", name: "Document / Record", color: "#667085" },
  { id: "decision", name: "Decision / Action", color: "#b54708" },
  { id: "transaction", name: "Transaction", color: "#0e7090" },
  { id: "observation", name: "Observation", color: "#475467" },
]);

function normalizeExtensions(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  try {
    return clone(value as Record<string, unknown>);
  } catch {
    return undefined;
  }
}

function normalizeColor(value, fallback = "#667085") {
  return typeof value === "string" && COLOR_PATTERN.test(value) ? value.toLowerCase() : fallback;
}

function categoryLabelFromId(id) {
  return String(id || "Category")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .slice(0, 60);
}

function normalizedChoice(value: unknown, allowed: readonly string[], fallback: string): string {
  return typeof value === "string" && allowed.includes(value) ? value : fallback;
}

export function normalizeTimeline(
  input: TimelineInputRecord | TimelineState,
  { strictGraph = false }: { strictGraph?: boolean } = {},
): TimelineState {
  if (!input || typeof input !== "object") throw new Error("Expected a timeline object.");
  const retainedMigrationExtensions = migration.extensionsWithRetainedV2(input);
  input = graph.migrateLegacySpatialModel(input, spatial) as TimelineInputRecord;

  const categories: CategoryRecord[] = [];
  const categoryIds = new Set<string>();
  const sourceCategories: readonly (CategoryInputRecord | CategoryRecord)[] =
    Array.isArray(input.categories) && input.categories.length
      ? input.categories
      : DEFAULT_CATEGORIES;

  sourceCategories.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const fallbackId = `category-${index + 1}`;
    const id =
      String(raw.id || fallbackId)
        .trim()
        .slice(0, 80) || fallbackId;
    if (categoryIds.has(id)) return;
    const name =
      String(raw.name || categoryLabelFromId(id))
        .trim()
        .slice(0, 60) || categoryLabelFromId(id);
    const category: CategoryRecord = { id, name, color: normalizeColor(raw.color) };
    const extensions = normalizeExtensions(raw.extensions);
    if (extensions) category.extensions = extensions;
    categories.push(category);
    categoryIds.add(id);
  });

  if (!categories.length) {
    for (const category of DEFAULT_CATEGORIES) {
      categories.push({ ...category });
      categoryIds.add(category.id);
    }
  }

  const defaultCategory = categories[0];
  if (!defaultCategory) {
    throw new Error("Timeline normalization requires at least one category.");
  }

  const ensureCategory = (rawId: unknown): string => {
    const candidate =
      String(rawId || defaultCategory.id)
        .trim()
        .slice(0, 80) || defaultCategory.id;
    if (!categoryIds.has(candidate)) {
      categories.push({ id: candidate, name: categoryLabelFromId(candidate), color: "#667085" });
      categoryIds.add(candidate);
    }
    return candidate;
  };

  const evidence = evidenceStore.normalizeRecords(input.evidence);
  const evidenceIds = new Set(evidence.map((record) => record.id));
  const custodyActions = evidenceStore.normalizeCustodyActions(input.custodyActions);
  const reasoning = caseReasoning.normalizeReasoning(input.reasoning);

  const sourceItems: Array<TimelineItemInputRecord | TimelineItemRecord> = Array.isArray(
    input.items,
  )
    ? input.items
    : Array.isArray(input.events)
      ? input.events.map(
          (legacy): TimelineItemInputRecord => ({
            id: legacy.id,
            kind: "event",
            start: legacy.date,
            end: null,
            title: legacy.title,
            description: legacy.description,
            categoryId: legacy.category,
          }),
        )
      : [];

  const items: TimelineItemRecord[] = sourceItems.map((raw, index): TimelineItemRecord => {
    if (!raw || typeof raw !== "object") throw new Error(`Item ${index + 1} is not an object.`);
    const kind = raw.kind === "range" ? "range" : "event";
    const rawStart = raw.time?.start?.value ?? raw.start;
    const rawEnd = kind === "range" ? (raw.time?.end?.value ?? raw.end) : null;
    const start = typeof rawStart === "string" ? rawStart.trim() : "";
    const end = kind === "range" && typeof rawEnd === "string" ? rawEnd.trim() : null;
    const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 160) : "";
    const time = temporal.normalizeExtent(raw.time, start, end, kind);
    if (!time?.start?.value || !Number.isFinite(temporal.sortKey(time.start))) {
      throw new Error(
        `Item ${index + 1} requires a known, locatable ISO 8601 start value; open or unbounded-unknown chronology starts cannot be placed on the timeline.`,
      );
    }
    if (!title) throw new Error(`Item ${index + 1} is missing a title.`);
    if (kind === "range") {
      if (!time.end?.value || !Number.isFinite(temporal.sortKey(time.end))) {
        throw new Error(
          `Range ${index + 1} requires a known, locatable ISO 8601 end value; open or unbounded-unknown chronology ends are not rendered as finite ranges.`,
        );
      }
      if (temporal.sortKey(time.end) < temporal.sortKey(time.start)) {
        throw new Error(`Range ${index + 1} ends before it starts.`);
      }
    }

    const item: TimelineItemRecord = {
      id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 120) : newId("item"),
      kind,
      start: time.start.value,
      end: kind === "range" ? (time.end?.value ?? null) : null,
      time,
      title,
      description: typeof raw.description === "string" ? raw.description.slice(0, 2000) : "",
      categoryId: ensureCategory(raw.categoryId || ("category" in raw ? raw.category : undefined)),
      categoryIds: [
        ...new Set(
          (Array.isArray(raw.categoryIds)
            ? raw.categoryIds
            : [raw.categoryId || ("category" in raw ? raw.category : undefined)]
          )
            .filter(
              (value): value is string | number =>
                typeof value === "string" || typeof value === "number",
            )
            .map((value) => ensureCategory(value)),
        ),
      ],
      presentation: {
        variant: "hero-split",
        terminalShape: "rounded",
        connectorStyle: "solid",
        connectorRouting: "straight",
        connectorWeight: "normal",
        connectorEndpoint: "none",
        lane: null,
      },
      relationChanges: [],
      evidenceIds: [],
    };
    const media = presentation.normalizeMedia(raw.media);
    const tags = presentation.normalizeTags(raw.tags);
    if (media.length) item.media = media;
    if (tags.length) item.tags = tags;
    if (typeof raw.dateNote === "string" && raw.dateNote.trim()) item.dateNote = raw.dateNote;
    if (Array.isArray(raw.assessments) && raw.assessments.length) {
      item.assessments = clone(raw.assessments);
    }
    const variant = normalizedChoice(
      raw.presentation?.variant,
      ["hero-split", "evidence-dossier", "editorial-mosaic"],
      "hero-split",
    );
    const terminalShape = normalizedChoice(
      raw.presentation?.terminalShape,
      ["rounded", "circle", "square", "diamond"],
      "rounded",
    );
    const connectorStyle = normalizedChoice(
      raw.presentation?.connectorStyle,
      ["solid", "dashed", "dotted"],
      "solid",
    );
    const connectorRouting = normalizedChoice(
      raw.presentation?.connectorRouting,
      ["straight", "orthogonal"],
      "straight",
    );
    const connectorWeight = normalizedChoice(
      raw.presentation?.connectorWeight,
      ["fine", "normal", "strong"],
      "normal",
    );
    const connectorEndpoint = normalizedChoice(
      raw.presentation?.connectorEndpoint,
      ["none", "dot", "arrow"],
      "none",
    );
    const laneCandidate = raw.presentation?.lane;
    const lane =
      laneCandidate === null || laneCandidate === undefined || laneCandidate === ""
        ? null
        : Number.isInteger(Number(laneCandidate)) &&
            Number(laneCandidate) >= 0 &&
            Number(laneCandidate) <= 31
          ? Number(laneCandidate)
          : null;
    item.presentation = {
      variant,
      terminalShape,
      connectorStyle,
      connectorRouting,
      connectorWeight,
      connectorEndpoint,
      lane,
    };
    item.relationChanges = graph.normalizeRelationChanges(raw.relationChanges);
    item.evidenceIds = (Array.isArray(raw.evidenceIds) ? raw.evidenceIds : [])
      .filter((id) => typeof id === "string" && evidenceIds.has(id))
      .slice(0, 12);
    const extensions = normalizeExtensions(raw.extensions);
    if (extensions) item.extensions = extensions;
    return item;
  });

  const itemIds = new Set<string>(items.map((item) => item.id));
  const seenStoryIds = new Set<string>();
  const storyIdsNeedingPlaceInference = new Set<string>();
  const stories = (Array.isArray(input.stories) ? input.stories : []).map((raw, index) => {
    if (!raw || typeof raw !== "object") throw new Error(`Story ${index + 1} is not an object.`);
    let id =
      typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 120) : newId("story");
    if (seenStoryIds.has(id)) id = newId("story");
    seenStoryIds.add(id);
    const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 160) : "";
    if (!title) throw new Error(`Story ${index + 1} is missing a title.`);
    const uniqueIds: string[] = [];
    const seenItems = new Set<string>();
    for (const itemId of Array.isArray(raw.itemIds) ? raw.itemIds : []) {
      if (typeof itemId === "string" && itemIds.has(itemId) && !seenItems.has(itemId)) {
        uniqueIds.push(itemId);
        seenItems.add(itemId);
      }
    }
    const hasExplicitPlaceIds = Array.isArray(raw.placeIds);
    if (!hasExplicitPlaceIds) storyIdsNeedingPlaceInference.add(id);
    const story: StoryRecord = {
      id,
      title,
      description: typeof raw.description === "string" ? raw.description.slice(0, 1500) : "",
      itemIds: uniqueIds,
      placeIds: hasExplicitPlaceIds
        ? [
            ...new Set(
              (raw.placeIds as unknown[])
                .filter(
                  (placeId): placeId is string =>
                    typeof placeId === "string" && Boolean(placeId.trim()),
                )
                .map((placeId) => placeId.trim().slice(0, 120)),
            ),
          ]
        : [],
    };
    const extensions = normalizeExtensions(raw.extensions);
    if (extensions) story.extensions = extensions;
    return story;
  });

  const graphErrors = graph.validateGraphInput({ ...input, items });
  if (strictGraph && graphErrors.length) {
    throw new Error(`Graph semantics are invalid: ${graphErrors[0]}`);
  }
  const graphData = graph.normalizeGraphData(input, temporal);
  const normalizedPlaceIds = new Set(graphData.places.map((place) => String(place.id)));
  for (const story of stories) {
    const inferredPlaceIds = storyIdsNeedingPlaceInference.has(story.id)
      ? graphData.places
          .filter((place) => String(place.attributes?.storyId || "") === story.id)
          .map((place) => String(place.id))
      : [];
    story.placeIds = [...new Set([...(story.placeIds || []), ...inferredPlaceIds])].filter(
      (placeId) => normalizedPlaceIds.has(String(placeId)),
    );
  }
  for (const relationship of graphData.relationships) {
    relationship.itemIds = (relationship.itemIds || []).filter((id) => itemIds.has(String(id)));
  }
  const graphEndpointIds = new Set(graphData.entities.map((entity) => entity.id));
  graphData.relationships = graphData.relationships.filter(
    (relationship) =>
      graphEndpointIds.has(relationship.subjectId) && graphEndpointIds.has(relationship.objectId),
  );
  // relationship.itemIds[] remains a v2 compatibility link for chronology/presentation
  // context. It does not prove that the linked item is a one-to-one temporal projection
  // of the relationship occurrence, so strict graph normalization must not require their
  // time extents to match. Authored occurrence edits keep true linked projections in sync
  // through occurrence-authoring.ts; explicit projection identity can enforce this again
  // once it is modeled independently from legacy itemIds[].
  const relationshipIds = new Set(graphData.relationships.map((relationship) => relationship.id));
  for (const item of items) {
    item.relationChanges = (item.relationChanges || []).filter((change) =>
      relationshipIds.has(change.relationshipId),
    );
  }
  const normalized: TimelineState = {
    version: VERSION,
    title: typeof input.title === "string" ? input.title.slice(0, 120) : "",
    categories,
    items,
    stories,
    entities: graphData.entities,
    places: graphData.places,
    relationships: graphData.relationships,
    evidence,
    custodyActions,
    reasoning,
  };
  const extensions = normalizeExtensions(retainedMigrationExtensions || input.extensions);
  if (extensions) normalized.extensions = extensions;
  return normalized;
}
