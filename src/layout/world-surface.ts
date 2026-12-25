import type { CanonicalOccurrenceId, EntityId, PlaceId, RelationshipId } from "../domain/ids.ts";
import type { WorldInstanceId, WorldProjection } from "../projection/world-projection.ts";
import type { WorldProjectionDelta } from "../projection/world-projection-delta.ts";
import type { WorldRelationshipRouteHint } from "./world-force-simulation.ts";

export interface WorldTemporalWindow {
  readonly start: number;
  readonly end: number;
}

export interface WorldCameraState {
  readonly longitude: number;
  readonly latitude: number;
  readonly zoom: number;
  readonly bearing: number;
  readonly pitch: number;
}

/** Regional framing is reserved for automatic narrative navigation. */
export type WorldFocusFraming = "regional" | "detail";

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface WorldSpatialPosition {
  readonly longitude: number;
  readonly latitude: number;
  readonly altitudeMeters: number;
}

/**
 * Exact presentation state for one rendered entity at a projection boundary.
 * The position and presentation transform belong together: semantic offset
 * magnification and screen-space float must be inverted with the same values
 * that produced the visible frame.
 */
export interface WorldRenderContinuitySample {
  readonly position: WorldSpatialPosition;
  readonly offsetScale: number;
  readonly floatMeters: number;
}

export type WorldSelection =
  | { readonly kind: "entity"; readonly id: EntityId }
  | { readonly kind: "relationship"; readonly id: RelationshipId }
  | { readonly kind: "place"; readonly id: PlaceId };

export type WorldHit =
  | {
      readonly kind: "entity";
      readonly entityId: EntityId;
      readonly worldInstanceId: WorldInstanceId;
      readonly depth?: number;
    }
  | {
      readonly kind: "relationship";
      readonly relationshipId: RelationshipId;
      readonly depth?: number;
    }
  | {
      readonly kind: "place";
      readonly placeId: PlaceId;
      readonly depth?: number;
    }
  | {
      readonly kind: "background";
      readonly depth?: number;
    };

export interface WorldSurfaceCapabilities {
  readonly globe: boolean;
  readonly depthPicking: boolean;
  readonly directNodeDrag: boolean;
  readonly gpuFiltering: boolean;
  readonly localPrecisionMode: boolean;
}

export interface WorldSurface {
  setProjection(projection: WorldProjection, temporal?: boolean): void;
  /** Release presentation rows for relationships removed from the canonical model.
   * Inactive-but-still-authored relationships retain their stable row identities. */
  pruneRelationshipRows?(ids: ReadonlySet<RelationshipId>): void;
  /**
   * Presentation-only transient projection used while the timeline viewport is moving.
   * It must not become canonical/force ownership or trigger automatic reframing.
   */
  previewProjection?(projection: WorldProjection): void;
  applyProjectionDelta?(delta: WorldProjectionDelta): void;
  /** Re-frames an automatic camera on a newly committed projection. */
  refitCommittedProjection?(): void;
  /** Presentation-only local DAG routing hints; canonical topology stays in WorldProjection. */
  setRelationshipRoutes?(routes: readonly WorldRelationshipRouteHint[]): void;
  setTemporalWindow(range: WorldTemporalWindow): void;
  setSelection(selection: WorldSelection | null): void;
  /**
   * Presentation-only relationship context supplied by the active timeline event.
   * This must not mutate or impersonate canonical selection.
   */
  setContextRelationships?(ids: readonly RelationshipId[]): void;

  /**
   * Optional presentation snapshot for committed projection handoffs.
   * Implementations return the exact visible position together with the
   * presentation transform that produced it.
   */
  getTemporalRenderContinuity?(): ReadonlyMap<WorldInstanceId, WorldRenderContinuitySample>;
  getRenderedInstanceContinuity?(): ReadonlyMap<WorldInstanceId, WorldRenderContinuitySample>;

