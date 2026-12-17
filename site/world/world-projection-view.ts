import type { CanonicalSpatialGeometry } from "../../src/domain/geotemporal.ts";
import { validateSpatialGeometry } from "../../src/domain/geotemporal.ts";
import type {
  CanonicalOccurrenceId,
  EntityId,
  PlaceId,
  RelationshipId,
} from "../../src/domain/ids.ts";
import { entityId, occurrenceId, placeId, relationshipId } from "../../src/domain/ids.ts";
import type {
  CanonicalOccurrence,
  CanonicalOccurrenceParticipant,
} from "../../src/domain/occurrence.ts";
import type {
  CanonicalRelationship,
  CanonicalTemporalExtent,
} from "../../src/domain/relationship.ts";
import {
  addSemanticStyleConsensus,
  mergeOccurrenceNodeSemanticStyle,
  type OccurrenceNodeSemanticStyle,
  relationshipOccurrenceSemanticStyles,
} from "../../src/presentation/occurrence-semantic-color.ts";
import {
  type CanonicalProjectedOccurrence,
  projectCanonicalOccurrences,
} from "../../src/projection/canonical-occurrence-projection.ts";
import {
  SpatialAnchorIndex,
  type SpatialPlaceRecord,
} from "../../src/projection/spatial-anchor-index.ts";
import { occurrenceViewportWeight } from "../../src/projection/spatiotemporal-projection.ts";
import {
  createTemporalOccurrenceIndex,
  type TemporalOccurrenceIndex,
} from "../../src/projection/temporal-occurrence-index.ts";
import {
  projectCanonicalWorldOccurrences,
  type WorldEntityPresentation,
} from "../../src/projection/world-occurrence-projection.ts";
import type { WorldFocusFraming } from "../../src/layout/world-surface.ts";
import type { WorldProjection } from "../../src/projection/world-projection.ts";
import { TimelineTemporal } from "../temporal-standards.ts";

export interface WorldProjectionRuntime {
  setProjection(projection: WorldProjection, temporal?: boolean): void;
  previewProjection?(projection: WorldProjection): void;
  setTemporalWindow(window: WorldViewViewport): void;
  setContextRelationships?(ids: readonly RelationshipId[]): void;
  focusEntity(id: EntityId, framing?: WorldFocusFraming): void;
  focusOccurrence(id: CanonicalOccurrenceId, framing?: WorldFocusFraming): void;
  focusPlace(id: PlaceId, framing?: WorldFocusFraming): void;
  clearFocus?(): void;
  fitToContent(): boolean;
  zoomToContent(): boolean;
  refresh(): void;
  getRenderProjection(): WorldProjection | null;
  destroy(): void;
}

interface WorldWindowProjection {
  readonly projection: WorldProjection;
  readonly contextualIds: readonly RelationshipId[] | undefined;
}

interface InputEntity {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly type?: unknown;
  readonly attributes?: unknown;
}

interface InputPlace {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly geometry?: unknown;
  readonly accuracyMeters?: unknown;
  readonly icon?: unknown;
  readonly markerShape?: unknown;
  readonly marker?: unknown;
  readonly style?: unknown;
  readonly mapStyle?: unknown;
  readonly attributes?: unknown;
}

interface InputRelationship {
  readonly id?: unknown;
  readonly subjectId?: unknown;
  readonly objectId?: unknown;
  readonly predicate?: unknown;
  readonly role?: unknown;
  readonly placeId?: unknown;
  readonly itemIds?: unknown;
  readonly time?: unknown;
  readonly confidence?: unknown;
  readonly attributes?: unknown;
}

interface InputOccurrence {
  readonly id?: unknown;
  readonly title?: unknown;
  readonly occurrenceType?: unknown;
  readonly time?: unknown;
  readonly placeId?: unknown;
  readonly participantContexts?: unknown;
  readonly relationshipIds?: unknown;
  readonly confidence?: unknown;
  readonly attributes?: unknown;
}

interface InputCategory {
  readonly id?: unknown;
  readonly color?: unknown;
  readonly hue?: unknown;
}

interface InputItem {
  readonly id?: unknown;
  readonly categoryId?: unknown;
  readonly categoryIds?: unknown;
  readonly tags?: unknown;
}

