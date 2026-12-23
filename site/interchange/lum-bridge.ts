/**
 * Bridges between workspace timelines and canonical Lūm project envelopes.
 */

import {
  compileExampleStoryProject,
  type LegacyExampleSample,
  type LegacyExampleStory,
} from "../../src/application/example-story-compiler.ts";
import {
  LUM_PROJECT_INTERCHANGE_FORMAT,
  serializeProjectInterchange,
  validateProjectInterchange,
} from "../../src/application/project-interchange.ts";
import type { ProjectSnapshot } from "../../src/application/project-repository.ts";
import type { CanonicalProject } from "../../src/domain/project.ts";
import { importData } from "./legacy-import.ts";
import { asRecord } from "./shared.ts";

export interface LegacyCanonicalBridgeOptions {
  readonly projectKey: string;
  readonly savedAt: string;
}

export interface LegacyCanonicalBridgeResult {
  readonly serialized: string;
  readonly snapshot: ProjectSnapshot;
  readonly validation: ReturnType<typeof validateProjectInterchange>;
  readonly warnings: readonly string[];
}

export function itemWithCanonicalTime(item: Record<string, unknown>): Record<string, unknown> {
  if (item?.time && typeof item.time === "object") return item;
  const start = typeof item?.start === "string" && item.start.trim() ? item.start.trim() : null;
  if (!start) return item;
  if (item.kind === "range") {
    const end = typeof item?.end === "string" && item.end.trim() ? item.end.trim() : null;
    return {
      ...item,
      time: {
        type: "interval",
        start: { value: start },
        ...(end ? { end: { value: end } } : {}),
      },
    };
  }
  return {
    ...item,
    time: {
      type: "instant",
      start: { value: start },
    },
  };
}

export function stableJson(value: unknown): string {
  return JSON.stringify(value);
}

export function mergeCanonicalRecords<T extends { readonly id: string }>(
  collection: string,
  target: Map<string, T>,
  records: readonly T[],
): void {
  for (const record of records) {
    const id = String(record.id ?? "");
    if (!id) throw new Error(`Legacy ${collection} contains a record without a canonical ID.`);
    const existing = target.get(id);
    if (existing && stableJson(existing) !== stableJson(record)) {
      throw new Error(
        `Legacy ${collection} record ${id} resolves to conflicting canonical values across stories.`,
      );
    }
    if (!existing) target.set(id, structuredClone(record));
  }
}

export function isStringIdList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((id) => typeof id === "string" && id.trim().length > 0)
  );
}

export function assertLegacyStory(value: unknown): asserts value is LegacyExampleStory {
  const story = asRecord(value);
  if (!story || typeof story.id !== "string" || !story.id.trim()) {
    throw new Error("Every legacy story needs a stable ID before canonical conversion.");
  }
  if (typeof story.title !== "string") {
    throw new Error(`Legacy story ${story.id} must have a string title.`);
  }
  if (!isStringIdList(story.itemIds)) {
    throw new Error(`Legacy story ${story.id} itemIds must contain non-empty string IDs.`);
  }
  if (story.placeIds !== undefined && !isStringIdList(story.placeIds)) {
    throw new Error(`Legacy story ${story.id} placeIds must contain non-empty string IDs.`);
  }
  if (story.description !== undefined && typeof story.description !== "string") {
    throw new Error(`Legacy story ${story.id} description must be a string.`);
  }
  if (story.extensions !== undefined && !asRecord(story.extensions)) {
    throw new Error(`Legacy story ${story.id} extensions must be an object.`);
  }
}

