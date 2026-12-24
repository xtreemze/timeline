import type { CanonicalOccurrenceId, EntityId, RelationshipId } from "../domain/ids.ts";
import { type CanonicalOccurrence, occurrenceParticipantEntityIds } from "../domain/occurrence.ts";
import type { CanonicalProject } from "../domain/project.ts";
import type { CanonicalRelationship } from "../domain/relationship.ts";
import { relationshipDisplayLabel } from "../presentation/relationship-label.ts";
import type { SpatialAnchorIndex } from "./spatial-anchor-index.ts";
import {
  createProjectedWorldEdge,
  createProjectedWorldInstance,
  createWorldProjection,
  type ProjectedWorldEdge,
  type ProjectedWorldInstance,
  type SpatialAnchor,
  type WorldInstanceId,
  type WorldProjectedParticipation,
  type WorldProjection,
  worldInstanceId,
} from "./world-projection.ts";

export interface WorldEntityPresentation {
  readonly label?: string;
  readonly kind?: string;
  readonly style?: Readonly<Record<string, unknown>>;
}

export interface WorldOccurrenceProjectionOptions<Id extends string = CanonicalOccurrenceId> {
  readonly entityPresentation?: ReadonlyMap<EntityId, WorldEntityPresentation>;
  readonly temporalWeights?: ReadonlyMap<Id, number>;
  readonly visualWeights?: ReadonlyMap<Id, number>;
  readonly retainedOccurrenceIds?: ReadonlySet<Id>;
  readonly relationshipNodesOnly?: boolean;
}

function relationshipStyle(
  relationship: CanonicalRelationship,
): Readonly<Record<string, unknown>> | undefined {
  const style = relationship.attributes?.["style"];
  return typeof style === "object" && style !== null && !Array.isArray(style)
    ? (style as Readonly<Record<string, unknown>>)
    : undefined;
}

/**
 * Render identity follows canonical entity identity. An entity is represented
 * by exactly one world node even when active occurrences connect it to several
 * places. Those spatial contexts become multiple anchors on that one node
 * rather than cloned entity instances.
 */
function canonicalWorldInstanceId(canonicalId: EntityId): WorldInstanceId {
  return worldInstanceId(canonicalId);
}

interface WorldInstanceAccumulator {
  readonly id: WorldInstanceId;
  readonly canonicalId: EntityId;
  readonly presentation?: WorldEntityPresentation;
  readonly geographicAnchors: SpatialAnchor[];
  readonly occurrenceIds: CanonicalOccurrenceId[];
  readonly participations: WorldProjectedParticipation[];
  temporalWeight: number;
  visualWeight: number;
  retained: boolean;
}

function mergeGeographicAnchors(target: SpatialAnchor[], incoming: readonly SpatialAnchor[]): void {
  for (const anchor of incoming) {
    const existingIndex = target.findIndex((candidate) => candidate.placeId === anchor.placeId);
    if (existingIndex < 0) {
      target.push(anchor);
      continue;
    }

    const existing = target[existingIndex];
    if (!existing) continue;
    const existingCertainty = existing.certainty ?? -1;
    const incomingCertainty = anchor.certainty ?? -1;
    if (
      anchor.influence > existing.influence ||
      (anchor.influence === existing.influence && incomingCertainty > existingCertainty)
    ) {
      target[existingIndex] = anchor;
    }
  }
}

function accumulateInstance(
  instances: Map<WorldInstanceId, WorldInstanceAccumulator>,
  canonicalId: EntityId,
  occurrenceId: CanonicalOccurrenceId,
  geographicAnchors: readonly SpatialAnchor[],
  temporalWeight: number,
  visualWeight: number,
  retained: boolean,
  presentation: WorldEntityPresentation | undefined,
  participations: readonly WorldProjectedParticipation[] = Object.freeze([]),
): WorldInstanceId {
  const id = canonicalWorldInstanceId(canonicalId);
  const existing = instances.get(id);
  if (existing) {
    if (!existing.occurrenceIds.includes(occurrenceId)) {
      existing.occurrenceIds.push(occurrenceId);
    }
    mergeGeographicAnchors(existing.geographicAnchors, geographicAnchors);
    for (const participation of participations) {
      if (
        !existing.participations.some(
          (candidate) =>
            candidate.occurrenceId === participation.occurrenceId &&
            candidate.participantEntityId === participation.participantEntityId &&
            candidate.roleType === participation.roleType &&
            candidate.representedEntityId === participation.representedEntityId &&
            candidate.organizationId === participation.organizationId,
        )
      ) {
        existing.participations.push(participation);
      }
    }
    existing.temporalWeight = Math.max(existing.temporalWeight, temporalWeight);
    existing.visualWeight = Math.max(existing.visualWeight, visualWeight);
    existing.retained ||= retained;
    return id;
  }

  instances.set(id, {
    id,
    canonicalId,
    ...(presentation ? { presentation } : {}),
    geographicAnchors: [...geographicAnchors],
    occurrenceIds: [occurrenceId],
    participations: [...participations],
    temporalWeight,
    visualWeight,
    retained,
  });
  return id;
}