export interface WorldViewModel {
  readonly entities?: readonly InputEntity[];
  readonly places?: readonly InputPlace[];
  readonly relationships?: readonly InputRelationship[];
  readonly occurrences?: readonly InputOccurrence[];
  readonly categories?: readonly InputCategory[];
  readonly items?: readonly InputItem[];
}

export interface WorldViewViewport {
  readonly start: number;
  readonly end: number;
  /**
   * The canonical logically-active occurrence set published by the
   * authoritative temporal viewport (TimelineSurface). IDs may identify a
   * standalone occurrence or a relationship-derived occurrence. When present it is
   * consumed verbatim: an empty array means nothing is active. When absent the
   * world falls back to its own standalone temporal query.
   */
  readonly activeOccurrenceIds?: readonly string[];
}

function sameWorldWindow(a: WorldViewViewport | null, b: WorldViewViewport | null): boolean {
  const left = a?.activeOccurrenceIds;
  const right = b?.activeOccurrenceIds;
  return (
    a?.start === b?.start &&
    a?.end === b?.end &&
    (left === right ||
      (left !== undefined &&
        right !== undefined &&
        left.length === right.length &&
        left.every((id, index) => id === right[index])))
  );
}

interface WorldTemporalWindow {
  readonly start: number;
  readonly end: number;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return Object.freeze([]);
  return Object.freeze(value.map(text).filter(Boolean));
}

function canonicalGeometry(value: unknown): CanonicalSpatialGeometry | null {
  if (validateSpatialGeometry(value).length > 0) return null;
  return value as CanonicalSpatialGeometry;
}

function temporalEndpoint(value: unknown): Readonly<Record<string, unknown>> | null {
  if (value === null || value === undefined) return null;
  return isRecord(value) ? Object.freeze({ ...value }) : null;
}

function canonicalTime(value: unknown): CanonicalTemporalExtent | null {
  if (!isRecord(value)) return null;
  const declaredType = value.type;
  const type =
    declaredType === "instant" || declaredType === "interval"
      ? declaredType
      : value.end !== undefined && value.end !== null
        ? "interval"
        : "instant";

  const start = temporalEndpoint(value.start);
  const openStart = value.openStart === true;
  const openEnd = value.openEnd === true;

  if (type === "instant") {
    return Object.freeze({
      type,
      start,
      ...(openStart ? { openStart: true } : {}),
      ...(openEnd ? { openEnd: true } : {}),
    });
  }

  const end = temporalEndpoint(value.end);
  return Object.freeze({
    type,
    start,
    end,
    ...(openStart ? { openStart: true } : {}),
    ...(openEnd ? { openEnd: true } : {}),
  });
}

function precisionRadius(value: unknown): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : undefined;
}

function confidence(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 1 ? number : null;
}

function placePresentationStyle(raw: InputPlace): Readonly<Record<string, unknown>> | undefined {
  const attributes = isRecord(raw.attributes) ? raw.attributes : {};
  const attributeStyle = isRecord(attributes.style) ? attributes.style : {};
  const mapStyle = isRecord(raw.mapStyle) ? raw.mapStyle : {};
  const directStyle = isRecord(raw.style) ? raw.style : {};
  const directMarker = isRecord(raw.marker) ? raw.marker : {};
  const marker = Object.freeze({
    ...(isRecord(attributeStyle.marker) ? attributeStyle.marker : {}),
    ...directMarker,
    ...(isRecord(mapStyle.marker) ? mapStyle.marker : {}),
    ...(isRecord(directStyle.marker) ? directStyle.marker : {}),
  });
  const icon = text(raw.icon) || text(directMarker.icon) || text(attributes.icon);
  const markerShape =
    text(raw.markerShape) || text(directMarker.shape) || text(attributes.markerShape);
  const resolvedMarker =
    Object.keys(marker).length > 0 || icon || markerShape
      ? Object.freeze({
          ...marker,
          ...(icon ? { icon } : {}),
          ...(markerShape ? { shape: markerShape } : {}),
        })
      : undefined;
  const style = {
    ...attributeStyle,
    ...mapStyle,
    ...directStyle,
    ...(resolvedMarker ? { marker: resolvedMarker } : {}),
  };
  return Object.keys(style).length > 0 ? Object.freeze(style) : undefined;
}