export function timelineToLumInterchange(
  timeline: Record<string, unknown>,
  options: LegacyCanonicalBridgeOptions,
): LegacyCanonicalBridgeResult {
  if (!timeline || typeof timeline !== "object") {
    throw new Error("Expected a legacy Timeline document to canonicalize.");
  }
  const stories: LegacyExampleStory[] = [];
  const storyIds = new Set<string>();
  for (const rawStory of Array.isArray(timeline.stories) ? timeline.stories : []) {
    assertLegacyStory(rawStory);
    if (storyIds.has(rawStory.id)) {
      throw new Error(`Duplicate legacy story ID: ${rawStory.id}.`);
    }
    storyIds.add(rawStory.id);
    stories.push(rawStory);
  }
  if (stories.length === 0) {
    throw new Error(
      "Legacy chronology cannot become canonical Lūm without an explicit story/occurrence ownership context. The adapter will not invent actors, relationships, or story membership.",
    );
  }
  if (Array.isArray(timeline.trajectories) && timeline.trajectories.length > 0) {
    throw new Error(
      "Legacy Timeline trajectories must be migrated through the canonical trajectory importer; the compatibility adapter will not drop them.",
    );
  }

  const items = (Array.isArray(timeline.items) ? timeline.items : []).map(itemWithCanonicalTime);
  const itemIds = new Set(
    items.map((item: Record<string, unknown>) => String(item?.id ?? "")).filter(Boolean),
  );
  const coveredItemIds = new Set(stories.flatMap((story) => story.itemIds));
  const uncoveredItems = [...itemIds].filter((id) => !coveredItemIds.has(id));
  if (uncoveredItems.length > 0) {
    throw new Error(
      `Legacy Timeline items are not owned by any story and cannot be dropped during canonical conversion: ${uncoveredItems.join(", ")}.`,
    );
  }

  const sample: LegacyExampleSample = {
    title: typeof timeline.title === "string" ? timeline.title : "",
    entities: Array.isArray(timeline.entities)
      ? (timeline.entities as Record<string, unknown>[])
      : [],
    relationships: Array.isArray(timeline.relationships)
      ? (timeline.relationships as Record<string, unknown>[])
      : [],
    items: items as Record<string, unknown>[],
    places: Array.isArray(timeline.places) ? (timeline.places as Record<string, unknown>[]) : [],
    evidence: Array.isArray(timeline.evidence)
      ? (timeline.evidence as Record<string, unknown>[])
      : [],
    categories: Array.isArray(timeline.categories)
      ? (timeline.categories as Record<string, unknown>[])
      : [],
    stories,
  };

  const entities = new Map<string, NonNullable<CanonicalProject["entities"]>[number]>();
  const relationships = new Map<string, NonNullable<CanonicalProject["relationships"]>[number]>();
  const occurrences = new Map<string, NonNullable<CanonicalProject["occurrences"]>[number]>();
  const places = new Map<string, NonNullable<CanonicalProject["places"]>[number]>();
  const sources = new Map<string, NonNullable<CanonicalProject["sources"]>[number]>();
  const categories = new Map<string, NonNullable<CanonicalProject["categories"]>[number]>();
  const canonicalStories = new Map<string, NonNullable<CanonicalProject["stories"]>[number]>();
  let schemaVersion: number | null = null;

  for (const story of stories) {
    const storyId = typeof story?.id === "string" ? story.id : "";
    if (!storyId)
      throw new Error("Every legacy story needs a stable ID before canonical conversion.");
    const compiled = compileExampleStoryProject(sample, storyId, {
      projectKey: options.projectKey,
      savedAt: options.savedAt,
    });
    schemaVersion ??= compiled.snapshot.project.schemaVersion;
    mergeCanonicalRecords("entities", entities, compiled.snapshot.project.entities);
    mergeCanonicalRecords("relationships", relationships, compiled.snapshot.project.relationships);
    mergeCanonicalRecords("occurrences", occurrences, compiled.snapshot.project.occurrences ?? []);
    mergeCanonicalRecords("places", places, compiled.snapshot.project.places ?? []);
    mergeCanonicalRecords("sources", sources, compiled.snapshot.project.sources ?? []);
    mergeCanonicalRecords("categories", categories, compiled.snapshot.project.categories ?? []);
    mergeCanonicalRecords("stories", canonicalStories, compiled.snapshot.project.stories ?? []);
  }

  const rawRelationshipIds = new Set(
    (sample.relationships as Record<string, unknown>[])
      .map((relationship) => String(relationship?.id ?? ""))
      .filter(Boolean),
  );
  const droppedRelationships = [...rawRelationshipIds].filter((id) => !relationships.has(id));
  if (droppedRelationships.length > 0) {
    throw new Error(
      `Legacy relationships are not owned by any canonical story occurrence and cannot be dropped: ${droppedRelationships.join(", ")}.`,
    );
  }

  const rawEntityIds = new Set(
    (sample.entities as Record<string, unknown>[])
      .map((entity) => String(entity?.id ?? ""))
      .filter(Boolean),
  );
  const droppedEntities = [...rawEntityIds].filter((id) => !entities.has(id));
  if (droppedEntities.length > 0) {
    throw new Error(
      `Legacy entities are not connected to canonical story facts and cannot be dropped: ${droppedEntities.join(", ")}.`,
    );
  }

  const rawPlaceIds = new Set(
    (sample.places as Record<string, unknown>[])
      .map((place) => String(place?.id ?? ""))
      .filter(Boolean),
  );
  const droppedPlaces = [...rawPlaceIds].filter((id) => !places.has(id));
  if (droppedPlaces.length > 0) {
    throw new Error(
      `Legacy places are not referenced by canonical stories/facts and cannot be dropped: ${droppedPlaces.join(", ")}.`,
    );
  }

  const project: CanonicalProject = {
    schemaVersion: schemaVersion ?? 3,
    entities: [...entities.values()],
    relationships: [...relationships.values()],
    occurrences: [...occurrences.values()],
    places: [...places.values()],
    sources: [...sources.values()],
    categories: [...categories.values()],
    stories: [...canonicalStories.values()],
  };
  const snapshot: ProjectSnapshot = {
    projectKey: options.projectKey,
    revision: 1,
    savedAt: options.savedAt,
    project,
  };
  const serialized = serializeProjectInterchange(snapshot);
  const validation = validateProjectInterchange(serialized);
  if (!validation.valid) {
    throw new Error(
      `Legacy Timeline conversion produced invalid canonical Lūm: ${validation.diagnostics
        .map((finding) => `${finding.path || "/"}: ${finding.message}`)
        .join(" ")}`,
    );
  }
  return Object.freeze({
    serialized,
    snapshot: validation.snapshot,
    validation,
    warnings: Object.freeze([]),
  });
}