export function projectCanonicalWorldOccurrences(
  project: Pick<CanonicalProject, "relationships" | "occurrences">,
  activeOccurrenceIds: readonly CanonicalOccurrenceId[],
  spatialAnchors: SpatialAnchorIndex,
  options: WorldOccurrenceProjectionOptions<CanonicalOccurrenceId> = {},
): WorldProjection {
  return createWorldOccurrenceProjector(project, spatialAnchors)(activeOccurrenceIds, options);
}

/** Prepare lookup tables once for the lifetime of an immutable canonical model. */
export function createWorldOccurrenceProjector(
  project: Pick<CanonicalProject, "relationships" | "occurrences">,
  spatialAnchors: SpatialAnchorIndex,
): (
  activeOccurrenceIds: readonly CanonicalOccurrenceId[],
  options?: WorldOccurrenceProjectionOptions<CanonicalOccurrenceId>,
) => WorldProjection {
  const { relationships } = project;
  const relationshipsById = new Map<RelationshipId, CanonicalRelationship>();
  for (const relationship of relationships) {
    if (relationshipsById.has(relationship.id)) {
      throw new Error(`Duplicate relationship ID: ${String(relationship.id)}`);
    }
    relationshipsById.set(relationship.id, relationship);
  }

  const occurrencesById = new Map(
    (project.occurrences ?? []).map((occurrence) => [String(occurrence.id), occurrence] as const),
  );
  const lookup = { relationships, relationshipsById, occurrencesById };
  return (activeOccurrenceIds, options = {}) =>
    projectIndexedWorldOccurrences(lookup, activeOccurrenceIds, spatialAnchors, options);
}