function canonicalPlaces(input: readonly InputPlace[]): readonly SpatialPlaceRecord[] {
  const result: SpatialPlaceRecord[] = [];

  for (const raw of input) {
    const id = text(raw.id);
    const geometry = canonicalGeometry(raw.geometry);
    if (!id || !geometry) continue;

    const radius = precisionRadius(raw.accuracyMeters);
    const style = placePresentationStyle(raw);
    result.push(
      Object.freeze({
        id: placeId(id),
        ...(text(raw.name) ? { label: text(raw.name) } : {}),
        geometry,
        ...(radius === undefined ? {} : { precisionRadiusMeters: radius }),
        ...(style === undefined ? {} : { style }),
      }),
    );
  }

  return Object.freeze(
    result.sort((left, right) => String(left.id).localeCompare(String(right.id))),
  );
}

function canonicalRelationships(
  input: readonly InputRelationship[],
  entityIds: ReadonlySet<string>,
  renderablePlaceIds: ReadonlySet<string>,
): readonly CanonicalRelationship[] {
  const result: CanonicalRelationship[] = [];

  for (const raw of input) {
    const id = text(raw.id);
    const subject = text(raw.subjectId);
    const object = text(raw.objectId);
    const predicate = text(raw.predicate);
    if (!id || !subject || !object || !predicate) continue;
    if (!entityIds.has(subject) || !entityIds.has(object) || subject === object) continue;

    const rawPlaceId = text(raw.placeId);
    const attributes: Record<string, unknown> = isRecord(raw.attributes)
      ? { ...raw.attributes }
      : {};
    result.push(
      Object.freeze({
        id: relationshipId(id),
        subjectId: entityId(subject),
        objectId: entityId(object),
        predicate,
        ...(text(raw.role) ? { role: text(raw.role) } : {}),
        ...(rawPlaceId && renderablePlaceIds.has(rawPlaceId)
          ? { placeId: placeId(rawPlaceId) }
          : {}),
        itemIds: Object.freeze([]),
        sourceIds: Object.freeze([]),
        confidence: confidence(raw.confidence),
        time: canonicalTime(raw.time),
        attributes: Object.freeze(attributes),
      }),
    );
  }

  return Object.freeze(
    result.sort((left, right) => String(left.id).localeCompare(String(right.id))),
  );
}

function canonicalOccurrences(
  input: readonly InputOccurrence[],
  entityIds: ReadonlySet<string>,
  relationshipIds: ReadonlySet<string>,
  renderablePlaceIds: ReadonlySet<string>,
): readonly CanonicalOccurrence[] {
  const result: CanonicalOccurrence[] = [];

  for (const raw of input) {
    const id = text(raw.id);
    if (!id) continue;

    const participantContexts = (
      Array.isArray(raw.participantContexts) ? raw.participantContexts : []
    )
      .map((value) => {
        if (!isRecord(value)) return null;
        const participantId = text(value["entityId"]);
        if (!participantId || !entityIds.has(participantId)) return null;
        const representedEntityId = text(value["representedEntityId"]);
        const organizationId = text(value["organizationId"]);
        const roleType = text(value["roleType"]);
        return Object.freeze({
          entityId: entityId(participantId),
          ...(roleType ? { roleType } : {}),
          ...(representedEntityId && entityIds.has(representedEntityId)
            ? { representedEntityId: entityId(representedEntityId) }
            : {}),
          ...(organizationId && entityIds.has(organizationId)
            ? { organizationId: entityId(organizationId) }
            : {}),
        });
      })
      .filter((value): value is CanonicalOccurrenceParticipant => value !== null);

    const linkedRelationshipIds = stringList(raw.relationshipIds)
      .filter((id) => relationshipIds.has(id))
      .map(relationshipId);

    const rawPlaceId = text(raw.placeId);
    if (!renderablePlaceIds.has(rawPlaceId) && participantContexts.length === 0 && linkedRelationshipIds.length === 0) continue;
    const attributes = isRecord(raw.attributes)
      ? Object.freeze({ ...raw.attributes })
      : Object.freeze({});
    result.push(
      Object.freeze({
        id: occurrenceId(id),
        ...(text(raw.title) ? { title: text(raw.title) } : {}),
        ...(text(raw.occurrenceType) ? { occurrenceType: text(raw.occurrenceType) } : {}),
        time: canonicalTime(raw.time),
        ...(rawPlaceId && renderablePlaceIds.has(rawPlaceId)
          ? { placeId: placeId(rawPlaceId) }
          : {}),
        participantContexts: Object.freeze(participantContexts),
        relationshipIds: Object.freeze(linkedRelationshipIds),
        sourceIds: Object.freeze([]),
        confidence: confidence(raw.confidence),
        attributes,
      }),
    );
  }

  return Object.freeze(
    result.sort((left, right) => String(left.id).localeCompare(String(right.id))),
  );
}