  /**
   * Keeps the captured presentation transform active while a committed
   * projection begins relaxing. Implementations may converge these overrides
   * toward their ordinary semantic presentation during subsequent layout
   * deltas, but the first committed frame must use the captured transform.
   */
  setProjectionHandoffPresentation?(
    samples: ReadonlyMap<WorldInstanceId, WorldRenderContinuitySample>,
  ): void;
  clearProjectionHandoffPresentation?(): void;

  /**
   * Legacy position-only snapshot retained for non-Deck surfaces. New
   * implementations should provide getRenderedInstanceContinuity.
   */
  getRenderedInstancePositions?(): ReadonlyMap<WorldInstanceId, WorldSpatialPosition>;

  getCamera(): WorldCameraState;
  setCamera(camera: WorldCameraState): void;

  clearFocus?(): void;
  focusEntity(id: EntityId, framing?: WorldFocusFraming): void;
  focusOccurrence(id: CanonicalOccurrenceId, framing?: WorldFocusFraming): void;
  focusPlace(id: PlaceId, framing?: WorldFocusFraming): void;
  /** Reframe the current projection without changing canonical selection. */
  fitToContent?(): void;
  /** Reframe then move one camera step closer to the current projection. */
  zoomToContent?(): void;

  project(position: WorldSpatialPosition): ScreenPoint | null;
  unproject(point: ScreenPoint, targetAltitudeMeters: number): WorldSpatialPosition | null;
  pick(point: ScreenPoint): WorldHit | null;
  getCapabilities(): WorldSurfaceCapabilities;

  refresh(): void;
  destroy(): void;
}

function finite(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new Error(`${label} must be finite.`);
  return value;
}

function normalizedBearing(value: number): number {
  const normalized = ((((value + 180) % 360) + 360) % 360) - 180;
  return Object.is(normalized, -0) ? 0 : normalized;
}

export function createWorldSpatialPosition(position: WorldSpatialPosition): WorldSpatialPosition {
  const longitude = finite(position.longitude, "World spatial longitude");
  const latitude = finite(position.latitude, "World spatial latitude");
  const altitudeMeters = finite(position.altitudeMeters, "World spatial altitude");

  if (longitude < -180 || longitude > 180) {
    throw new Error("World spatial longitude must be between -180 and 180.");
  }
  if (latitude < -90 || latitude > 90) {
    throw new Error("World spatial latitude must be between -90 and 90.");
  }

  return Object.freeze({ longitude, latitude, altitudeMeters });
}

export function createWorldTemporalWindow(range: WorldTemporalWindow): WorldTemporalWindow {
  const start = finite(range.start, "World temporal range start");
  const end = finite(range.end, "World temporal range end");
  if (end < start) {
    throw new Error("World temporal range end must be greater than or equal to start.");
  }
  return Object.freeze({ start, end });
}

export function createWorldCameraState(camera: WorldCameraState): WorldCameraState {
  const longitude = finite(camera.longitude, "World camera longitude");
  const latitude = finite(camera.latitude, "World camera latitude");
  const zoom = finite(camera.zoom, "World camera zoom");
  const pitch = finite(camera.pitch, "World camera pitch");

  if (longitude < -180 || longitude > 180) {
    throw new Error("World camera longitude must be between -180 and 180.");
  }
  if (latitude < -90 || latitude > 90) {
    throw new Error("World camera latitude must be between -90 and 90.");
  }
  if (zoom < 0) {
    throw new Error("World camera zoom must be non-negative.");
  }
  if (pitch < 0 || pitch >= 90) {
    throw new Error("World camera pitch must be between 0 and 90 degrees.");
  }

  return Object.freeze({
    longitude,
    latitude,
    zoom,
    bearing: normalizedBearing(finite(camera.bearing, "World camera bearing")),
    pitch,
  });
}

export function worldSelectionFromHit(hit: WorldHit | null): WorldSelection | null {
  if (!hit || hit.kind === "background") return null;
  if (hit.kind === "entity") {
    return Object.freeze({ kind: "entity", id: hit.entityId });
  }
  if (hit.kind === "relationship") {
    return Object.freeze({ kind: "relationship", id: hit.relationshipId });
  }
  return Object.freeze({ kind: "place", id: hit.placeId });
}