function projectIndexedWorldOccurrences(
  {
    relationships,
    relationshipsById,
    occurrencesById,
  }: {
    readonly relationships: readonly CanonicalRelationship[];
    readonly relationshipsById: ReadonlyMap<RelationshipId, CanonicalRelationship>;
    readonly occurrencesById: ReadonlyMap<string, CanonicalOccurrence>;
  },
  activeOccurrenceIds: readonly CanonicalOccurrenceId[],
  spatialAnchors: SpatialAnchorIndex,
  options: WorldOccurrenceProjectionOptions<CanonicalOccurrenceId>,
): WorldProjection {
  const instancesById = new Map<WorldInstanceId, WorldInstanceAccumulator>();
  const edgesById = new Map<RelationshipId, ProjectedWorldEdge>();
  const placeAnchors: SpatialAnchor[] = [];

  const activeIds = [...new Set(activeOccurrenceIds)].sort((left, right) =>
    String(left).localeCompare(String(right)),
  );

  for (const occurrenceId of activeIds) {
    const standalone = occurrencesById.get(String(occurrenceId));
    const relationship = relationshipsById.get(occurrenceId as RelationshipId);
    if (!(standalone || relationship)) {
      throw new Error(`Active occurrence ${String(occurrenceId)} is not canonical.`);
    }

    const temporalWeight = options.temporalWeights?.get(occurrenceId) ?? 1;
    const visualWeight = options.visualWeights?.get(occurrenceId) ?? 1;
    const retained = options.retainedOccurrenceIds?.has(occurrenceId) ?? false;
    const anchor = spatialAnchors.anchorForOccurrence(occurrenceId);
    const geographicAnchors = anchor ? Object.freeze([anchor]) : Object.freeze([]);

    const relationshipIds = standalone
      ? standalone.relationshipIds
      : relationship
        ? Object.freeze([relationship.id])
        : Object.freeze([]);
    const entityIds = new Set(
      standalone && !options.relationshipNodesOnly
        ? occurrenceParticipantEntityIds(standalone, relationships)
        : [],
    );
    const edgeRelationships = relationshipIds.map((id) => {
      const edgeRelationship = relationshipsById.get(id);
      if (!edgeRelationship) {
        throw new Error(
          `Canonical occurrence ${String(occurrenceId)} references missing relationship ${String(id)}.`,
        );
      }
      entityIds.add(edgeRelationship.subjectId);
      entityIds.add(edgeRelationship.objectId);
      return edgeRelationship;
    });
    if (entityIds.size === 0 && anchor) mergeGeographicAnchors(placeAnchors, [anchor]);

    for (const entity of entityIds) {
      accumulateInstance(
        instancesById,
        entity,
        occurrenceId,
        geographicAnchors,
        temporalWeight,
        visualWeight,
        retained,
        options.entityPresentation?.get(entity),
        standalone
          ? standalone.participantContexts
              .filter((participant) => participant.entityId === entity)
              .map((participant) =>
                Object.freeze({
                  occurrenceId,
                  participantEntityId: participant.entityId,
                  ...(participant.roleType ? { roleType: participant.roleType } : {}),
                  ...(participant.representedEntityId
                    ? { representedEntityId: participant.representedEntityId }
                    : {}),
                  ...(participant.organizationId
                    ? { organizationId: participant.organizationId }
                    : {}),
                }),
              )
          : Object.freeze([]),
      );
    }

    for (const edgeRelationship of edgeRelationships) {
      const sourceInstanceId = canonicalWorldInstanceId(edgeRelationship.subjectId);
      const targetInstanceId = canonicalWorldInstanceId(edgeRelationship.objectId);
      const existing = edgesById.get(edgeRelationship.id);
      const edgeTemporalWeight = Math.max(existing?.temporalWeight ?? 0, temporalWeight);
      const edgeRetained = Boolean(existing?.retained || retained);
      const style = relationshipStyle(edgeRelationship);
      const { predicate } = edgeRelationship;
      const label = relationshipDisplayLabel(edgeRelationship.attributes, predicate);
      edgesById.set(
        edgeRelationship.id,
        createProjectedWorldEdge({
          id: edgeRelationship.id,
          label,
          ...(label !== predicate ? { predicate } : {}),
          ...(style ? { style } : {}),
          sourceInstanceId,
          targetInstanceId,
          temporalWeight: edgeTemporalWeight,
          visible: true,
          retained: edgeRetained,
        }),
      );
    }
  }

  const instances: ProjectedWorldInstance[] = [...instancesById.values()].map((instance) => {
    const occurrenceIds = [...instance.occurrenceIds].sort((left, right) =>
      String(left).localeCompare(String(right)),
    );
    const geographicAnchors = [...instance.geographicAnchors].sort((left, right) =>
      String(left.placeId).localeCompare(String(right.placeId)),
    );
    const presentation = instance.presentation;
    return createProjectedWorldInstance({
      id: instance.id,
      canonicalId: instance.canonicalId,
      ...(presentation?.label ? { label: presentation.label } : {}),
      ...(presentation?.kind ? { kind: presentation.kind } : {}),
      ...(presentation?.style ? { style: presentation.style } : {}),
      ...(occurrenceIds.length === 1 ? { occurrenceId: occurrenceIds[0] } : {}),
      occurrenceIds,
      ...(instance.participations.length
        ? {
            participations: [...instance.participations].sort(
              (left, right) =>
                String(left.occurrenceId).localeCompare(String(right.occurrenceId)) ||
                String(left.participantEntityId).localeCompare(String(right.participantEntityId)) ||
                String(left.roleType ?? "").localeCompare(String(right.roleType ?? "")),
            ),
          }
        : {}),
      geographicAnchors,
      temporalWeight: instance.temporalWeight,
      visualWeight: instance.visualWeight,
      retained: instance.retained,
    });
  });

  return createWorldProjection({
    instances,
    edges: [...edgesById.values()],
    placeAnchors,
  });
}

/**
 * Compatibility adapter for relationship-only callers. New canonical paths
 * should call projectCanonicalWorldOccurrences so standalone occurrence IDs
 * survive temporal/spatial projection.
 */
export function projectWorldOccurrences(
  relationships: readonly CanonicalRelationship[],
  activeOccurrenceIds: readonly RelationshipId[],
  spatialAnchors: SpatialAnchorIndex,
  options: WorldOccurrenceProjectionOptions<RelationshipId> = {},
): WorldProjection {
  return projectCanonicalWorldOccurrences(
    { relationships, occurrences: [] },
    activeOccurrenceIds,
    spatialAnchors,
    options as WorldOccurrenceProjectionOptions<CanonicalOccurrenceId>,
  );
}