export class WorldProjectionView {
  readonly #runtime: WorldProjectionRuntime;

  #relationships: readonly CanonicalRelationship[] = Object.freeze([]);
  #relationshipById = new Map<RelationshipId, CanonicalRelationship>();
  #occurrences: readonly CanonicalOccurrence[] = Object.freeze([]);
  #occurrenceByStringId = new Map<string, CanonicalOccurrence>();
  #spatialAnchors = new SpatialAnchorIndex([], []);
  #temporalIndex: TemporalOccurrenceIndex<CanonicalProjectedOccurrence> =
    createTemporalOccurrenceIndex<CanonicalProjectedOccurrence>([]);
  #timedById: ReadonlyMap<string, CanonicalProjectedOccurrence> = new Map();
  #timelessIds: readonly CanonicalOccurrenceId[] = Object.freeze([]);
  #viewport: WorldTemporalWindow | null = null;
  #sharedActiveIds: readonly string[] | null = null;
  #previewProjection: WorldProjection | null = null;
  #prepared: {
    readonly viewport: WorldViewViewport;
    readonly focusId: string | null;
    readonly result: WorldWindowProjection;
  } | null = null;
  #focusId: string | null = null;
  #focusFraming: WorldFocusFraming | undefined;
  #pickedIds: readonly CanonicalOccurrenceId[] = Object.freeze([]);
  #presentationMode = false;
  #entityIds = new Set<string>();
  #entityPresentation = new Map<EntityId, WorldEntityPresentation>();
  #nodeSemanticStyleByRelationshipId = new Map<RelationshipId, OccurrenceNodeSemanticStyle>();
  #placeIds = new Set<string>();
  #itemIds = new Set<string>();
  #relationshipIdsByItem = new Map<string, readonly RelationshipId[]>();

  constructor(runtime: WorldProjectionRuntime) {
    this.#runtime = runtime;
  }

  setModel(model: WorldViewModel): void {
    this.#prepared = null;
    const entities = Array.isArray(model.entities) ? model.entities : [];
    const places = canonicalPlaces(Array.isArray(model.places) ? model.places : []);

    this.#entityIds = new Set(entities.map((entity) => text(entity.id)).filter(Boolean));
    this.#entityPresentation = new Map(
      entities
        .map((entity) => {
          const id = text(entity.id);
          if (!id) return null;
          const label = text(entity.name);
          const kind = text(entity.type);
          const style = isRecord(entity.attributes) ? entity.attributes.style : undefined;
          return [
            entityId(id),
            Object.freeze({
              ...(label ? { label } : {}),
              ...(kind ? { kind } : {}),
              ...(isRecord(style) ? { style: Object.freeze({ ...style }) } : {}),
            }),
          ] as const;
        })
        .filter((entry): entry is readonly [EntityId, WorldEntityPresentation] => entry !== null),
    );
    this.#placeIds = new Set(places.map((place) => String(place.id)));
    this.#itemIds = new Set((model.items ?? []).map((item) => text(item.id)).filter(Boolean));

    const { nodeSemanticStyleByRelationshipId } =
      relationshipOccurrenceSemanticStyles(
        Array.isArray(model.categories) ? model.categories : [],
        Array.isArray(model.items) ? model.items : [],
        Array.isArray(model.relationships) ? model.relationships : [],
      );
    this.#nodeSemanticStyleByRelationshipId = nodeSemanticStyleByRelationshipId;

    const relationshipIdsByItem = new Map<string, RelationshipId[]>();
    for (const raw of Array.isArray(model.relationships) ? model.relationships : []) {
      const rawId = text(raw.id);
      if (!rawId || !Array.isArray(raw.itemIds)) continue;
      const canonicalId = relationshipId(rawId);
      for (const rawItemId of raw.itemIds) {
        const itemId = text(rawItemId);
        if (!itemId) continue;
        const ids = relationshipIdsByItem.get(itemId) ?? [];
        ids.push(canonicalId);
        relationshipIdsByItem.set(itemId, ids);
      }
    }
    this.#relationshipIdsByItem = new Map(
      [...relationshipIdsByItem].map(
        ([itemId, ids]) =>
          [
            itemId,
            Object.freeze(
              [...new Set(ids)].sort((left, right) => String(left).localeCompare(String(right))),
            ),
          ] as const,
      ),
    );

    this.#relationships = canonicalRelationships(
      Array.isArray(model.relationships) ? model.relationships : [],
      this.#entityIds,
      this.#placeIds,
    );
    this.#relationshipById = new Map(
      this.#relationships.map((relationship) => [relationship.id, relationship] as const),
    );
    this.#occurrences = canonicalOccurrences(
      Array.isArray(model.occurrences) ? model.occurrences : [],
      this.#entityIds,
      new Set(this.#relationships.map((relationship) => String(relationship.id))),
      this.#placeIds,
    );
    this.#occurrenceByStringId = new Map(
      this.#occurrences.map((occurrence) => [String(occurrence.id), occurrence] as const),
    );
    this.#pickedIds = Object.freeze(this.#pickedIds.filter((id) =>
      this.#occurrenceByStringId.has(String(id)) || this.#relationshipById.has(relationshipId(String(id))),
    ));
    this.#spatialAnchors = new SpatialAnchorIndex(places, this.#relationships, this.#occurrences);

    const projected = projectCanonicalOccurrences(
      {
        schemaVersion: 3,
        entities: [],
        relationships: this.#relationships,
        occurrences: this.#occurrences,
      },
      (endpoint) => TimelineTemporal.sortKey(endpoint),
    );
    this.#temporalIndex = createTemporalOccurrenceIndex(projected);
    this.#timedById = new Map(
      projected.map((occurrence) => [String(occurrence.id), occurrence] as const),
    );

    const groupedRelationshipIds = new Set(
      this.#occurrences.flatMap((occurrence) => occurrence.relationshipIds.map((id) => String(id))),
    );
    const projectedIds = new Set(projected.map((occurrence) => String(occurrence.id)));
    const timelessStandaloneIds = this.#occurrences
      .filter(
        (occurrence) =>
          !projectedIds.has(String(occurrence.id)) &&
          occurrence.time === null &&
          !occurrence.relationshipIds.some((id) => projectedIds.has(String(id))),
      )
      .map((occurrence) => occurrence.id);
    this.#timelessIds = Object.freeze(
      [
        ...timelessStandaloneIds,
        ...this.#relationships
          .filter(
            (relationship) =>
              relationship.time === null && !groupedRelationshipIds.has(String(relationship.id)),
          )
          .map((relationship) => relationship.id),
      ].sort((left, right) => String(left).localeCompare(String(right))),
    );
    this.#render();
  }

  /** Displays the active set during a gesture while the force scene stays settled. */
  previewWindow(viewport: WorldViewViewport | null): void {
    const next =
      viewport && Number.isFinite(viewport.start) && Number.isFinite(viewport.end)
        ? Object.freeze({ start: viewport.start, end: viewport.end })
        : null;
    if (next) this.#runtime.setTemporalWindow(next);
    if (!this.#runtime.previewProjection) return;

    const activeIds = Array.isArray(viewport?.activeOccurrenceIds)
      ? Object.freeze(viewport.activeOccurrenceIds.map(String))
      : null;
    const prepared = this.#prepared;
    const result =
      prepared && prepared.focusId === this.#focusId && sameWorldWindow(prepared.viewport, viewport)
        ? prepared.result
        : this.#projectionFor(next, activeIds);
    if (result.projection === this.#previewProjection) return;
    this.#previewProjection = result.projection;
    this.#runtime.previewProjection(result.projection);
  }

  /** Builds the next known target without changing the displayed window or force scene. */
  prepareWindow(viewport: WorldViewViewport, focusId = this.#focusId): void {
    if (this.#prepared?.focusId === focusId && sameWorldWindow(this.#prepared.viewport, viewport))
      return;
    this.#prepared = {
      viewport,
      focusId,
      result: this.#projectionFor(viewport, viewport.activeOccurrenceIds ?? null, focusId),
    };
  }

  /** Settles the shared window and skips redundant commits when no preview intervened. */
  setWindow(viewport: WorldViewViewport | null): boolean {
    const next =
      viewport && Number.isFinite(viewport.start) && Number.isFinite(viewport.end)
        ? Object.freeze({ start: viewport.start, end: viewport.end })
        : null;
    const nextActiveIds = Array.isArray(viewport?.activeOccurrenceIds)
      ? Object.freeze(viewport.activeOccurrenceIds.map(String))
      : null;
    const previous = this.#viewport;
    const previousActiveIds = this.#sharedActiveIds;
    if (
      !this.#previewProjection &&
      previous?.start === next?.start &&
      previous?.end === next?.end &&
      (previousActiveIds === nextActiveIds ||
        (previousActiveIds !== null &&
          nextActiveIds !== null &&
          previousActiveIds.length === nextActiveIds.length &&
          previousActiveIds.every((id, index) => id === nextActiveIds[index])))
    ) {
      return false;
    }
    this.#viewport = next;
    this.#sharedActiveIds = nextActiveIds;
    this.#render(true);
    return true;
  }

  setFocus(id: string | number | null, framing?: WorldFocusFraming): boolean {
    const next = id === null || id === undefined ? null : String(id);
    if (next === this.#focusId && framing === this.#focusFraming) return false;
    this.#focusFraming = framing;
    const previousContextual = this.#contextRelationships(this.#focusId) !== undefined;
    this.#focusId = next;
    if (!next) this.#runtime.clearFocus?.();
    if (previousContextual || this.#contextRelationships(next) !== undefined) {
      this.#render(true, next !== null);
      return true;
    }
    this.#focusCurrent();
    return false;
  }

  #contextRelationships(id: string | null): readonly RelationshipId[] | undefined {
    if (!id) return undefined;
    const occurrence = this.#occurrenceByStringId.get(id);
    if (occurrence) return occurrence.relationshipIds;
    const linked = this.#relationshipIdsByItem.get(id);
    if (linked) return linked.filter((relationship) => this.#relationshipById.has(relationship));
    const relationship = relationshipId(id);
    if (this.#relationshipById.has(relationship)) return [relationship];
    return this.#itemIds.has(id) ? [] : undefined;
  }

  /**
   * Events the reader picked one by one. While any is picked the map shows exactly those events'
   * nodes and edges, wherever they sit in time, instead of the window's activation. Ids the model
   * does not know are ignored.
   */
  setPicked(ids: readonly string[]): void {
    const known = ids
      .map((id): CanonicalOccurrenceId | null => {
        const standalone = this.#occurrenceByStringId.get(String(id));
        if (standalone) return standalone.id;
        const relationship = relationshipId(String(id));
        return this.#relationshipById.has(relationship) ? relationship : null;
      })
      .filter((id): id is CanonicalOccurrenceId => id !== null);
    const next = Object.freeze([...new Set(known)].sort());
    const same =
      next.length === this.#pickedIds.length && next.every((id, index) => id === this.#pickedIds[index]);
    if (same) return;
    this.#pickedIds = next;
    this.#prepared = null;
    this.#render();
  }

  setPresentationMode(active: boolean): void {
    this.#presentationMode = Boolean(active);
  }

  hasContext(): boolean {
    const projection = this.#runtime.getRenderProjection();
    if (!this.#focusId || !projection) return false;
    if (this.#relationshipIdsByItem.has(this.#focusId)) {
      return projection.instances.length > 0 && projection.edges.length > 0;
    }
    return (
      projection.edges.some((edge) => String(edge.id) === this.#focusId) ||
      projection.instances.some(
        (instance) =>
          String(instance.canonicalId) === this.#focusId ||
          instance.occurrenceIds?.some((id) => String(id) === this.#focusId),
      )
    );
  }

  fitContext(): boolean {
    if (!this.hasContext()) return false;
    return this.#runtime.fitToContent();
  }

  zoomContext(): boolean {
    if (!this.hasContext()) return false;
    return this.#runtime.zoomToContent();
  }

  refreshLayout(): void {
    this.#runtime.refresh();
  }

  isPresentationMode(): boolean {
    return this.#presentationMode;
  }

  destroy(): void {
    this.#runtime.destroy();
  }

  #projectionFor(
    viewport: WorldTemporalWindow | null,
    sharedActiveIds: readonly string[] | null,
    focusId = this.#focusId,
  ): WorldWindowProjection {
    const base = sharedActiveIds
      ? this.#sharedActivation(sharedActiveIds, viewport)
      : this.#standaloneActivation(viewport);
    const contextualIds = this.#contextRelationships(focusId);
    const contextualOccurrence = focusId ? this.#occurrenceByStringId.get(focusId) : undefined;
    const picked = this.#pickedIds.length > 0;
    const activeIds: readonly CanonicalOccurrenceId[] = picked
      ? this.#pickedIds
      : contextualOccurrence
        ? Object.freeze([contextualOccurrence.id])
        : contextualIds ?? base.activeIds;
    const isolated = picked || contextualIds !== undefined;
    const weights =
      isolated
        ? new Map(activeIds.map((id) => [id, base.weights.get(id) ?? 1] as const))
        : base.weights;
    const pickedRelationshipIds = picked
      ? Object.freeze(
          [
            ...new Set(
              this.#pickedIds.flatMap((id) => {
                const standalone = this.#occurrenceByStringId.get(String(id));
                return standalone ? [...standalone.relationshipIds] : [id as RelationshipId];
              }),
            ),
          ].filter((id) => this.#relationshipById.has(id)),
        )
      : undefined;

    const visualWeights = isolated ? undefined : new Map(activeIds.map((id) => {
      const attributes = this.#occurrenceByStringId.get(String(id))?.attributes ??
        this.#relationshipById.get(id as RelationshipId)?.attributes;
      const significance = attributes?.["significance"];
      const weight = typeof significance === "number" && Number.isFinite(significance)
        ? Math.min(5, Math.max(1, significance)) / 5
        : 0.6;
      return [id, weight] as const;
    }));

    return Object.freeze({
      projection: projectCanonicalWorldOccurrences(
        {
          relationships: this.#relationships,
          occurrences: this.#occurrences,
        },
        activeIds,
        this.#spatialAnchors,
        {
          entityPresentation: this.#entityPresentationFor(
            activeIds,
            pickedRelationshipIds ?? contextualIds,
          ),
          temporalWeights: weights,
          ...(visualWeights ? { visualWeights } : {}),
          relationshipNodesOnly: true,
        },
      ),
      contextualIds: pickedRelationshipIds ?? contextualIds,
    });
  }

  #render(temporal = false, focusChanged = !temporal): void {
    const prepared = this.#prepared;
    const viewport = this.#viewport && {
      ...this.#viewport,
      ...(this.#sharedActiveIds ? { activeOccurrenceIds: this.#sharedActiveIds } : {}),
    };
    const settlesPrepared =
      !focusChanged &&
      prepared?.focusId === this.#focusId &&
      sameWorldWindow(prepared.viewport, viewport);
    const matchesPrepared =
      prepared && prepared.focusId === this.#focusId && (settlesPrepared || focusChanged);
    const { projection, contextualIds } = matchesPrepared
      ? prepared.result
      : this.#projectionFor(this.#viewport, this.#sharedActiveIds);
    if (settlesPrepared) this.#prepared = null;
    this.#previewProjection = null;
    this.#runtime.setProjection(projection, temporal);
    this.#runtime.setContextRelationships?.(contextualIds ?? Object.freeze([]));
    if (this.#viewport) this.#runtime.setTemporalWindow(this.#viewport);
    // Explicit navigation can resize the map before its destination settles.
    // Ordinary scrubbing keeps the camera under the reader's control.
    if (focusChanged || settlesPrepared) this.#focusCurrent();
  }

  #entityPresentationFor(
    activeIds: readonly CanonicalOccurrenceId[],
    contextualIds: readonly RelationshipId[] | undefined,
  ): ReadonlyMap<EntityId, WorldEntityPresentation> {
    const contextualSet = new Set(contextualIds ?? []);
    const contextualStyles = new Map<EntityId, OccurrenceNodeSemanticStyle | null>();
    const ambientStyles = new Map<EntityId, OccurrenceNodeSemanticStyle | null>();

    for (const id of activeIds) {
      const standalone = this.#occurrenceByStringId.get(String(id));
      const relationshipIds = standalone
        ? standalone.relationshipIds
        : this.#relationshipById.has(id as RelationshipId)
          ? [id as RelationshipId]
          : [];
      for (const relationshipId of relationshipIds) {
        const semanticStyle = this.#nodeSemanticStyleByRelationshipId.get(relationshipId);
        if (!semanticStyle) continue;
        const relationship = this.#relationshipById.get(relationshipId);
        if (!relationship) continue;
        const target = contextualSet.has(relationshipId) ? contextualStyles : ambientStyles;
        for (const entity of [relationship.subjectId, relationship.objectId]) {
          addSemanticStyleConsensus(target, entity, semanticStyle);
        }
      }
    }

    if (contextualStyles.size === 0 && ambientStyles.size === 0) {
      return this.#entityPresentation;
    }

    const result = new Map<EntityId, WorldEntityPresentation>();
    for (const [id, presentation] of this.#entityPresentation) {
      // Focused occurrence semantics outrank ambient context. Conflicts
      // deliberately resolve to null so the entity falls back to authored/type
      // presentation instead of choosing an arbitrary active occurrence hue.
      const inherited = contextualStyles.has(id) ? contextualStyles.get(id) : ambientStyles.get(id);
      if (!inherited) {
        result.set(id, presentation);
        continue;
      }
      const authored = presentation.style ?? {};
      const style = mergeOccurrenceNodeSemanticStyle(authored, inherited);
      result.set(id, Object.freeze({ ...presentation, style }));
    }
    return result;
  }

  #sharedActivation(
    ids: readonly string[],
    viewport: WorldTemporalWindow | null = this.#viewport,
  ): {
    readonly activeIds: readonly CanonicalOccurrenceId[];
    readonly weights: ReadonlyMap<CanonicalOccurrenceId, number>;
  } {
    const activeIds = Object.freeze(
      ids
        .map((id): CanonicalOccurrenceId | null => {
          const standalone = this.#occurrenceByStringId.get(id);
          if (standalone) return standalone.id;
          const relationship = relationshipId(id);
          return this.#relationshipById.has(relationship) ? relationship : null;
        })
        .filter((id): id is CanonicalOccurrenceId => id !== null),
    );
    const weights = new Map<CanonicalOccurrenceId, number>();
    for (const id of activeIds) {
      const occurrence = this.#timedById.get(String(id));
      // Weight is presentation emphasis only; it never gates membership, so an
      // occurrence the shared set activates keeps a visible floor weight.
      const weight =
        occurrence && viewport ? occurrenceViewportWeight(occurrence, { time: viewport }) : 1;
      weights.set(id, weight > 0 ? weight : 1);
    }
    return { activeIds, weights };
  }

  #standaloneActivation(viewport: WorldTemporalWindow | null = this.#viewport): {
    readonly activeIds: readonly CanonicalOccurrenceId[];
    readonly weights: ReadonlyMap<CanonicalOccurrenceId, number>;
  } {
    const activeTimed = viewport
      ? this.#temporalIndex.query({ time: viewport })
      : this.#temporalIndex.query({
          time: { start: Number.NEGATIVE_INFINITY, end: Number.POSITIVE_INFINITY },
        });

    const activeIds = Object.freeze<CanonicalOccurrenceId[]>([
      ...activeTimed.map((occurrence) => occurrence.id),
      ...this.#timelessIds,
    ]);

    const weights = new Map<CanonicalOccurrenceId, number>();
    if (viewport) {
      for (const occurrence of activeTimed) {
        weights.set(occurrence.id, occurrenceViewportWeight(occurrence, { time: viewport }));
      }
    }
    for (const id of this.#timelessIds) weights.set(id, 1);
    return { activeIds, weights };
  }

  #focusCurrent(): void {
    if (!this.#focusId) return;

    if (this.#entityIds.has(this.#focusId)) {
      this.#runtime.focusEntity(entityId(this.#focusId), this.#focusFraming);
      return;
    }
    if (this.#placeIds.has(this.#focusId)) {
      this.#runtime.focusPlace(placeId(this.#focusId), this.#focusFraming);
      return;
    }
    const standalone = this.#occurrenceByStringId.get(this.#focusId);
    if (standalone) {
      if (standalone.relationshipIds.length > 0) {
        this.#runtime.focusOccurrence(standalone.id, this.#focusFraming);
      } else if (standalone.placeId) {
        this.#runtime.focusPlace(standalone.placeId, this.#focusFraming);
      }
      return;
    }

    const focusedRelationshipId = relationshipId(this.#focusId);
    if (this.#relationshipById.has(focusedRelationshipId)) {
      this.#runtime.focusOccurrence(focusedRelationshipId, this.#focusFraming);
    }
  }
}