export function toLumInterchange(
  input: unknown,
  options: LegacyCanonicalBridgeOptions,
): LegacyCanonicalBridgeResult {
  const imported = importData(input);
  const converted = timelineToLumInterchange(imported.timeline, options);
  return Object.freeze({
    ...converted,
    warnings: Object.freeze([...imported.warnings]),
  });
}

export interface LumProjectOpenResult {
  readonly timeline: Record<string, unknown>;
  readonly warnings: readonly string[];
}

/** True when the input is a canonical `lum-project` envelope rather than a workspace timeline. */
export function isLumProjectInterchange(input: unknown): boolean {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const envelope = input as Record<string, unknown>;
  return (
    envelope.format === LUM_PROJECT_INTERCHANGE_FORMAT &&
    !!envelope.project &&
    typeof envelope.project === "object"
  );
}

/** Derived workspace item ID for a timed relationship listed as a story member. */
export function relationshipItemId(relationshipIdValue: string): string {
  return `${relationshipIdValue}-occurrence`;
}

export function temporalValue(extent: unknown, edge: "start" | "end"): string | null {
  const point = record(record(extent)[edge]);
  return typeof point.value === "string" && point.value.trim() ? point.value.trim() : null;
}

export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0)
    : [];
}

/**
 * Opens a canonical Lūm project envelope as a workspace timeline.
 *
 * Every story member becomes a timeline item: canonical occurrences map directly, and a timed
 * relationship that a story lists as a member becomes an item whose relationship context points
 * back at it. The envelope is validated first, so an invalid file fails closed instead of
 * replacing the workspace with an empty timeline.
 */
export function lumInterchangeToTimeline(input: unknown): LumProjectOpenResult {
  if (!isLumProjectInterchange(input)) {
    throw new Error('Expected a canonical Lūm project envelope (format "lum-project").');
  }
  const validation = validateProjectInterchange(
    typeof input === "string" ? input : JSON.stringify(input),
  );
  if (!validation.valid) {
    throw new Error(
      `This Lūm project file is invalid and was not opened: ${validation.diagnostics
        .slice(0, 5)
        .map((finding) => `${finding.path || "/"}: ${finding.message}`)
        .join(" ")}`,
    );
  }
  const snapshot = validation.snapshot;
  const project = record(snapshot.project);
  const warnings: string[] = [];
  const entities = (project.entities as Record<string, unknown>[] | undefined) ?? [];
  const relationships = (project.relationships as Record<string, unknown>[] | undefined) ?? [];
  const occurrences = (project.occurrences as Record<string, unknown>[] | undefined) ?? [];
  const sources = (project.sources as Record<string, unknown>[] | undefined) ?? [];
  const categories = (project.categories as Record<string, unknown>[] | undefined) ?? [];
  const places = (project.places as Record<string, unknown>[] | undefined) ?? [];
  const stories = (project.stories as Record<string, unknown>[] | undefined) ?? [];
  const entityNames = new Map(entities.map((entity) => [String(entity.id), String(entity.name)]));

  const items: Record<string, unknown>[] = [];
  const itemIds = new Set<string>();
  const relationshipItemIds = new Map<string, string[]>();
  const linkRelationship = (relationshipIdValue: string, itemIdValue: string) => {
    const linked = relationshipItemIds.get(relationshipIdValue) ?? [];
    if (!linked.includes(itemIdValue)) linked.push(itemIdValue);
    relationshipItemIds.set(relationshipIdValue, linked);
  };

  const composition = (attributes: Record<string, unknown>): Record<string, unknown> => {
    const significance = Number(attributes.significance);
    const moments = Array.isArray(attributes.moments) ? structuredClone(attributes.moments) : [];
    const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
    const partOf = text(attributes.partOf);
    const cluster = text(attributes.cluster);
    const clusterLabel = text(attributes.clusterLabel);
    const composed = {
      ...(Number.isFinite(significance) ? { significance } : {}),
      ...(moments.length > 0 ? { moments } : {}),
      ...(partOf ? { partOf } : {}),
      ...(cluster ? { cluster } : {}),
      ...(cluster && attributes.clusterLead === true ? { clusterLead: true } : {}),
      ...(cluster && clusterLabel ? { clusterLabel } : {}),
    };
    return Object.keys(composed).length > 0 ? { eventComposition: composed } : {};
  };

  const pushItem = (
    id: string,
    title: string,
    time: unknown,
    attributes: Record<string, unknown>,
    evidenceIds: string[],
    confidence: unknown,
    origin: "occurrence" | "relationship",
    placement: { placeId?: string; participantEntityIds?: string[] } = {},
  ) => {
    const start = temporalValue(time, "start");
    if (!start) {
      warnings.push(`${origin} ${id} has no locatable start and is not shown on the timeline.`);
      return;
    }
    const end = temporalValue(time, "end");
    const kind = record(time).type === "interval" && end ? "range" : "event";
    items.push({
      id,
      kind,
      start,
      end: kind === "range" ? end : null,
      time: structuredClone(time),
      title,
      description: typeof attributes.description === "string" ? attributes.description : "",
      ...(typeof attributes.categoryId === "string" ? { categoryId: attributes.categoryId } : {}),
      ...(Array.isArray(attributes.categoryIds)
        ? { categoryIds: stringList(attributes.categoryIds) }
        : {}),
      ...(Array.isArray(attributes.tags) ? { tags: structuredClone(attributes.tags) } : {}),
      ...(Array.isArray(attributes.media) ? { media: structuredClone(attributes.media) } : {}),
      ...(typeof attributes.dateNote === "string" && attributes.dateNote.trim()
        ? { dateNote: attributes.dateNote }
        : {}),
      ...(Array.isArray(attributes.assessments) && attributes.assessments.length
        ? { assessments: structuredClone(attributes.assessments) }
        : {}),
      evidenceIds,
      confidence: typeof confidence === "number" && Number.isFinite(confidence) ? confidence : null,
      extensions: {
        lumProject: {
          origin,
          ...(Array.isArray(attributes.reviewedEvidence)
            ? { reviewedEvidence: structuredClone(attributes.reviewedEvidence) }
            : {}),
          // An occurrence with no relationship keeps its own place and participants, so the
          // map can still place it.
          ...(placement.placeId ? { placeId: placement.placeId } : {}),
          ...(placement.participantEntityIds?.length
            ? { participantEntityIds: placement.participantEntityIds }
            : {}),
        },
        ...composition(attributes),
      },
    });
    itemIds.add(id);
  };

  for (const occurrence of occurrences) {
    const id = String(occurrence.id);
    const attributes = record(occurrence.attributes);
    pushItem(
      id,
      typeof occurrence.title === "string" && occurrence.title.trim() ? occurrence.title : id,
      occurrence.time,
      attributes,
      stringList(occurrence.sourceIds),
      occurrence.confidence,
      "occurrence",
      stringList(occurrence.relationshipIds).length
        ? {}
        : {
            ...(typeof occurrence.placeId === "string" && occurrence.placeId
              ? { placeId: occurrence.placeId }
              : {}),
            participantEntityIds: (Array.isArray(occurrence.participantContexts)
              ? occurrence.participantContexts
              : []
            )
              .map((context) => String(record(context).entityId ?? ""))
              .filter(Boolean),
          },
    );
    for (const relationshipIdValue of stringList(occurrence.relationshipIds)) {
      linkRelationship(relationshipIdValue, id);
    }
  }

  const storyMemberIds = new Set(stories.flatMap((story) => stringList(story.occurrenceIds)));
  for (const relationship of relationships) {
    const id = String(relationship.id);
    for (const itemIdValue of stringList(relationship.itemIds)) linkRelationship(id, itemIdValue);
    if (!storyMemberIds.has(id) || !relationship.time) continue;
    // Workspace IDs are unique across items and relationships, so the timed relationship's
    // timeline position gets its own derived item ID that points back at the relationship.
    const itemId = relationshipItemId(id);
    if (itemIds.has(itemId)) continue;
    const subject =
      entityNames.get(String(relationship.subjectId)) ?? String(relationship.subjectId);
    const object = entityNames.get(String(relationship.objectId)) ?? String(relationship.objectId);
    pushItem(
      itemId,
      `${subject} ${String(relationship.predicate)} ${object}`,
      relationship.time,
      record(relationship.attributes),
      stringList(relationship.sourceIds),
      relationship.confidence,
      "relationship",
    );
    linkRelationship(id, itemId);
  }

  const timelineRelationships = relationships.map((relationship) => {
    const id = String(relationship.id);
    const { itemIds: _ignored, ...rest } = relationship;
    return {
      ...structuredClone(rest),
      itemIds: (relationshipItemIds.get(id) ?? []).filter((itemIdValue) =>
        itemIds.has(itemIdValue),
      ),
    };
  });

  const timelineStories = stories.map((story) => {
    const members = stringList(story.occurrenceIds).map((member) =>
      itemIds.has(member) ? member : relationshipItemId(member),
    );
    const missing = members.filter((member) => !itemIds.has(member));
    if (missing.length) {
      warnings.push(
        `Story ${String(story.id)} lists members without a timeline position: ${missing.join(", ")}.`,
      );
    }
    return {
      id: String(story.id),
      title: String(story.title ?? story.id),
      description: typeof story.description === "string" ? story.description : "",
      itemIds: members.filter((member) => itemIds.has(member)),
      placeIds: stringList(story.placeIds),
      ...(Object.keys(record(story.attributes)).length
        ? { extensions: structuredClone(record(story.attributes)) }
        : {}),
    };
  });

  const evidence = sources.map((source) => ({
    id: String(source.id),
    type: typeof source.kind === "string" ? source.kind : "document",
    title: String(source.title ?? source.id),
    ...(typeof source.sourceName === "string" ? { sourceName: source.sourceName } : {}),
    ...(typeof source.url === "string" ? { url: source.url } : {}),
    ...(typeof source.publishedAt === "string" ? { publishedAt: source.publishedAt } : {}),
    note: typeof source.note === "string" ? source.note : "",
    file: null,
  }));

  // The workspace graph only holds entities that take part in a relationship. Entities that
  // appear only as occurrence participants are listed in the project extension instead of
  // being dropped silently, and the caller surfaces the warning.
  const connected = new Set(
    relationships.flatMap((relationship) => [
      String(relationship.subjectId),
      String(relationship.objectId),
    ]),
  );
  const participantOnlyEntities = entities
    .filter((entity) => !connected.has(String(entity.id)))
    .map((entity) => ({
      id: String(entity.id),
      name: String(entity.name ?? entity.id),
      occurrenceIds: occurrences
        .filter((occurrence) =>
          (Array.isArray(occurrence.participantContexts)
            ? occurrence.participantContexts
            : []
          ).some((context) => String(record(context).entityId) === String(entity.id)),
        )
        .map((occurrence) => String(occurrence.id)),
    }));
  for (const entity of participantOnlyEntities) {
    warnings.push(
      `Entity ${entity.id} (${entity.name}) has no relationship, so it is listed as a participant only and not drawn in the graph.`,
    );
  }

  const firstStory = stories[0];
  const title =
    stories.length === 1 && firstStory && typeof firstStory.title === "string"
      ? firstStory.title
      : String(snapshot.projectKey);

  return Object.freeze({
    timeline: {
      title,
      categories: categories.map((category) => ({
        id: String(category.id),
        name: String(category.name ?? category.id),
        ...(typeof category.color === "string" ? { color: category.color } : {}),
      })),
      items,
      stories: timelineStories,
      entities: structuredClone(entities.filter((entity) => connected.has(String(entity.id)))),
      places: structuredClone(places),
      relationships: timelineRelationships,
      evidence,
      extensions: {
        lumProject: {
          projectKey: snapshot.projectKey,
          revision: snapshot.revision,
          ...(participantOnlyEntities.length ? { participantOnlyEntities } : {}),
        },
      },
    },
    warnings: Object.freeze(warnings),
  });
}
