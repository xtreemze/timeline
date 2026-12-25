import type {
  CanonicalOccurrenceId,
  EntityId,
  PlaceId,
  RelationshipId,
} from "../../src/domain/ids.ts";
import {
  surfaceActivationFromKeyboard,
  surfaceCursor,
} from "../../src/interaction/surface-input-policy.ts";
import type { WorldNodeDragPosition } from "../../src/interaction/world-node-drag-controller.ts";
import { resolveWorldNodeDragPosition } from "../../src/interaction/world-node-drag-geometry.ts";
import { worldPointerDragMayStart } from "../../src/interaction/world-pointer-policy.ts";
import {
  createWorldTouchDragArbiter,
  WORLD_TOUCH_HOLD_MS,
} from "../../src/interaction/world-touch-drag-arbiter.ts";
import { worldBillboardScale } from "../../src/layout/world-billboard-scale.ts";
import {
  COUNTRY_SCALE_MIN_FIT_ZOOM,
  densestRegionPositions,
  fitWorldCamera,
  globeOverviewCamera,
} from "../../src/layout/world-camera-fit.ts";
import {
  fanSharedMarkers,
  sharedSpots,
  type WorldFanMarker,
} from "../../src/layout/world-cluster-fan.ts";
import { splitByCapacity } from "../../src/layout/world-cluster-split.ts";
import {
  WORLD_CLUSTER_EDGE_RELEASE_MS,
  WORLD_CLUSTER_SETTLE_MS,
  WORLD_CLUSTER_ZOOM_HYSTERESIS,
  type WorldClusterLifecyclePhase,
  worldClusterMutesMembers,
  worldClusterShowsActiveEdges,
  worldClusterShowsMembers,
  worldClusterShowsReleasingEdges,
} from "../../src/layout/world-cluster-transition.ts";
import type { WorldRelationshipRouteHint } from "../../src/layout/world-force-simulation.ts";
import {
  resolveWorldLocalLayoutPosition,
  resolveWorldRenderPosition,
  type WorldRenderPosition,
  worldPrimarySpatialAnchor,
} from "../../src/layout/world-geographic-position.ts";
import {
  WORLD_DARK_PALETTE,
  WORLD_ENTITY_MIN_HIT_RADIUS_PX,
  WORLD_LIGHT_PALETTE,
  WORLD_MIN_VISIBLE_STROKE_PX,
  type WorldEdgeStyle,
  type WorldGraphPalette,
  type WorldNodeStyle,
  worldColorBytes,
  worldEdgeStyle,
  worldNodeFootprintRadiusPx,
  worldNodeSpacingRadiusPx,
  worldNodeStyle,
  worldNodeVisualFootprintRadiusPx,
  worldPlaceFootprintRadiusPx,
  worldPlaceStyle,
  worldPlaceVisualFootprintRadiusPx,
} from "../../src/layout/world-graph-style.ts";
import {
  frameWorldGroup,
  WORLD_GROUP_VIEW_INSETS_PX,
  WORLD_OPEN_GROUP_GAP_PX,
  worldSubgroupCapacity,
} from "../../src/layout/world-group-frame.ts";
import { chooseLabelSlot } from "../../src/layout/world-label-clearance.ts";
import {
  overviewClusterGroups,
  WORLD_OVERVIEW_MIN_CLUSTER_MEMBERS,
  WORLD_OVERVIEW_SUBGROUP_MAX_MEMBERS,
} from "../../src/layout/world-overview-clusters.ts";
import { spreadWorldPixels, worldSpreadBudgetPx } from "../../src/layout/world-screen-spread.ts";
import {
  directedEdgePathArrowhead,
  edgePathMidpoint,
  medianNearestPlaceMeters,
  relationshipEdgePath,
  representativeWorldNodeRadiusPx,
  selectPrioritizedLabels,
  typicalLocalOffsetMeters,
  WORLD_CLUSTER_MERGE_PX,
  WORLD_LOCAL_GRAPH_MAX_PLACE_SHARE,
  WORLD_LOCAL_GRAPH_RADIUS_PX,
  worldArrowLengthDegrees,
  worldArrowStrokeWidthPx,
  worldDenseRevealMinZoom,
  worldEntityFloatPx,
  worldFloatingGraphRadiusPx,
  worldLabelBudget,
  worldLabelTierFloor,
  worldLocalRadiusPx,
  worldNodeClearanceDegreesForRadius,
  worldPixelsToDegrees,
  worldPlaceClusterRadiusPx,
  worldPresentationOffsetScale,
  worldRequiredEdgeLabelCap,
  worldShowsOrdinaryPlaceLabels,
} from "../../src/layout/world-semantic-presentation.ts";
import {
  DEFAULT_WORLD_SPATIAL_MODE_POLICY,
  selectWorldSpatialMode,
  WORLD_CAMERA_MAX_ZOOM,
  WORLD_CAMERA_MIN_ZOOM,
  type WorldSpatialMode,
} from "../../src/layout/world-spatial-mode.ts";
import {
  createWorldCameraState,
  createWorldSpatialPosition,
  createWorldTemporalWindow,
  type ScreenPoint,
  type WorldCameraState,
  type WorldFocusFraming,
  type WorldHit,
  type WorldRenderContinuitySample,
  type WorldSelection,
  type WorldSpatialPosition,
  type WorldSurface,
  type WorldSurfaceCapabilities,
  type WorldTemporalWindow,
  worldSelectionFromHit,
} from "../../src/layout/world-surface.ts";
import { WorldTemporalVisibility } from "../../src/layout/world-temporal-visibility.ts";
import type {
  StoryPlaybackCamera,
  StoryPlaybackTrail,
} from "../../src/projection/story-playback-map.ts";
import type { RouteCoordinate, StoryRoute } from "../../src/projection/story-routes.ts";
import type {
  ProjectedWorldInstance,
  SpatialAnchor,
  WorldInstanceId,
  WorldPresentationStyle,
  WorldProjectedParticipation,
  WorldProjection,
} from "../../src/projection/world-projection.ts";
import {
  applyWorldProjectionDelta,
  type WorldProjectionDelta,
} from "../../src/projection/world-projection-delta.ts";
import { createIcon } from "../event-presentation.ts";
import { pulseHaptic, TimelineMotion } from "../timeline-motion.ts";
import {
  DECK_GRAPH_OPENED_EDGE_WIDTH_PX,
  deckGraphDirection,
  deckGraphEdgeAlpha,
  deckGraphLabel,
  deckGraphMarker,
  deckGraphMarkerAlpha,
  deckGraphPath,
} from "./deck-graph-layers.ts";
import { buildWorldAccessibleOutline, WorldAccessibleMirror } from "./world-accessible-mirror.ts";
import {
  clipWorldLines,
  type WorldBasemap,
  type WorldLineBounds,
  worldGraticule,
} from "./world-basemap.ts";
import { worldNodeMarker } from "./world-node-marker.ts";
import { WorldRenderTopologyIndex } from "./world-render-topology.ts";
import type { WorldRendererState } from "./world-renderer-health.ts";

/** Empty pixels kept between two marker edges by screen-space collision spacing. */
interface StoryRoutePath {
  readonly path: StoryRoute["paths"][number];
  readonly status: StoryRoute["status"];
}

const WORLD_NODE_SCREEN_GAP_PX = 6;

export const DECK_WORLD_LAYER_IDS = Object.freeze({
  places: "lum-world-places",
  placeIcons: "lum-world-place-icons",
  relationships: "lum-world-relationships",
  releasingRelationships: "lum-world-releasing-relationships",
  entities: "lum-world-entities",
  relationshipDirections: "lum-world-relationship-directions",
  labels: "lum-world-labels",
  clusterCounts: "lum-world-cluster-counts",
  groupLeaders: "lum-world-group-leaders",
  entityIcons: "lum-world-entity-icons",
  earth: "lum-world-earth",
  tethers: "lum-world-tethers",
  graticule: "lum-world-graticule",
  coastlines: "lum-world-coastlines",
  borders: "lum-world-borders",
  storyRoutes: "lum-world-story-routes",
  recordedJourneyTrail: "lum-world-recorded-journey-trail",
});

interface DeckRuntimeViewState {
  readonly longitude: number;
  readonly latitude: number;
  readonly zoom: number;
  readonly bearing?: number;
  readonly pitch?: number;
  readonly minZoom?: number;
  readonly maxZoom?: number;
}

interface DeckRuntimeInteractionState {
  readonly inTransition?: boolean;
  readonly isDragging?: boolean;
  readonly isPanning?: boolean;
  readonly isRotating?: boolean;
  readonly isZooming?: boolean;
}

function deckCameraInteractionActive(state: DeckRuntimeInteractionState | undefined): boolean {
  // deck.gl's generic isDragging flag is also raised for layer/object drags.
  // Treat only camera-specific controller state as camera ownership; otherwise
  // direct node dragging can suspend the force/readback loop that must move the
  // dragged node and its connected geometry.
  return (
    state?.inTransition === true ||
    state?.isPanning === true ||
    state?.isRotating === true ||
    state?.isZooming === true
  );
}

function deckViewStateStartsTransition(viewState: DeckRuntimeViewState): boolean {
  const duration = (viewState as DeckRuntimeViewState & { readonly transitionDuration?: unknown })
    .transitionDuration;
  return (
    duration === "auto" ||
    (typeof duration === "number" && Number.isFinite(duration) && duration > 0)
  );
}

export interface DeckRuntimePickingInfo {
  readonly object?: unknown;
  readonly layer?: { readonly id?: string };
  readonly x?: number;
  readonly y?: number;
}

interface DeckRuntimePointerEvent {
  readonly pointerId?: unknown;
  readonly srcEvent?: unknown;
  /** Marks the gesture handled so deck's controller does not also pan. */
  readonly stopPropagation?: () => void;
}

interface DoubleClickEvent {
  readonly offsetX?: unknown;
  readonly offsetY?: unknown;
  readonly sourceCapabilities?: unknown;
}

export interface DeckWorldCameraInteractionSink {
  setCameraInteractionActive(active: boolean): void;
}

export interface DeckWorldClusterForceSink {
  setClusteredPlaceIds(
    placeIds: readonly PlaceId[],
    detachedLinkPlaceIds?: readonly PlaceId[],
  ): void;
}

/** Measurable state of the last screen placement pass. */
export interface DeckWorldPlacementDiagnostics {
  readonly participants: number;
  readonly displaced: number;
  /** More markers were visible than one pass will place; the rest keep layout positions. */
  readonly capped: boolean;
  /** The pair-check budget ended the solve early (result still bounded). */
  readonly truncated: boolean;
  readonly iterations: number;
  readonly pairChecks: number;
}

export interface DeckWorldNodeDragSink {
  begin(pointerId: number, instanceId: WorldInstanceId, position: WorldNodeDragPosition): boolean;
  update(pointerId: number, position: WorldNodeDragPosition): boolean;
  release(pointerId: number): boolean;
  cancel(reason: "pointercancel" | "lostpointercapture"): void;
}

export interface DeckRuntimeViewport {
  project(coordinates: readonly number[]): readonly number[];
  unproject(
    pixels: readonly number[],
    options?: Readonly<Record<string, unknown>>,
  ): readonly number[];
}

export interface DeckRuntimeInstance {
  setProps(props: Readonly<Record<string, unknown>>): void;
  pickObject(options: Readonly<Record<string, unknown>>): DeckRuntimePickingInfo | null;
  pickObjectAsync?(
    options: Readonly<Record<string, unknown>>,
  ): Promise<DeckRuntimePickingInfo | null>;
  getViewports(rect?: Readonly<Record<string, number>>): readonly DeckRuntimeViewport[];
  redraw(force?: boolean): void;
  finalize(): void;
}

export interface DeckWorldRuntime {
  createGlobeView(props: Readonly<Record<string, unknown>>): unknown;
  createGlobeControllerType?(): unknown;
  createFlyToInterpolator?(): unknown;
  createMapControllerType?(): unknown;
  createOrthographicView?(props: Readonly<Record<string, unknown>>): unknown;
  createMapView?(props: Readonly<Record<string, unknown>>): unknown;
  createScatterplotLayer(props: Readonly<Record<string, unknown>>): unknown;
  createPathLayer(props: Readonly<Record<string, unknown>>): unknown;
  createPathDashExtension?(): unknown;
  createTextLayer?(props: Readonly<Record<string, unknown>>): unknown;
  createIconLayer?(props: Readonly<Record<string, unknown>>): unknown;
  createSolidPolygonLayer?(props: Readonly<Record<string, unknown>>): unknown;
  createCollisionFilterExtension?(): unknown;
  createDeck(props: Readonly<Record<string, unknown>>): DeckRuntimeInstance;
}

interface DeckWorldEntityDatum {
  readonly kind: "entity";
  readonly entityId: EntityId;
  readonly worldInstanceId: WorldInstanceId;
  readonly label?: string;
  readonly entityKind?: string;
  readonly position: WorldRenderPosition;
  readonly selected: boolean;
  /** Transient selection/hover neighborhood emphasis; never canonical state. */
  readonly emphasized: boolean;
  readonly visualWeight: number;
  readonly style?: WorldPresentationStyle;
}

interface DeckWorldRelationshipDatum {
  readonly kind: "relationship";
  readonly relationshipId: RelationshipId;
  readonly label?: string;
  readonly predicate?: string;
  readonly sourceInstanceId: WorldInstanceId;
  readonly targetInstanceId: WorldInstanceId;
  readonly sourceEntityId: EntityId;
  readonly targetEntityId: EntityId;
  readonly path: readonly WorldRenderPosition[];
  readonly selected: boolean;
  /** Incident to interaction context, or explicitly active from timeline event context. */
  readonly emphasized: boolean;
  readonly temporalWeight: number;
  readonly style?: WorldPresentationStyle;
}

/**
 * Stable renderer row used only to preserve deck.gl attribute identity across
 * temporal activation changes. Canonical relationship truth stays in
 * WorldProjection; the state map below owns the temporary presentation value.
 */
interface DeckWorldTemporalRelationshipDatum {
  readonly kind: "relationship";
  readonly relationshipId: RelationshipId;
  readonly selected: boolean;
  readonly emphasized: boolean;
}

interface DeckWorldTemporalRelationshipState {
  readonly edge: DeckWorldRelationshipDatum;
}

const WORLD_TEMPORAL_TRANSITION_LIMIT = 512;

interface DeckWorldTether {
  readonly worldInstanceId: WorldInstanceId;
  readonly path: readonly [WorldRenderPosition, WorldRenderPosition];
}

interface DeckWorldPlaceDatum {
  readonly kind: "place";
  readonly placeId: PlaceId;
  readonly label?: string;
  readonly position: WorldRenderPosition;
  readonly selected: boolean;
  readonly emphasized: boolean;
  readonly style?: WorldPresentationStyle;
}

/**
 * A world-space arrowhead on a rendered relationship. It carries the same
 * canonical relationship and directed source/target identity as the edge it
 * marks, so picking it resolves to that relationship.
 */
interface DeckWorldDirectionDatum {
  readonly kind: "relationship-direction";
  readonly relationshipId: RelationshipId;
  readonly sourceInstanceId: WorldInstanceId;
  readonly targetInstanceId: WorldInstanceId;
  readonly sourceEntityId: EntityId;
  readonly targetEntityId: EntityId;
  readonly edge: DeckWorldRelationshipDatum;
  readonly arrowLengthDegrees: number;
  readonly targetClearanceDegrees: number;
  readonly path: readonly [WorldRenderPosition, WorldRenderPosition, WorldRenderPosition];
  readonly selected: boolean;
}

type DeckWorldLabelDatum =
  | {
      readonly kind: "entity-label";
      readonly key: string;
      readonly entityId: EntityId;
      readonly worldInstanceId: WorldInstanceId;
      readonly text: string;
      readonly position: WorldRenderPosition;
      readonly emphasized: boolean;
      readonly pixelOffset?: readonly [number, number];
    }
  | {
      readonly kind: "place-label";
      readonly key: string;
      readonly placeId: PlaceId;
      readonly text: string;
      readonly position: WorldRenderPosition;
      readonly emphasized: boolean;
      readonly pixelOffset?: readonly [number, number];
    }
  | {
      readonly kind: "relationship-label";
      readonly key: string;
      readonly relationshipId: RelationshipId;
      readonly sourceInstanceId: WorldInstanceId;
      readonly targetInstanceId: WorldInstanceId;
      readonly text: string;
      readonly position: WorldRenderPosition;
      readonly emphasized: boolean;
      readonly pixelOffset?: readonly [number, number];
    }
  | {
      readonly kind: "cluster-label";
      readonly key: string;
      readonly clusterId: string;
      readonly placeIds: readonly PlaceId[];
      readonly memberEntityIds: readonly EntityId[];
      readonly memberCount: number;
      readonly text: string;
      readonly position: WorldRenderPosition;
      readonly emphasized: boolean;
      readonly pixelOffset?: readonly [number, number];
    };

export interface DeckWorldClusterMember {
  readonly entityId: EntityId;
  readonly worldInstanceId: WorldInstanceId;
}

/**
 * A screen-proximity grouping of entity datums at low zoom (issue #445
 * Priority 2 semantic LOD). `clusterMembers` always carries the full list of
 * canonical entity/instance ids the cluster represents, so picking a cluster
 * can still resolve back to real canonical entities rather than an opaque
 * blob.
 */
export interface DeckWorldClusterDatum {
  readonly kind: "cluster";
  readonly clusterId: string;
  readonly position: WorldRenderPosition;
  readonly clusterMembers: readonly DeckWorldClusterMember[];
  readonly placeIds?: readonly PlaceId[];
  readonly visualWeight: number;
}

export type DeckWorldEntityRenderDatum = DeckWorldEntityDatum | DeckWorldClusterDatum;

interface DeckWorldReleasingRelationshipSegment {
  readonly edge: DeckWorldRelationshipDatum;
  readonly path: readonly [WorldRenderPosition, WorldRenderPosition];
}

function releasingRelationshipSegments(
  edges: readonly DeckWorldRelationshipDatum[],
): readonly DeckWorldReleasingRelationshipSegment[] {
  const result: DeckWorldReleasingRelationshipSegment[] = [];
  for (const edge of edges) {
    for (let pointIndex = 0; pointIndex < edge.path.length - 1; pointIndex += 1) {
      const start = edge.path[pointIndex];
      const end = edge.path[pointIndex + 1];
      if (!start || !end) continue;
      const pieces = 12;
      for (let piece = 0; piece < pieces; piece += 2) {
        const at = (value: number): WorldRenderPosition => {
          const t = value / pieces;
          return Object.freeze([
            start[0] + (end[0] - start[0]) * t,
            start[1] + (end[1] - start[1]) * t,
            start[2] + (end[2] - start[2]) * t,
          ]) as WorldRenderPosition;
        };
        result.push(
          Object.freeze({
            edge,
            path: Object.freeze([at(piece), at(Math.min(pieces, piece + 1))]) as readonly [
              WorldRenderPosition,
              WorldRenderPosition,
            ],
          }),
        );
      }
    }
  }
  return Object.freeze(result);
}

/**
 * Default-node cluster threshold, calibrated around the authoritative 22px
 * screen-space entity footprint. The numeric threshold preserves the previous
 * production radius→zoom curve after removing the historical 16px reference.
 */
const EMPTY_INSTANCE_SET: ReadonlySet<WorldInstanceId> = new Set();
/** How many of the most significant members are named even where space is tight. */
const WORLD_LEADER_LABEL_COUNT = 3;
/** Marks the one marker that stands for several groups sharing a spot. */
const SPOT_ID_PREFIX = "spot:";
/** Room left in the middle of a split spot for the single markers that belong to it. */
const WORLD_SPOT_HUB_PX = 92;

export const CLUSTER_ZOOM_THRESHOLD = 4.709431618637297;
const WORLD_CLUSTER_REFERENCE_NODE_RADIUS_PX = WORLD_ENTITY_MIN_HIT_RADIUS_PX;
/** Preserve the established bounded threshold range while changing the reference radius. */
const WORLD_CLUSTER_MIN_ZOOM_THRESHOLD = 3.75;
const WORLD_CLUSTER_MAX_ZOOM_THRESHOLD = 5.75;
/** Bound cluster bubbles so membership does not linearly inflate overview geometry. */
const WORLD_CLUSTER_MARKER_MIN_RADIUS_PX = WORLD_ENTITY_MIN_HIT_RADIUS_PX;
const WORLD_CLUSTER_MARKER_MAX_RADIUS_PX = 38;
/** Clear neighboring markers by a stable screen-space gap in local packing estimates. */
const WORLD_CLUSTER_NODE_GAP_PX = 16;

function worldClusterMarkerRadiusPx(memberRadiusPx: number, memberCount: number): number {
  const radius = Number.isFinite(memberRadiusPx) && memberRadiusPx > 0 ? memberRadiusPx : 0;
  const count = Number.isFinite(memberCount) ? Math.max(1, memberCount) : 1;
  return Math.max(
    WORLD_CLUSTER_MARKER_MIN_RADIUS_PX,
    Math.min(WORLD_CLUSTER_MARKER_MAX_RADIUS_PX, radius + 6 + Math.log2(count) * 1.5),
  );
}
/** Arrow geometry is world-space, so refresh it on fine-grained zoom steps. */
const WORLD_SCREEN_SCALE_ZOOM_STEPS_PER_LEVEL = 32;
const WORLD_CAMERA_FACING_STEP_DEGREES = 0.1;

function screenScaleZoomStep(zoom: number): number {
  return Math.round(zoom * WORLD_SCREEN_SCALE_ZOOM_STEPS_PER_LEVEL);
}

function cameraFacingStep(camera: WorldCameraState): string {
  return [
    Math.round(camera.longitude / WORLD_CAMERA_FACING_STEP_DEGREES),
    Math.round(camera.latitude / WORLD_CAMERA_FACING_STEP_DEGREES),
  ].join(":");
}

export function clusterZoomThresholdForNodeRadius(nodeRadiusPx: number): number {
  const radius =
    Number.isFinite(nodeRadiusPx) && nodeRadiusPx > 0
      ? nodeRadiusPx
      : WORLD_CLUSTER_REFERENCE_NODE_RADIUS_PX;
  return Math.max(
    WORLD_CLUSTER_MIN_ZOOM_THRESHOLD,
    Math.min(
      WORLD_CLUSTER_MAX_ZOOM_THRESHOLD,
      CLUSTER_ZOOM_THRESHOLD + Math.log2(radius / WORLD_CLUSTER_REFERENCE_NODE_RADIUS_PX),
    ),
  );
}

/**
 * Dense local groups must stay collapsed longer than two-node groups. The
 * threshold grows logarithmically with canonical place membership so zooming
 * progressively resolves readable groups instead of releasing an entire dense
 * place as soon as the compact-marker threshold is crossed.
 */
export function clusterZoomThresholdForPlaceDensity(
  nodeRadiusPx: number,
  memberCount: number,
): number {
  const base = clusterZoomThresholdForNodeRadius(nodeRadiusPx);
  const count = Number.isFinite(memberCount) ? Math.max(1, Math.floor(memberCount)) : 1;
  if (count <= 3) return base;
  const densityAdjustment = Math.min(2.75, Math.log2(count / 3) * 0.8);
  return base + densityAdjustment;
}

/**
 * Estimates the screen-space radius needed to present one place's members
 * without collapsing them. Node packing is the floor; internal relationship
 * load increases the required area because predicates and edge crossings also
 * consume semantic space.
 */
/**
 * A modest local graph may deliberately overflow the narrow viewport at detail
 * zoom because the world surface itself pans. This prevents a phone-width
 * viewport from becoming a permanent cluster trap while keeping genuinely
 * dense graphs collapsed until explicit drill-in.
 */
const WORLD_CLUSTER_PANNABLE_OVERFLOW_RATIO = 1.35;
const WORLD_CLUSTER_PANNABLE_MAX_MEMBERS = 32;

/**
 * Hard semantic ceiling for clustering. At the local-precision handoff the
 * graph is in inspection mode: all canonical members must be directly
 * represented and force/pan own readability from this point onward.
 */
export const WORLD_CLUSTER_DETAIL_ZOOM_CEILING = DEFAULT_WORLD_SPATIAL_MODE_POLICY.enterLocalAtZoom;

export function clusterRequiredLocalRadiusPx(
  nodeRadiusPx: number,
  memberCount: number,
  internalEdgeCount = 0,
): number {
  const radius =
    Number.isFinite(nodeRadiusPx) && nodeRadiusPx > 0
      ? nodeRadiusPx
      : WORLD_CLUSTER_REFERENCE_NODE_RADIUS_PX;
  const members = Number.isFinite(memberCount) ? Math.max(1, Math.floor(memberCount)) : 1;
  const edges = Number.isFinite(internalEdgeCount) ? Math.max(0, Math.floor(internalEdgeCount)) : 0;
  const markerPitchPx = Math.max(
    WORLD_ENTITY_MIN_HIT_RADIUS_PX * 2,
    radius * 2 + WORLD_CLUSTER_NODE_GAP_PX,
  );
  const semanticLoad = members + Math.min(edges, members * 4) * 0.25;
  const packingRadiusPx = markerPitchPx * Math.sqrt(semanticLoad) * 0.75;
  return Math.max(worldPlaceClusterRadiusPx(radius), packingRadiusPx);
}

/**
 * Keeps authored places clustered while the *resulting expanded presentation*
 * still lacks screen-space room. Below the hard detail ceiling, zoom is only
 * a conversion input and nearby groups may remain collapsed while their
 * required radii would overlap. At the local-precision handoff, clustering
 * ends unconditionally and force/panning own detail readability.
 */
export function clusterTargetPlaceIds(
  instances: readonly ProjectedWorldInstance[],
  edges: WorldProjection["edges"],
  zoom: number,
  nodeRadiusPx: number,
  availableLocalRadiusPx: number,
  phase: WorldClusterLifecyclePhase,
): readonly PlaceId[] {
  if (Number.isFinite(zoom) && zoom >= WORLD_CLUSTER_DETAIL_ZOOM_CEILING) {
    return Object.freeze([]);
  }

  type Anchor = ProjectedWorldInstance["geographicAnchors"][number];
  interface Group {
    readonly placeId: PlaceId;
    readonly anchor: Anchor;
    readonly count: number;
    readonly internalEdgeCount: number;
    readonly requiredRadiusPx: number;
  }

  const counts = new Map<PlaceId, { anchor: Anchor; count: number }>();
  const placeByInstance = new Map<WorldInstanceId, PlaceId>();
  for (const instance of instances) {
    const anchor = instance.geographicAnchors[0];
    if (!anchor) continue;
    placeByInstance.set(instance.id, anchor.placeId);
    const previous = counts.get(anchor.placeId);
    counts.set(anchor.placeId, {
      anchor,
      count: (previous?.count ?? 0) + 1,
    });
  }

  const edgeCounts = new Map<PlaceId, number>();
  for (const edge of edges) {
    const sourcePlace = placeByInstance.get(edge.sourceInstanceId);
    const targetPlace = placeByInstance.get(edge.targetInstanceId);
    if (!sourcePlace || sourcePlace !== targetPlace) continue;
    edgeCounts.set(sourcePlace, (edgeCounts.get(sourcePlace) ?? 0) + 1);
  }

  const groups: Group[] = [...counts]
    .map(([placeId, value]) => {
      const internalEdgeCount = edgeCounts.get(placeId) ?? 0;
      return Object.freeze({
        placeId,
        anchor: value.anchor,
        count: value.count,
        internalEdgeCount,
        requiredRadiusPx: clusterRequiredLocalRadiusPx(
          nodeRadiusPx,
          value.count,
          internalEdgeCount,
        ),
      });
    })
    .sort((left, right) => String(left.placeId).localeCompare(String(right.placeId)));

  const overviewClustering = shouldClusterEntityDatums(instances.length, zoom, nodeRadiusPx);
  const hysteresis = phase === "expanded" ? 1 : 1.08;
  const available =
    Number.isFinite(availableLocalRadiusPx) && availableLocalRadiusPx > 0
      ? availableLocalRadiusPx
      : 0;
  const neighbours = new Map<PlaceId, Set<PlaceId>>(
    groups.map((group) => [group.placeId, new Set<PlaceId>()] as const),
  );
  const maxRequired = groups.reduce(
    (maximum, group) => Math.max(maximum, group.requiredRadiusPx),
    0,
  );
  const broadPhaseDegrees = worldPixelsToDegrees(maxRequired * 2 * hysteresis, zoom);

  if (broadPhaseDegrees > 0 && Number.isFinite(broadPhaseDegrees)) {
    const wrappedLongitudeDelta = (from: number, to: number): number =>
      ((((to - from + 180) % 360) + 360) % 360) - 180;
    const angularDistanceDegrees = (left: Anchor, right: Anchor): number => {
      const meanLatitude = ((left.latitude + right.latitude) / 2) * (Math.PI / 180);
      const longitude =
        wrappedLongitudeDelta(left.longitude, right.longitude) * Math.cos(meanLatitude);
      return Math.hypot(longitude, right.latitude - left.latitude);
    };

    const longitudeCellCount = Math.max(1, Math.ceil(360 / broadPhaseDegrees));
    const grid = new Map<string, Group[]>();
    const wrapCellX = (value: number): number =>
      ((value % longitudeCellCount) + longitudeCellCount) % longitudeCellCount;
    const cellFor = (anchor: Anchor): readonly [number, number] => {
      const longitude = (((anchor.longitude + 180) % 360) + 360) % 360;
      return Object.freeze([
        Math.min(longitudeCellCount - 1, Math.floor(longitude / broadPhaseDegrees)),
        Math.floor((anchor.latitude + 90) / broadPhaseDegrees),
      ]);
    };
    const keyFor = (x: number, y: number) => `${wrapCellX(x)}:${y}`;

    for (const group of groups) {
      const [cellX, cellY] = cellFor(group.anchor);
      const latitudeCosine = Math.max(
        0.1,
        Math.abs(Math.cos((group.anchor.latitude * Math.PI) / 180)),
      );
      const longitudeReach = Math.min(
        Math.ceil(longitudeCellCount / 2),
        Math.max(1, Math.ceil(1 / latitudeCosine)),
      );
      const visitedCells = new Set<string>();
      for (let x = cellX - longitudeReach; x <= cellX + longitudeReach; x += 1) {
        for (let y = cellY - 1; y <= cellY + 1; y += 1) {
          const key = keyFor(x, y);
          if (visitedCells.has(key)) continue;
          visitedCells.add(key);
          for (const other of grid.get(key) ?? []) {
            const pairThresholdDegrees = worldPixelsToDegrees(
              (group.requiredRadiusPx + other.requiredRadiusPx) * hysteresis,
              zoom,
            );
            if (angularDistanceDegrees(group.anchor, other.anchor) > pairThresholdDegrees) {
              continue;
            }
            neighbours.get(group.placeId)?.add(other.placeId);
            neighbours.get(other.placeId)?.add(group.placeId);
          }
        }
      }
      const ownKey = keyFor(cellX, cellY);
      const ownCell = grid.get(ownKey);
      if (ownCell) ownCell.push(group);
      else grid.set(ownKey, [group]);
    }
  }

  const groupById = new Map(groups.map((group) => [group.placeId, group] as const));
  const components: Group[][] = [];
  const componentIndexByPlace = new Map<PlaceId, number>();
  const visited = new Set<PlaceId>();
  for (const group of groups) {
    if (visited.has(group.placeId)) continue;
    const component: Group[] = [];
    const pending: PlaceId[] = [group.placeId];
    while (pending.length > 0) {
      const placeId = pending.pop();
      if (!placeId || visited.has(placeId)) continue;
      const member = groupById.get(placeId);
      if (!member) continue;
      visited.add(placeId);
      component.push(member);
      for (const neighbour of neighbours.get(placeId) ?? []) {
        if (!visited.has(neighbour)) pending.push(neighbour);
      }
    }
    const index = components.length;
    component.sort((left, right) => String(left.placeId).localeCompare(String(right.placeId)));
    for (const member of component) componentIndexByPlace.set(member.placeId, index);
    components.push(component);
  }

  const componentEdgeCounts = new Array<number>(components.length).fill(0);
  for (const edge of edges) {
    const sourcePlace = placeByInstance.get(edge.sourceInstanceId);
    const targetPlace = placeByInstance.get(edge.targetInstanceId);
    if (!sourcePlace || !targetPlace) continue;
    const sourceComponent = componentIndexByPlace.get(sourcePlace);
    const targetComponent = componentIndexByPlace.get(targetPlace);
    if (sourceComponent !== undefined && sourceComponent === targetComponent) {
      componentEdgeCounts[sourceComponent] = (componentEdgeCounts[sourceComponent] ?? 0) + 1;
    }
  }

  const targets = new Set<PlaceId>();
  for (const [index, component] of components.entries()) {
    const memberCount = component.reduce((sum, group) => sum + group.count, 0);
    if (memberCount < WORLD_CLUSTER_MIN_MEMBER_COUNT) continue;
    const edgeCount = componentEdgeCounts[index] ?? 0;
    const required = clusterRequiredLocalRadiusPx(nodeRadiusPx, memberCount, edgeCount);

    // Nearby places share one local graph region. Proximity alone is not a
    // reason to hide topology: if their combined semantic load fits, let D3
    // use the available whitespace and reserve clustering for the place pins.
    //
    // On a narrow phone the viewport cap can be smaller than the readability
    // floor itself. At detail zoom, permit a modest component to overflow the
    // viewport slightly because the world is pannable. Bound both cardinality
    // and overflow so large graphs do not explode merely because zoom is deep.
    // Globe overview still obeys the minimum member count.
    const requiredWithHysteresis = required * hysteresis;
    const densityReleaseZoom =
      clusterZoomThresholdForPlaceDensity(nodeRadiusPx, memberCount) +
      (phase === "expanded" ? 0 : WORLD_CLUSTER_ZOOM_HYSTERESIS);
    const pannableDetailRelease =
      memberCount <= WORLD_CLUSTER_PANNABLE_MAX_MEMBERS &&
      available > 0 &&
      zoom >= densityReleaseZoom &&
      requiredWithHysteresis <= available * WORLD_CLUSTER_PANNABLE_OVERFLOW_RATIO;
    if (!overviewClustering && (requiredWithHysteresis <= available || pannableDetailRelease)) {
      continue;
    }

    for (const group of component) {
      if (component.length > 1 || group.count > 1) targets.add(group.placeId);
    }
  }

  return Object.freeze(
    [...targets].sort((left, right) => String(left).localeCompare(String(right))),
  );
}

/**
 * Dense projections need semantic LOD earlier than sparse scenes: drawing
 * tens of thousands of individually pickable glyphs at a globe overview is
 * both unreadable and needlessly expensive. This threshold is presentation
 * only; canonical membership remains in each cluster and zooming to a
 * working scale restores the original world instances.
 */
export const WORLD_CLUSTER_MIN_MEMBER_COUNT = WORLD_OVERVIEW_MIN_CLUSTER_MEMBERS;
const DENSE_CLUSTER_ENTITY_THRESHOLD = 25_000;
const DENSE_CLUSTER_ZOOM_THRESHOLD = 5.5;

/**
 * Presentation-only radial clearance for billboarded place markers. The
 * canonical/source altitude remains untouched; this converts a small,
 * screen-consistent lift into meters so the icon quad sits just above the
 * globe depth surface instead of being clipped through its lower half.
 */
const WORLD_PLACE_ICON_LIFT_PX = 2;
/** Place pins closer than this remain one aggregate marker even when nodes can expand. */
/** Pickup feedback is presentation-only and never feeds back into force state. */
const WORLD_DRAG_PICKUP_FLASH_MS = 160;
/** Duration of the presentation-zoom ease that follows a camera gesture. */
const WORLD_PRESENTATION_EASE_MS = 260;
/** Window in which the post-release compatibility mousedown is swallowed. */
const WORLD_AUTHORING_FOCUS_GUARD_MS = 700;
/** Longest wait for a handed-off camera transition to report that it started. */
const WORLD_TRANSITION_START_GRACE_MS = 250;
/** Camera input must stay quiet this long before a deferred globe/local view swap. */
const WORLD_SPATIAL_MODE_QUIET_MS = 180;
const WORLD_DRAG_PICKUP_FLASH_SCALE = 1.16;
const WORLD_PROJECTION_HANDOFF_PRESENTATION_BLEND = 0.45;
const WORLD_PROJECTION_HANDOFF_PRESENTATION_EPSILON = 0.001;

function liftedPositionByPixels(
  position: WorldRenderPosition,
  zoom: number,
  liftPx: number,
): WorldRenderPosition {
  const metersPerPixel = worldLocalRadiusPx(1, zoom, position[1]) ** -1;
  const liftMeters = Math.max(1, metersPerPixel * liftPx);
  return Object.freeze([position[0], position[1], position[2] + liftMeters]) as WorldRenderPosition;
}

function liftedPlaceIconPosition(position: WorldRenderPosition, zoom: number): WorldRenderPosition {
  return liftedPositionByPixels(position, zoom, WORLD_PLACE_ICON_LIFT_PX);
}

export function shouldClusterEntityDatums(
  entityCount: number,
  zoom: number,
  nodeRadiusPx = WORLD_CLUSTER_REFERENCE_NODE_RADIUS_PX,
): boolean {
  if (entityCount < WORLD_CLUSTER_MIN_MEMBER_COUNT) return false;
  const threshold = clusterZoomThresholdForNodeRadius(nodeRadiusPx);
  return (
    zoom < threshold ||
    (entityCount >= DENSE_CLUSTER_ENTITY_THRESHOLD &&
      zoom < Math.max(DENSE_CLUSTER_ZOOM_THRESHOLD, threshold))
  );
}

/** Grid-cell size (degrees) used to bucket entities for clustering. */
const CLUSTER_CELL_DEGREES = 6;

function clusterCellKey(position: WorldRenderPosition): string {
  const cellLongitude = Math.floor(position[0] / CLUSTER_CELL_DEGREES);
  const cellLatitude = Math.floor(position[1] / CLUSTER_CELL_DEGREES);
  return `${cellLongitude}:${cellLatitude}`;
}

/**
 * Pure function grouping entity datums into clusters by screen-proximity
 * (approximated here via a lon/lat grid, since actual pixel projection would
 * require a live viewport). Fully bypassed at/above `CLUSTER_ZOOM_THRESHOLD`
 * so per-entity picking/dragging is unaffected at working zoom levels, and
 * a place-anchor's own entities are grouped only when at least three entities
 * share proximity. One- and two-member buckets are returned as their original
 * datum references, preserving the Priority 3 incremental-memoization guarantee
 * and keeping pairs directly selectable.
 */
export function clusterEntityDatums(
  entities: readonly DeckWorldEntityDatum[],
  zoom: number,
  nodeRadiusPx = WORLD_CLUSTER_REFERENCE_NODE_RADIUS_PX,
): readonly DeckWorldEntityRenderDatum[] {
  if (!shouldClusterEntityDatums(entities.length, zoom, nodeRadiusPx)) return entities;

  const cells = new Map<string, DeckWorldEntityDatum[]>();
  for (const entity of entities) {
    const key = clusterCellKey(entity.position);
    const bucket = cells.get(key);
    if (bucket) {
      bucket.push(entity);
    } else {
      cells.set(key, [entity]);
    }
  }

  const result: DeckWorldEntityRenderDatum[] = [];
  for (const [key, members] of cells) {
    if (members.length < WORLD_CLUSTER_MIN_MEMBER_COUNT) {
      result.push(...members);
      continue;
    }

    let sumLongitude = 0;
    let sumLatitude = 0;
    let sumAltitude = 0;
    let sumWeight = 0;
    const clusterMembers: DeckWorldClusterMember[] = [];
    for (const member of members) {
      sumLongitude += member.position[0];
      sumLatitude += member.position[1];
      sumAltitude += member.position[2];
      sumWeight += member.visualWeight;
      clusterMembers.push(
        Object.freeze({ entityId: member.entityId, worldInstanceId: member.worldInstanceId }),
      );
    }

    result.push(
      Object.freeze({
        kind: "cluster",
        clusterId: `cluster:${key}`,
        position: Object.freeze([
          sumLongitude / members.length,
          sumLatitude / members.length,
          sumAltitude / members.length,
        ]) as WorldRenderPosition,
        clusterMembers: Object.freeze(clusterMembers),
        visualWeight: sumWeight / members.length,
      }),
    );
  }

  return Object.freeze(
    result.sort((left, right) => {
      const leftId = left.kind === "cluster" ? left.clusterId : left.worldInstanceId;
      const rightId = right.kind === "cluster" ? right.clusterId : right.worldInstanceId;
      return String(leftId).localeCompare(String(rightId));
    }),
  );
}

/**
 * Anchor-first clustering. With no merge radius, each authored place owns
 * its local cluster. At overview zoom, nearby place groups can be merged by
 * true proximity using a neighbouring-cell broad phase, so cluster membership
 * is stable under force movement and across ordinary grid-cell boundaries.
 * Membership stays canonical.
 */
export function clusterEntityDatumsByPlace(
  entities: readonly DeckWorldEntityDatum[],
  instances: readonly ProjectedWorldInstance[],
  mergeCellDegrees = 0,
  minimumPlaceCount = 0,
): readonly DeckWorldEntityRenderDatum[] {
  const requiredPlaceCount =
    Number.isFinite(minimumPlaceCount) && minimumPlaceCount > 0 ? Math.floor(minimumPlaceCount) : 0;
  type Anchor = ProjectedWorldInstance["geographicAnchors"][number];
  interface PlaceGroup {
    readonly placeId: PlaceId;
    readonly anchor: Anchor;
    readonly members: DeckWorldEntityDatum[];
  }

  const anchorOf = new Map<WorldInstanceId, Anchor>();
  for (const instance of instances) {
    const anchor = instance.geographicAnchors[0];
    if (anchor) anchorOf.set(instance.id, anchor);
  }

  const groupsByPlace = new Map<PlaceId, PlaceGroup>();
  const loose: DeckWorldEntityRenderDatum[] = [];
  for (const entity of entities) {
    const anchor = anchorOf.get(entity.worldInstanceId);
    if (!anchor) {
      loose.push(entity);
      continue;
    }
    const existing = groupsByPlace.get(anchor.placeId);
    if (existing) {
      existing.members.push(entity);
    } else {
      groupsByPlace.set(anchor.placeId, {
        placeId: anchor.placeId,
        anchor,
        members: [entity],
      });
    }
  }

  const groups = [...groupsByPlace.values()].sort((left, right) =>
    String(left.placeId).localeCompare(String(right.placeId)),
  );
  const neighbours = new Map<PlaceId, Set<PlaceId>>(
    groups.map((group) => [group.placeId, new Set<PlaceId>()] as const),
  );

  const wrappedLongitudeDelta = (from: number, to: number): number =>
    ((((to - from + 180) % 360) + 360) % 360) - 180;
  const angularDistanceDegrees = (left: Anchor, right: Anchor): number => {
    const meanLatitude = ((left.latitude + right.latitude) / 2) * (Math.PI / 180);
    const longitude =
      wrappedLongitudeDelta(left.longitude, right.longitude) * Math.cos(meanLatitude);
    const latitude = right.latitude - left.latitude;
    return Math.hypot(longitude, latitude);
  };

  if (mergeCellDegrees > 0 && Number.isFinite(mergeCellDegrees)) {
    const longitudeCellCount = Math.max(1, Math.ceil(360 / mergeCellDegrees));
    const grid = new Map<string, PlaceGroup[]>();
    const wrapCellX = (value: number): number =>
      ((value % longitudeCellCount) + longitudeCellCount) % longitudeCellCount;
    const cellFor = (anchor: Anchor): readonly [number, number] => {
      const longitude = (((anchor.longitude + 180) % 360) + 360) % 360;
      return Object.freeze([
        Math.min(longitudeCellCount - 1, Math.floor(longitude / mergeCellDegrees)),
        Math.floor((anchor.latitude + 90) / mergeCellDegrees),
      ]);
    };
    const keyFor = (x: number, y: number) => `${wrapCellX(x)}:${y}`;

    for (const group of groups) {
      const [cellX, cellY] = cellFor(group.anchor);
      const latitudeCosine = Math.max(
        0.1,
        Math.abs(Math.cos((group.anchor.latitude * Math.PI) / 180)),
      );
      const longitudeReach = Math.min(
        Math.ceil(longitudeCellCount / 2),
        Math.max(1, Math.ceil(1 / latitudeCosine)),
      );
      const visitedCells = new Set<string>();

      for (let x = cellX - longitudeReach; x <= cellX + longitudeReach; x += 1) {
        for (let y = cellY - 1; y <= cellY + 1; y += 1) {
          const key = keyFor(x, y);
          if (visitedCells.has(key)) continue;
          visitedCells.add(key);
          for (const other of grid.get(key) ?? []) {
            if (angularDistanceDegrees(group.anchor, other.anchor) > mergeCellDegrees) {
              continue;
            }
            neighbours.get(group.placeId)?.add(other.placeId);
            neighbours.get(other.placeId)?.add(group.placeId);
          }
        }
      }

      const ownKey = keyFor(cellX, cellY);
      const ownCell = grid.get(ownKey);
      if (ownCell) ownCell.push(group);
      else grid.set(ownKey, [group]);
    }
  }

  const components: PlaceGroup[][] = [];
  const visited = new Set<PlaceId>();
  for (const group of groups) {
    if (visited.has(group.placeId)) continue;
    const component: PlaceGroup[] = [];
    const pending: PlaceId[] = [group.placeId];
    while (pending.length > 0) {
      const placeId = pending.pop();
      if (!placeId || visited.has(placeId)) continue;
      const memberGroup = groupsByPlace.get(placeId);
      if (!memberGroup) continue;
      visited.add(placeId);
      component.push(memberGroup);
      for (const neighbour of neighbours.get(placeId) ?? []) {
        if (!visited.has(neighbour)) pending.push(neighbour);
      }
    }
    components.push(
      component.sort((left, right) => String(left.placeId).localeCompare(String(right.placeId))),
    );
  }

  const result: DeckWorldEntityRenderDatum[] = [...loose];
  for (const component of components) {
    const members = component.flatMap((group) => group.members);
    if (
      members.length < WORLD_CLUSTER_MIN_MEMBER_COUNT ||
      (requiredPlaceCount > 0 && component.length < requiredPlaceCount)
    ) {
      result.push(...members);
      continue;
    }

    let longitudeSin = 0;
    let longitudeCos = 0;
    let weightedLatitude = 0;
    let weightedAltitude = 0;
    let totalWeight = 0;
    let totalVisualWeight = 0;
    for (const group of component) {
      const weight = group.members.length;
      const longitudeRadians = group.anchor.longitude * (Math.PI / 180);
      longitudeSin += Math.sin(longitudeRadians) * weight;
      longitudeCos += Math.cos(longitudeRadians) * weight;
      weightedLatitude += group.anchor.latitude * weight;
      weightedAltitude += (group.anchor.sourceAltitude ?? 0) * weight;
      totalWeight += weight;
      totalVisualWeight += group.members.reduce((sum, member) => sum + member.visualWeight, 0);
    }

    const [singlePlace] = component;
    const longitude =
      component.length === 1 && singlePlace
        ? singlePlace.anchor.longitude
        : Math.atan2(longitudeSin, longitudeCos) * (180 / Math.PI);
    const latitude =
      component.length === 1 && singlePlace
        ? singlePlace.anchor.latitude
        : weightedLatitude / totalWeight;
    const altitude =
      component.length === 1 && singlePlace
        ? (singlePlace.anchor.sourceAltitude ?? 0)
        : weightedAltitude / totalWeight;
    const placeIds = component.map((group) => String(group.placeId)).sort();
    const clusterMembers = members
      .map((member) =>
        Object.freeze({
          entityId: member.entityId,
          worldInstanceId: member.worldInstanceId,
        }),
      )
      .sort((left, right) =>
        String(left.worldInstanceId).localeCompare(String(right.worldInstanceId)),
      );

    result.push(
      Object.freeze({
        kind: "cluster",
        clusterId:
          placeIds.length === 1
            ? `cluster:place:${placeIds[0]}`
            : `cluster:places:${placeIds.join("|")}`,
        position: Object.freeze([longitude, latitude, altitude]) as WorldRenderPosition,
        clusterMembers: Object.freeze(clusterMembers),
        placeIds: Object.freeze(component.map((group) => group.placeId)),
        visualWeight: totalVisualWeight / totalWeight,
      }),
    );
  }

  return Object.freeze(
    result.sort((left, right) => {
      const leftId = left.kind === "cluster" ? left.clusterId : left.worldInstanceId;
      const rightId = right.kind === "cluster" ? right.clusterId : right.worldInstanceId;
      return String(leftId).localeCompare(String(rightId));
    }),
  );
}

function instanceIndexFromEntities(entities: readonly DeckWorldEntityDatum[]): WorldInstanceIndex {
  const positions = new Map<WorldInstanceId, WorldRenderPosition>();
  const entityIds = new Map<WorldInstanceId, EntityId>();
  for (const entity of entities) {
    positions.set(entity.worldInstanceId, entity.position);
    entityIds.set(entity.worldInstanceId, entity.entityId);
  }
  return { positions, entityIds };
}

function scaleAlpha(color: Rgba, factor: number): Rgba {
  const alpha = Math.max(0, Math.min(1, factor));
  return [color[0], color[1], color[2], Math.round(color[3] * alpha)];
}

/**
 * Renderer-neutral, non-visual description of the currently active
 * projection (issue #445 Priority 6). Derived purely from `#projection`/
 * `#selection` — never from deck.gl/GPU layer state — so it cannot drift
 * from what is canonically true; it simply reflects the same state the
 * visual layers were built from.
 */
export interface AccessibleWorldEntity {
  readonly entityId: EntityId;
  readonly worldInstanceId: WorldInstanceId;
  readonly selected: boolean;
  readonly label?: string;
  readonly participations?: readonly WorldProjectedParticipation[];
}

export interface AccessibleWorldPlace {
  readonly placeId: PlaceId;
  readonly selected: boolean;
  readonly label?: string;
}

export interface AccessibleWorldRelationship {
  readonly relationshipId: RelationshipId;
  readonly selected: boolean;
  readonly label?: string;
  readonly sourceEntityId: EntityId;
  readonly targetEntityId: EntityId;
}

export interface AccessibleWorldSnapshot {
  readonly entities: readonly AccessibleWorldEntity[];
  readonly places: readonly AccessibleWorldPlace[];
  readonly relationships: readonly AccessibleWorldRelationship[];
  readonly selection: WorldSelection | null;
}

function accessibleSnapshotSummary(
  snapshot: AccessibleWorldSnapshot,
  rendererState: WorldRendererState | null,
): string {
  if (rendererState === "initializing") return "World graphics initializing.";
  const parts = [
    `${snapshot.places.length} place${snapshot.places.length === 1 ? "" : "s"}`,
    `${snapshot.relationships.length} relationship${snapshot.relationships.length === 1 ? "" : "s"}`,
    `${snapshot.entities.length} entit${snapshot.entities.length === 1 ? "y" : "ies"}`,
  ];
  const base =
    rendererState === "failed"
      ? `World objects: ${parts.join(", ")} available in the outline. Graphics unavailable.`
      : `World view: ${parts.join(", ")} visible.`;
  const selection = snapshot.selection;
  if (!selection) return `${base} No selection.`;
  const label =
    selection.kind === "entity"
      ? snapshot.entities.find((entity) => entity.entityId === selection.id)?.label
      : selection.kind === "place"
        ? snapshot.places.find((place) => place.placeId === selection.id)?.label
        : snapshot.relationships.find(
            (relationship) => relationship.relationshipId === selection.id,
          )?.label;
  return `${base} Selected ${selection.kind} ${selection.id}${label ? ` (${label})` : ""}.`;
}

const BASE_CAPABILITIES = Object.freeze({
  globe: true,
  depthPicking: true,
  gpuFiltering: false,
});

type Rgba = [number, number, number, number];

/** Theme-derived colours for the non-graph layers (basemap, labels, clusters). */
const WORLD_TETHER_WIDTH_PX = WORLD_MIN_VISIBLE_STROKE_PX;
const WORLD_TETHER_ALPHA = 48;
/** Extra deck picking tolerance keeps compact edges and markers easy to acquire. */
export const WORLD_PICKING_RADIUS_PX = 8;
const WORLD_CAMERA_FACING_FADE_END = 0.08;

interface WorldThemeColors {
  readonly earth: Rgba;
  readonly graticule: Rgba;
  readonly coastline: Rgba;
  readonly border: Rgba;
  readonly cluster: Rgba;
  readonly clusterBorder: Rgba;
  readonly hit: Rgba;
  readonly tether: Rgba;
  readonly labelText: Rgba;
  readonly labelPlace: Rgba;
  readonly labelRelationship: Rgba;
  readonly labelHalo: Rgba;
}

function worldThemeColors(palette: WorldGraphPalette): WorldThemeColors {
  return Object.freeze({
    // Vector-only globe: the earth is invisible but still writes depth, so
    // the far hemisphere's lines and marks stay hidden behind it.
    earth: [0, 0, 0, 0] as Rgba,
    graticule: worldColorBytes(palette.muted, 60),
    coastline: worldColorBytes(palette.muted, 210),
    border: worldColorBytes(palette.muted, 110),
    // A cluster is the aggregate marker when place pins or member topology
    // are folded. A light neutral fill makes that ownership legible without
    // competing with authored node/category colours.
    cluster: worldColorBytes(palette.muted, 34),
    clusterBorder: worldColorBytes(palette.muted, 190),
    hit: [0, 0, 0, 0] as Rgba,
    tether: worldColorBytes(palette.muted, WORLD_TETHER_ALPHA),
    labelText: worldColorBytes(palette.ink),
    labelPlace: worldColorBytes(palette.muted),
    labelRelationship: worldColorBytes(palette.muted),
    labelHalo: worldColorBytes(palette.paper, 160),
  });
}

/**
 * Reads the host's theme tokens (the app's light/dark CSS custom
 * properties) from the container, falling back to the built-in light or
 * dark palette by the user's colour-scheme preference.
 */
export function resolveWorldPalette(container: HTMLElement): WorldGraphPalette {
  const view = container.ownerDocument?.defaultView;
  const dark = Boolean(view?.matchMedia?.("(prefers-color-scheme: dark)").matches);
  const fallback = dark ? WORLD_DARK_PALETTE : WORLD_LIGHT_PALETTE;
  const computed =
    typeof view?.getComputedStyle === "function" && typeof container.nodeType === "number"
      ? view.getComputedStyle(container)
      : null;
  const token = (name: string, value: string) => {
    const raw = computed?.getPropertyValue(`--${name}`).trim() ?? "";
    return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw) ? raw : value;
  };
  return Object.freeze({
    ink: token("ink", fallback.ink),
    muted: token("muted", fallback.muted),
    paper: token("paper", fallback.paper),
    focus: token("focus", fallback.focus),
    story: token("story", fallback.story),
    line: token("line", fallback.line),
  });
}

/** A single world-covering polygon slightly below the surface. */
const EARTH_POLYGON = Object.freeze([
  [
    [-180, 90, -2_000],
    [0, 90, -2_000],
    [180, 90, -2_000],
    [180, -90, -2_000],
    [0, -90, -2_000],
    [-180, -90, -2_000],
  ],
]);

const DEFAULT_CAMERA = createWorldCameraState({
  longitude: 0,
  latitude: 20,
  zoom: WORLD_CAMERA_MIN_ZOOM,
  bearing: 0,
  pitch: 20,
});

/**
 * Mirrors the `prefers-reduced-motion` check already used elsewhere in the
 * codebase (see `site/location-map.ts` `prefersReducedMotion` and
 * `site/timeline-view.ts` `reducedMotionQuery`) rather than inventing a new
 * global preference signal: when the platform requests reduced motion,
 * deck.gl's built-in camera inertia is disabled.
 */
function prefersReducedMotion(): boolean {
  return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
}

/**
 * Explicit deck.gl `Controller` options (issue #445 Priority 4). deck.gl's
 * own `GlobeController`/`MapController` already implements orbit/rotate,
 * pointer-anchored wheel/pinch zoom (`zoomAround: "pointer"` is deck.gl's
 * default), and keyboard pan/zoom (using deck.gl's native controller with a finer zoom step) —
 * this file does not reimplement that gesture handling. What deck.gl
 * does *not* default to "on" is inertia, so it is set explicitly here and
 * tied to the platform's reduced-motion preference. `doubleClickZoom` is
 * explicitly disabled because this surface wires its own double-tap/double-click
 * focus gesture (see `#handleDoubleClick`) instead.
 */
function deckControllerOptions(
  mode: WorldSpatialMode = "globe",
  globeControllerType?: unknown,
  mapControllerType?: unknown,
): Readonly<Record<string, unknown>> {
  const reducedMotion = prefersReducedMotion();
  const controllerType = mode === "globe" ? globeControllerType : mapControllerType;
  return Object.freeze({
    ...(controllerType ? { type: controllerType } : {}),
    minZoom: WORLD_CAMERA_MIN_ZOOM,
    maxZoom: WORLD_CAMERA_MAX_ZOOM,
    dragPan: true,
    dragRotate: true,
    // Keep wheel input direct. Smooth accumulation conflicts with rapid wheel
    // events, causing glitching. Direct wheel response is immediate and stable.
    scrollZoom: true,
    touchZoom: true,
    multiTouchDrag: "rotate",
    keyboard: { zoomSpeed: 0.5 },
    doubleClickZoom: false,
    // Production local mode supplies an explicit MapController, so precise
    // pointer anchoring is safe after the settled globe->local handoff. Keep
    // center anchoring only as a compatibility fallback for runtimes that can
    // create MapView but cannot provide its controller type.
    zoomAround: mode === "local" && !mapControllerType ? "center" : "pointer",
    // deck.gl accepts a duration here. Reuse the timeline's decay horizon so
    // a released globe/pinch gesture loses momentum on the same tactile time
    // scale instead of relying on deck.gl's unrelated default.
    inertia: reducedMotion ? false : TimelineMotion.INERTIA_TAU_MS,
  });
}

function sameDatumSequence(next: unknown, previous: unknown): boolean {
  if (next === previous) return true;
  if (!Array.isArray(next) || !Array.isArray(previous) || next.length !== previous.length) {
    return false;
  }
  return next.every((value, index) => value === previous[index]);
}

interface DeckDataDiffRange {
  readonly startRow: number;
  readonly endRow: number;
}

function entityRenderDatumKey(value: unknown): string | null {
  if (!isRecord(value)) return null;
  if (value.kind === "entity" && typeof value.worldInstanceId === "string") {
    return `entity:${value.worldInstanceId}`;
  }
  if (value.kind === "cluster" && typeof value.clusterId === "string") {
    return `cluster:${value.clusterId}`;
  }
  return null;
}

/**
 * deck.gl's experimental _dataDiff only rewrites the specified attribute
 * rows. It is safe here because entity/cluster rows have fixed vertex counts.
 * Structural changes fall back to a full data range.
 */
function changedEntityDatumRanges(next: unknown, previous: unknown): readonly DeckDataDiffRange[] {
  if (!Array.isArray(next) || !Array.isArray(previous)) return Object.freeze([]);
  if (next.length !== previous.length) {
    return next.length === 0
      ? Object.freeze([])
      : Object.freeze([{ startRow: 0, endRow: next.length }]);
  }

  const ranges: DeckDataDiffRange[] = [];
  let rangeStart = -1;
  for (let index = 0; index < next.length; index += 1) {
    const nextValue = next[index];
    const previousValue = previous[index];
    const nextKey = entityRenderDatumKey(nextValue);
    const previousKey = entityRenderDatumKey(previousValue);
    if (nextKey === null || previousKey === null || nextKey !== previousKey) {
      return next.length === 0
        ? Object.freeze([])
        : Object.freeze([{ startRow: 0, endRow: next.length }]);
    }

    if (nextValue !== previousValue) {
      if (rangeStart < 0) rangeStart = index;
      continue;
    }
    if (rangeStart >= 0) {
      ranges.push(Object.freeze({ startRow: rangeStart, endRow: index }));
      rangeStart = -1;
    }
  }
  if (rangeStart >= 0) {
    ranges.push(Object.freeze({ startRow: rangeStart, endRow: next.length }));
  }
  return Object.freeze(ranges);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNativeInteractiveKeyboardTarget(target: EventTarget | null): boolean {
  if (!isRecord(target)) return false;
  const tagName = typeof target.tagName === "string" ? target.tagName.toLowerCase() : "";
  return (
    tagName === "button" ||
    tagName === "a" ||
    tagName === "input" ||
    tagName === "select" ||
    tagName === "textarea" ||
    target.isContentEditable === true
  );
}

function numberField(
  record: Readonly<Record<string, unknown>>,
  key: string,
  fallback: number,
): number {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function pointerTypeFromRuntimeEvent(event: DeckRuntimePointerEvent): string | null {
  const source = isRecord(event.srcEvent) ? event.srcEvent : null;
  const value = source?.pointerType;
  return typeof value === "string" ? value : null;
}

interface TouchPointerEvent {
  readonly pointerType?: unknown;
  readonly pointerId?: unknown;
  readonly offsetX?: unknown;
  readonly offsetY?: unknown;
  readonly timeStamp?: unknown;
  readonly preventDefault?: () => void;
  readonly stopPropagation?: () => void;
}

interface TouchContextMenuEvent {
  readonly pointerType?: unknown;
  readonly offsetX?: unknown;
  readonly offsetY?: unknown;
  readonly clientX?: unknown;
  readonly clientY?: unknown;
  readonly target?: unknown;
  readonly preventDefault?: () => void;
}

const WORLD_TOUCH_DOUBLE_TAP_MS = 320;
const WORLD_TOUCH_DOUBLE_TAP_DISTANCE_PX = 28;

interface WorldTouchTap {
  readonly time: number;
  readonly point: ScreenPoint;
}

function touchPointer(
  event: TouchPointerEvent,
): { readonly pointerId: number; readonly point: ScreenPoint } | null {
  if (event.pointerType !== "touch") return null;
  const pointerId = Number(event.pointerId);
  const x = event.offsetX;
  const y = event.offsetY;
  if (!Number.isInteger(pointerId) || typeof x !== "number" || typeof y !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { pointerId, point: Object.freeze({ x, y }) };
}

function touchEventTimeStamp(event: TouchPointerEvent): number | null {
  const value = event.timeStamp;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function doubleClickIsTouchGenerated(event: DoubleClickEvent): boolean {
  const capabilities = isRecord(event.sourceCapabilities) ? event.sourceCapabilities : null;
  return capabilities?.firesTouchEvents === true;
}

function pointerIdFromRuntimeEvent(event: DeckRuntimePointerEvent): number | null {
  const source = isRecord(event.srcEvent) ? event.srcEvent : null;
  const value = source?.pointerId ?? event.pointerId;
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : null;
}

function screenPointFromPicking(info: DeckRuntimePickingInfo): ScreenPoint | null {
  if (
    typeof info.x !== "number" ||
    typeof info.y !== "number" ||
    !Number.isFinite(info.x) ||
    !Number.isFinite(info.y)
  ) {
    return null;
  }
  return Object.freeze({ x: info.x, y: info.y });
}

function boundedWorldCamera(camera: WorldCameraState): WorldCameraState {
  const validated = createWorldCameraState(camera);
  if (validated.zoom <= WORLD_CAMERA_MAX_ZOOM) return validated;
  return createWorldCameraState({ ...validated, zoom: WORLD_CAMERA_MAX_ZOOM });
}

function deckViewState(camera: WorldCameraState): DeckRuntimeViewState {
  return Object.freeze({
    ...camera,
    minZoom: WORLD_CAMERA_MIN_ZOOM,
    maxZoom: WORLD_CAMERA_MAX_ZOOM,
  });
}

function cameraFromRuntime(value: unknown, fallback: WorldCameraState): WorldCameraState | null {
  if (!isRecord(value)) return null;

  try {
    return boundedWorldCamera({
      longitude: numberField(value, "longitude", fallback.longitude),
      latitude: numberField(value, "latitude", fallback.latitude),
      zoom: numberField(value, "zoom", fallback.zoom),
      bearing: numberField(value, "bearing", fallback.bearing),
      pitch: numberField(value, "pitch", fallback.pitch),
    });
  } catch {
    return null;
  }
}

/** Zoom a focus action settles on: at least a regional view. */
function focusZoom(current: number): number {
  return Math.max(current, 5);
}

function anchorPosition(
  instance: ProjectedWorldInstance,
  offsetScale = 1,
  floatMeters = 0,
): WorldRenderPosition | null {
  return resolveWorldRenderPosition(instance, offsetScale, floatMeters);
}

function spatialAnchorPosition(anchor: SpatialAnchor): WorldRenderPosition {
  return Object.freeze([anchor.longitude, anchor.latitude, anchor.sourceAltitude ?? 0]);
}

function contentPositions(projection: WorldProjection): WorldRenderPosition[] {
  return [
    ...projection.instances
      .map((instance) => anchorPosition(instance))
      .filter((position): position is WorldRenderPosition => position !== null),
    ...(projection.placeAnchors ?? []).map(spatialAnchorPosition),
  ];
}

function positionEquals(left: WorldRenderPosition, right: WorldRenderPosition): boolean {
  return left[0] === right[0] && left[1] === right[1] && left[2] === right[2];
}

/** Styles are re-frozen per projection, so compare by content. */
function styleEqual(
  left: WorldPresentationStyle | undefined,
  right: WorldPresentationStyle | undefined,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return JSON.stringify(left) === JSON.stringify(right);
}

function placeDatumUnchanged(
  previous: DeckWorldPlaceDatum,
  position: WorldRenderPosition,
  selected: boolean,
  emphasized: boolean,
  label: string | undefined,
  style?: WorldPresentationStyle,
): boolean {
  return (
    previous.selected === selected &&
    previous.emphasized === emphasized &&
    previous.label === label &&
    styleEqual(previous.style, style) &&
    positionEquals(previous.position, position)
  );
}

/**
 * Incremental datum construction (issue #445 Priority 3): each builder is
 * handed the previous frame's datum-by-id map and reuses the prior datum
 * object by reference whenever the fields deck.gl actually reads from it
 * (position/selection/weight) are unchanged. This preserves object identity
 * across `setProps({ layers })` calls so deck.gl's own attribute diffing can
 * skip GPU buffer recompute for unchanged rows.
 */
function placeDatums(
  projection: WorldProjection,
  selection: WorldSelection | null,
  previous: ReadonlyMap<PlaceId, DeckWorldPlaceDatum>,
  emphasizedPlaceIds?: ReadonlySet<PlaceId>,
): {
  readonly datums: readonly DeckWorldPlaceDatum[];
  readonly byId: Map<PlaceId, DeckWorldPlaceDatum>;
} {
  const byPlace = new Map<PlaceId, DeckWorldPlaceDatum>();

  const addAnchor = (anchor: SpatialAnchor) => {
    if (byPlace.has(anchor.placeId)) return;
    const position = spatialAnchorPosition(anchor);
    const selected = selection?.kind === "place" && selection.id === anchor.placeId;
    const emphasized = emphasizedPlaceIds?.has(anchor.placeId) === true;
    const label = anchor.label;
    const prior = previous.get(anchor.placeId);
    byPlace.set(
      anchor.placeId,
      prior && placeDatumUnchanged(prior, position, selected, emphasized, label, anchor.style)
        ? prior
        : Object.freeze({
            kind: "place",
            placeId: anchor.placeId,
            ...(label === undefined ? {} : { label }),
            position,
            selected,
            emphasized,
            ...(anchor.style === undefined ? {} : { style: anchor.style }),
          }),
    );
  };
  for (const instance of projection.instances) {
    for (const anchor of instance.geographicAnchors) addAnchor(anchor);
  }
  for (const anchor of projection.placeAnchors ?? []) addAnchor(anchor);

  return {
    datums: Object.freeze(
      [...byPlace.values()].sort((left, right) =>
        String(left.placeId).localeCompare(String(right.placeId)),
      ),
    ),
    byId: byPlace,
  };
}

/**
 * A collapsed entity cluster is also the aggregate geographic representation
 * for every canonical place it contains. Do not draw the represented place
 * pins underneath it; that duplicates both hit targets and visual semantics.
 * Interaction is the exception: an active place pin is restored so the user
 * can see the exact canonical anchor within the aggregate neighbourhood.
 */
function placeDatumsForClusterPresentation(
  places: readonly DeckWorldPlaceDatum[],
  clusters: readonly DeckWorldClusterDatum[],
  focus: WorldLabelFocus | null,
): readonly DeckWorldPlaceDatum[] {
  if (clusters.length === 0) return places;
  const representedPlaceIds = new Set<PlaceId>();
  for (const cluster of clusters) {
    for (const placeId of cluster.placeIds ?? []) representedPlaceIds.add(placeId);
  }
  if (representedPlaceIds.size === 0) return places;
  return Object.freeze(
    places.filter(
      (place) =>
        !representedPlaceIds.has(place.placeId) ||
        place.selected ||
        place.emphasized ||
        (focus?.kind === "place" && focus.id === place.placeId),
    ),
  );
}

function entityDatumUnchanged(
  previous: DeckWorldEntityDatum,
  position: WorldRenderPosition,
  selected: boolean,
  emphasized: boolean,
  visualWeight: number,
  label: string | undefined,
  entityKind: string | undefined,
  style?: WorldPresentationStyle,
): boolean {
  return (
    styleEqual(previous.style, style) &&
    previous.selected === selected &&
    previous.emphasized === emphasized &&
    previous.visualWeight === visualWeight &&
    previous.label === label &&
    previous.entityKind === entityKind &&
    positionEquals(previous.position, position)
  );
}

function entityDatums(
  instances: readonly ProjectedWorldInstance[],
  selection: WorldSelection | null,
  previous: ReadonlyMap<WorldInstanceId, DeckWorldEntityDatum>,
  offsetScaleForInstance: (instance: ProjectedWorldInstance) => number = () => 1,
  floatMetersForInstance: (instance: ProjectedWorldInstance) => number = () => 0,
  emphasizedEntityIds?: ReadonlySet<EntityId>,
  adjustPosition: (
    instance: ProjectedWorldInstance,
    position: WorldRenderPosition,
  ) => WorldRenderPosition = (_instance, position) => position,
): {
  readonly datums: readonly DeckWorldEntityDatum[];
  readonly byId: Map<WorldInstanceId, DeckWorldEntityDatum>;
  readonly byEntityId: Map<EntityId, readonly DeckWorldEntityDatum[]>;
} {
  const byId = new Map<WorldInstanceId, DeckWorldEntityDatum>();
  const result: DeckWorldEntityDatum[] = [];

  for (const instance of instances) {
    const basePosition = anchorPosition(
      instance,
      offsetScaleForInstance(instance),
      floatMetersForInstance(instance),
    );
    if (!basePosition) continue;
    const position = adjustPosition(instance, basePosition);
    const selected = selection?.kind === "entity" && selection.id === instance.canonicalId;
    const emphasized = emphasizedEntityIds?.has(instance.canonicalId) === true;
    const prior = previous.get(instance.id);
    const datum =
      prior &&
      entityDatumUnchanged(
        prior,
        position,
        selected,
        emphasized,
        instance.visualWeight,
        instance.label,
        instance.kind,
        instance.style,
      )
        ? prior
        : Object.freeze({
            kind: "entity" as const,
            entityId: instance.canonicalId,
            worldInstanceId: instance.id,
            ...(instance.label === undefined ? {} : { label: instance.label }),
            ...(instance.kind === undefined ? {} : { entityKind: instance.kind }),
            position,
            selected,
            emphasized,
            visualWeight: instance.visualWeight,
            ...(instance.style === undefined ? {} : { style: instance.style }),
          });
    byId.set(instance.id, datum);
    result.push(datum);
  }

  const datums = Object.freeze(
    result.sort((left, right) =>
      String(left.worldInstanceId).localeCompare(String(right.worldInstanceId)),
    ),
  );
  const mutableByEntityId = new Map<EntityId, DeckWorldEntityDatum[]>();
  for (const datum of datums) {
    const matches = mutableByEntityId.get(datum.entityId);
    if (matches) matches.push(datum);
    else mutableByEntityId.set(datum.entityId, [datum]);
  }
  const byEntityId = new Map<EntityId, readonly DeckWorldEntityDatum[]>();
  for (const [entityId, matches] of mutableByEntityId) {
    byEntityId.set(entityId, Object.freeze([...matches]));
  }

  return { datums, byId, byEntityId };
}

function worldPathEquals(
  left: readonly WorldRenderPosition[],
  right: readonly WorldRenderPosition[],
): boolean {
  return (
    left.length === right.length &&
    left.every((position, index) => {
      const counterpart = right[index];
      return counterpart !== undefined && positionEquals(position, counterpart);
    })
  );
}

function relationshipDatumUnchanged(
  previous: DeckWorldRelationshipDatum,
  edge: WorldProjection["edges"][number],
  path: readonly WorldRenderPosition[],
  selected: boolean,
  emphasized: boolean,
): boolean {
  return (
    styleEqual(previous.style, edge.style) &&
    previous.selected === selected &&
    previous.emphasized === emphasized &&
    previous.temporalWeight === edge.temporalWeight &&
    previous.label === edge.label &&
    previous.predicate === edge.predicate &&
    previous.sourceInstanceId === edge.sourceInstanceId &&
    previous.targetInstanceId === edge.targetInstanceId &&
    worldPathEquals(previous.path, path)
  );
}

interface WorldInstanceIndex {
  readonly positions: ReadonlyMap<WorldInstanceId, WorldRenderPosition>;
  readonly entityIds: ReadonlyMap<WorldInstanceId, EntityId>;
}

interface RelationshipRoutingContext {
  readonly routes: ReadonlyMap<RelationshipId, WorldRelationshipRouteHint>;
  offsetScaleForInstance(instance: ProjectedWorldInstance): number;
  floatMetersForInstance(instance: ProjectedWorldInstance): number;
  readonly activeDragInstanceId: WorldInstanceId | null;
}

function routedRelationshipPath(
  route: WorldRelationshipRouteHint,
  source: WorldRenderPosition,
  target: WorldRenderPosition,
  instanceById: ReadonlyMap<WorldInstanceId, ProjectedWorldInstance>,
  context: RelationshipRoutingContext,
): readonly WorldRenderPosition[] | null {
  if (
    route.points.length < 2 ||
    context.activeDragInstanceId === route.sourceId ||
    context.activeDragInstanceId === route.targetId
  ) {
    return null;
  }
  const sourceInstance = instanceById.get(route.sourceId);
  if (!sourceInstance) return null;
  const offsetScale = context.offsetScaleForInstance(sourceInstance);
  const floatMeters = context.floatMetersForInstance(sourceInstance);

  const liveSource = resolveWorldLocalLayoutPosition(
    sourceInstance,
    source,
    offsetScale,
    floatMeters,
  );
  const liveTarget = resolveWorldLocalLayoutPosition(
    sourceInstance,
    target,
    offsetScale,
    floatMeters,
  );
  const desiredSource = route.points[0];
  const desiredTarget = route.points[route.points.length - 1];
  if (!liveSource || !liveTarget || !desiredSource || !desiredTarget) return null;

  const sourceDeltaEast = liveSource.eastMeters - desiredSource.eastMeters;
  const sourceDeltaNorth = liveSource.northMeters - desiredSource.northMeters;
  const targetDeltaEast = liveTarget.eastMeters - desiredTarget.eastMeters;
  const targetDeltaNorth = liveTarget.northMeters - desiredTarget.northMeters;
  const points: WorldRenderPosition[] = [];

  for (const [index, point] of route.points.entries()) {
    const fraction = route.points.length <= 1 ? 0 : index / (route.points.length - 1);
    const oneMinusFraction = 1 - fraction;
    const projected = resolveWorldRenderPosition(
      {
        ...sourceInstance,
        localOffset: Object.freeze({
          eastMeters:
            point.eastMeters + sourceDeltaEast * oneMinusFraction + targetDeltaEast * fraction,
          northMeters:
            point.northMeters + sourceDeltaNorth * oneMinusFraction + targetDeltaNorth * fraction,
        }),
      },
      offsetScale,
      floatMeters,
    );
    if (!projected) return null;
    points.push(
      Object.freeze([
        projected[0],
        projected[1],
        source[2] + (target[2] - source[2]) * fraction,
      ]) as WorldRenderPosition,
    );
  }

  points[0] = source;
  points[points.length - 1] = target;
  return Object.freeze(points);
}

function relationshipDatums(
  projection: WorldProjection,
  index: WorldInstanceIndex,
  topology: WorldRenderTopologyIndex,
  selection: WorldSelection | null,
  previous: ReadonlyMap<RelationshipId, DeckWorldRelationshipDatum>,
  emphasizedRelationshipIds?: ReadonlySet<RelationshipId>,
  routing?: RelationshipRoutingContext,
): {
  readonly datums: readonly DeckWorldRelationshipDatum[];
  readonly byId: Map<RelationshipId, DeckWorldRelationshipDatum>;
} {
  const byId = new Map<RelationshipId, DeckWorldRelationshipDatum>();
  const result: DeckWorldRelationshipDatum[] = [];
  const instanceById = topology.instanceById;
  const lanes = topology.lanes;

  for (const edge of projection.edges) {
    const source = index.positions.get(edge.sourceInstanceId);
    const target = index.positions.get(edge.targetInstanceId);
    const sourceEntityId = index.entityIds.get(edge.sourceInstanceId);
    const targetEntityId = index.entityIds.get(edge.targetInstanceId);
    if (!source || !target || !sourceEntityId || !targetEntityId) continue;

    const selected = selection?.kind === "relationship" && selection.id === edge.id;
    const emphasized = emphasizedRelationshipIds?.has(edge.id) === true;
    const lane = lanes.get(edge.id) ?? 0;
    const route = routing?.routes.get(edge.id);
    const routedPath =
      route &&
      route.sourceId === edge.sourceInstanceId &&
      route.targetId === edge.targetInstanceId &&
      routing
        ? routedRelationshipPath(route, source, target, instanceById, routing)
        : null;
    const canonicalForward =
      String(edge.sourceInstanceId).localeCompare(String(edge.targetInstanceId)) <= 0;
    const canonicalPath = routedPath
      ? routedPath
      : relationshipEdgePath(
          canonicalForward ? source : target,
          canonicalForward ? target : source,
          lane,
        );
    const path = routedPath
      ? routedPath
      : canonicalForward
        ? canonicalPath
        : Object.freeze([...canonicalPath].reverse());
    const prior = previous.get(edge.id);
    const datum =
      prior && relationshipDatumUnchanged(prior, edge, path, selected, emphasized)
        ? prior
        : Object.freeze({
            kind: "relationship" as const,
            relationshipId: edge.id,
            ...(edge.label === undefined ? {} : { label: edge.label }),
            ...(edge.predicate === undefined ? {} : { predicate: edge.predicate }),
            sourceInstanceId: edge.sourceInstanceId,
            targetInstanceId: edge.targetInstanceId,
            sourceEntityId,
            targetEntityId,
            path,
            selected,
            emphasized,
            temporalWeight: edge.temporalWeight,
            ...(edge.style === undefined ? {} : { style: edge.style }),
          });
    byId.set(edge.id, datum);
    result.push(datum);
  }

  return {
    datums: Object.freeze(
      result.sort((left, right) =>
        String(left.relationshipId).localeCompare(String(right.relationshipId)),
      ),
    ),
    byId,
  };
}

/**
 * Arrowheads for rendered relationships with a visible (non-zero) extent.
 * Like labels they follow the zoom budget: selected/focused edges always
 * keep their marker, then the most temporally relevant ones. Every edge
 * still carries its directed source/target identity in its own datum and in
 * the accessibility snapshot. A marker is reused by reference while its
 * relationship datum is.
 */
function directionDatums(
  relationships: readonly DeckWorldRelationshipDatum[],
  zoom: number,
  focus: WorldLabelFocus | null,
  previous: ReadonlyMap<RelationshipId, DeckWorldDirectionDatum>,
  arrowLengthDegreesForEdge: (edge: DeckWorldRelationshipDatum) => number,
  targetClearanceDegreesForEdge: (edge: DeckWorldRelationshipDatum) => number,
): {
  readonly datums: readonly DeckWorldDirectionDatum[];
  readonly byId: Map<RelationshipId, DeckWorldDirectionDatum>;
} {
  const byId = new Map<RelationshipId, DeckWorldDirectionDatum>();
  const result: DeckWorldDirectionDatum[] = [];
  const marked = selectPrioritizedLabels(relationships, {
    budget: worldLabelBudget(zoom),
    isPinned: () => false,
    importance: (edge) => edge.temporalWeight,
    key: (edge) => edge.relationshipId,
  });
  const markedIds = new Set(marked.map((edge) => edge.relationshipId));
  const focusedEdge =
    focus?.kind === "relationship"
      ? relationships.find((edge) => edge.relationshipId === focus.id)
      : undefined;
  const stableMarked =
    focusedEdge && !markedIds.has(focusedEdge.relationshipId)
      ? Object.freeze([...marked, focusedEdge])
      : marked;

  for (const edge of stableMarked) {
    const arrowLengthDegrees = arrowLengthDegreesForEdge(edge);
    const targetClearanceDegrees = targetClearanceDegreesForEdge(edge);
    const prior = previous.get(edge.relationshipId);
    if (
      prior &&
      prior.edge === edge &&
      prior.arrowLengthDegrees === arrowLengthDegrees &&
      prior.targetClearanceDegrees === targetClearanceDegrees
    ) {
      byId.set(edge.relationshipId, prior);
      result.push(prior);
      continue;
    }
    const path = directedEdgePathArrowhead(edge.path, arrowLengthDegrees, targetClearanceDegrees);
    if (!path) continue;
    const datum: DeckWorldDirectionDatum = Object.freeze({
      kind: "relationship-direction",
      relationshipId: edge.relationshipId,
      sourceInstanceId: edge.sourceInstanceId,
      targetInstanceId: edge.targetInstanceId,
      sourceEntityId: edge.sourceEntityId,
      targetEntityId: edge.targetEntityId,
      edge,
      arrowLengthDegrees,
      targetClearanceDegrees,
      path,
      selected: edge.selected,
    });
    byId.set(edge.relationshipId, datum);
    result.push(datum);
  }

  return { datums: Object.freeze(result), byId };
}

interface WorldLabelFocus {
  readonly kind: WorldSelection["kind"];
  readonly id: string;
}

function labelDatumUnchanged(
  previous: DeckWorldLabelDatum,
  text: string,
  position: WorldRenderPosition,
  emphasized: boolean,
): boolean {
  return (
    previous.text === text &&
    previous.emphasized === emphasized &&
    positionEquals(previous.position, position)
  );
}

/**
 * Semantic label LOD. Text comes only from renderer-neutral projection
 * metadata (instance/anchor/edge labels). A zoom-dependent budget limits
 * optional labels per kind, preferring higher visual weight. Hover, focus,
 * and selection never change the base budget or declutter winners; an
 * interacted object whose label was suppressed by LOD or
 * collision placement is appended as an interaction override. While entities
 * are clustered individual labels are suppressed because their positions are
 * presentation-merged into clusters.
 */
const LABEL_HALO_PX = 3;
/** Same family as the app shell (site/styles.css) instead of deck's monospace default. */
/**
 * The app's own face (site/timeline-view.css). deck bakes glyphs into an
 * atlas once per family, so the surface uses the fallback stack until the
 * web font has loaded and then switches, instead of caching a fallback.
 */
const APP_FONT_FAMILY = "Monaspace Krypton Timeline";
const LABEL_FALLBACK_FONT_FAMILY = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const GRATICULE = worldGraticule();
const LABEL_MARKER_GAP_PX = 8;

const labelSizeCache = new Map<string, number>();

/** Pixel size of a `--text-*` design token, so canvas labels use the same scale as the interface. */
function textTokenPx(name: "2xs" | "xs", fallback: number): number {
  const cached = labelSizeCache.get(name);
  if (cached !== undefined) return cached;
  let px = fallback;
  if (typeof document !== "undefined" && typeof getComputedStyle === "function") {
    const raw = getComputedStyle(document.documentElement)
      .getPropertyValue(`--text-${name}`)
      .trim();
    const value = Number.parseFloat(raw);
    if (Number.isFinite(value) && value > 0) {
      px = raw.endsWith("rem") ? value * 16 : value;
    }
    // Cache only a real reading, so a call before the stylesheet loads does not pin the fallback.
    if (raw) labelSizeCache.set(name, px);
  }
  return px;
}

export function worldGraphLabelSize(
  datum: Pick<DeckWorldLabelDatum, "kind" | "emphasized">,
): number {
  // Place and cluster labels use the interface's xs step (12px); entity and relationship
  // labels use 2xs (11px), the smallest step. Semantic kind may establish hierarchy, but
  // interaction state never changes metrics, so hover/selection cannot trigger declutter relocation.
  if (datum.kind === "place-label" || datum.kind === "cluster-label") return textTokenPx("xs", 12);
  return textTokenPx("2xs", 11);
}

export function worldLabelCollisionPriority(
  datum: Pick<DeckWorldLabelDatum, "kind" | "emphasized">,
): number {
  // Selection/focus may change styling, never collision winners. Otherwise
  // choosing an object can cause unrelated labels to disappear or reflow.
  return datum.kind === "cluster-label"
    ? 240
    : datum.kind === "place-label"
      ? 200
      : datum.kind === "entity-label"
        ? 120
        : 80;
}

const LABEL_PLACEMENT_CELL_PX = 128;
const LABEL_PLACEMENT_PADDING_PX = 4;
const LABEL_EDGE_CLEARANCE_PX = 3;

function labelFootprint(datum: DeckWorldLabelDatum): {
  readonly width: number;
  readonly height: number;
} {
  const size = worldGraphLabelSize(datum);
  return Object.freeze({
    width: datum.text.length * size * 0.6 + LABEL_HALO_PX * 2,
    height: size * 0.9 + LABEL_HALO_PX * 2,
  });
}

/**
 * Prefer the conventional position for each semantic kind, then try the
 * remaining compass positions before hiding anything. Entity labels clear the
 * node body; place and relationship labels start above/below their anchors.
 */
function labelOffsetCandidates(
  datum: DeckWorldLabelDatum,
  width: number,
  height: number,
  markerRadiusPx = 0,
): readonly (readonly [number, number])[] {
  const clearance = Math.max(0, markerRadiusPx) + LABEL_MARKER_GAP_PX;
  const horizontal = clearance + width / 2;
  const vertical = clearance + height / 2;
  const nearHorizontal = width / 2 + clearance;
  const nearVertical = height / 2 + clearance;

  if (datum.kind === "entity-label") {
    return Object.freeze([
      [horizontal, 0],
      [-horizontal, 0],
      [0, -vertical],
      [0, vertical],
      [horizontal, -vertical],
      [horizontal, vertical],
      [-horizontal, -vertical],
      [-horizontal, vertical],
    ]);
  }

  if (datum.kind === "place-label") {
    return Object.freeze([
      [0, -nearVertical],
      [nearHorizontal, 0],
      [-nearHorizontal, 0],
      [0, nearVertical],
      [nearHorizontal, -nearVertical],
      [-nearHorizontal, -nearVertical],
      [nearHorizontal, nearVertical],
      [-nearHorizontal, nearVertical],
    ]);
  }

  if (datum.kind === "cluster-label") {
    return Object.freeze([
      [0, nearVertical],
      [nearHorizontal, 0],
      [-nearHorizontal, 0],
      [0, -nearVertical],
      [nearHorizontal, nearVertical],
      [-nearHorizontal, nearVertical],
      [nearHorizontal, -nearVertical],
      [-nearHorizontal, -nearVertical],
    ]);
  }

  return Object.freeze([
    [0, nearVertical],
    [0, -nearVertical],
    [nearHorizontal, 0],
    [-nearHorizontal, 0],
    [nearHorizontal, nearVertical],
    [-nearHorizontal, nearVertical],
    [nearHorizontal, -nearVertical],
    [-nearHorizontal, -nearVertical],
  ]);
}

function labelPixelOffset(datum: DeckWorldLabelDatum): [number, number] {
  const own = datum.pixelOffset;
  if (own) return [own[0], own[1]];
  const { width, height } = labelFootprint(datum);
  const [x, y] = labelOffsetCandidates(datum, width, height, 0)[0] ?? [0, 0];
  return [x, y];
}

function withLabelPixelOffset(
  datum: DeckWorldLabelDatum,
  offset: readonly [number, number],
): DeckWorldLabelDatum {
  if (datum.pixelOffset?.[0] === offset[0] && datum.pixelOffset?.[1] === offset[1]) return datum;
  return Object.freeze({
    ...datum,
    pixelOffset: Object.freeze([offset[0], offset[1]]) as readonly [number, number],
  }) as DeckWorldLabelDatum;
}

/**
 * Collision-aware screen-space placement. Labels stay on the nearest compass
 * ring around their semantic origin; ordinary labels are suppressed when none
 * of those nearby slots is clear. Zoom itself increases physical separation,
 * so labels naturally reappear as topology becomes readable. Interaction
 * overrides are appended separately and may use the least-conflicted nearby
 * slot, but never detach from their origin just to avoid a collision.
 */
export function placeWorldLabelDatums(
  datums: readonly DeckWorldLabelDatum[],
  zoom: number,
  markerRadiusPx: (datum: DeckWorldLabelDatum) => number,
  relationships: readonly DeckWorldRelationshipDatum[] = Object.freeze([]),
  requiredLabelKeys: ReadonlySet<string> = new Set<string>(),
): readonly DeckWorldLabelDatum[] {
  if (datums.length === 0) return Object.freeze([]);
  const tierZoom = worldLabelTierFloor(zoom);
  const scale = (512 / 360) * 2 ** Math.max(0, tierZoom);
  interface Box {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
    /** Set on node-marker obstacles so a label never collides with another node's icon. */
    readonly markerOwner?: string;
  }
  const grid = new Map<string, Box[]>();
  const blocksLabel = (box: Box, other: Box, ownerKey: string) =>
    other.markerOwner !== ownerKey && overlaps(box, other);
  interface EdgeSegment {
    readonly ax: number;
    readonly ay: number;
    readonly bx: number;
    readonly by: number;
  }
  const edgeGrid = new Map<string, EdgeSegment[]>();
  const cells = (box: Box): readonly string[] => {
    const keys: string[] = [];
    for (
      let x = Math.floor(box.left / LABEL_PLACEMENT_CELL_PX);
      x <= Math.floor(box.right / LABEL_PLACEMENT_CELL_PX);
      x += 1
    ) {
      for (
        let y = Math.floor(box.top / LABEL_PLACEMENT_CELL_PX);
        y <= Math.floor(box.bottom / LABEL_PLACEMENT_CELL_PX);
        y += 1
      ) {
        keys.push(`${x}:${y}`);
      }
    }
    return keys;
  };
  const overlaps = (left: Box, right: Box) =>
    left.left < right.right &&
    right.left < left.right &&
    left.top < right.bottom &&
    right.top < left.bottom;
  const placementPoint = (position: WorldRenderPosition): readonly [number, number] => {
    const latitudeScale = Math.max(0.2, Math.cos((position[1] * Math.PI) / 180));
    return Object.freeze([position[0] * scale * latitudeScale, -position[1] * scale]);
  };
  const pointInside = (x: number, y: number, box: Box) =>
    x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  const orientation = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
    (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const segmentCrosses = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    dx: number,
    dy: number,
  ) => {
    const boundsOverlap =
      Math.max(Math.min(ax, bx), Math.min(cx, dx)) <=
        Math.min(Math.max(ax, bx), Math.max(cx, dx)) &&
      Math.max(Math.min(ay, by), Math.min(cy, dy)) <= Math.min(Math.max(ay, by), Math.max(cy, dy));
    if (!boundsOverlap) return false;
    const abC = orientation(ax, ay, bx, by, cx, cy);
    const abD = orientation(ax, ay, bx, by, dx, dy);
    const cdA = orientation(cx, cy, dx, dy, ax, ay);
    const cdB = orientation(cx, cy, dx, dy, bx, by);
    return abC * abD <= 0 && cdA * cdB <= 0;
  };
  const edgeIntersectsBox = (segment: EdgeSegment, box: Box): boolean => {
    const expanded: Box = {
      left: box.left - LABEL_EDGE_CLEARANCE_PX,
      right: box.right + LABEL_EDGE_CLEARANCE_PX,
      top: box.top - LABEL_EDGE_CLEARANCE_PX,
      bottom: box.bottom + LABEL_EDGE_CLEARANCE_PX,
    };
    if (
      pointInside(segment.ax, segment.ay, expanded) ||
      pointInside(segment.bx, segment.by, expanded)
    ) {
      return true;
    }
    return (
      segmentCrosses(
        segment.ax,
        segment.ay,
        segment.bx,
        segment.by,
        expanded.left,
        expanded.top,
        expanded.right,
        expanded.top,
      ) ||
      segmentCrosses(
        segment.ax,
        segment.ay,
        segment.bx,
        segment.by,
        expanded.right,
        expanded.top,
        expanded.right,
        expanded.bottom,
      ) ||
      segmentCrosses(
        segment.ax,
        segment.ay,
        segment.bx,
        segment.by,
        expanded.right,
        expanded.bottom,
        expanded.left,
        expanded.bottom,
      ) ||
      segmentCrosses(
        segment.ax,
        segment.ay,
        segment.bx,
        segment.by,
        expanded.left,
        expanded.bottom,
        expanded.left,
        expanded.top,
      )
    );
  };

  for (const relationship of relationships) {
    for (let index = 0; index < relationship.path.length - 1; index += 1) {
      const start = relationship.path[index];
      const end = relationship.path[index + 1];
      if (!start || !end) continue;
      const [ax, ay] = placementPoint(start);
      const [bx, by] = placementPoint(end);
      const segment: EdgeSegment = { ax, ay, bx, by };
      const bounds: Box = {
        left: Math.min(ax, bx) - LABEL_EDGE_CLEARANCE_PX,
        right: Math.max(ax, bx) + LABEL_EDGE_CLEARANCE_PX,
        top: Math.min(ay, by) - LABEL_EDGE_CLEARANCE_PX,
        bottom: Math.max(ay, by) + LABEL_EDGE_CLEARANCE_PX,
      };
      for (const key of cells(bounds)) {
        const bucket = edgeGrid.get(key);
        if (bucket) bucket.push(segment);
        else edgeGrid.set(key, [segment]);
      }
    }
  }

  const radiusByKey = new Map<string, number>();
  for (const datum of datums) {
    const radius = Math.max(0, markerRadiusPx(datum));
    radiusByKey.set(datum.key, radius);
    if (radius <= 0) continue;
    const [mx, my] = placementPoint(datum.position);
    const markerBox: Box = {
      left: mx - radius,
      right: mx + radius,
      top: my - radius,
      bottom: my + radius,
      markerOwner: datum.key,
    };
    for (const key of cells(markerBox)) {
      const bucket = grid.get(key);
      if (bucket) bucket.push(markerBox);
      else grid.set(key, [markerBox]);
    }
  }

  const placed: DeckWorldLabelDatum[] = [];
  for (const datum of datums) {
    const footprint = labelFootprint(datum);
    const [anchorX, anchorY] = placementPoint(datum.position);
    const baseCandidates = labelOffsetCandidates(
      datum,
      footprint.width,
      footprint.height,
      radiusByKey.get(datum.key) ?? 0,
    );
    const required = requiredLabelKeys.has(datum.key);
    const candidates = baseCandidates;
    let chosen: readonly [number, number] | null = null;
    let chosenBox: Box | null = null;
    let fallback: {
      readonly offset: readonly [number, number];
      readonly box: Box;
      readonly conflictScore: number;
    } | null = null;

    for (const offset of candidates) {
      const centerX = anchorX + offset[0];
      const centerY = anchorY + offset[1];
      const box: Box = {
        left: centerX - footprint.width / 2 - LABEL_PLACEMENT_PADDING_PX,
        right: centerX + footprint.width / 2 + LABEL_PLACEMENT_PADDING_PX,
        top: centerY - footprint.height / 2 - LABEL_PLACEMENT_PADDING_PX,
        bottom: centerY + footprint.height / 2 + LABEL_PLACEMENT_PADDING_PX,
      };
      const keys = cells(box);
      const labelBlocked = keys.some((key) =>
        grid.get(key)?.some((other) => blocksLabel(box, other, datum.key)),
      );
      const edgeBlocked = keys.some((key) =>
        edgeGrid.get(key)?.some((segment) => edgeIntersectsBox(segment, box)),
      );
      if (!labelBlocked && !edgeBlocked) {
        chosen = offset;
        chosenBox = box;
        break;
      }
      if (required) {
        // Keep the common path at the original short-circuit cost. Only
        // required selected semantic labels and selected-node incident edge labels pay for a scored fallback.
        const labelConflictCount = keys.reduce(
          (count, key) =>
            count +
            (grid.get(key)?.filter((other) => blocksLabel(box, other, datum.key)).length ?? 0),
          0,
        );
        const edgeConflictCount = keys.reduce(
          (count, key) =>
            count +
            (edgeGrid.get(key)?.filter((segment) => edgeIntersectsBox(segment, box)).length ?? 0),
          0,
        );
        // Required interaction labels must remain readable even in a saturated
        // local graph. Prefer the least-conflicted deterministic nearby slot
        // rather than moving the label far enough to lose its semantic origin.
        const conflictScore = labelConflictCount * 100 + edgeConflictCount;
        if (!fallback || conflictScore < fallback.conflictScore) {
          fallback = { offset, box, conflictScore };
        }
      }
    }

    if ((!chosen || !chosenBox) && required && fallback) {
      chosen = fallback.offset;
      chosenBox = fallback.box;
    }
    if (!chosen || !chosenBox) continue;

    const placedDatum = withLabelPixelOffset(datum, chosen);
    placed.push(placedDatum);
    for (const key of cells(chosenBox)) {
      const bucket = grid.get(key);
      if (bucket) bucket.push(chosenBox);
      else grid.set(key, [chosenBox]);
    }
  }

  return Object.freeze(placed);
}

function labelDatums(input: {
  readonly places: readonly DeckWorldPlaceDatum[];
  readonly clusters: readonly DeckWorldClusterDatum[];
  readonly relationships: readonly DeckWorldRelationshipDatum[];
  readonly entities: readonly DeckWorldEntityDatum[];
  readonly entitiesByEntityId: ReadonlyMap<EntityId, readonly DeckWorldEntityDatum[]>;
  readonly clustered: boolean;
  readonly zoom: number;
  readonly focus: WorldLabelFocus | null;
  readonly selection: WorldSelection | null;
  readonly hoverSelection: WorldSelection | null;
  readonly hoveredClusterId: string | null;
  readonly contextEntityIds: ReadonlySet<EntityId>;
  readonly contextRelationshipIds: ReadonlySet<RelationshipId>;
  readonly activeRelationshipIds: ReadonlySet<RelationshipId>;
  readonly previous: ReadonlyMap<string, DeckWorldLabelDatum>;
  readonly entityMarkerRadiusPx: (instanceId: WorldInstanceId) => number;
  readonly placeMarkerRadiusPx: (placeId: PlaceId) => number;
  readonly clusterMarkerRadiusPx: (cluster: DeckWorldClusterDatum) => number;
  /** Name of the member that leads a sub-group; used when a place holds several clusters. */
  readonly clusterLeadLabel?: (cluster: DeckWorldClusterDatum) => string | undefined;
}): {
  readonly datums: readonly DeckWorldLabelDatum[];
  readonly byKey: Map<string, DeckWorldLabelDatum>;
} {
  const budget = worldLabelBudget(input.zoom);
  const focused = (kind: WorldSelection["kind"], id: string) =>
    input.focus?.kind === kind && input.focus.id === id;
  const byKey = new Map<string, DeckWorldLabelDatum>();
  const result: DeckWorldLabelDatum[] = [];
  const markerRadiusByKey = new Map<string, number>();
  // Stable declutter priority is geometry/semantics only: entity visual
  // weight, fixed place importance, and down-weighted relationships. Interaction
  // styling is deliberately excluded so selection cannot reorder the pass.
  const priority = new Map<DeckWorldLabelDatum, readonly [number, number, number]>();
  const emit = (
    key: string,
    text: string,
    position: WorldRenderPosition,
    emphasized: boolean,
    create: () => DeckWorldLabelDatum,
    group = 0,
    importance = 0,
  ) => {
    const prior = input.previous.get(key);
    const datum =
      prior && labelDatumUnchanged(prior, text, position, emphasized) ? prior : create();
    byKey.set(key, datum);
    result.push(datum);
    // Interaction emphasis must not affect label ordering or placement.
    priority.set(datum, [1, -importance, group]);
  };

  const placeById = new Map(input.places.map((place) => [place.placeId, place] as const));
  const clusteredPlaceIds = new Set<PlaceId>();
  for (const cluster of input.clusters) {
    for (const placeId of cluster.placeIds ?? []) clusteredPlaceIds.add(placeId);
  }
  const clusterInteracted = (cluster: DeckWorldClusterDatum): boolean => {
    if (input.hoveredClusterId === cluster.clusterId) return true;
    const placeIds = cluster.placeIds ?? [];
    if (
      placeIds.some(
        (placeId) =>
          (input.selection?.kind === "place" && input.selection.id === placeId) ||
          (input.focus?.kind === "place" && input.focus.id === placeId),
      )
    ) {
      return true;
    }
    return cluster.clusterMembers.some(
      (member) =>
        (input.selection?.kind === "entity" && input.selection.id === member.entityId) ||
        (input.focus?.kind === "entity" && input.focus.id === member.entityId),
    );
  };
  const clustersAtPlace = new Map<PlaceId, number>();
  for (const cluster of input.clusters) {
    for (const placeId of cluster.placeIds ?? []) {
      clustersAtPlace.set(placeId, (clustersAtPlace.get(placeId) ?? 0) + 1);
    }
  }
  // The marker's independent centered count is the sole visible numeric summary.
  // Keep meaningful place/sub-group names, but never emit a second aggregate label.
  const clusterLabelText = (cluster: DeckWorldClusterDatum): string | undefined => {
    const placeIds = cluster.placeIds ?? [];
    if (placeIds.length !== 1) return undefined;
    const [placeId] = placeIds;
    const siblingGroup = (clustersAtPlace.get(placeId as PlaceId) ?? 0) > 1;
    const lead = siblingGroup ? input.clusterLeadLabel?.(cluster) : undefined;
    return lead || (placeId ? placeById.get(placeId)?.label : undefined) || undefined;
  };
  const clusters = selectPrioritizedLabels(
    input.clusters.filter((cluster) => clusterLabelText(cluster)),
    {
      budget,
      isPinned: () => false,
      importance: (cluster) => cluster.clusterMembers.length + cluster.visualWeight,
      key: (cluster) => cluster.clusterId,
    },
  );
  for (const cluster of clusters) {
    const text = clusterLabelText(cluster);
    if (!text) continue;
    const emphasized = clusterInteracted(cluster);
    const key = `cluster:${cluster.clusterId}`;
    markerRadiusByKey.set(key, input.clusterMarkerRadiusPx(cluster));
    emit(
      key,
      text,
      cluster.position,
      emphasized,
      () =>
        Object.freeze({
          kind: "cluster-label",
          key,
          clusterId: cluster.clusterId,
          placeIds: Object.freeze([...(cluster.placeIds ?? [])]),
          memberEntityIds: Object.freeze(cluster.clusterMembers.map((member) => member.entityId)),
          memberCount: cluster.clusterMembers.length,
          text,
          position: cluster.position,
          emphasized,
        }),
      -1,
      cluster.clusterMembers.length + cluster.visualWeight,
    );
  }

  const places = selectPrioritizedLabels(
    input.places.filter(
      (place) =>
        worldShowsOrdinaryPlaceLabels(input.zoom) &&
        place.label &&
        !clusteredPlaceIds.has(place.placeId),
    ),
    {
      budget,
      isPinned: () => false,
      importance: () => 0,
      key: (place) => place.placeId,
    },
  );
  for (const place of places) {
    const text = place.label ?? "";
    const emphasized = focused("place", place.placeId);
    const key = `place:${place.placeId}`;
    markerRadiusByKey.set(key, input.placeMarkerRadiusPx(place.placeId));
    emit(
      key,
      text,
      place.position,
      emphasized,
      () =>
        Object.freeze({
          kind: "place-label",
          key,
          placeId: place.placeId,
          text,
          position: place.position,
          emphasized,
        }),
      0,
      0.5,
    );
  }

  const pinnedEntity = (entity: DeckWorldEntityDatum) => focused("entity", entity.entityId);
  const entities = selectPrioritizedLabels(
    input.entities.filter((entity) => entity.label),
    {
      budget,
      isPinned: pinnedEntity,
      importance: (entity) => entity.visualWeight,
      key: (entity) => entity.worldInstanceId,
    },
  );
  for (const entity of entities) {
    const text = entity.label ?? "";
    const emphasized = pinnedEntity(entity);
    const key = `entity:${entity.worldInstanceId}`;
    markerRadiusByKey.set(key, input.entityMarkerRadiusPx(entity.worldInstanceId));
    emit(
      key,
      text,
      entity.position,
      emphasized,
      () =>
        Object.freeze({
          kind: "entity-label",
          key,
          entityId: entity.entityId,
          worldInstanceId: entity.worldInstanceId,
          text,
          position: entity.position,
          emphasized,
        }),
      1,
      entity.visualWeight,
    );
  }

  const pinnedRelationship = (relationship: DeckWorldRelationshipDatum) =>
    focused("relationship", relationship.relationshipId);
  const relationships = selectPrioritizedLabels(
    input.relationships.filter((relationship) => relationship.label),
    {
      // Relationship predicates are semantic graph content, but they must
      // obey the same zoom budget at every scale. Dense local graphs otherwise
      // become unreadable as soon as detail zoom is reached.
      budget,
      isPinned: () => false,
      importance: (relationship) => relationship.temporalWeight,
      key: (relationship) => relationship.relationshipId,
    },
  );
  for (const relationship of relationships) {
    const text = relationship.label ?? "";
    const emphasized = pinnedRelationship(relationship);
    const position = edgePathMidpoint(relationship.path);
    const key = `relationship:${relationship.relationshipId}`;
    emit(
      key,
      text,
      position,
      emphasized,
      () =>
        Object.freeze({
          kind: "relationship-label",
          key,
          relationshipId: relationship.relationshipId,
          sourceInstanceId: relationship.sourceInstanceId,
          targetInstanceId: relationship.targetInstanceId,
          text,
          position,
          emphasized,
        }),
      2,
      relationship.temporalWeight * 0.4,
    );
  }

  const ordered = [...result].sort((left, right) => {
    const a = priority.get(left) ?? [1, 3, 0];
    const b = priority.get(right) ?? [1, 3, 0];
    return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  });
  const placed = placeWorldLabelDatums(
    ordered,
    input.zoom,
    (datum) => markerRadiusByKey.get(datum.key) ?? 0,
    input.relationships,
  );
  const placedByKey = new Map(placed.map((datum) => [datum.key, datum] as const));

  // Interaction is an explicit exception to ordinary label LOD. Append only
  // labels that the stable base pass omitted, so labels already visible keep
  // their datum identity and placement while the active object can identify
  // itself without forcing the whole dense scene back into view.
  const interactionLabels: DeckWorldLabelDatum[] = [];
  const queueInteractionLabel = (datum: DeckWorldLabelDatum, markerRadiusPx: number): void => {
    if (placedByKey.has(datum.key) || interactionLabels.some((item) => item.key === datum.key)) {
      return;
    }
    markerRadiusByKey.set(datum.key, markerRadiusPx);
    interactionLabels.push(datum);
    byKey.set(datum.key, datum);
  };

  // Interaction overlays are appended after the stable base pass and never
  // displace established labels. Directly selected semantic labels and
  // selected-node incident edge labels are readability exceptions: when every
  // nearby slot conflicts they may use the least-conflicted deterministic
  // fallback rather than disappear or drift away.
  for (const cluster of input.clusters) {
    if (!clusterInteracted(cluster)) continue;
    const key = `cluster:${cluster.clusterId}`;
    if (placedByKey.has(key)) continue;
    const text = clusterLabelText(cluster);
    if (!text) continue;
    const prior = input.previous.get(key);
    const datum =
      prior && labelDatumUnchanged(prior, text, cluster.position, true)
        ? prior
        : Object.freeze({
            kind: "cluster-label",
            key,
            clusterId: cluster.clusterId,
            placeIds: Object.freeze([...(cluster.placeIds ?? [])]),
            memberEntityIds: Object.freeze(cluster.clusterMembers.map((member) => member.entityId)),
            memberCount: cluster.clusterMembers.length,
            text,
            position: cluster.position,
            emphasized: true,
          });
    queueInteractionLabel(datum, input.clusterMarkerRadiusPx(cluster));
  }

  const requiredInteractionLabelKeys = new Set<string>();
  const interactionPlaceIds = new Set<PlaceId>();
  if (input.selection?.kind === "place") {
    interactionPlaceIds.add(input.selection.id);
    requiredInteractionLabelKeys.add(`place:${input.selection.id}`);
  }
  if (input.hoverSelection?.kind === "place") interactionPlaceIds.add(input.hoverSelection.id);
  if (input.focus?.kind === "place") interactionPlaceIds.add(input.focus.id as PlaceId);
  // Place labels are revealed only by direct place interaction. Neighborhood
  // emphasis from hovering/selecting nodes or relationships may style an
  // already-visible place label, but it must not resurrect one suppressed by
  // the ordinary LOD/declutter pass.
  for (const place of input.places) {
    if (!interactionPlaceIds.has(place.placeId)) continue;
    const key = `place:${place.placeId}`;
    if (placedByKey.has(key)) continue;
    const text = place.label?.trim() || String(place.placeId);
    const prior = input.previous.get(key);
    const datum =
      prior && labelDatumUnchanged(prior, text, place.position, true)
        ? prior
        : Object.freeze({
            kind: "place-label",
            key,
            placeId: place.placeId,
            text,
            position: place.position,
            emphasized: true,
          });
    queueInteractionLabel(datum, input.placeMarkerRadiusPx(place.placeId));
  }

  const interactionEntityIds = new Set<EntityId>(input.contextEntityIds);
  if (input.selection?.kind === "entity") interactionEntityIds.add(input.selection.id);
  if (input.hoverSelection?.kind === "entity") interactionEntityIds.add(input.hoverSelection.id);
  if (input.focus?.kind === "entity") interactionEntityIds.add(input.focus.id as EntityId);
  const addRelationshipEndpointEntities = (selection: WorldSelection | null) => {
    if (selection?.kind !== "relationship") return;
    const relationship = input.relationships.find(
      (candidate) => candidate.relationshipId === selection.id,
    );
    if (!relationship) return;
    interactionEntityIds.add(relationship.sourceEntityId);
    interactionEntityIds.add(relationship.targetEntityId);
    // A directly interacted edge must identify its two endpoints even if the
    // ordinary declutter pass omitted their labels.
    requiredInteractionLabelKeys.add(`entity:${relationship.sourceInstanceId}`);
    requiredInteractionLabelKeys.add(`entity:${relationship.targetInstanceId}`);
  };
  addRelationshipEndpointEntities(input.selection);
  addRelationshipEndpointEntities(input.hoverSelection);
  if (interactionEntityIds.size > 0) {
    const interactionEntities = new Map<WorldInstanceId, DeckWorldEntityDatum>();
    for (const entityId of interactionEntityIds) {
      for (const entity of input.entitiesByEntityId.get(entityId) ?? []) {
        interactionEntities.set(entity.worldInstanceId, entity);
      }
    }
    for (const entity of interactionEntities.values()) {
      const key = `entity:${entity.worldInstanceId}`;
      if (placedByKey.has(key)) continue;
      if (
        (input.selection?.kind === "entity" && input.selection.id === entity.entityId) ||
        (input.hoverSelection?.kind === "entity" && input.hoverSelection.id === entity.entityId) ||
        (input.focus?.kind === "entity" && input.focus.id === entity.entityId)
      ) {
        requiredInteractionLabelKeys.add(key);
      }

      const text = entity.label?.trim() || String(entity.entityId);
      const emphasized = focused("entity", entity.entityId);
      const prior = input.previous.get(key);
      const datum =
        prior && labelDatumUnchanged(prior, text, entity.position, emphasized)
          ? prior
          : Object.freeze({
              kind: "entity-label",
              key,
              entityId: entity.entityId,
              worldInstanceId: entity.worldInstanceId,
              text,
              position: entity.position,
              emphasized,
            });
      queueInteractionLabel(datum, input.entityMarkerRadiusPx(entity.worldInstanceId));
    }
  }

  const interactionRelationshipIds = new Set<RelationshipId>(input.contextRelationshipIds);
  // Selecting a place exposes its incident edges. Their predicates must remain
  // readable just as they do for a directly selected node's incident edges.
  const requiredEdgeCap = worldRequiredEdgeLabelCap(input.zoom);
  const weightById = new Map(
    input.relationships.map((edge) => [edge.relationshipId, edge.temporalWeight] as const),
  );
  /** Most important incident edges stay required; the rest only appear when a slot is free. */
  const requireTopEdges = (ids: readonly RelationshipId[]): void => {
    const ranked = [...ids].sort(
      (a, b) =>
        (weightById.get(b) ?? 0) - (weightById.get(a) ?? 0) || String(a).localeCompare(String(b)),
    );
    for (const id of ranked.slice(0, requiredEdgeCap)) {
      requiredInteractionLabelKeys.add(`relationship:${id}`);
    }
  };
  if (input.selection?.kind === "place") requireTopEdges([...input.contextRelationshipIds]);
  for (const relationshipId of input.activeRelationshipIds) {
    interactionRelationshipIds.add(relationshipId);
    requiredInteractionLabelKeys.add(`relationship:${relationshipId}`);
  }
  if (input.selection?.kind === "entity") {
    const incident: RelationshipId[] = [];
    for (const relationship of input.relationships) {
      if (
        relationship.sourceEntityId !== input.selection.id &&
        relationship.targetEntityId !== input.selection.id
      ) {
        continue;
      }
      interactionRelationshipIds.add(relationship.relationshipId);
      incident.push(relationship.relationshipId);
    }
    requireTopEdges(incident);
  }
  if (input.selection?.kind === "relationship") {
    interactionRelationshipIds.add(input.selection.id);
    requiredInteractionLabelKeys.add(`relationship:${input.selection.id}`);
  }
  if (input.hoverSelection?.kind === "relationship") {
    interactionRelationshipIds.add(input.hoverSelection.id);
    requiredInteractionLabelKeys.add(`relationship:${input.hoverSelection.id}`);
  }
  if (input.focus?.kind === "relationship") {
    interactionRelationshipIds.add(input.focus.id as RelationshipId);
  }
  if (interactionRelationshipIds.size > 0) {
    for (const relationship of input.relationships) {
      if (!interactionRelationshipIds.has(relationship.relationshipId)) {
        continue;
      }
      const key = `relationship:${relationship.relationshipId}`;
      if (placedByKey.has(key)) continue;
      const text = relationship.label?.trim() || String(relationship.relationshipId);
      const position = edgePathMidpoint(relationship.path);
      const prior = input.previous.get(key);
      const datum =
        prior && labelDatumUnchanged(prior, text, position, true)
          ? prior
          : Object.freeze({
              kind: "relationship-label",
              key,
              relationshipId: relationship.relationshipId,
              sourceInstanceId: relationship.sourceInstanceId,
              targetInstanceId: relationship.targetInstanceId,
              text,
              position,
              emphasized: true,
            });
      queueInteractionLabel(datum, 0);
    }
  }

  const datums =
    interactionLabels.length === 0
      ? placed
      : placeWorldLabelDatums(
          Object.freeze([...placed, ...interactionLabels]),
          input.zoom,
          (datum) => markerRadiusByKey.get(datum.key) ?? 0,
          input.relationships,
          requiredInteractionLabelKeys,
        );
  const finalByKey = new Map(datums.map((datum) => [datum.key, datum] as const));
  for (const key of [...byKey.keys()]) {
    const placedDatum = finalByKey.get(key);
    if (placedDatum) byKey.set(key, placedDatum);
    else byKey.delete(key);
  }
  return { datums, byKey };
}

function screenPointFromDoubleClickEvent(event: DoubleClickEvent): ScreenPoint | null {
  const x = event.offsetX;
  const y = event.offsetY;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  ) {
    return null;
  }
  return Object.freeze({ x, y });
}

function selectionEquals(left: WorldSelection, right: WorldSelection | null): boolean {
  return right !== null && left.kind === right.kind && left.id === right.id;
}

interface WorldPlaceInteractionReveal {
  readonly instanceIds: ReadonlySet<WorldInstanceId>;
  readonly relationshipIds: ReadonlySet<RelationshipId>;
}

function placeInteractionReveal(
  projection: WorldProjection,
  selection: WorldSelection | null,
): WorldPlaceInteractionReveal {
  const instanceIds = new Set<WorldInstanceId>();
  const relationshipIds = new Set<RelationshipId>();
  if (selection?.kind !== "place") return Object.freeze({ instanceIds, relationshipIds });

  const direct = new Set<WorldInstanceId>();
  for (const instance of projection.instances) {
    if (!instance.geographicAnchors.some((anchor) => anchor.placeId === selection.id)) continue;
    direct.add(instance.id);
    instanceIds.add(instance.id);
  }
  for (const edge of projection.edges) {
    if (!direct.has(edge.sourceInstanceId) && !direct.has(edge.targetInstanceId)) continue;
    relationshipIds.add(edge.id);
    instanceIds.add(edge.sourceInstanceId);
    instanceIds.add(edge.targetInstanceId);
  }
  return Object.freeze({ instanceIds, relationshipIds });
}

function worldHitFromPicking(info: DeckRuntimePickingInfo | null): WorldHit | null {
  if (!info || !isRecord(info.object)) return null;
  const object = info.object;

  if (
    object.kind === "entity" &&
    typeof object.entityId === "string" &&
    typeof object.worldInstanceId === "string"
  ) {
    return Object.freeze({
      kind: "entity",
      entityId: object.entityId as EntityId,
      worldInstanceId: object.worldInstanceId as WorldInstanceId,
    });
  }

  if (
    (object.kind === "relationship" || object.kind === "relationship-direction") &&
    typeof object.relationshipId === "string"
  ) {
    return Object.freeze({
      kind: "relationship",
      relationshipId: object.relationshipId as RelationshipId,
    });
  }

  if (object.kind === "place" && typeof object.placeId === "string") {
    return Object.freeze({
      kind: "place",
      placeId: object.placeId as PlaceId,
    });
  }

  return null;
}

function clusterIdFromPicking(info: DeckRuntimePickingInfo | null): string | null {
  if (!info || !isRecord(info.object) || info.object.kind !== "cluster") return null;
  return typeof info.object.clusterId === "string" ? info.object.clusterId : null;
}

function clusterPositionFromPicking(
  info: DeckRuntimePickingInfo | null,
): WorldRenderPosition | null {
  if (!info || !isRecord(info.object) || info.object.kind !== "cluster") return null;
  const position = info.object.position;
  if (!Array.isArray(position) || position.length < 2) return null;
  const longitude = position[0];
  const latitude = position[1];
  const altitude = position[2] ?? 0;
  if (
    typeof longitude !== "number" ||
    typeof latitude !== "number" ||
    typeof altitude !== "number" ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(altitude)
  ) {
    return null;
  }
  return Object.freeze([longitude, latitude, altitude]) as WorldRenderPosition;
}

const WORLD_STYLE_CACHE_LIMIT = 512;

function setBoundedCache<K, V>(cache: Map<K, V>, key: K, value: V, limit: number): void {
  if (!cache.has(key) && cache.size >= limit) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

export class DeckWorldSurface implements WorldSurface {
  readonly #runtime: DeckWorldRuntime;
  readonly #labelCollisionExtension: unknown | null;
  readonly #deck: DeckRuntimeInstance;
  readonly #globeView: unknown;
  readonly #localView: unknown | null;
  readonly #container: HTMLElement;
  #viewport: { readonly width: number; readonly height: number } | null = null;
  #viewportObserver: { disconnect(): void } | null = null;
  #controls: HTMLElement | null = null;
  #zoomSlider: HTMLInputElement | null = null;
  #basemap: WorldBasemap | null = null;
  #playbackStopFrames = new WeakMap<
    RouteCoordinate,
    {
      viewport: { width: number; height: number };
      zoom: number;
      regional: boolean;
    }
  >();
  #storyRoutes: readonly StoryRoutePath[] = [];
  #storyPlaybackFollowing = false;
  #storyPlaybackTrail: StoryPlaybackTrail | null = null;
  #pathDashExtension: unknown;
  #palette: WorldGraphPalette = WORLD_LIGHT_PALETTE;
  #theme: WorldThemeColors = worldThemeColors(WORLD_LIGHT_PALETTE);
  #themeQuery: MediaQueryList | null = null;
  readonly #nodeStyles = new Map<string, WorldNodeStyle>();
  readonly #edgeStyles = new Map<string, WorldEdgeStyle>();
  readonly #handleThemeChange = () => {
    if (this.#destroyed) return;
    this.#applyTheme();
    this.#render();
  };
  #visibleLabelCache: readonly DeckWorldLabelDatum[] = [];
  readonly #lineClipCache = new Map<
    string,
    {
      readonly key: string;
      readonly source: unknown;
      readonly lines: readonly (readonly WorldRenderPosition[])[];
    }
  >();
  #labelFontFamily = LABEL_FALLBACK_FONT_FAMILY;
  #projection: WorldProjection = Object.freeze({
    instances: Object.freeze([]),
    edges: Object.freeze([]),
  });
  #temporalPreviewActive = false;
  #temporalCommit = false;
  // Reduced motion removes exits immediately. Remember only poses during a
  // scrub so a reversal through an empty frame can still restore placement.
  #scrubPoses = new Map<WorldInstanceId, WorldRenderContinuitySample>();
  #hasProjection = false;
  #temporalNodes = new WorldTemporalVisibility<WorldInstanceId>(190, 0, 40);
  #temporalEdges = new WorldTemporalVisibility<RelationshipId>(150, 45, 0);
  #departingNodes = new Map<
    WorldInstanceId,
    {
      datum: DeckWorldEntityDatum;
      sample: WorldRenderContinuitySample;
      label?: DeckWorldLabelDatum;
      tether?: DeckWorldTether;
    }
  >();
  #departingEdges = new Map<
    RelationshipId,
    {
      datum: DeckWorldRelationshipDatum;
      alpha: number;
      arrow?: DeckWorldDirectionDatum;
      label?: DeckWorldLabelDatum;
    }
  >();
  #lastVisibleRelationships: readonly DeckWorldTemporalRelationshipDatum[] = [];
  #temporalVisibleEdges = new Set<RelationshipId>();
  #temporalLabels = new Map<string, DeckWorldLabelDatum>();
  #temporalVisibleNodes = new Set<WorldInstanceId>();
  #temporalBaseLayers: readonly unknown[] | null = null;
  #temporalFrame: number | null = null;
  #temporalVisualRevision = 0;
  readonly #topologyIndex = new WorldRenderTopologyIndex(this.#projection);
  #relationshipRouteHints: ReadonlyMap<RelationshipId, WorldRelationshipRouteHint> = new Map();
  #selection: WorldSelection | null = null;
  #hoverSelection: WorldSelection | null = null;
  #outlineFocusSelection: WorldSelection | null = null;
  #localHoverSelection: WorldSelection | null = null;
  #contextRelationshipIds: ReadonlySet<RelationshipId> = new Set();
  #hoverClusterId: string | null = null;
  #camera: WorldCameraState;
  // True once the camera was chosen explicitly (constructor, setCamera,
  // focus, or user navigation); until then content auto-fits once.
  #cameraOwned = false;
  // True while the camera is the automatic content fit and nobody has moved
  // it since; a resize then re-fits (the first fit can run before layout).
  #autoFitted = false;
  #autoFitMode: "globe" | "content" = "content";
  // Only the first automatic content fit may use the deck-owned startup flight.
  // Explicit cameras, user navigation, resize refits, and toolbar reframing stay direct.
  #startupFlightPending = false;
  #startupFlightTarget: WorldCameraState | null = null;
  // Equatorial reference values used only to detect zoom-driven presentation changes.
  // Actual node geometry derives its scale/float from each instance's primary anchor latitude.
  #offsetScale = 1;
  #floatMeters = 0;
  #projectionHandoffPresentation = new Map<WorldInstanceId, WorldRenderContinuitySample>();
  #projectionHandoffFresh = false;
  #spatialMode: WorldSpatialMode = "globe";
  #cameraInteractionActive = false;
  // Zoom-derived semantic presentation stays fixed for the lifetime of one
  // camera gesture/transition. D3 may keep updating positions underneath it,
  // but node magnification/float/LOD/clustering reconcile only after camera
  // ownership settles so two independent transforms never fight each other.
  #cameraPresentationZoom: number | null = null;
  #presentationEaseFrame: number | null = null;
  #cameraInteractionSink: DeckWorldCameraInteractionSink | null = null;
  #pendingSpatialModeSync = false;
  // A controller-generated transition target has been handed to deck.gl but the
  // transition has not reported itself running yet. deck.gl briefly reports the
  // interrupted transition as settled in between, which must not flush a
  // deferred view swap underneath the transition that is about to start.
  #transitionStartPending = false;
  #spatialModeFlushTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  #transitionStartTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  #pendingClusterLifecycleSync = false;
  #nodeDragSink: DeckWorldNodeDragSink | null = null;
  #clusterForceSink: DeckWorldClusterForceSink | null = null;
  #overviewGroups: {
    topology: WorldRenderTopologyIndex["lanes"];
    capacity: number;
    groups: ReadonlyMap<WorldInstanceId, WorldInstanceId>;
  } | null = null;
  #clusterPhase: WorldClusterLifecyclePhase = "expanded";
  #clusterPlaceIds: readonly PlaceId[] = Object.freeze([]);
  // Explicit multi-place drill-in is presentation state only. It mirrors the
  // existing selected-place escape hatch without assigning arbitrary canonical
  // selection to an aggregate cluster.
  #revealedClusterPlaceIds: ReadonlySet<PlaceId> = new Set();
  /** Sub-groups opened one at a time inside a crowded place (presentation only). */
  #revealedClusterMemberIds: ReadonlySet<WorldInstanceId> = new Set();
  /**
   * Members of the spots the viewer has split into their sub-groups. A spot is
   * one marker with the total until it is tapped; this stays set while one of
   * its sub-groups is opened, so Back can return to the sub-group level first.
   */
  #revealedSpotMemberIds: ReadonlySet<WorldInstanceId> = new Set();
  /** Thin lines tying split sub-groups to the true place of their spot. */
  /** Group markers on screen, kept clear of by the single markers. */
  #groupObstacles: readonly { readonly x: number; readonly y: number; readonly r: number }[] =
    Object.freeze([]);
  #groupObstacleSignature = "";
  /** Drawn place pin heads on screen, kept clear of by the entity markers. */
  #placePinObstacles: readonly { readonly x: number; readonly y: number; readonly r: number }[] =
    Object.freeze([]);
  /** Group markers as drawn, with their real on-screen radius, for taps. */
  #drawnGroupMarkers: readonly {
    readonly datum: DeckWorldClusterDatum;
    readonly radius: number;
  }[] = Object.freeze([]);
  #groupObstacleRerun = false;
  #groupLeaders: readonly { readonly path: readonly [WorldRenderPosition, WorldRenderPosition] }[] =
    Object.freeze([]);
  /** The camera before the first group was opened, restored by Back. */
  #viewBeforeGroup: WorldCameraState | null = null;
  /** The camera before a spot was split into its sub-groups. */
  #viewBeforeSplit: WorldCameraState | null = null;
  #clusterEdgeReleaseTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  #clusterSettleTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  #activeDragPointerId: number | null = null;
  #authoringContextPointerId: number | null = null;
  #authoringFocusGuard: (() => void) | null = null;
  #authoringFocusGuardTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  #activeDragInstanceId: WorldInstanceId | null = null;
  #dragFlashInstanceId: WorldInstanceId | null = null;
  #dragFlashTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  #dragClickSuppressionTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  #suppressNextDeckClick = false;
  #dragPresentationRevision = 0;
  #dragCameraLock: WorldCameraState | null = null;
  #dragPresentation: {
    readonly instanceId: WorldInstanceId;
    readonly offsetScale: number;
    readonly floatMeters: number;
  } | null = null;
  #hoverRenderFrame: number | null = null;
  #destroyed = false;

  // Priority 3 (issue #445): previous frame's datum-by-id maps, kept so
  // #render can reuse unchanged datum object references across frames.
  #placeDatumCache: ReadonlyMap<PlaceId, DeckWorldPlaceDatum> = new Map();
  #entityDatumCache: ReadonlyMap<WorldInstanceId, DeckWorldEntityDatum> = new Map();
  #relationshipDatumCache: ReadonlyMap<RelationshipId, DeckWorldRelationshipDatum> = new Map();
  // Stable slots preserve row identity across temporal activation changes so
  // retained rows never get reassigned to another relationship after the
  // active set is reordered.
  readonly #temporalRelationshipSlots = new Map<
    RelationshipId,
    { readonly slot: number; readonly datum: DeckWorldTemporalRelationshipDatum }
  >();
  readonly #temporalRelationshipState = new Map<
    RelationshipId,
    DeckWorldTemporalRelationshipState
  >();
  #nextTemporalRelationshipSlot = 0;
  #temporalRelationshipRevision = 0;
  #relationshipPathRevision = 0;
  #relationshipStyleRevision = 0;
  #directionDatumCache: ReadonlyMap<RelationshipId, DeckWorldDirectionDatum> = new Map();
  #labelDatumCache: ReadonlyMap<string, DeckWorldLabelDatum> = new Map();
  // The last canonical object the camera was focused on. Presentation-only:
  // it keeps that object's label through LOD and never alters selection.
  #focus: WorldLabelFocus | null = null;
  // Tracks which side of CLUSTER_ZOOM_THRESHOLD the last render used, so
  // camera-only zoom changes only trigger a re-render when clustering would
  // actually turn on/off (ordinary panning/zooming above the threshold stays
  // as cheap as before).
  #clusterPhaseLastRender: WorldClusterLifecyclePhase = "expanded";
  #screenScaleZoomLastRender = Number.NaN;
  #cameraFacingStepLastRender = "";
  // Same idea for the semantic label/marker LOD tier: a tier change only
  // matters when some kind has more candidates than the smaller budget.
  #labelBudgetLastRender = -1;
  #placeLabelsVisibleLastRender = false;
  #lodCandidateCountLastRender = 0;

  // Off-screen `aria-live` region (issue #445 Priority 6) mirroring the
  // Priority 3 `.sr-only` pattern already used elsewhere in the app (see
  // `site/app.ts`). Created lazily/defensively: a fake or non-DOM container
  // (as used by this file's own tests) simply leaves this null and the
  // surface still functions without it.
  readonly #liveRegion: HTMLElement | null;
  #rendererState: WorldRendererState | null = null;
  // Navigable non-WebGL outline of the same snapshot (issue #445): lists
  // places, directed relationships and canonical entities as buttons that
  // select/focus the canonical object on this surface.
  readonly #accessibleMirror: WorldAccessibleMirror | null;

  // Renderer-neutral touch arbitration keeps one-finger pan, long-press node
  // drag, multi-touch yielding, delayed-event timing, and pointer ownership
  // consistent across this deck adapter and future WorldSurface renderers.
  readonly #touchDrag = createWorldTouchDragArbiter();
  #touchHoldTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  #touchHoldCommitTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  #touchTapCandidatePointerId: number | null = null;
  #lastTouchTap: WorldTouchTap | null = null;
  #lastPointerType: string | null = null;

  // The rejected controller gesture may emit an inertia frame after pointer-up.
  // Only fresh input (or an explicit camera command) may take ownership again.
  readonly #unlockReleasedDragCamera = (): void => {
    if (this.#activeDragPointerId === null) this.#dragCameraLock = null;
  };

  readonly #handleCameraKeyDown = (event: KeyboardEvent): void => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "+", "=", "-"].includes(event.key)) {
      this.#unlockReleasedDragCamera();
    }
  };

  readonly #handleTouchPointerDown = (event: TouchPointerEvent): void => {
    this.#clearLocalHover();
    this.#unlockReleasedDragCamera();
    if (typeof event.pointerType === "string") this.#lastPointerType = event.pointerType;
    const touch = touchPointer(event);
    if (!touch) return;

    // Once a touch node drag is active, it owns the original contact until
    // release. A later finger must not hand the already-claimed gesture back
    // to deck's pinch/pan controller.
    if (
      (this.#activeDragPointerId !== null && this.#activeDragPointerId !== touch.pointerId) ||
      (this.#authoringContextPointerId !== null &&
        this.#authoringContextPointerId !== touch.pointerId)
    ) {
      event.preventDefault?.();
      event.stopPropagation?.();
      return;
    }

    const disposition = this.#touchDrag.press({
      pointerId: touch.pointerId,
      point: touch.point,
      wallTime: Date.now(),
      eventTimeStamp: touchEventTimeStamp(event),
    });
    this.#clearTouchHoldTimer();
    if (disposition !== "holding") {
      // A second contact or another camera-owned transition invalidates the
      // tap sequence immediately. Touch double-tap semantics are recognized
      // from clean pointer epochs below rather than browser compatibility
      // mouse events, so navigation can never become focus on release.
      this.#touchTapCandidatePointerId = null;
      this.#lastTouchTap = null;
      this.#setTouchDragState(null);
      return;
    }
    this.#touchTapCandidatePointerId = touch.pointerId;

    // Object-only pick: the long-press gate needs no 3D unprojection. Keep the
    // WebGL2 synchronous fast path, but start WebGPU's async pick immediately so
    // its result is normally ready before the hold threshold expires.
    const synchronousPick = this.#tryPick(touch.point, { depth: false });
    if (synchronousPick.supported) {
      const entityHit =
        synchronousPick.hit?.kind === "entity" && this.#nodeDragSink ? synchronousPick.hit : null;
      if (synchronousPick.hit && !entityHit) return;
      this.#scheduleTouchHold(touch, synchronousPick.hit);
      return;
    }

    const pendingHit = this.#pickAsyncOnly(touch.point, { depth: false });
    void pendingHit.then((hit) => {
      const draggableEntity = hit?.kind === "entity" && this.#nodeDragSink;
      if (!hit || draggableEntity || !this.#touchDrag.isPending(touch.pointerId)) return;
      // Match the synchronous path: places/relationships are not long-press
      // drag targets, so release the provisional hold as soon as WebGPU
      // resolves the object rather than waiting for the hold threshold.
      this.#touchDrag.cancel(touch.pointerId);
      this.#clearTouchHoldTimer();
      this.#setTouchDragState(null);
    });
    this.#scheduleTouchHold(touch, null, pendingHit);
  };

  readonly #handleTouchPointerMove = (event: TouchPointerEvent): void => {
    const touch = touchPointer(event);
    if (!touch) return;
    const disposition = this.#touchDrag.move({
      pointerId: touch.pointerId,
      point: touch.point,
      wallTime: Date.now(),
      eventTimeStamp: touchEventTimeStamp(event),
    });

    if (this.#authoringContextPointerId !== null) {
      event.preventDefault?.();
      event.stopPropagation?.();
      return;
    }

    if (this.#activeDragPointerId === touch.pointerId) {
      event.preventDefault?.();
      event.stopPropagation?.();
      this.#updateTouchEntityDrag(touch.pointerId, touch.point);
      return;
    }

    if (disposition === "blocked") {
      event.preventDefault?.();
      event.stopPropagation?.();
      return;
    }

    if (disposition === "camera" && this.#activeDragPointerId === null) {
      this.#touchTapCandidatePointerId = null;
      this.#lastTouchTap = null;
      this.#clearTouchHoldTimer();
      this.#setTouchDragState(null);
    }
  };

  readonly #handleTouchPointerUp = (event: TouchPointerEvent): void => {
    const touch = touchPointer(event);
    if (!touch) return;

    if (this.#authoringContextPointerId === touch.pointerId) {
      event.preventDefault?.();
      this.#touchTapCandidatePointerId = null;
      this.#lastTouchTap = null;
      this.#touchDrag.release(touch.pointerId);
      this.#clearTouchHoldTimer();
      this.#authoringContextPointerId = null;
      this.#setTouchDragState(null);
      this.#keepFocusAcrossAuthoringRelease();
      return;
    }

    if (
      this.#authoringContextPointerId !== null &&
      touch.pointerId !== this.#authoringContextPointerId
    ) {
      event.preventDefault?.();
      event.stopPropagation?.();
      this.#touchDrag.release(touch.pointerId);
      return;
    }

    if (this.#activeDragPointerId === touch.pointerId) {
      event.preventDefault?.();
      this.#touchTapCandidatePointerId = null;
      this.#lastTouchTap = null;
      this.#touchDrag.release(touch.pointerId);
      this.#clearTouchHoldTimer();
      this.#setTouchDragState(null);
      this.#finishTouchEntityDrag(touch.pointerId);
      // deck.gl/Mjolnir already observed this contact's pointerdown before the
      // long-press handoff. Let the matching terminal event reach it so its
      // touch recognizer cannot retain a phantom first finger and interpret
      // the next single touch as a two-finger rotate/pinch gesture.
      return;
    }

    if (this.#activeDragPointerId !== null) {
      // A later finger is not part of the claimed drag. Its release must not
      // clear the owner's feedback, camera lock, or active-drag state.
      event.preventDefault?.();
      event.stopPropagation?.();
      this.#touchDrag.release(touch.pointerId);
      return;
    }

    const tapCandidate =
      this.#touchTapCandidatePointerId === touch.pointerId &&
      this.#touchDrag.isPending(touch.pointerId);
    this.#touchDrag.release(touch.pointerId);
    if (this.#touchTapCandidatePointerId === touch.pointerId) {
      this.#touchTapCandidatePointerId = null;
    }
    this.#clearTouchHoldTimer();
    this.#clearDragFlash();
    this.#setTouchDragState(null);
    if (tapCandidate) {
      this.#registerTouchTap(
        touch.point,
        touchEventTimeStamp(event) ?? globalThis.performance?.now?.() ?? Date.now(),
      );
    }
  };

  #registerTouchTap(point: ScreenPoint, time: number): void {
    const previous = this.#lastTouchTap;
    if (
      previous &&
      time - previous.time >= 0 &&
      time - previous.time <= WORLD_TOUCH_DOUBLE_TAP_MS &&
      Math.hypot(point.x - previous.point.x, point.y - previous.point.y) <=
        WORLD_TOUCH_DOUBLE_TAP_DISTANCE_PX
    ) {
      this.#lastTouchTap = null;
      this.#focusAtPoint(point);
      return;
    }
    this.#lastTouchTap = Object.freeze({ time, point });
  }

  #scheduleTouchHold(
    touch: Readonly<{ pointerId: number; point: ScreenPoint }>,
    hit: WorldHit | null,
    pendingHit: Promise<WorldHit | null> | null = null,
  ): void {
    this.#setTouchDragState("holding");
    this.#touchHoldTimer = globalThis.setTimeout(() => {
      this.#touchHoldTimer = null;
      if (this.#destroyed || !this.#touchDrag.threshold(touch.pointerId, Date.now())) return;

      // Give already-queued pointer input one task turn to invalidate a swipe
      // that physically moved before the hold threshold but was delivered late
      // because the main thread was busy. The shared arbiter owns whether the
      // gesture is still claimable; this adapter only schedules the browser turn.
      this.#touchHoldCommitTimer = globalThis.setTimeout(() => {
        this.#touchHoldCommitTimer = null;
        if (pendingHit) {
          void pendingHit.then((resolvedHit) => this.#commitTouchHold(touch, resolvedHit));
          return;
        }
        this.#commitTouchHold(touch, hit);
      }, 1);
    }, WORLD_TOUCH_HOLD_MS);
  }

  #commitTouchHold(
    touch: Readonly<{ pointerId: number; point: ScreenPoint }>,
    hit: WorldHit | null,
  ): void {
    if (this.#destroyed) return;
    const entityHit = hit?.kind === "entity" && this.#nodeDragSink ? hit : null;
    if (hit && !entityHit) {
      this.#touchDrag.cancel(touch.pointerId);
      this.#setTouchDragState(null);
      return;
    }
    if (!this.#touchDrag.claim(touch.pointerId, Date.now())) return;

    this.#touchTapCandidatePointerId = null;
    this.#lastTouchTap = null;

    if (!entityHit) {
      const handled = this.#dispatchAuthoringContext(touch.point, touch.point, null);
      if (!handled) {
        this.#touchDrag.cancel(touch.pointerId);
        this.#setTouchDragState(null);
        return;
      }
      this.#authoringContextPointerId = touch.pointerId;
      this.#setTouchDragState("active");
      return;
    }

    if (!this.#beginTouchEntityDrag(touch.pointerId, entityHit.worldInstanceId, touch.point)) {
      this.#touchDrag.cancel(touch.pointerId);
      this.#setTouchDragState(null);
      return;
    }

    this.#setTouchDragState("active");
    this.#flashDragPickup(entityHit.worldInstanceId);
    this.#setUserSelection(Object.freeze({ kind: "entity" as const, id: entityHit.entityId }));
    void pulseHaptic("drag");
  }

  #dispatchAuthoringContext(
    point: ScreenPoint,
    clientPoint: ScreenPoint,
    knownHit: WorldHit | null | undefined = undefined,
  ): boolean {
    const hit = knownHit === undefined ? this.pick(point, { depth: false }) : knownHit;
    if (hit) return false;
    const position = this.unproject(point, 0);
    if (!position) return false;
    const request = new CustomEvent("worldcontextrequest", {
      bubbles: true,
      cancelable: true,
      detail: {
        point,
        clientPoint,
        position,
      },
    });
    return this.#container.dispatchEvent?.(request) === false;
  }

  readonly #handleTouchContextMenu = (event: TouchContextMenuEvent): void => {
    const state = (this.#container as { dataset?: DOMStringMap }).dataset?.worldTouchDrag;
    if (event.pointerType === "mouse" || event.pointerType === undefined) {
      const target = event.target as { closest?: (selector: string) => unknown } | null | undefined;
      if (typeof target?.closest === "function" && target.closest(".world-camera-controls")) return;
      const x = Number(event.offsetX);
      const y = Number(event.offsetY);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const clientX = Number(event.clientX);
      const clientY = Number(event.clientY);
      const point = Object.freeze({ x, y });
      const clientPoint = Object.freeze({
        x: Number.isFinite(clientX) ? clientX : x,
        y: Number.isFinite(clientY) ? clientY : y,
      });
      const synchronousPick = this.#tryPick(point, { depth: false });
      if (synchronousPick.supported) {
        if (synchronousPick.hit) return;
        const handled = this.#dispatchAuthoringContext(point, clientPoint, null);
        if (handled) event.preventDefault?.();
        return;
      }

      // WebGPU picking is asynchronous. Suppress the native menu immediately,
      // then publish authoring context only after confirming the background hit.
      event.preventDefault?.();
      void this.#pickAsyncOnly(point, { depth: false }).then((hit) => {
        if (!this.#destroyed && !hit) this.#dispatchAuthoringContext(point, clientPoint, null);
      });
      return;
    }
    if (state !== "holding" && state !== "active") return;
    // Mobile browsers may promote a stationary press to their native context
    // menu. Keep a world-node hold inside Lūm so it cannot terminate the
    // pointer sequence before the drag handoff.
    event.preventDefault?.();
  };

  readonly #handlePointerCancel = (event: PointerEvent): void => {
    this.#clearLocalHover();
    if (event.pointerType === "touch") {
      const authoringOwned = this.#authoringContextPointerId === event.pointerId;
      this.#touchTapCandidatePointerId = null;
      this.#lastTouchTap = null;
      this.#touchDrag.cancel(event.pointerId);
      if (authoringOwned) {
        this.#authoringContextPointerId = null;
        this.#clearTouchHoldTimer();
        this.#setTouchDragState(null);
        return;
      }
      if (this.#activeDragPointerId !== null && event.pointerId !== this.#activeDragPointerId) {
        return;
      }
      this.#clearTouchHoldTimer();
      this.#setTouchDragState(null);
    }
    if (this.#activeDragPointerId === null || event.pointerId !== this.#activeDragPointerId) {
      return;
    }
    this.#nodeDragSink?.cancel("pointercancel");
    this.#activeDragPointerId = null;
    this.#clearDragFlash({ render: false });
    this.#setActiveDragInstance(null);
  };

  readonly #handleLostPointerCapture = (event: PointerEvent): void => {
    if (this.#authoringContextPointerId === event.pointerId) {
      this.#touchTapCandidatePointerId = null;
      this.#lastTouchTap = null;
      this.#touchDrag.cancel(event.pointerId);
      this.#authoringContextPointerId = null;
      this.#clearTouchHoldTimer();
      this.#setTouchDragState(null);
      return;
    }
    if (this.#activeDragPointerId === null || event.pointerId !== this.#activeDragPointerId) {
      return;
    }
    if (event.pointerType === "touch") {
      this.#touchTapCandidatePointerId = null;
      this.#lastTouchTap = null;
      this.#touchDrag.cancel(event.pointerId);
      this.#clearTouchHoldTimer();
      this.#setTouchDragState(null);
    }
    this.#nodeDragSink?.cancel("lostpointercapture");
    this.#activeDragPointerId = null;
    this.#clearDragFlash({ render: false });
    this.#setActiveDragInstance(null);
  };

  #deckCursor(
    state: Readonly<{ readonly isDragging?: boolean }>,
  ): "grab" | "grabbing" | "pointer" | "zoom-in" {
    const intent =
      this.#hoverClusterId !== null
        ? "cluster"
        : this.#localHoverSelection?.kind === "entity" && this.#nodeDragSink
          ? "draggable"
          : this.#localHoverSelection
            ? "action"
            : "background";
    return surfaceCursor(intent, {
      dragging: state.isDragging === true || this.#activeDragPointerId !== null,
    });
  }

  #setUserSelection(selection: WorldSelection | null): boolean {
    const changed =
      selection === null ? this.#selection !== null : !selectionEquals(selection, this.#selection);
    if (!changed) return false;
    this.setSelection(selection);
    this.#container.dispatchEvent?.(
      new CustomEvent("worldselectionchange", {
        bubbles: true,
        detail: { selection: this.#selection },
      }),
    );
    return true;
  }

  #selectionFromPickingInfo(info: DeckRuntimePickingInfo): WorldSelection | null {
    return worldSelectionFromHit(this.#validatedPickedHit(info));
  }

  readonly #handleDeckHover = (info: DeckRuntimePickingInfo): void => {
    if (this.#activeDragPointerId !== null) return;
    const cluster = clusterPositionFromPicking(info);
    const nextClusterId = cluster ? clusterIdFromPicking(info) : null;
    const next = cluster ? null : this.#selectionFromPickingInfo(info);
    const selectionUnchanged =
      next === null
        ? this.#localHoverSelection === null
        : selectionEquals(next, this.#localHoverSelection);
    const clusterUnchanged = nextClusterId === this.#hoverClusterId;
    if (selectionUnchanged && clusterUnchanged) return;
    this.#localHoverSelection = next;
    this.#hoverClusterId = nextClusterId;
    if (!selectionUnchanged) this.#publishHover(next);
    this.#scheduleHoverRender();
  };

  #publishHover(selection: WorldSelection | null, input: "pointer" | "focus" = "pointer"): void {
    // The application consumes the cancelable intent when mounted. Standalone
    // world surfaces retain local hover behavior without an application owner.
    const handled =
      this.#container.dispatchEvent?.(
        new CustomEvent("worldemphasischange", {
          bubbles: true,
          cancelable: true,
          detail: { selection, input },
        }),
      ) === false;
    if (!handled)
      this.setEmphasis(selection ?? this.#outlineFocusSelection ?? this.#localHoverSelection);
  }

  readonly #clearLocalHover = (): void => {
    if (!this.#localHoverSelection && !this.#hoverClusterId) return;
    this.#localHoverSelection = null;
    this.#hoverClusterId = null;
    this.#publishHover(null);
    this.#scheduleHoverRender();
  };

  #togglePickedSelection(info: DeckRuntimePickingInfo): boolean {
    const next = this.#selectionFromPickingInfo(info);
    const toggled = next !== null && selectionEquals(next, this.#selection) ? null : next;
    return this.#setUserSelection(toggled);
  }

  /**
   * Edges arc over the ground and can win the pick inside a group ring. The
   * ring is the larger, deliberate target there, so a tap inside it is the
   * group's, unless it hit a marker.
   */
  #groupMarkerAt(info: DeckRuntimePickingInfo): DeckRuntimePickingInfo {
    const kind = isRecord(info.object) ? info.object.kind : undefined;
    if (kind === "cluster" || kind === "entity") return info;
    const { x, y } = info;
    if (typeof x !== "number" || typeof y !== "number") return info;
    const viewport = this.#deck.getViewports()[0];
    if (!viewport) return info;
    let nearest: { datum: DeckWorldClusterDatum; distance: number } | null = null;
    for (const { datum, radius } of this.#drawnGroupMarkers) {
      const [px, py] = viewport.project([...datum.position]);
      const distance = Math.hypot((px ?? Number.NaN) - x, (py ?? Number.NaN) - y);
      if (!(distance <= radius)) continue;
      if (!nearest || distance < nearest.distance) nearest = { datum, distance };
    }
    return nearest ? { ...info, object: nearest.datum } : info;
  }

  readonly #handleDeckClick = (picked: DeckRuntimePickingInfo): void => {
    if (this.#activeDragPointerId !== null) return;
    if (this.#suppressNextDeckClick) {
      this.#suppressNextDeckClick = false;
      return;
    }
    const info = this.#groupMarkerAt(picked);
    const cluster = clusterPositionFromPicking(info);
    if (cluster) {
      const object = isRecord(info.object) ? info.object : null;
      const placeIds =
        object && Array.isArray(object.placeIds)
          ? object.placeIds.filter((value): value is PlaceId => typeof value === "string")
          : [];
      // A group too large to keep its members apart at this zoom stays grouped;
      // the tap zooms toward it instead, and a later tap reveals it.
      const memberCount =
        object && Array.isArray(object.clusterMembers) ? object.clusterMembers.length : 0;
      if (
        object &&
        typeof object.clusterId === "string" &&
        object.clusterId.startsWith(SPOT_ID_PREFIX)
      ) {
        // One marker holding several groups: split it into them, in place.
        const ids = (object.clusterMembers as readonly { worldInstanceId?: unknown }[]).flatMap(
          (member) =>
            typeof member.worldInstanceId === "string"
              ? [member.worldInstanceId as WorldInstanceId]
              : [],
        );
        this.#viewBeforeSplit ??= { ...this.#camera };
        this.#revealedSpotMemberIds = new Set([...this.#revealedSpotMemberIds, ...ids]);
        this.#render(true);
        this.#bringGroupsIntoView(new Set(ids));
        this.#syncClusterLifecycle();
        this.#syncGroupBackControl();
        void pulseHaptic("selection");
        return;
      }
      const needed = worldDenseRevealMinZoom(memberCount);
      if (needed > this.#camera.zoom) {
        const position = object && Array.isArray(object.position) ? object.position : null;
        const longitude = position?.[0];
        const latitude = position?.[1];
        const zoomed =
          typeof longitude === "number" && typeof latitude === "number"
            ? { ...this.#camera, zoom: needed, longitude, latitude }
            : { ...this.#camera, zoom: needed };
        this.setCamera(zoomed);
        void pulseHaptic("selection");
        return;
      }
      // Cluster activation is presentation-only: keep the camera and canonical
      // selection stable, release the represented places from aggregation, and
      // let the existing D3 scatter phase expose their retained members.
      const memberIds = new Set<WorldInstanceId>(
        object && Array.isArray(object.clusterMembers)
          ? object.clusterMembers.flatMap((member: unknown) =>
              isRecord(member) && typeof member.worldInstanceId === "string"
                ? [member.worldInstanceId as WorldInstanceId]
                : [],
            )
          : [],
      );
      // A place holding several sub-groups opens only the tapped one; when the
      // tapped group is everything clustered at its place, release the place.
      const groups = this.#overviewGroupIds();
      const places = new Set(placeIds);
      const siblings = this.#projection.instances.filter(
        (instance) =>
          groups.has(instance.id) &&
          !memberIds.has(instance.id) &&
          !this.#revealedClusterMemberIds.has(instance.id) &&
          places.has(instance.geographicAnchors[0]?.placeId as PlaceId),
      );
      if (memberIds.size > 0 && siblings.length > 0) {
        this.#revealedClusterMemberIds = new Set([...this.#revealedClusterMemberIds, ...memberIds]);
        this.#render(true);
      } else {
        this.#revealClusterPlaces(placeIds);
      }
      // An opened group needs room around it. Remember the exact view the
      // viewer had (once, for the whole opened state) so Back can restore it,
      // then frame the group: centre it, and zoom out only as far as needed to
      // fit it on the screen. A group that already fits keeps the current zoom.
      this.#viewBeforeGroup ??= { ...this.#camera };
      this.#frameOpenedGroup(memberIds);
      this.#syncClusterLifecycle();
      this.#syncGroupBackControl();
      void pulseHaptic("selection");
      return;
    }
    const changed = this.#togglePickedSelection(info);
    if (changed) void pulseHaptic("selection");
  };

  #focusHit(hit: WorldHit | null): void {
    if (!hit || this.#destroyed) return;
    if (hit.kind === "entity") this.focusEntity(hit.entityId);
    else if (hit.kind === "relationship") this.focusOccurrence(hit.relationshipId);
    else if (hit.kind === "place") this.focusPlace(hit.placeId);
  }

  #focusAtPoint(point: ScreenPoint): void {
    const synchronousPick = this.#tryPick(point);
    if (synchronousPick.supported) {
      this.#focusHit(synchronousPick.hit);
      return;
    }
    void this.#pickAsyncOnly(point).then((hit) => this.#focusHit(hit));
  }

  // Mouse double-click keeps native browser semantics. Touch double-tap is
  // recognized from the pointer sequence above so Lūm can prove both taps
  // remained tap candidates; Chromium compatibility mouse events from a
  // camera-owned rotate/pan must never be able to focus/zoom on release.
  readonly #handleDoubleClick = (event: DoubleClickEvent): void => {
    if (this.#lastPointerType === "touch" || doubleClickIsTouchGenerated(event)) return;
    const point = screenPointFromDoubleClickEvent(event);
    if (!point) return;
    this.#focusAtPoint(point);
  };

  // deck.gl's controller already provides keyboard camera pan (arrow keys)
  // and zoom (+/-). Keep Tab/Shift+Tab native so focus can leave the canvas
  // and reach the camera toolbar and accessible object outline; Enter/Space
  // focus an object only after pointer/outline interaction has selected it.
  readonly #handleKeyDown = (event: KeyboardEvent): void => {
    // Native controls and the accessible outline own their own keyboard
    // semantics. Surface-level selection cycling must never trap Tab inside
    // the graph or prevent users from reaching the camera toolbar.
    if (
      isNativeInteractiveKeyboardTarget(event.target) ||
      this.#accessibleMirror?.contains(event.target)
    ) {
      return;
    }
    const contextualAuthoring =
      event.key === "ContextMenu" || (event.shiftKey === true && event.key === "F10");
    if (contextualAuthoring) {
      const request = new CustomEvent("worldcontextrequest", {
        bubbles: true,
        cancelable: true,
        detail: {
          source: "keyboard",
          position: {
            longitude: this.#camera.longitude,
            latitude: this.#camera.latitude,
            altitudeMeters: 0,
          },
        },
      });
      if (this.#container.dispatchEvent?.(request) === false) {
        event.preventDefault?.();
      }
      return;
    }

    const activation = surfaceActivationFromKeyboard(event);
    if (activation === "activate" && this.#selection) {
      event.preventDefault?.();
      const selection = this.#selection;
      if (selection.kind === "entity") this.focusEntity(selection.id);
      else if (selection.kind === "relationship") this.focusOccurrence(selection.id);
      else if (selection.kind === "place") this.focusPlace(selection.id);
    }
  };

  constructor(container: HTMLElement, runtime: DeckWorldRuntime, initialCamera?: WorldCameraState) {
    this.#runtime = runtime;
    this.#labelCollisionExtension = runtime.createCollisionFilterExtension?.() ?? null;
    this.#container = container;
    const keyboardDataset = (this.#container as { dataset?: DOMStringMap }).dataset;
    if (keyboardDataset) keyboardDataset.surfaceKeyboardNavigation = "camera";
    // A caller-chosen camera is authoritative; otherwise the first projected
    // content fits the camera once (see #autoFitCamera).
    this.#cameraOwned = initialCamera !== undefined;
    this.#startupFlightPending = initialCamera === undefined;
    this.#camera = boundedWorldCamera(initialCamera ?? DEFAULT_CAMERA);

    this.#globeView = runtime.createGlobeView({ id: "lum-world" });
    this.#localView = runtime.createMapView?.({ id: "lum-world-local" }) ?? null;
    this.#spatialMode =
      this.#localView === null ? "globe" : selectWorldSpatialMode(this.#camera, "globe");
    this.#deck = runtime.createDeck({
      parent: container,
      views: [this.#spatialMode === "local" ? this.#localView : this.#globeView],
      controller: deckControllerOptions(
        this.#spatialMode,
        runtime.createGlobeControllerType?.(),
        runtime.createMapControllerType?.(),
      ),
      initialViewState: deckViewState(this.#camera),
      pickingRadius: WORLD_PICKING_RADIUS_PX,
      // deck.gl is the sole cursor authority for the world surface. Application
      // hover/drag state feeds this callback, but no host element competes by
      // writing cursor styles independently.
      getCursor: (state: Readonly<{ readonly isDragging?: boolean }>) => this.#deckCursor(state),
      layers: [],
      onHover: (info: DeckRuntimePickingInfo) => this.#handleDeckHover(info),
      onClick: (info: DeckRuntimePickingInfo) => this.#handleDeckClick(info),
      onAfterRender: () => this.#afterRender(),
      onRendererStateChange: (state: WorldRendererState) => {
        this.#rendererState = state;
        this.#updateLiveRegion();
      },
      onBrowseWorldObjects: () => this.#accessibleMirror?.focusFirst(),
      onResize: () => {
        if (!this.#autoFitted || this.#destroyed) return;
        this.#reframe(this.#autoFitMode);
      },
      onViewStateChange: ({
        viewState,
        interactionState,
      }: {
        readonly viewState: DeckRuntimeViewState;
        readonly interactionState?: DeckRuntimeInteractionState;
      }) => {
        // Direct manipulation owns the pointer at every zoom. Do not let
        // a rejected controller frame suspend the live drag force updates.
        if (this.#dragCameraLock) {
          this.#deck.setProps({ viewState: deckViewState(this.#dragCameraLock) });
          return;
        }
        const cameraInteractionActive = deckCameraInteractionActive(interactionState);
        // Initial controller/resize feedback is not user intent. Keep the
        // first content fit available even if deck initializes before data.
        if (
          !cameraInteractionActive &&
          (!this.#cameraOwned || (this.#autoFitted && !this.#startupFlightTarget))
        )
          return;
        this.#setCameraInteractionActive(cameraInteractionActive);
        this.#cancelSpatialModeFlush();
        const next = cameraFromRuntime(viewState, this.#camera);
        if (next) {
          if (this.#startupFlightTarget) {
            if (interactionState?.inTransition === true) {
              // deck.gl owns the startup FlyToInterpolator. Track its visible
              // camera for zoom-dependent presentation, but do not echo a
              // controlled viewState back or that would interrupt the flight.
              this.#camera = next;
              this.#publishCameraContext();
              this.#syncClusterLifecycle();
              if (this.#zoomNeedsRender()) this.#render();
              return;
            }
            if (!cameraInteractionActive) {
              // Ignore delayed pre-flight viewport feedback. A passive frame
              // can settle the flight only at the requested destination.
              const target = this.#startupFlightTarget;
              const longitudeDistance = Math.abs(
                ((next.longitude - target.longitude + 540) % 360) - 180,
              );
              if (
                longitudeDistance > 1e-6 ||
                Math.abs(next.latitude - target.latitude) > 1e-6 ||
                Math.abs(next.zoom - target.zoom) > 1e-6
              )
                return;
              // Preserve automatic-fit ownership so resize may still reframe.
              this.#startupFlightTarget = null;
              this.#camera = target;
              this.#publishCameraContext();
              this.#syncClusterLifecycle();
              if (this.#zoomNeedsRender()) this.#render();
              return;
            }
            // A user gesture interrupted the startup flight; normal camera
            // ownership resumes from the interrupted visible state.
            this.#startupFlightTarget = null;
          }
          this.#startupFlightPending = false;
          if (!this.#temporalPreviewActive) this.#discardProjectionHandoffPresentation();
          this.#cameraOwned = true;
          this.#autoFitted = false;
          this.#camera = next;
          this.#publishCameraContext();
          // Replacing the deck view/controller while a pinch, wheel gesture,
          // pan, rotate, or inertia transition still owns input can strand the
          // recognizer at the globe/local threshold. Keep the current
          // controller alive until deck reports that interaction has settled.
          this.#syncSpatialMode({ deferDuringInteraction: true });
          this.#syncClusterLifecycle();

          // A controller-generated inertia/smooth-zoom target carries transition
          // metadata on the incoming viewState. Preserve that object verbatim so
          // deck.gl can start the transition instead of receiving a reconstructed
          // zero-duration camera state. Once the transition is running, its
          // interpolated frames are controller-owned: echoing a plain controlled
          // viewState would interrupt the transition after the first frame.
          if (deckViewStateStartsTransition(viewState)) {
            this.#markTransitionStartPending();
            this.#deck.setProps({ viewState });
            return;
          }
          if (interactionState?.inTransition === true) return;

          // Outside transitions the camera is controlled (`viewState` prop):
          // hand deck the new state or the globe snaps back and cannot be rotated
          // or panned. Semantic-layer rebuilds remain deferred while direct camera
          // interaction owns the pointer stream.
          if (!cameraInteractionActive && this.#zoomNeedsRender()) this.#render(true);
          else this.#deck.setProps({ viewState: deckViewState(this.#camera) });
        }
      },
      onInteractionStateChange: (interactionState: DeckRuntimeInteractionState) => {
        if (this.#dragCameraLock) return;
        this.#setCameraInteractionActive(deckCameraInteractionActive(interactionState));
        if (interactionState.inTransition === true) this.#clearTransitionStartPending();
        if (deckCameraInteractionActive(interactionState)) {
          this.#cancelSpatialModeFlush();
        }
        if (this.#startupFlightTarget) {
          // Transition state may settle before deck emits its final view-state
          // frame. Keep presentation refreshes camera-free until that frame
          // clears the startup-flight marker.
          if (!this.#cameraInteractionActive && this.#zoomNeedsRender()) this.#render();
          return;
        }
        if (!this.#cameraInteractionActive) {
          if (this.#pendingSpatialModeSync && !this.#transitionStartPending) {
            this.#scheduleSpatialModeFlush();
          }
          if (this.#pendingClusterLifecycleSync) this.#syncClusterLifecycle();
          // Flush any camera-facing presentation work deferred while the gesture
          // was active. If cluster synchronization already rendered, this is a
          // no-op because the render markers were refreshed there.
          if (this.#zoomNeedsRender()) this.#render(true);
        }
      },
    });

    this.#container.addEventListener?.("pointercancel", this.#handlePointerCancel);
    this.#container.addEventListener?.("pointerleave", this.#clearLocalHover);
    this.#container.addEventListener?.(
      "contextmenu",
      this.#handleTouchContextMenu as EventListener,
      true,
    );
    this.#container.addEventListener?.(
      "pointerdown",
      this.#handleTouchPointerDown as EventListener,
      true,
    );
    this.#container.addEventListener?.(
      "pointermove",
      this.#handleTouchPointerMove as EventListener,
      true,
    );
    this.#container.addEventListener?.(
      "pointerup",
      this.#handleTouchPointerUp as EventListener,
      true,
    );
    this.#container.addEventListener?.("lostpointercapture", this.#handleLostPointerCapture);
    this.#container.addEventListener?.("dblclick", this.#handleDoubleClick as EventListener);
    this.#container.addEventListener?.("wheel", this.#unlockReleasedDragCamera, true);
    this.#container.addEventListener?.("keydown", this.#handleCameraKeyDown as EventListener, true);
    this.#container.addEventListener?.("keydown", this.#handleKeyDown as EventListener);

    this.#liveRegion = this.#createLiveRegion();
    this.#controls = this.#createControls();
    this.#applyTheme();
    const themeView = this.#container.ownerDocument?.defaultView;
    this.#themeQuery = themeView?.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
    this.#themeQuery?.addEventListener?.("change", this.#handleThemeChange);
    this.#loadAppFont();
    this.#accessibleMirror = this.#liveRegion
      ? WorldAccessibleMirror.create(this.#container, {
          setSelection: (selection) => this.#setUserSelection(selection),
          previewSelection: (selection) => {
            this.#outlineFocusSelection = selection;
            this.#publishHover(selection, "focus");
          },
          focusSelection: (selection) => {
            if (selection.kind === "entity") this.focusEntity(selection.id);
            else if (selection.kind === "relationship") this.focusOccurrence(selection.id);
            else this.focusPlace(selection.id);
          },
        })
      : null;
    this.#updateLiveRegion();
  }

  /**
   * Visible camera controls. World zoom mirrors the timeline zoom bar, while
   * its endpoint glyphs remain real buttons with full touch targets.
   */
  #createControls(): HTMLElement | null {
    const doc = this.#container.ownerDocument;
    if (typeof doc?.createElement !== "function") return null;
    const bar = doc.createElement("div");
    if (typeof bar.append !== "function") return null;
    bar.className = "world-camera-controls";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "World camera controls");

    const button = (label: string, icon: string, action: () => void) => {
      const element = doc.createElement("button");
      element.type = "button";
      element.className = "toolbar-control world-camera-control";
      element.dataset.viewControl = "";
      element.setAttribute("aria-label", label);
      element.title = label;
      element.append(createIcon(icon, { size: 20 }));
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        action();
      });
      return element;
    };

    const zoomControl = doc.createElement("div");
    zoomControl.className = "toolbar-compound-control toolbar-zoom-control world-zoom-control";
    zoomControl.setAttribute("role", "group");
    zoomControl.setAttribute("aria-label", "World zoom");

    const zoomOut = button("Zoom out", "zoom-out", () => this.zoomBy(-1));
    zoomOut.classList.add("toolbar-zoom-endpoint-button", "world-zoom-endpoint-button");

    const slider = doc.createElement("input");
    slider.type = "range";
    slider.className = "toolbar-zoom-slider world-zoom-slider";
    slider.dataset.viewControl = "";
    slider.min = String(WORLD_CAMERA_MIN_ZOOM);
    slider.max = String(WORLD_CAMERA_MAX_ZOOM);
    slider.step = "0.1";
    slider.setAttribute("aria-label", "World zoom level");
    slider.title = "World zoom";
    slider.addEventListener("input", (event) => {
      event.stopPropagation();
      const zoom = Number(slider.value);
      if (!Number.isFinite(zoom)) return;
      this.setCamera({ ...this.#camera, zoom });
    });

    const zoomIn = button("Zoom in", "zoom-in", () => this.zoomBy(1));
    zoomIn.classList.add("toolbar-zoom-endpoint-button", "world-zoom-endpoint-button");

    this.#zoomSlider = slider;
    this.#syncZoomControls();
    zoomControl.append(zoomOut, slider, zoomIn);

    // A labelled chip over the map, not part of the camera bar: the bar moves
    // into the scrolling footer on narrow screens, where this would be out of sight.
    const back = doc.createElement("button");
    back.type = "button";
    back.className = "world-group-back";
    back.dataset.viewControl = "";
    back.hidden = true;
    back.setAttribute("aria-label", "Back to the whole group");
    back.append(createIcon("chevron-left", { size: 18 }), "Back to the whole group");
    back.addEventListener("click", (event) => {
      event.stopPropagation();
      this.collapseRevealedClusters();
    });
    this.#groupBackButton = back;
    this.#container.appendChild?.(back);

    bar.append(
      zoomControl,
      button("Fit to content", "fit", () => this.fitToContent()),
      button("Show whole world", "world", () => this.showWholeGlobe()),
    );
    this.#container.appendChild?.(bar);
    return bar;
  }

  #groupBackButton: HTMLElement | null = null;

  /** Where the Back button covers the map, in map pixels; empty while it is hidden. */
  #groupBackBox(): { left: number; right: number; top: number; bottom: number }[] {
    const back = this.#groupBackButton;
    if (!back || !this.hasRevealedClusters()) return [];
    if (typeof back.getBoundingClientRect !== "function") return [];
    if (typeof this.#container.getBoundingClientRect !== "function") return [];
    const box = back.getBoundingClientRect();
    const map = this.#container.getBoundingClientRect();
    if (!(box.width > 0) || !(box.height > 0)) return [];
    return [
      {
        left: box.left - map.left,
        right: box.right - map.left,
        top: box.top - map.top,
        bottom: box.bottom - map.top,
      },
    ];
  }

  #syncGroupBackControl(): void {
    const back = this.#groupBackButton;
    if (back) back.hidden = !this.hasRevealedClusters();
  }

  #syncZoomControls(): void {
    const slider = this.#zoomSlider;
    if (!slider) return;
    const zoom = Math.min(
      WORLD_CAMERA_MAX_ZOOM,
      Math.max(WORLD_CAMERA_MIN_ZOOM, this.#camera.zoom),
    );
    slider.value = String(Math.round(zoom * 10) / 10);
    slider.setAttribute("aria-valuetext", `World zoom ${zoom.toFixed(1)}`);
  }

  #applyTheme(): void {
    this.#palette = resolveWorldPalette(this.#container);
    this.#theme = worldThemeColors(this.#palette);
    this.#nodeStyles.clear();
    this.#edgeStyles.clear();
  }

  /** Re-reads the host theme (e.g. after an explicit light/dark switch). */
  refreshTheme(): void {
    this.#assertAlive();
    this.#handleThemeChange();
  }

  #entityStyle(datum: DeckWorldEntityDatum, inactive = false): WorldNodeStyle {
    const styleKey = datum.style ? JSON.stringify(datum.style) : "";
    const key = `${datum.entityKind ?? ""}|${datum.selected}|${datum.emphasized}|${inactive}|${datum.visualWeight}|${styleKey}`;
    let style = this.#nodeStyles.get(key);
    if (!style) {
      style = worldNodeStyle(
        {
          ...(datum.entityKind === undefined ? {} : { type: datum.entityKind }),
          attributes: datum.style ? { style: datum.style } : undefined,
          selected: datum.selected,
          emphasized: datum.emphasized,
          visualWeight: datum.visualWeight,
        },
        this.#palette,
      );
      if (inactive) {
        style = Object.freeze({ ...style, fill: this.#palette.muted, border: this.#palette.muted });
      }
      setBoundedCache(this.#nodeStyles, key, style, WORLD_STYLE_CACHE_LIMIT);
    }
    return style;
  }

  #placeStyle(datum: DeckWorldPlaceDatum): WorldNodeStyle {
    const key = `place|${datum.selected}|${datum.emphasized}|${datum.style ? JSON.stringify(datum.style) : ""}`;
    let style = this.#nodeStyles.get(key);
    if (!style) {
      style = worldPlaceStyle(datum.style, datum.selected, this.#palette, datum.emphasized);
      setBoundedCache(this.#nodeStyles, key, style, WORLD_STYLE_CACHE_LIMIT);
    }
    return style;
  }

  #edgeStyle(datum: {
    readonly label?: string;
    readonly predicate?: string;
    readonly relationshipId: RelationshipId;
    readonly selected: boolean;
    readonly emphasized?: boolean;
    readonly style?: WorldPresentationStyle;
  }): WorldEdgeStyle {
    const active =
      datum.selected ||
      (datum.emphasized === true && this.#contextRelationshipIds.has(datum.relationshipId));
    const subdued = !active && datum.emphasized !== true;
    const predicate = datum.predicate ?? datum.label;
    const key = `${predicate ?? ""}|${active}|${datum.emphasized === true}|${datum.style ? JSON.stringify(datum.style) : ""}`;
    let style = this.#edgeStyles.get(key);
    if (!style) {
      style = worldEdgeStyle(
        {
          ...(predicate === undefined ? {} : { predicate }),
          attributes: datum.style ? { style: datum.style } : undefined,
          selected: active,
          emphasized: datum.emphasized,
          subdued,
        },
        this.#palette,
      );
      setBoundedCache(this.#edgeStyles, key, style, WORLD_STYLE_CACHE_LIMIT);
    }
    return style;
  }

  #loadAppFont(): void {
    const fonts = this.#container.ownerDocument?.fonts;
    if (typeof fonts?.load !== "function") return;
    fonts
      .load(`700 16px "${APP_FONT_FAMILY}"`)
      .then((faces) => {
        if (this.#destroyed || faces.length === 0) return;
        this.#labelFontFamily = `"${APP_FONT_FAMILY}", ${LABEL_FALLBACK_FONT_FAMILY}`;
        this.#render();
      })
      .catch(() => {});
  }

  /** Vector reference geography (coastlines, borders) drawn under the graph. */
  setBasemap(basemap: WorldBasemap | null): void {
    this.#assertAlive();
    this.#basemap = basemap;
    this.#playbackStopFrames = new WeakMap();
    this.#render();
  }

  /**
   * Zoom buttons. Zooming in anchors on the densest place in the scene (the
   * place with the most entities, at least three) so a large cluster that sits
   * off-centre grows toward the reader instead of sliding off the screen, like
   * a pointer-anchored zoom. Zooming out, and scenes without a dense place,
   * zoom about the centre.
   */
  zoomBy(delta: number): void {
    this.#assertAlive();
    const zoom = Math.min(
      WORLD_CAMERA_MAX_ZOOM,
      Math.max(WORLD_CAMERA_MIN_ZOOM, this.#camera.zoom + delta),
    );
    const anchor = delta > 0 ? this.#densestPlaceAnchor() : null;
    if (!anchor || zoom === this.#camera.zoom) {
      this.setCamera({ ...this.#camera, zoom });
      return;
    }
    const keep = 1 - 2 ** (this.#camera.zoom - zoom);
    let dLongitude = anchor.longitude - this.#camera.longitude;
    if (dLongitude > 180) dLongitude -= 360;
    if (dLongitude < -180) dLongitude += 360;
    this.setCamera({
      ...this.#camera,
      zoom,
      longitude: ((((this.#camera.longitude + dLongitude * keep + 180) % 360) + 360) % 360) - 180,
      latitude: this.#camera.latitude + (anchor.latitude - this.#camera.latitude) * keep,
    });
  }

  /** Centre an opened group in the visible map and zoom out just enough to fit it; remembers the earlier view for Back. */
  /** Pans, never zooms, so every group of a freshly split spot is on screen. */
  #bringGroupsIntoView(memberIds: ReadonlySet<WorldInstanceId>): void {
    const viewport = this.#deck.getViewports()[0];
    if (!viewport || typeof viewport.unproject !== "function") return;
    let left = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    let top = Number.POSITIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    for (const { datum, radius } of this.#drawnGroupMarkers) {
      if (!datum.clusterMembers.some((member) => memberIds.has(member.worldInstanceId))) continue;
      const [x, y] = viewport.project([...datum.position]);
      if (typeof x !== "number" || typeof y !== "number") continue;
      left = Math.min(left, x - radius);
      right = Math.max(right, x + radius);
      top = Math.min(top, y - radius);
      bottom = Math.max(bottom, y + radius);
    }
    if (!Number.isFinite(right - left) || !Number.isFinite(bottom - top)) return;
    const { width, height } = this.#viewportSize();
    const inset = WORLD_GROUP_VIEW_INSETS_PX;
    // How far the content must move to sit between two edges; centred when it cannot fit.
    const shift = (from: number, to: number, low: number, high: number): number => {
      if (to - from > high - low) return (low + high) / 2 - (from + to) / 2;
      return from < low ? low - from : to > high ? high - to : 0;
    };
    const dx = shift(left, right, inset.left, width - inset.right);
    const dy = shift(top, bottom, inset.top, height - inset.bottom);
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    const [cx, cy] = viewport.project([this.#camera.longitude, this.#camera.latitude, 0]);
    if (typeof cx !== "number" || typeof cy !== "number") return;
    const [longitude, latitude] = viewport.unproject([cx - dx, cy - dy]);
    if (typeof longitude !== "number" || typeof latitude !== "number") return;
    if (!Number.isFinite(longitude) || Math.abs(latitude) > 90) return;
    this.setCamera({ ...this.#camera, longitude, latitude });
  }

  #frameOpenedGroup(memberIds: ReadonlySet<WorldInstanceId>): void {
    const anchors: { longitude: number; latitude: number }[] = [];
    for (const instance of this.#projection.instances) {
      if (!memberIds.has(instance.id)) continue;
      const anchor = instance.geographicAnchors[0];
      if (anchor) anchors.push(anchor);
    }
    if (anchors.length === 0) return;
    const viewport = this.#deck.getViewports()[0];
    if (!viewport || typeof viewport.project !== "function") return;
    const size = this.#viewportSize();
    const points: { x: number; y: number }[] = [];
    for (const anchor of anchors) {
      const point = viewport.project([anchor.longitude, anchor.latitude, 0]);
      if (typeof point[0] === "number" && typeof point[1] === "number") {
        points.push({ x: point[0], y: point[1] });
      }
    }
    // Spacing pushes markers out of their anchors into a packed disc.
    const pitch = WORLD_ENTITY_MIN_HIT_RADIUS_PX + WORLD_NODE_SCREEN_GAP_PX / 2;
    const frame = frameWorldGroup({
      points,
      viewport: size,
      insets: WORLD_GROUP_VIEW_INSETS_PX,
      markerRadiusPx: WORLD_ENTITY_MIN_HIT_RADIUS_PX + WORLD_NODE_SCREEN_GAP_PX / 2,
      packRadiusPx: Math.sqrt((anchors.length * pitch * pitch) / (0.35 * Math.PI)),
    });
    const zoom = frame.scale < 1 ? this.#camera.zoom + Math.log2(frame.scale) : this.#camera.zoom;
    // Under a scale change the camera centre must sit where the group's
    // centre would be after zooming, offset by the inset-shifted target.
    const shiftX = (frame.target.x - size.width / 2) / frame.scale;
    const shiftY = (frame.target.y - size.height / 2) / frame.scale;
    const origin = [frame.centre.x - shiftX, frame.centre.y - shiftY];
    const unprojected =
      typeof viewport.unproject === "function" ? viewport.unproject(origin) : undefined;
    let longitude: number;
    let latitude: number;
    if (
      Array.isArray(unprojected) &&
      Number.isFinite(unprojected[0]) &&
      Number.isFinite(unprojected[1])
    ) {
      longitude = unprojected[0] as number;
      latitude = unprojected[1] as number;
    } else {
      let sumSin = 0;
      let sumCos = 0;
      let sumLat = 0;
      for (const anchor of anchors) {
        sumSin += Math.sin(anchor.longitude * (Math.PI / 180));
        sumCos += Math.cos(anchor.longitude * (Math.PI / 180));
        sumLat += anchor.latitude;
      }
      longitude = Math.atan2(sumSin, sumCos) * (180 / Math.PI);
      latitude = sumLat / anchors.length;
    }
    // Move only when the group would not already sit inside the visible area.
    const reach = Math.max(frame.packRadiusPx, WORLD_ENTITY_MIN_HIT_RADIUS_PX);
    const inset = WORLD_GROUP_VIEW_INSETS_PX;
    const off =
      frame.centre.x - reach < inset.left ||
      frame.centre.x + reach > size.width - inset.right ||
      frame.centre.y - reach < inset.top ||
      frame.centre.y + reach > size.height - inset.bottom;
    if (zoom === this.#camera.zoom && !off) return;
    this.setCamera({ ...this.#camera, longitude, latitude, zoom });
  }

  #densestPlaceAnchor(): { readonly longitude: number; readonly latitude: number } | null {
    const places = new Map<string, { count: number; longitude: number; latitude: number }>();
    for (const instance of this.#projection.instances) {
      const anchor = instance.geographicAnchors[0];
      if (!anchor) continue;
      const entry = places.get(anchor.placeId);
      if (entry) entry.count += 1;
      else
        places.set(anchor.placeId, {
          count: 1,
          longitude: anchor.longitude,
          latitude: anchor.latitude,
        });
    }
    let best: { count: number; longitude: number; latitude: number } | null = null;
    let bestId = "";
    for (const [id, entry] of places) {
      if (!best || entry.count > best.count || (entry.count === best.count && id < bestId)) {
        best = entry;
        bestId = id;
      }
    }
    return best && best.count >= 3 ? best : null;
  }

  /**
   * Content fit that guarantees legibility: when the geographic fit leaves
   * local graphs too small to tell entities apart, zoom in until they are
   * readable, centred on the place with the most entities.
   */
  #readableContentCamera(fitted: WorldCameraState | null): WorldCameraState | null {
    if (!fitted) return null;
    // Several places in view: the frame must keep all of them. Zooming into
    // the busiest one would drop the rest off the map.
    const anchoredPlaces = new Set(
      this.#projection.instances
        .map((instance) => instance.geographicAnchors[0]?.placeId)
        .filter(Boolean),
    );
    if (anchoredPlaces.size > 1) return fitted;
    const typical = this.#typicalOffsetMeters();
    if (typical <= 0) return fitted;
    const readableAt = (zoom: number) =>
      worldLocalRadiusPx(typical * this.#nextOffsetScale(zoom), zoom, fitted.latitude) >=
      this.#clusterRadiusPx();
    if (readableAt(fitted.zoom)) return fitted;
    let zoom = fitted.zoom;
    while (zoom < WORLD_CAMERA_MAX_ZOOM && !readableAt(zoom)) {
      zoom = Math.min(WORLD_CAMERA_MAX_ZOOM, zoom + 0.25);
    }
    const counts = new Map<string, { count: number; longitude: number; latitude: number }>();
    for (const instance of this.#projection.instances) {
      const anchor = instance.geographicAnchors[0];
      if (!anchor) continue;
      const entry = counts.get(anchor.placeId) ?? {
        count: 0,
        longitude: anchor.longitude,
        latitude: anchor.latitude,
      };
      entry.count += 1;
      counts.set(anchor.placeId, entry);
    }
    const busiest = [...counts.values()].sort((left, right) => right.count - left.count)[0];
    return createWorldCameraState({
      ...fitted,
      zoom,
      ...(busiest ? { longitude: busiest.longitude, latitude: busiest.latitude } : {}),
    });
  }

  /**
   * A committed projection (new time window or project) arrived as a delta.
   * Re-frame on it only while the camera is still the automatic frame; a
   * camera the user moved stays where they put it.
   */
  refitCommittedProjection(): void {
    this.#assertAlive();
    if (this.#activeDragPointerId !== null || (this.#cameraOwned && !this.#autoFitted)) return;
    this.#cameraOwned = false;
    this.#autoFitCamera(this.#autoFitMode);
    this.#reclusterIfZoomCrossedThreshold();
    this.#render();
  }

  /** Re-frames the camera on everything in the current projection. */
  fitToContent(): void {
    this.#reframe("content");
  }

  /** Frames the current projection, then progressively advances inspection depth. */
  zoomToContent(): void {
    const positions = contentPositions(this.#projection);
    if (positions.length === 0) return;

    const { width, height } = this.#viewportSize();
    const fitted = this.#readableContentCamera(
      fitWorldCamera(positions, { width, height }, this.#camera),
    );
    if (!fitted) return;

    this.setCamera({
      ...fitted,
      zoom: Math.min(WORLD_CAMERA_MAX_ZOOM, Math.max(this.#camera.zoom, fitted.zoom) + 0.85),
    });
  }

  /** Shows the whole rotatable globe, turned towards the content. */
  showWholeGlobe(): void {
    this.#reframe("globe");
  }

  #reframe(mode: "globe" | "content"): void {
    this.#assertAlive();
    if (this.#activeDragPointerId !== null) return;
    this.#unlockReleasedDragCamera();
    this.#startupFlightPending = false;
    this.#startupFlightTarget = null;
    this.#cameraOwned = false;
    this.#autoFitCamera(mode);
    this.#reclusterIfZoomCrossedThreshold();
    this.#render();
  }

  #createLiveRegion(): HTMLElement | null {
    const doc = this.#container.ownerDocument;
    if (!doc?.createElement) return null;

    const region = doc.createElement("div");
    region.setAttribute("aria-live", "polite");
    region.setAttribute("role", "status");
    region.className = "sr-only";
    this.#container.appendChild?.(region);
    return region;
  }

  setCameraInteractionSink(sink: DeckWorldCameraInteractionSink | null): void {
    this.#assertAlive();
    this.#cameraInteractionSink = sink;
    sink?.setCameraInteractionActive(this.#cameraInteractionActive);
  }

  #setCameraInteractionActive(active: boolean): void {
    if (this.#cameraInteractionActive === active) return;
    if (active) {
      // A gesture that begins mid-ease freezes at the eased value on screen.
      // Otherwise this runs before the incoming deck viewState is committed, so
      // the snapshot is the last fully rendered semantic zoom at gesture start.
      this.#cancelPresentationEase();
      this.#cameraPresentationZoom = this.#cameraPresentationZoom ?? this.#camera.zoom;
    } else if (!this.#beginPresentationEase()) {
      this.#cameraPresentationZoom = null;
    }
    this.#cameraInteractionActive = active;
    this.#cameraInteractionSink?.setCameraInteractionActive(active);
  }

  /**
   * Nodes stay geographically pinned (and so under the pointer) while a gesture
   * owns the camera. When it settles, ease the frozen presentation zoom to the
   * live zoom instead of snapping the whole local graph to its new size.
   * Returns false when there is nothing to animate or no way to animate it.
   */
  #beginPresentationEase(): boolean {
    const from = this.#cameraPresentationZoom;
    if (from === null || Math.abs(from - this.#camera.zoom) < 1e-3) return false;
    if (prefersReducedMotion()) return false;
    const view = this.#container.ownerDocument?.defaultView;
    const requestFrame =
      view?.requestAnimationFrame?.bind(view) ?? globalThis.requestAnimationFrame?.bind(globalThis);
    if (!requestFrame) return false;

    let startedAt: number | null = null;
    const step = (timestamp?: number): void => {
      this.#presentationEaseFrame = null;
      if (this.#destroyed || this.#cameraInteractionActive) return;
      const now = Number.isFinite(timestamp) ? Number(timestamp) : globalThis.performance.now();
      startedAt ??= now;
      const progress = Math.min(1, Math.max(0, (now - startedAt) / WORLD_PRESENTATION_EASE_MS));
      if (progress >= 1) {
        this.#cameraPresentationZoom = null;
        this.#render(true);
        return;
      }
      const eased = 1 - (1 - progress) ** 3;
      this.#cameraPresentationZoom = from + (this.#camera.zoom - from) * eased;
      this.#render();
      this.#presentationEaseFrame = requestFrame(step);
    };
    this.#presentationEaseFrame = requestFrame(step);
    return true;
  }

  #cancelPresentationEase(): void {
    if (this.#presentationEaseFrame === null) return;
    const view = this.#container.ownerDocument?.defaultView;
    const cancelFrame =
      view?.cancelAnimationFrame?.bind(view) ?? globalThis.cancelAnimationFrame?.bind(globalThis);
    cancelFrame?.(this.#presentationEaseFrame);
    this.#presentationEaseFrame = null;
  }

  #presentationZoom(): number {
    return this.#cameraPresentationZoom ?? this.#camera.zoom;
  }

  #scheduleHoverRender(): void {
    if (this.#hoverRenderFrame !== null) return;
    const view = this.#container.ownerDocument?.defaultView;
    const requestFrame =
      view?.requestAnimationFrame?.bind(view) ?? globalThis.requestAnimationFrame?.bind(globalThis);
    if (!requestFrame) {
      this.#render();
      return;
    }
    this.#hoverRenderFrame = requestFrame(() => {
      this.#hoverRenderFrame = null;
      if (!this.#destroyed) this.#render();
    });
  }

  #cancelHoverRender(): void {
    if (this.#hoverRenderFrame === null) return;
    const frame = this.#hoverRenderFrame;
    this.#hoverRenderFrame = null;
    const view = this.#container.ownerDocument?.defaultView;
    const cancelFrame =
      view?.cancelAnimationFrame?.bind(view) ?? globalThis.cancelAnimationFrame?.bind(globalThis);
    cancelFrame?.(frame);
  }

  setClusterForceSink(sink: DeckWorldClusterForceSink | null): void {
    this.#assertAlive();
    this.#clusterForceSink = sink;
    this.#syncClusterLifecycle();
    if (!sink) return;
    const clustered =
      this.#clusterPhase === "collapsing" || this.#clusterPhase === "collapsed"
        ? this.#clusterPlaceIds
        : Object.freeze([] as PlaceId[]);
    const detached =
      this.#clusterPhase === "collapsing" ||
      this.#clusterPhase === "collapsed" ||
      this.#clusterPhase === "expanding"
        ? this.#clusterPlaceIds
        : Object.freeze([] as PlaceId[]);
    sink.setClusteredPlaceIds(
      this.#clusteredForcePlaces(clustered),
      this.#clusteredForcePlaces(detached),
    );
  }

  #clearClusterTimers(): void {
    if (this.#clusterEdgeReleaseTimer !== null) {
      globalThis.clearTimeout(this.#clusterEdgeReleaseTimer);
      this.#clusterEdgeReleaseTimer = null;
    }
    if (this.#clusterSettleTimer !== null) {
      globalThis.clearTimeout(this.#clusterSettleTimer);
      this.#clusterSettleTimer = null;
    }
  }

  #revealClusterPlaces(placeIds: readonly PlaceId[]): void {
    const available = new Set(
      this.#projection.instances.flatMap((instance) =>
        instance.geographicAnchors.map((anchor) => anchor.placeId),
      ),
    );
    const next = new Set<PlaceId>();
    for (const placeId of placeIds) {
      if (available.has(placeId)) next.add(placeId);
    }
    this.#revealedClusterPlaceIds = next;
  }

  /** Instances shown because the viewer opened a place or sub-group (their edges are drawn stronger). */
  #openedGroupInstanceIds(): ReadonlySet<WorldInstanceId> {
    if (this.#revealedClusterPlaceIds.size === 0 && this.#revealedClusterMemberIds.size === 0) {
      return EMPTY_INSTANCE_SET;
    }
    const groups = this.#overviewGroupIds();
    const opened = new Set<WorldInstanceId>(this.#revealedClusterMemberIds);
    for (const instance of this.#projection.instances) {
      const place = instance.geographicAnchors[0]?.placeId;
      if (
        place !== undefined &&
        groups.has(instance.id) &&
        this.#revealedClusterPlaceIds.has(place)
      ) {
        opened.add(instance.id);
      }
    }
    return opened;
  }

  /** Step back: close every opened place and sub-group so the whole group is clustered again. */
  collapseRevealedClusters(): void {
    this.#assertAlive();
    if (!this.#groupIsOpen()) {
      // One level up: the sub-groups fold back into their single marker.
      if (this.#revealedSpotMemberIds.size === 0) return;
      this.#revealedSpotMemberIds = new Set();
      const overview = this.#viewBeforeSplit;
      this.#viewBeforeSplit = null;
      if (overview) this.setCamera(overview);
      this.#render(true);
      this.#syncClusterLifecycle();
      this.#syncGroupBackControl();
      return;
    }
    this.#revealedClusterPlaceIds = new Set();
    this.#revealedClusterMemberIds = new Set();
    const earlier = this.#viewBeforeGroup;
    this.#viewBeforeGroup = null;
    if (earlier) this.setCamera(earlier);
    this.#render(true);
    this.#syncClusterLifecycle();
    this.#syncGroupBackControl();
  }

  /** True while a place or sub-group is opened, so the interface can offer "back". */
  hasRevealedClusters(): boolean {
    return this.#groupIsOpen() || this.#revealedSpotMemberIds.size > 0;
  }

  /** True while the members of a group are shown individually. */
  #groupIsOpen(): boolean {
    return this.#revealedClusterPlaceIds.size > 0 || this.#revealedClusterMemberIds.size > 0;
  }

  #pruneRevealedClusterPlaces(): void {
    if (this.#revealedClusterMemberIds.size > 0) {
      const present = new Set(this.#projection.instances.map((instance) => instance.id));
      const keep = [...this.#revealedClusterMemberIds].filter((id) => present.has(id));
      if (keep.length !== this.#revealedClusterMemberIds.size) {
        this.#revealedClusterMemberIds = new Set(keep);
      }
    }
    if (this.#revealedClusterPlaceIds.size === 0) return;
    const available = new Set(
      this.#projection.instances.flatMap((instance) =>
        instance.geographicAnchors.map((anchor) => anchor.placeId),
      ),
    );
    const next = new Set(
      [...this.#revealedClusterPlaceIds].filter((placeId) => available.has(placeId)),
    );
    if (next.size !== this.#revealedClusterPlaceIds.size) {
      this.#revealedClusterPlaceIds = next;
    }
  }

  #overviewGroupIds(): ReadonlyMap<WorldInstanceId, WorldInstanceId> {
    const topology = this.#topologyIndex.lanes;
    // An opened group has to fit the visible area, so a small screen gets smaller groups.
    const capacity = worldSubgroupCapacity(
      this.#viewportSize(),
      WORLD_GROUP_VIEW_INSETS_PX,
      WORLD_ENTITY_MIN_HIT_RADIUS_PX,
      WORLD_OPEN_GROUP_GAP_PX,
      WORLD_OVERVIEW_SUBGROUP_MAX_MEMBERS,
    );
    if (this.#overviewGroups?.topology !== topology || this.#overviewGroups.capacity !== capacity) {
      this.#overviewGroups = {
        topology,
        capacity,
        groups: overviewClusterGroups(this.#projection, capacity),
      };
    }
    return this.#overviewGroups.groups;
  }

  #fanSharedClusters(
    clusters: readonly DeckWorldEntityRenderDatum[],
    memberRadiusPx: (instanceId: WorldInstanceId) => number,
  ): readonly DeckWorldEntityRenderDatum[] {
    this.#groupLeaders = Object.freeze([]);
    if (clusters.length < 2) return clusters;
    const viewport = this.#deck.getViewports()[0];
    if (
      !viewport ||
      typeof viewport.project !== "function" ||
      typeof viewport.unproject !== "function"
    ) {
      return clusters;
    }
    const markers: WorldFanMarker[] = [];
    for (const datum of clusters) {
      if (datum.kind !== "cluster") continue;
      const point = viewport.project([datum.position[0], datum.position[1], datum.position[2]]);
      if (typeof point[0] !== "number" || typeof point[1] !== "number") continue;
      if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
      markers.push({
        id: datum.clusterId,
        x: point[0],
        y: point[1],
        radius:
          worldBillboardScale(viewport, datum.position) *
          worldClusterMarkerRadiusPx(
            datum.clusterMembers.reduce(
              (radius, member) => Math.max(radius, memberRadiusPx(member.worldInstanceId)),
              0,
            ),
            datum.clusterMembers.length,
          ),
        weight: datum.clusterMembers.length,
      });
    }
    if (markers.length < 2) return clusters;
    const spots = sharedSpots(markers, WORLD_NODE_SCREEN_GAP_PX);
    if (spots.length === 0 && this.#revealedSpotMemberIds.size === 0) return clusters;
    const byId = new Map<string, DeckWorldClusterDatum>();
    for (const datum of clusters) if (datum.kind === "cluster") byId.set(datum.clusterId, datum);
    const opened = this.#groupIsOpen();
    const isSplit = (spot: readonly WorldFanMarker[]): boolean =>
      spot.some((marker) =>
        byId
          .get(marker.id)
          ?.clusterMembers.some((member) =>
            this.#revealedSpotMemberIds.has(member.worldInstanceId),
          ),
      );
    if (!opened && this.#revealedSpotMemberIds.size > 0 && !spots.some(isSplit)) {
      this.#revealedSpotMemberIds = new Set();
      this.#viewBeforeSplit = null;
      this.#syncGroupBackControl();
    }
    const folded = new Map<string, DeckWorldClusterDatum | null>();
    const toFan: WorldFanMarker[] = [];
    const leaders: { path: readonly [WorldRenderPosition, WorldRenderPosition] }[] = [];
    for (const spot of spots) {
      if (isSplit(spot)) {
        toFan.push(...spot);
        continue;
      }
      // Not split: one marker at the true place holds everything in the spot.
      const parts = spot.flatMap((marker) => {
        const datum = byId.get(marker.id);
        return datum ? [datum] : [];
      });
      const first = parts[0];
      if (!first) continue;
      const members = parts.flatMap((part) => part.clusterMembers);
      const placeIds = [...new Set(parts.flatMap((part) => part.placeIds ?? []))];
      folded.set(first.clusterId, {
        ...first,
        clusterId: `${SPOT_ID_PREFIX}${first.clusterId}`,
        clusterMembers: members,
        placeIds,
        visualWeight: Math.max(...parts.map((part) => part.visualWeight)),
      });
      for (const part of parts.slice(1)) folded.set(part.clusterId, null);
    }
    // The middle stays clear for the single markers that belong to the spot.
    const shared = new Set(spots.flatMap((spot) => spot.map((marker) => marker.id)));
    toFan.push(...markers.filter((marker) => !shared.has(marker.id) && isSplit([marker])));
    const { width, height } = this.#viewportSize();
    const widest = toFan.reduce((radius, marker) => Math.max(radius, marker.radius), 0);
    const roomPx = Math.min(width, height) / 2 - 2 * widest - 3 * WORLD_NODE_SCREEN_GAP_PX;
    const moved = fanSharedMarkers(toFan, WORLD_NODE_SCREEN_GAP_PX, {
      hubPx: Math.max(WORLD_ENTITY_MIN_HIT_RADIUS_PX, Math.min(WORLD_SPOT_HUB_PX, roomPx)),
    });
    const markerById = new Map(markers.map((marker) => [marker.id, marker]));
    const result: DeckWorldEntityRenderDatum[] = [];
    for (const datum of clusters) {
      if (datum.kind !== "cluster") {
        result.push(datum);
        continue;
      }
      if (folded.has(datum.clusterId)) {
        const replacement = folded.get(datum.clusterId);
        if (replacement) result.push(replacement);
        continue;
      }
      const to = moved.get(datum.clusterId);
      if (!to) {
        result.push(datum);
        continue;
      }
      const ground = viewport.unproject([to.x, to.y], { targetZ: datum.position[2] });
      if (
        typeof ground[0] !== "number" ||
        typeof ground[1] !== "number" ||
        !Number.isFinite(ground[0]) ||
        !Number.isFinite(ground[1])
      ) {
        result.push(datum);
        continue;
      }
      const position: WorldRenderPosition = [ground[0], ground[1], datum.position[2]];
      const from = markerById.get(datum.clusterId);
      if (from) {
        const ring = from.radius;
        // The line stops at the edge of the group's ring, short of its count.
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        const edge =
          length > ring
            ? viewport.unproject(
                [
                  to.x - ((to.x - from.x) / length) * ring,
                  to.y - ((to.y - from.y) / length) * ring,
                ],
                { targetZ: datum.position[2] },
              )
            : null;
        if (
          edge &&
          typeof edge[0] === "number" &&
          typeof edge[1] === "number" &&
          Number.isFinite(edge[0]) &&
          Number.isFinite(edge[1])
        ) {
          leaders.push({ path: [datum.position, [edge[0], edge[1], datum.position[2]]] });
        }
      }
      result.push({ ...datum, position });
    }
    this.#groupLeaders = Object.freeze(leaders);
    return result;
  }

  /**
   * Records where the group markers sit on screen. Returns the new signature
   * when it differs from the one the solver last used, otherwise null.
   */
  #groupObstaclesFor(
    clusters: readonly DeckWorldClusterDatum[],
    memberRadiusPx: (instanceId: WorldInstanceId) => number,
  ): string | null {
    const drawn: { datum: DeckWorldClusterDatum; radius: number }[] = [];
    const next: { x: number; y: number; r: number }[] = [];
    const viewport = clusters.length > 0 ? this.#deck.getViewports()[0] : undefined;
    if (viewport && typeof viewport.project === "function") {
      for (const cluster of clusters) {
        const point = viewport.project([
          cluster.position[0],
          cluster.position[1],
          cluster.position[2],
        ]);
        if (typeof point[0] !== "number" || typeof point[1] !== "number") continue;
        if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
        const r =
          worldBillboardScale(viewport, cluster.position) *
          worldClusterMarkerRadiusPx(
            cluster.clusterMembers.reduce(
              (radius, member) => Math.max(radius, memberRadiusPx(member.worldInstanceId)),
              0,
            ),
            cluster.clusterMembers.length,
          );
        drawn.push({ datum: cluster, radius: r });
        next.push({ x: point[0], y: point[1], r });
      }
    }
    this.#drawnGroupMarkers = Object.freeze(drawn);
    const signature = next
      .map((o) => `${Math.round(o.x / 4)},${Math.round(o.y / 4)},${Math.round(o.r)}`)
      .join(";");
    if (signature === this.#groupObstacleSignature) return null;
    this.#groupObstacles = Object.freeze(next);
    this.#groupObstacleSignature = signature;
    return signature;
  }

  /** Instances currently folded into a collapsed group marker (a group needs five at one place to cluster). */
  #membersHiddenInGroups(): ReadonlySet<WorldInstanceId> {
    if (this.#clusterPhase !== "collapsed") return EMPTY_INSTANCE_SET;
    const groups = this.#overviewGroupIds();
    const sizes = new Map<string, number>();
    const keyed: { id: WorldInstanceId; key: string }[] = [];
    for (const instance of this.#projection.instances) {
      const lead = groups.get(instance.id);
      const placeId = instance.geographicAnchors[0]?.placeId;
      if (lead === undefined || placeId === undefined) continue;
      if (this.#revealedClusterMemberIds.has(instance.id)) continue;
      if (this.#revealedClusterPlaceIds.has(placeId)) continue;
      const key = `${String(lead)}|${String(placeId)}`;
      sizes.set(key, (sizes.get(key) ?? 0) + 1);
      keyed.push({ id: instance.id, key });
    }
    const hidden = new Set<WorldInstanceId>();
    for (const { id, key } of keyed) {
      if ((sizes.get(key) ?? 0) >= WORLD_CLUSTER_MIN_MEMBER_COUNT) hidden.add(id);
    }
    return hidden;
  }

  #clusterPresentationDisabled(): boolean {
    return this.#storyPlaybackFollowing || this.#contextRelationshipIds.size > 0;
  }

  #clusteredForcePlaces(ids: readonly PlaceId[]): readonly PlaceId[] {
    if (!ids.length) return ids;
    const groups = this.#overviewGroupIds();
    const counts = new Map<PlaceId, number>();
    const groupByPlace = new Map<PlaceId, WorldInstanceId>();
    const mixed = new Set<PlaceId>();
    for (const instance of this.#projection.instances) {
      const place = instance.geographicAnchors[0]?.placeId;
      if (!place) continue;
      const group = groups.get(instance.id);
      if (!group || (groupByPlace.has(place) && groupByPlace.get(place) !== group)) {
        mixed.add(place);
        continue;
      }
      groupByPlace.set(place, group);
      counts.set(place, (counts.get(place) ?? 0) + 1);
    }
    return ids.filter(
      (id) => !mixed.has(id) && (counts.get(id) ?? 0) >= WORLD_CLUSTER_MIN_MEMBER_COUNT,
    );
  }

  #clusterTargetPlaceIds(): readonly PlaceId[] {
    const groups = this.#overviewGroupIds();
    const targets = clusterTargetPlaceIds(
      this.#projection.instances.filter((instance) => groups.has(instance.id)),
      this.#projection.edges,
      this.#camera.zoom,
      this.#clusterEntityFootprintRadiusPx(),
      this.#availableLocalGraphRadiusPx(),
      this.#clusterPhase,
    );
    const selectedPlaceId = this.#selection?.kind === "place" ? this.#selection.id : null;
    return Object.freeze(
      targets.filter(
        (placeId) => placeId !== selectedPlaceId && !this.#revealedClusterPlaceIds.has(placeId),
      ),
    );
  }

  #sameClusterPlaces(placeIds: readonly PlaceId[]): boolean {
    return (
      placeIds.length === this.#clusterPlaceIds.length &&
      placeIds.every((placeId, index) => placeId === this.#clusterPlaceIds[index])
    );
  }

  #beginClusterCollapse(placeIds: readonly PlaceId[]): void {
    this.#clearClusterTimers();
    this.#clusterPlaceIds = Object.freeze([...placeIds]);
    this.#clusterPhase = "releasing";
    this.#render();

    // Announce edge retirement first. Only after this stage are
    // links removed from D3, freeing the muted members to gather physically.
    this.#clusterEdgeReleaseTimer = globalThis.setTimeout(() => {
      this.#clusterEdgeReleaseTimer = null;
      if (this.#destroyed || this.#clusterPhase !== "releasing") return;
      this.#clusterPhase = "collapsing";
      const places = this.#clusteredForcePlaces(this.#clusterPlaceIds);
      this.#clusterForceSink?.setClusteredPlaceIds(places, places);
      this.#render();
      this.#clusterSettleTimer = globalThis.setTimeout(
        () => {
          this.#clusterSettleTimer = null;
          if (this.#destroyed || this.#clusterPhase !== "collapsing") return;
          this.#clusterPhase = "collapsed";
          this.#render();
        },
        Math.max(0, WORLD_CLUSTER_SETTLE_MS - WORLD_CLUSTER_EDGE_RELEASE_MS),
      );
    }, WORLD_CLUSTER_EDGE_RELEASE_MS);
  }

  #beginClusterExpansion(): void {
    this.#clearClusterTimers();
    if (this.#clusterPhase === "releasing") {
      // No force topology was detached yet, so reversing the zoom simply
      // cancels retirement without inventing movement.
      this.#clusterPhase = "expanded";
      this.#clusterPlaceIds = Object.freeze([]);
      this.#render();
      return;
    }
    this.#clusterPhase = "expanding";
    // Members are retained at their gathered place origin. Remove the inward
    // anchor directive, but keep relationship springs detached while D3
    // many-body/collision rejection scatters them. Links return only after
    // this free expansion phase completes.
    this.#clusterForceSink?.setClusteredPlaceIds(
      Object.freeze([] as PlaceId[]),
      this.#clusteredForcePlaces(this.#clusterPlaceIds),
    );
    this.#render();
    this.#clusterSettleTimer = globalThis.setTimeout(() => {
      this.#clusterSettleTimer = null;
      if (this.#destroyed || this.#clusterPhase !== "expanding") return;
      this.#clusterForceSink?.setClusteredPlaceIds(
        Object.freeze([] as PlaceId[]),
        Object.freeze([] as PlaceId[]),
      );
      this.#clusterPhase = "expanded";
      this.#clusterPlaceIds = Object.freeze([]);
      this.#render();
    }, WORLD_CLUSTER_SETTLE_MS);
  }

  #syncClusterLifecycle(): void {
    if (this.#clusterPresentationDisabled()) {
      if (this.#clusterPhase !== "expanded") {
        this.#clearClusterTimers();
        this.#clusterPlaceIds = [];
        this.#clusterPhase = "expanded";
        this.#clusterForceSink?.setClusteredPlaceIds([], []);
      }
      return;
    }
    if (this.#cameraInteractionActive) {
      this.#pendingClusterLifecycleSync = true;
      return;
    }
    this.#pendingClusterLifecycleSync = false;

    // Explicit cluster expansion is sticky presentation state. Camera movement
    // must not immediately recreate a cluster the user just asked to inspect;
    // membership is pruned only when the projected places leave the scene.
    const placeIds = this.#clusterTargetPlaceIds();
    if (placeIds.length === 0) {
      if (this.#clusterPhase !== "expanded") this.#beginClusterExpansion();
      return;
    }

    if (this.#clusterPhase === "expanded" || this.#clusterPhase === "expanding") {
      this.#beginClusterCollapse(placeIds);
      return;
    }
    if (!this.#sameClusterPlaces(placeIds)) {
      this.#clusterPlaceIds = Object.freeze([...placeIds]);
      if (this.#clusterPhase === "collapsing" || this.#clusterPhase === "collapsed") {
        const places = this.#clusteredForcePlaces(this.#clusterPlaceIds);
        this.#clusterForceSink?.setClusteredPlaceIds(places, places);
      }
    }
  }

  setNodeDragSink(sink: DeckWorldNodeDragSink | null): void {
    this.#assertAlive();
    this.#nodeDragSink = sink;
    if (!sink) {
      this.#activeDragPointerId = null;
      this.#setActiveDragInstance(null, { render: false });
      this.#dragCameraLock = null;
    }
    this.#render();
  }

  setRelationshipRoutes(routes: readonly WorldRelationshipRouteHint[]): void {
    this.#assertAlive();
    this.#relationshipRouteHints = new Map(
      routes.map((route) => [route.relationshipId, route] as const),
    );
  }

  setStoryRoutes(routes: readonly StoryRoute[]): void {
    if (!routes.length && !this.#storyRoutes.length) return;
    this.#storyRoutes = routes
      .flatMap(({ paths, status }) => paths.map((path) => ({ path, status })))
      .sort((a, b) => Number(b.status === "missed") - Number(a.status === "missed"));
    this.#render();
  }

  fitStoryRoutes(): void {
    const positions = this.#storyRoutes.flatMap((route) =>
      route.path.map((position): WorldRenderPosition => [position[0], position[1], 0]),
    );
    this.#focusRegion(positions);
  }

  setStoryPlaybackPosition(
    position: StoryPlaybackCamera | null,
    trail?: StoryPlaybackTrail | null,
  ): void {
    const trailChanged = this.#storyPlaybackTrail !== (trail ?? null);
    this.#storyPlaybackTrail = trail ?? null;
    const wasFollowing = this.#storyPlaybackFollowing;
    this.#storyPlaybackFollowing = position !== null;
    if (wasFollowing !== this.#storyPlaybackFollowing && this.#container.dataset) {
      this.#container.dataset.storyPlaybackFollowing = String(this.#storyPlaybackFollowing);
    }
    if (wasFollowing !== this.#storyPlaybackFollowing) {
      this.#syncClusterLifecycle();
    }
    if (trailChanged || wasFollowing !== this.#storyPlaybackFollowing) this.#render();
    if (!position) return;

    const [longitude, latitude] = position.coordinate;
    const viewport = this.#viewportSize();
    const travel = position.travel;
    const regional = position.regional ?? false;
    let zoom: number;
    if (travel) {
      const from = this.#playbackStopZoom(travel.from, viewport, regional);
      const to = this.#playbackStopZoom(travel.to, viewport, regional);
      const endpointZoom = from + (to - from) * travel.progress;
      const cruiseZoom = travel.flight
        ? globeOverviewCamera([], viewport, { ...this.#camera, longitude, latitude }).zoom
        : Math.min(from, to) - 0.4;
      zoom = endpointZoom + (Math.min(endpointZoom, cruiseZoom) - endpointZoom) * travel.cruise;
    } else {
      zoom = this.#playbackStopZoom(position.coordinate, viewport, regional);
    }
    if (position.opening) {
      zoom = position.opening.zoom + (zoom - position.opening.zoom) * position.opening.progress;
    }
    zoom = Math.max(WORLD_CAMERA_MIN_ZOOM, zoom);
    if (
      wasFollowing &&
      longitude === this.#camera.longitude &&
      latitude === this.#camera.latitude &&
      zoom === this.#camera.zoom
    )
      return;
    this.setCamera({ ...this.#camera, longitude, latitude, zoom });
  }

  #playbackStopZoom(
    anchor: RouteCoordinate,
    viewport: { width: number; height: number },
    regional: boolean,
  ): number {
    const frame = this.#playbackStopFrames.get(anchor);
    if (frame?.viewport === viewport && frame.regional === regional) return frame.zoom;
    const outline = regional ? [] : (this.#basemap?.countryOutlineAt(anchor) ?? []);
    const point: WorldRenderPosition = [anchor[0], anchor[1], 0];
    const zoom =
      fitWorldCamera(
        outline.length ? outline : [point],
        viewport,
        this.#camera,
        regional ? 18 : 12,
        anchor,
      )?.zoom ?? WORLD_CAMERA_MIN_ZOOM;
    this.#playbackStopFrames.set(anchor, { viewport, zoom, regional });
    return zoom;
  }

  pruneRelationshipRows(ids: ReadonlySet<RelationshipId>): void {
    this.#assertAlive();
    for (const id of this.#temporalRelationshipSlots.keys()) {
      if (!ids.has(id)) this.#temporalRelationshipSlots.delete(id);
    }
    if (!this.#temporalRelationshipSlots.size) this.#nextTemporalRelationshipSlot = 0;
  }

  setProjection(projection: WorldProjection, temporal?: boolean): void {
    this.#assertAlive();
    this.#hasProjection = true;
    this.#temporalCommit = temporal ?? this.#temporalPreviewActive;
    if (this.#temporalCommit) this.#retargetTemporalProjection(projection);
    else if (temporal === false) this.#clearTemporalAnimation();
    this.#scrubPoses.clear();
    this.#temporalPreviewActive = false;
    this.#projection = projection;
    this.#topologyIndex.replace(projection);
    this.#pruneRevealedClusterPlaces();
    this.#autoFitCamera();
    this.#syncClusterLifecycle();
    this.#advanceProjectionHandoffPresentation();
    this.#render();
  }

  previewProjection(projection: WorldProjection): void {
    this.#assertAlive();
    this.#retargetTemporalProjection(projection);
    this.#hasProjection = true;
    this.#temporalPreviewActive = true;
    // Timeline travel owns only transient presentation here. Keep camera fit,
    // clustering/force coordination and projection-handoff convergence on the
    // last committed projection until the timeline settles.
    this.#projection = projection;
    this.#topologyIndex.replace(projection);
    this.#pruneRevealedClusterPlaces();
    this.#render();
  }

  #temporalNow(): number {
    return (
      this.#container.ownerDocument?.defaultView?.performance?.now() ?? globalThis.performance.now()
    );
  }

  #retargetTemporalProjection(next: WorldProjection): void {
    const view = this.#container.ownerDocument?.defaultView;
    if (prefersReducedMotion()) {
      this.#clearTemporalAnimation();
      for (const [id, sample] of this.#projectionHandoffPresentation) {
        if (this.#scrubPoses.size >= WORLD_TEMPORAL_TRANSITION_LIMIT) break;
        this.#scrubPoses.set(id, sample);
      }
      for (const { id } of next.instances) {
        const pose = this.#scrubPoses.get(id);
        if (pose && !this.#projectionHandoffPresentation.has(id)) {
          this.#projectionHandoffPresentation.set(id, pose);
        }
      }
      return;
    }
    if (!(view?.requestAnimationFrame ?? globalThis.requestAnimationFrame)) {
      this.#clearTemporalAnimation();
      return;
    }

    const now = this.#temporalNow();
    const paintedLabels = new Map(this.#visibleLabelCache.map((label) => [label.key, label]));
    const futureNodes = new Set(next.instances.map((node) => node.id));
    const futureEdges = new Set(next.edges.filter((edge) => edge.visible).map((edge) => edge.id));
    const previousEdges = new Set(
      this.#projection.edges.filter((edge) => edge.visible).map((edge) => edge.id),
    );
    let changed = false;

    for (const datum of this.#visibleEntityCache) {
      const id = datum.worldInstanceId;
      if (
        futureNodes.has(id) ||
        (!this.#temporalNodes.has(id) &&
          this.#temporalNodes.size >= WORLD_TEMPORAL_TRANSITION_LIMIT)
      )
        continue;
      const instance = this.#topologyIndex.instanceById.get(id);
      if (!instance) continue;
      const label = paintedLabels.get(`entity:${id}`);
      const tether = this.#tetherCache.get(datum);
      this.#departingNodes.set(id, {
        datum,
        sample: this.#continuitySample(instance, datum),
        ...(label ? { label } : {}),
        ...(tether ? { tether } : {}),
      });
      this.#temporalNodes.retarget(id, false, now);
      changed = true;
    }
    for (const { relationshipId: id } of this.#lastVisibleRelationships) {
      if (
        !previousEdges.has(id) ||
        futureEdges.has(id) ||
        (!this.#temporalEdges.has(id) &&
          this.#temporalEdges.size >= WORLD_TEMPORAL_TRANSITION_LIMIT)
      )
        continue;
      const datum = this.#relationshipDatumCache.get(id);
      if (!datum) continue;
      const arrow = this.#directionDatumCache.get(id);
      const label = paintedLabels.get(`relationship:${id}`);
      this.#departingEdges.set(id, {
        datum,
        alpha: this.#edgePaintAlpha(datum),
        ...(arrow ? { arrow } : {}),
        ...(label ? { label } : {}),
      });
      this.#temporalEdges.retarget(id, false, now);
      changed = true;
    }
    for (const id of futureNodes) {
      if (this.#topologyIndex.instanceById.has(id)) continue;
      if (
        this.#departingNodes.delete(id) ||
        this.#temporalNodes.size < WORLD_TEMPORAL_TRANSITION_LIMIT
      ) {
        this.#temporalNodes.retarget(id, true, now);
        changed = true;
      }
    }
    for (const id of futureEdges) {
      if (previousEdges.has(id)) continue;
      if (
        this.#departingEdges.delete(id) ||
        this.#temporalEdges.size < WORLD_TEMPORAL_TRANSITION_LIMIT
      ) {
        this.#temporalEdges.retarget(id, true, now);
        changed = true;
      }
    }
    if (changed) this.#temporalVisualRevision += 1;
  }

  #clearTemporalAnimation(): void {
    if (this.#temporalNodes.size || this.#temporalEdges.size) this.#temporalVisualRevision += 1;
    this.#temporalNodes.clear();
    this.#temporalEdges.clear();
    this.#departingNodes.clear();
    this.#departingEdges.clear();
    this.#temporalBaseLayers = null;
    if (this.#temporalFrame === null) return;
    const view = this.#container.ownerDocument?.defaultView;
    const cancel =
      view?.cancelAnimationFrame?.bind(view) ?? globalThis.cancelAnimationFrame?.bind(globalThis);
    cancel?.(this.#temporalFrame);
    this.#temporalFrame = null;
  }

  #temporalOverlay(now: number): readonly unknown[] {
    const markers: { datum: DeckWorldEntityDatum; opacity: number }[] = [];
    const paths: {
      relationshipId?: RelationshipId;
      path: readonly WorldRenderPosition[];
      color: Rgba;
      width: number;
    }[] = [];
    const labels: { datum: DeckWorldLabelDatum; color: Rgba }[] = [];
    for (const id of this.#temporalNodes.keys()) {
      const departing = this.#departingNodes.get(id);
      const datum =
        departing?.datum ??
        (this.#temporalVisibleNodes.has(id) ? this.#entityDatumCache.get(id) : undefined);
      if (!datum) continue;
      const phase = this.#temporalNodes.opacity(id, now);
      const opacity = phase * this.#cameraFacingOpacity(datum.position);
      markers.push({ datum, opacity });
      const tether = departing?.tether ?? this.#tetherCache.get(datum);
      if (tether)
        paths.push({
          path: tether.path,
          color: scaleAlpha(this.#theme.tether, opacity),
          width: WORLD_TETHER_WIDTH_PX,
        });
      const label = departing?.label ?? this.#temporalLabels.get(`entity:${id}`);
      if (label) labels.push({ datum: label, color: scaleAlpha(this.#theme.labelPlace, opacity) });
    }

    for (const id of this.#temporalEdges.keys()) {
      const departing = this.#departingEdges.get(id);
      const datum =
        departing?.datum ??
        (this.#temporalVisibleEdges.has(id) ? this.#relationshipDatumCache.get(id) : undefined);
      if (!datum) continue;
      const source =
        this.#entityDatumCache.get(datum.sourceInstanceId) ??
        this.#departingNodes.get(datum.sourceInstanceId)?.datum;
      const target =
        this.#entityDatumCache.get(datum.targetInstanceId) ??
        this.#departingNodes.get(datum.targetInstanceId)?.datum;
      // Surviving endpoints can move under the solver while the edge fades.
      // Share their current pose, and retain the path for the departed part.
      const from = source?.position ?? datum.path[0];
      const to = target?.position ?? datum.path.at(-1);
      if (!from || !to) continue;
      const phase = this.#temporalEdges.opacity(id, now);
      const opacity =
        phase * Math.min(this.#cameraFacingOpacity(from), this.#cameraFacingOpacity(to));
      const style = this.#edgeStyle(datum);
      const color = worldColorBytes(
        style.color,
        Math.round((departing?.alpha ?? this.#edgePaintAlpha(datum)) * opacity),
      );
      const path = departing ? [from, ...datum.path.slice(1, -1), to] : datum.path;
      paths.push({ relationshipId: id, path, color, width: style.width });
      const arrow = departing?.arrow ?? this.#directionDatumCache.get(id);
      if (arrow && style.arrow) {
        const arrowPath = departing
          ? directedEdgePathArrowhead(path, arrow.arrowLengthDegrees, arrow.targetClearanceDegrees)
          : arrow.path;
        if (arrowPath) paths.push({ path: arrowPath, color, width: worldArrowStrokeWidthPx() });
      }
      const label = departing?.label ?? this.#temporalLabels.get(`relationship:${id}`);
      if (label)
        labels.push({
          datum: departing ? { ...label, position: edgePathMidpoint(path) } : label,
          color: scaleAlpha(worldColorBytes(style.color), opacity),
        });
    }

    const markerStyle = (row: (typeof markers)[number]) => this.#entityStyle(row.datum);
    const markerSize = (row: (typeof markers)[number]) => worldNodeMarker(markerStyle(row)).size;
    return [
      ...(paths.length
        ? [
            deckGraphPath(this.#runtime, {
              id: "lum-world-temporal-paths",
              data: paths,
              pickable: false,
              getPath: (row: (typeof paths)[number]) => row.path,
              getColor: (row: (typeof paths)[number]) => row.color,
              getWidth: (row: (typeof paths)[number]) => row.width,
            }),
          ]
        : []),
      ...(markers.length
        ? [
            this.#runtime.createIconLayer
              ? deckGraphMarker(this.#runtime, {
                  id: "lum-world-temporal-markers",
                  data: markers,
                  parameters: { cullMode: "none", depthCompare: "always" },
                  pickable: false,
                  getPosition: (row: (typeof markers)[number]) => row.datum.position,
                  getIcon: (row: (typeof markers)[number]) => worldNodeMarker(markerStyle(row)),
                  getSize: markerSize,
                  getColor: (row: (typeof markers)[number]) => [
                    255,
                    255,
                    255,
                    Math.round(
                      deckGraphMarkerAlpha(row.datum.selected, row.datum.emphasized) * row.opacity,
                    ),
                  ],
                })
              : this.#runtime.createScatterplotLayer({
                  id: "lum-world-temporal-markers",
                  data: markers,
                  parameters: { cullMode: "none", depthCompare: "always" },
                  pickable: false,
                  radiusUnits: "pixels",
                  getPosition: (row: (typeof markers)[number]) => row.datum.position,
                  getRadius: (row: (typeof markers)[number]) => markerSize(row) / 2,
                  getFillColor: (row: (typeof markers)[number]) =>
                    scaleAlpha(worldColorBytes(markerStyle(row).fill), row.opacity),
                }),
          ]
        : []),
      ...(labels.length && this.#runtime.createTextLayer
        ? [
            deckGraphLabel(this.#runtime, {
              id: "lum-world-temporal-labels",
              data: labels,
              fontFamily: this.#labelFontFamily,
              // deck's outline has a shared alpha, so it cannot fade per glyph row.
              outlineWidth: 0,
              getPosition: (row: (typeof labels)[number]) => row.datum.position,
              getText: (row: (typeof labels)[number]) => row.datum.text,
              getSize: (row: (typeof labels)[number]) => worldGraphLabelSize(row.datum),
              getPixelOffset: (row: (typeof labels)[number]) => labelPixelOffset(row.datum),
              getColor: (row: (typeof labels)[number]) => row.color,
              getTextAnchor: "middle",
              getAlignmentBaseline: "center",
            }),
          ]
        : []),
    ];
  }

  #edgePaintAlpha(edge: DeckWorldRelationshipDatum): number {
    return !edge.selected &&
      edge.emphasized &&
      this.#contextRelationshipIds.has(edge.relationshipId)
      ? 242
      : deckGraphEdgeAlpha(edge.selected, edge.emphasized);
  }

  #scheduleTemporalFrame(): void {
    if (this.#temporalFrame !== null || !this.#temporalBaseLayers) return;
    const view = this.#container.ownerDocument?.defaultView;
    const request =
      view?.requestAnimationFrame?.bind(view) ?? globalThis.requestAnimationFrame?.bind(globalThis);
    if (!request) return;
    this.#temporalFrame = request((timestamp) => {
      this.#temporalFrame = null;
      if (this.#destroyed || !this.#temporalBaseLayers) return;
      if (prefersReducedMotion()) {
        this.#clearTemporalAnimation();
        this.#render();
        return;
      }
      const finishedNodes = this.#temporalNodes.finish(timestamp);
      const finishedEdges = this.#temporalEdges.finish(timestamp);
      for (const id of finishedNodes) this.#departingNodes.delete(id);
      for (const id of finishedEdges) this.#departingEdges.delete(id);
      if (
        (this.#temporalNodes.size === 0 && this.#temporalEdges.size === 0) ||
        finishedNodes.some((id) => this.#topologyIndex.instanceById.has(id)) ||
        finishedEdges.some((id) => this.#temporalVisibleEdges.has(id))
      ) {
        this.#temporalVisualRevision += 1;
        this.#render();
        return;
      }
      // Only the changed rows are uploaded on an animation tick. The layer
      // instances for surviving geometry, labels and the basemap are reused.
      this.#deck.setProps({
        layers: [...this.#temporalBaseLayers, ...this.#temporalOverlay(timestamp)],
      });
      this.#scheduleTemporalFrame();
    });
  }

  applyProjectionDelta(delta: WorldProjectionDelta): void {
    this.#assertAlive();
    this.#temporalCommit = false;
    this.#projection = applyWorldProjectionDelta(this.#projection, delta);
    this.#topologyIndex.applyDelta(delta, this.#projection);
    this.#pruneRevealedClusterPlaces();
    // Force/layout deltas are derived presentation updates. Do not re-run
    // content fit or move the camera while nodes relax. A direct node drag only
    // changes force-resolved presentation coordinates; clustering is a
    // zoom/place-topology decision and is reconciled after the drag instead of
    // rescanning the full projection for every pinned frame.
    if (this.#activeDragPointerId === null) this.#syncClusterLifecycle();
    this.#advanceProjectionHandoffPresentation();
    this.#render();
  }

  /**
   * Automatic framing when the host supplied no camera. The first non-empty
   * content fit flies in from the default minimum-zoom globe when motion is
   * allowed; subsequent resize/tool reframes remain direct.
   */
  #autoFitCamera(mode: "globe" | "content" = "content"): void {
    if (this.#cameraOwned || this.#activeDragPointerId !== null) return;
    // Frame the true geography, not the magnified presentation offsets.
    const positions = contentPositions(this.#projection);
    if (positions.length === 0) return;
    const { width, height } = this.#viewportSize();
    let fitted =
      mode === "content"
        ? // The opening frame is country scale; readers zoom in themselves.
          fitWorldCamera(positions, { width, height }, this.#camera)
        : globeOverviewCamera(positions, { width, height }, this.#camera);
    if (mode === "content" && fitted && fitted.zoom < COUNTRY_SCALE_MIN_FIT_ZOOM) {
      // Content across several countries: open on the busiest one. The rest is
      // one tap away (Show whole world).
      const region = densestRegionPositions(positions);
      if (region.length < positions.length) {
        fitted = fitWorldCamera(region, { width, height }, this.#camera) ?? fitted;
      }
    }
    if (!fitted) return;
    const startupInterpolator =
      mode === "content" && this.#startupFlightPending && !prefersReducedMotion()
        ? (this.#runtime.createFlyToInterpolator?.() ?? null)
        : null;
    this.#startupFlightPending = false;
    this.#cameraOwned = true;
    this.#autoFitted = true;
    this.#autoFitMode = mode;
    this.#camera = boundedWorldCamera(fitted);
    this.#publishCameraContext();
    this.#syncSpatialMode();
    const viewState = deckViewState(this.#camera);
    if (startupInterpolator) {
      this.#startupFlightTarget = this.#camera;
      this.#deck.setProps({
        viewState: {
          ...viewState,
          transitionInterpolator: startupInterpolator,
          transitionDuration: "auto",
        },
      });
    } else {
      this.#startupFlightTarget = null;
      this.#deck.setProps({ viewState });
    }
  }

  setTemporalWindow(window: WorldTemporalWindow): void {
    this.#assertAlive();
    createWorldTemporalWindow(window);
  }

  setSelection(selection: WorldSelection | null): void {
    this.#assertAlive();
    if (
      selection === null ? this.#selection === null : selectionEquals(selection, this.#selection)
    ) {
      return;
    }
    this.#selection = selection;
    this.#syncClusterLifecycle();
    this.#render();
  }

  /** Silent counterpart of user hover; no focus, camera or force changes. */
  setEmphasis(selection: WorldSelection | null): void {
    if (
      selection === null
        ? this.#hoverSelection === null
        : selectionEquals(selection, this.#hoverSelection)
    )
      return;
    this.#hoverSelection = selection;
    this.#scheduleHoverRender();
  }

  setContextRelationships(ids: readonly RelationshipId[]): void {
    this.#assertAlive();
    const next = new Set(ids);
    if (
      next.size === this.#contextRelationshipIds.size &&
      [...next].every((id) => this.#contextRelationshipIds.has(id))
    ) {
      return;
    }
    this.#contextRelationshipIds = next;
    this.#syncClusterLifecycle();
    this.#render();
  }

  getRenderedInstanceContinuity(): ReadonlyMap<WorldInstanceId, WorldRenderContinuitySample> {
    this.#assertAlive();
    const byId = new Map(
      this.#projection.instances.map((instance) => [instance.id, instance] as const),
    );
    const samples = new Map<WorldInstanceId, WorldRenderContinuitySample>();
    for (const [instanceId, datum] of this.#entityDatumCache) {
      const instance = byId.get(instanceId);
      if (!instance) continue;
      samples.set(instanceId, this.#continuitySample(instance, datum));
    }
    return samples;
  }

  getTemporalRenderContinuity(): ReadonlyMap<WorldInstanceId, WorldRenderContinuitySample> {
    const active = this.getRenderedInstanceContinuity();
    if (this.#departingNodes.size === 0) return active;
    const samples = new Map(active);
    for (const [id, departing] of this.#departingNodes) samples.set(id, departing.sample);
    return samples;
  }

  #continuitySample(
    instance: ProjectedWorldInstance,
    datum: DeckWorldEntityDatum,
  ): WorldRenderContinuitySample {
    return Object.freeze({
      position: Object.freeze({
        longitude: datum.position[0],
        latitude: datum.position[1],
        altitudeMeters: datum.position[2],
      }),
      offsetScale: this.#offsetScaleForInstance(instance),
      floatMeters: this.#floatMetersForInstance(instance),
    });
  }

  getRenderedInstancePositions(): ReadonlyMap<WorldInstanceId, WorldSpatialPosition> {
    const positions = new Map<WorldInstanceId, WorldSpatialPosition>();
    for (const [instanceId, sample] of this.getRenderedInstanceContinuity()) {
      positions.set(instanceId, sample.position);
    }
    return positions;
  }

  setProjectionHandoffPresentation(
    samples: ReadonlyMap<WorldInstanceId, WorldRenderContinuitySample>,
  ): void {
    this.#assertAlive();
    this.#projectionHandoffPresentation = new Map(
      [...samples].filter(
        ([, sample]) =>
          Number.isFinite(sample.offsetScale) &&
          sample.offsetScale > 0 &&
          Number.isFinite(sample.floatMeters) &&
          sample.floatMeters >= 0,
      ),
    );
    this.#projectionHandoffFresh = this.#projectionHandoffPresentation.size > 0;
  }

  clearProjectionHandoffPresentation(): void {
    this.#assertAlive();
    if (this.#projectionHandoffPresentation.size === 0) return;
    this.#discardProjectionHandoffPresentation();
    this.#render();
  }

  getCamera(): WorldCameraState {
    return this.#camera;
  }

  #publishCameraContext(): void {
    this.#syncZoomControls();
    this.#container.dispatchEvent?.(
      new CustomEvent("worldviewportchange", {
        bubbles: true,
        detail: {
          camera: this.#camera,
          center: {
            longitude: this.#camera.longitude,
            latitude: this.#camera.latitude,
          },
        },
      }),
    );
  }

  setCamera(camera: WorldCameraState): void {
    this.#assertAlive();
    const bounded = boundedWorldCamera(camera);
    // A deliberate renderer-mode replacement must still cancel an incompatible
    // drag. Ordinary camera requests, including incidental focus, are ignored.
    if (
      this.#activeDragPointerId !== null &&
      (this.#localView === null ||
        selectWorldSpatialMode(bounded, this.#spatialMode) === this.#spatialMode)
    )
      return;
    this.#unlockReleasedDragCamera();
    this.#startupFlightPending = false;
    this.#startupFlightTarget = null;
    if (!this.#temporalPreviewActive) this.#discardProjectionHandoffPresentation();
    this.#cameraOwned = true;
    this.#autoFitted = false;
    this.#camera = bounded;
    this.#publishCameraContext();
    this.#syncSpatialMode();
    this.#syncClusterLifecycle();
    // When the zoom changes LOD or the offset magnification, layers and
    // camera go to deck in one update so no frame pairs the new camera with
    // stale positions.
    if (this.#zoomNeedsRender()) this.#render(true);
    else this.#deck.setProps({ viewState: deckViewState(this.#camera) });
  }

  focusEntity(id: EntityId, framing?: WorldFocusFraming): void {
    this.#setLabelFocus("entity", id);
    const instance = this.#projection.instances.find((candidate) => candidate.canonicalId === id);
    if (framing === "regional") {
      this.#focusRegion(
        instance?.geographicAnchors.map((anchor) => [anchor.longitude, anchor.latitude, 0]) ?? [],
      );
      return;
    }
    const placeId = instance?.geographicAnchors[0]?.placeId;
    const placeMemberCount = placeId
      ? this.#projection.instances.filter(
          (candidate) => candidate.geographicAnchors[0]?.placeId === placeId,
        ).length
      : 1;
    // Explicit focus must cross the same density threshold that keeps a dense
    // local group clustered; otherwise the camera can center a hidden member
    // while leaving its cluster intact.
    const destinationZoom = Math.max(
      this.#detailFocusZoom(),
      placeId
        ? clusterZoomThresholdForPlaceDensity(
            this.#clusterEntityFootprintRadiusPx(),
            placeMemberCount,
          ) + 0.25
        : 0,
    );
    this.#focusPosition(
      instance
        ? anchorPosition(
            instance,
            this.#offsetScaleForInstance(instance, destinationZoom),
            this.#floatMetersForInstance(instance, destinationZoom),
          )
        : null,
      destinationZoom,
    );
  }

  focusOccurrence(id: CanonicalOccurrenceId, framing?: WorldFocusFraming): void {
    const relationship = relationshipDatums(
      this.#projection,
      this.#instanceIndex(),
      this.#topologyIndex,
      this.#selection,
      this.#relationshipDatumCache,
    ).datums.find((datum) => String(datum.relationshipId) === String(id));
    if (relationship) {
      this.#setLabelFocus("relationship", relationship.relationshipId);
      if (framing === "regional") this.#focusRegion(relationship.path);
      else this.#focusPosition(relationship.path[0] ?? null);
      return;
    }

    const instance = this.#projection.instances.find(
      (candidate) =>
        candidate.occurrenceId === id ||
        candidate.occurrenceIds?.some((occurrenceId) => occurrenceId === id),
    );
    if (instance) {
      this.focusEntity(instance.canonicalId, framing);
      return;
    }

    this.#focusPosition(null);
  }

  focusPlace(id: PlaceId, framing?: WorldFocusFraming): void {
    this.#setLabelFocus("place", id);
    if (framing === "regional") {
      const position = placeDatums(
        this.#projection,
        this.#selection,
        this.#placeDatumCache,
      ).datums.find((datum) => datum.placeId === id)?.position;
      this.#focusRegion(position ? [position] : []);
      return;
    }
    const memberCount = this.#projection.instances.filter(
      (instance) => instance.geographicAnchors[0]?.placeId === id,
    ).length;
    const destinationZoom = Math.max(
      this.#detailFocusZoom(),
      clusterZoomThresholdForPlaceDensity(this.#clusterEntityFootprintRadiusPx(), memberCount) +
        0.25,
    );
    this.#focusPosition(
      placeDatums(this.#projection, this.#selection, this.#placeDatumCache).datums.find(
        (datum) => datum.placeId === id,
      )?.position ?? null,
      destinationZoom,
    );
  }

  project(position: WorldSpatialPosition): ScreenPoint | null {
    this.#assertAlive();
    const viewport = this.#deck.getViewports()[0];
    if (!viewport) return null;

    const validated = createWorldSpatialPosition(position);
    const projected = viewport.project([
      validated.longitude,
      validated.latitude,
      validated.altitudeMeters,
    ]);
    const x = projected[0];
    const y = projected[1];
    if (
      typeof x !== "number" ||
      typeof y !== "number" ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      return null;
    }
    return Object.freeze({ x, y });
  }

  unproject(point: ScreenPoint, targetAltitudeMeters: number): WorldSpatialPosition | null {
    this.#assertAlive();
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      throw new Error("World screen point must contain finite coordinates.");
    }
    if (!Number.isFinite(targetAltitudeMeters)) {
      throw new Error("World target altitude must be finite.");
    }

    const viewport =
      this.#deck.getViewports({
        x: point.x,
        y: point.y,
        width: 1,
        height: 1,
      })[0] ?? this.#deck.getViewports()[0];
    if (!viewport) return null;

    const unprojected = viewport.unproject([point.x, point.y], {
      targetZ: targetAltitudeMeters,
    });
    const longitude = unprojected[0];
    const latitude = unprojected[1];
    const altitudeMeters = unprojected[2] ?? targetAltitudeMeters;

    if (
      typeof longitude !== "number" ||
      typeof latitude !== "number" ||
      typeof altitudeMeters !== "number" ||
      !Number.isFinite(longitude) ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(altitudeMeters)
    ) {
      return null;
    }

    try {
      return createWorldSpatialPosition({
        longitude,
        latitude,
        altitudeMeters,
      });
    } catch {
      return null;
    }
  }

  #pickOptions(
    point: ScreenPoint,
    options: { readonly depth?: boolean } = {},
  ): Readonly<Record<string, unknown>> {
    return {
      x: point.x,
      y: point.y,
      radius: WORLD_PICKING_RADIUS_PX,
      unproject3D: options.depth !== false,
      layerIds: [
        DECK_WORLD_LAYER_IDS.entityIcons,
        DECK_WORLD_LAYER_IDS.entities,
        DECK_WORLD_LAYER_IDS.relationshipDirections,
        DECK_WORLD_LAYER_IDS.relationships,
        DECK_WORLD_LAYER_IDS.placeIcons,
        DECK_WORLD_LAYER_IDS.places,
      ],
    };
  }

  #validatedPickedHit(picked: DeckRuntimePickingInfo | null): WorldHit | null {
    const hit = worldHitFromPicking(picked);
    // A synchronous GPU pick can still describe the frame before the scrub.
    if (
      hit?.kind === "entity" &&
      this.#hasProjection &&
      !this.#topologyIndex.instanceById.has(hit.worldInstanceId)
    )
      return null;
    if (
      hit?.kind === "relationship" &&
      !this.#projection.edges.some((edge) => edge.id === hit.relationshipId)
    ) {
      return null;
    }
    return hit;
  }

  #tryPick(
    point: ScreenPoint,
    options: { readonly depth?: boolean } = {},
  ): Readonly<{ supported: boolean; hit: WorldHit | null }> {
    try {
      return Object.freeze({
        supported: true,
        hit: this.#validatedPickedHit(this.#deck.pickObject(this.#pickOptions(point, options))),
      });
    } catch {
      return Object.freeze({ supported: false, hit: null });
    }
  }

  async #pickAsyncOnly(
    point: ScreenPoint,
    options: { readonly depth?: boolean } = {},
  ): Promise<WorldHit | null> {
    const pickObjectAsync = this.#deck.pickObjectAsync;
    if (!pickObjectAsync) return null;
    try {
      return this.#validatedPickedHit(
        await pickObjectAsync.call(this.#deck, this.#pickOptions(point, options)),
      );
    } catch {
      return null;
    }
  }

  pick(point: ScreenPoint, options: { readonly depth?: boolean } = {}): WorldHit | null {
    this.#assertAlive();
    // WorldSurface keeps a synchronous compatibility contract. WebGPU-specific
    // interaction paths use #pickAsyncOnly after #tryPick reports sync support
    // is unavailable.
    return this.#tryPick(point, options).hit;
  }

  /**
   * Renderer-neutral accessibility projection (issue #445 Priority 6):
   * derived purely from `#projection`/`#selection` — the same source the
   * visual deck.gl layers are built from — never from GPU/layer state, so
   * it cannot drift from what is canonically visible/selected. Reuses the
   * Priority 3 memoized datum caches as a cheap read rather than performing
   * a fresh full scan of `#projection.instances`.
   */
  getAccessibleSnapshot(): AccessibleWorldSnapshot {
    const places = placeDatums(this.#projection, this.#selection, this.#placeDatumCache).datums.map(
      (datum) =>
        Object.freeze({
          placeId: datum.placeId,
          selected: datum.selected,
          ...(datum.label === undefined ? {} : { label: datum.label }),
        }),
    );
    const relationships = relationshipDatums(
      this.#projection,
      this.#instanceIndex(),
      this.#topologyIndex,
      this.#selection,
      this.#relationshipDatumCache,
    ).datums.map((datum) =>
      Object.freeze({
        relationshipId: datum.relationshipId,
        selected: datum.selected,
        ...(datum.label === undefined ? {} : { label: datum.label }),
        sourceEntityId: datum.sourceEntityId,
        targetEntityId: datum.targetEntityId,
      }),
    );
    const participationsByInstance = new Map(
      this.#projection.instances.map(
        (instance) => [instance.id, instance.participations ?? Object.freeze([])] as const,
      ),
    );
    const entities = entityDatums(
      this.#projection.instances,
      this.#selection,
      this.#entityDatumCache,
      (instance) => this.#offsetScaleForInstance(instance),
      (instance) => this.#floatMetersForInstance(instance),
      undefined,
      this.#spreadAdjuster(),
    ).datums.map((datum) => {
      const participations =
        participationsByInstance.get(datum.worldInstanceId) ?? Object.freeze([]);
      return Object.freeze({
        entityId: datum.entityId,
        worldInstanceId: datum.worldInstanceId,
        selected: datum.selected,
        ...(datum.label === undefined ? {} : { label: datum.label }),
        ...(participations.length ? { participations } : {}),
      });
    });

    return Object.freeze({
      entities: Object.freeze(entities),
      places: Object.freeze(places),
      relationships: Object.freeze(relationships),
      selection: this.#selection,
    });
  }

  getCapabilities(): WorldSurfaceCapabilities {
    return Object.freeze({
      ...BASE_CAPABILITIES,
      directNodeDrag: this.#nodeDragSink !== null,
      localPrecisionMode: this.#localView !== null,
    });
  }

  refresh(): void {
    this.#assertAlive();
    this.#deck.redraw(true);
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#viewportObserver?.disconnect();
    this.#viewportObserver = null;
    this.#controls?.remove();
    this.#controls = null;
    this.#zoomSlider = null;
    this.#themeQuery?.removeEventListener?.("change", this.#handleThemeChange);
    this.#themeQuery = null;
    this.#container.removeEventListener?.("pointercancel", this.#handlePointerCancel);
    this.#container.removeEventListener?.("pointerleave", this.#clearLocalHover);
    this.#container.removeEventListener?.(
      "contextmenu",
      this.#handleTouchContextMenu as EventListener,
      true,
    );
    this.#container.removeEventListener?.(
      "pointerdown",
      this.#handleTouchPointerDown as EventListener,
      true,
    );
    this.#container.removeEventListener?.(
      "pointermove",
      this.#handleTouchPointerMove as EventListener,
      true,
    );
    this.#container.removeEventListener?.(
      "pointerup",
      this.#handleTouchPointerUp as EventListener,
      true,
    );
    this.#clearTouchHoldTimer();
    this.#authoringContextPointerId = null;
    this.#clearTransitionStartPending();
    this.#cancelSpatialModeFlush();
    this.#cancelPresentationEase();
    this.#authoringFocusGuard?.();
    this.#authoringFocusGuard = null;
    this.#touchDrag.clear();
    this.#clearClusterTimers();
    this.#clearDragFlash({ render: false });
    this.#clearDragClickSuppression();
    this.#cancelHoverRender();
    this.#container.removeEventListener?.("lostpointercapture", this.#handleLostPointerCapture);
    this.#container.removeEventListener?.("dblclick", this.#handleDoubleClick as EventListener);
    this.#container.removeEventListener?.("wheel", this.#unlockReleasedDragCamera, true);
    this.#container.removeEventListener?.(
      "keydown",
      this.#handleCameraKeyDown as EventListener,
      true,
    );
    this.#container.removeEventListener?.("keydown", this.#handleKeyDown as EventListener);
    this.#liveRegion?.remove?.();
    this.#accessibleMirror?.destroy();
    const keyboardDataset = (this.#container as { dataset?: DOMStringMap }).dataset;
    if (keyboardDataset) delete keyboardDataset.surfaceKeyboardNavigation;
    this.#deck.finalize();

    // A destroyed surface may remain reachable from application/controller references.
    // Drop large renderer-owned graphs, presentation memoization, and sink references
    // immediately instead of waiting for the surface object itself to become collectible.
    this.#cameraInteractionSink = null;
    this.#nodeDragSink = null;
    this.#clusterForceSink = null;
    this.#basemap = null;
    this.#selection = null;
    this.#hoverSelection = null;
    this.#relationshipRouteHints = new Map();
    this.#contextRelationshipIds = new Set();
    this.#projectionHandoffPresentation.clear();
    this.#nodeStyles.clear();
    this.#edgeStyles.clear();
    this.#lineClipCache.clear();
    this.#scrubPoses.clear();
    this.#lastVisibleRelationships = [];
    this.#temporalLabels.clear();
    this.#visibleLabelCache = [];
    this.#visiblePlaceCache = [];
    this.#clearTemporalAnimation();
    this.#temporalVisibleEdges.clear();
    this.#temporalVisibleNodes.clear();
    this.#visibleEntityCache = [];
    this.#placeDatumCache = new Map();
    this.#entityDatumCache = new Map();
    this.#relationshipDatumCache = new Map();
    this.#temporalRelationshipSlots.clear();
    this.#temporalRelationshipState.clear();
    this.#directionDatumCache = new Map();
    this.#labelDatumCache = new Map();
    this.#storyRoutes = [];
    this.#storyPlaybackTrail = null;
    this.#playbackStopFrames = new WeakMap();
    this.#overviewGroups = null;
    this.#spreadCache = null;
    this.#nearestPlaceCache = null;
    this.#typicalOffsetCache = null;
    this.#clusterEntityFootprintCache = null;
    this.#tetherCache = new WeakMap();
    this.#clusterPlaceIds = [];
    this.#revealedClusterPlaceIds = new Set();
    this.#revealedClusterMemberIds = new Set();
    this.#revealedSpotMemberIds = new Set();
    this.#projection = Object.freeze({
      instances: Object.freeze([]),
      edges: Object.freeze([]),
    });
    this.#topologyIndex.replace(this.#projection);
  }

  #dragPositionForInstance(
    instanceId: WorldInstanceId,
    point: ScreenPoint,
  ): WorldNodeDragPosition | null {
    const instance = this.#projection.instances.find((candidate) => candidate.id === instanceId);
    if (!instance) return null;
    return resolveWorldNodeDragPosition(
      this,
      instance,
      point,
      this.#offsetScaleForInstance(instance),
      this.#floatMetersForInstance(instance),
    );
  }

  #dragTarget(
    info: DeckRuntimePickingInfo,
  ): { readonly instanceId: WorldInstanceId; readonly position: WorldNodeDragPosition } | null {
    if (!isRecord(info.object) || info.object.kind !== "entity") return null;
    const rawWorldInstanceId = info.object.worldInstanceId;
    if (typeof rawWorldInstanceId !== "string") return null;
    const worldInstanceId = rawWorldInstanceId as WorldInstanceId;

    const point = screenPointFromPicking(info);
    if (!point) return null;
    const position = this.#dragPositionForInstance(worldInstanceId, point);
    return position
      ? Object.freeze({
          instanceId: worldInstanceId,
          position,
        })
      : null;
  }

  #claimDragCamera(): void {
    // Direct manipulation is user camera ownership too: the map underneath
    // must not refit on selection, a host resize, or the next projection.
    this.#cameraOwned = true;
    this.#autoFitted = false;
    this.#startupFlightPending = false;
    this.#startupFlightTarget = null;
    this.#pendingSpatialModeSync = false;
    this.#cancelSpatialModeFlush();
    this.#clearTransitionStartPending();
    this.#deck.setProps({ viewState: deckViewState(this.#camera) });
  }

  #beginTouchEntityDrag(
    pointerId: number,
    instanceId: WorldInstanceId,
    point: ScreenPoint,
  ): boolean {
    const sink = this.#nodeDragSink;
    const position = this.#dragPositionForInstance(instanceId, point);
    if (!sink || !position) return false;

    this.#activeDragPointerId = pointerId;
    this.#setActiveDragInstance(instanceId, { render: false });
    // Establish camera ownership before the sink can synchronously reheat the
    // force scene or publish a projection update. Otherwise deck can process one
    // last controller frame between hold activation and the camera lock.
    this.#dragCameraLock = this.#camera;
    this.#setCameraInteractionActive(false);
    const claimed = sink.begin(pointerId, instanceId, position);
    if (!claimed) {
      this.#activeDragPointerId = null;
      this.#setActiveDragInstance(null);
      this.#dragCameraLock = null;
      return false;
    }

    this.#claimDragCamera();
    // A touch long-press has explicitly claimed direct manipulation. Keep the
    // camera locked at every zoom for this gesture; capture-phase moves below
    // keep deck's controller from accumulating more pan/zoom input.
    this.#render();
    return true;
  }

  #updateTouchEntityDrag(pointerId: number, point: ScreenPoint): boolean {
    const sink = this.#nodeDragSink;
    const instanceId = this.#activeDragInstanceId;
    if (!sink || instanceId === null || this.#activeDragPointerId !== pointerId) {
      return false;
    }
    const position = this.#dragPositionForInstance(instanceId, point);
    return position ? sink.update(pointerId, position) : false;
  }

  #finishTouchEntityDrag(pointerId: number): boolean {
    const sink = this.#nodeDragSink;
    if (!sink || this.#activeDragPointerId !== pointerId) return false;

    const released = sink.release(pointerId);
    if (released) {
      this.#armDragClickSuppression();
      this.#retainDragPresentation();
    }
    this.#activeDragPointerId = null;
    this.#clearDragFlash({ render: false });
    this.#setActiveDragInstance(null);
    void pulseHaptic("release");
    return released;
  }

  #beginEntityDrag(info: DeckRuntimePickingInfo, event: DeckRuntimePointerEvent): boolean {
    const sink = this.#nodeDragSink;
    const pointerId = pointerIdFromRuntimeEvent(event);
    const touch = pointerTypeFromRuntimeEvent(event) === "touch";
    if (!sink || pointerId === null || !worldPointerDragMayStart(event)) return false;

    // Touch long-press ownership is acquired directly when the hold timer
    // resolves. If deck still emits a layer drag-start for that same pointer,
    // acknowledge it without beginning the sink twice.
    if (touch && this.#activeDragPointerId === pointerId) {
      event.stopPropagation?.();
      return true;
    }

    const target = this.#dragTarget(info);
    if (!target) return false;
    // A touch drag that did not come through the direct long-press handoff is
    // still gated; quick touch drags remain camera pans.
    if (
      touch &&
      !this.#touchDrag.isOwnedBy(pointerId) &&
      !this.#touchDrag.claim(pointerId, Date.now())
    ) {
      return false;
    }

    // Mark the gesture active before handing the first pin to the layout.
    // The drag sink may synchronously publish a projection update; that first
    // frame must already bypass deck geometry interpolation so node, edges,
    // and labels all consume the same live drag position.
    this.#activeDragPointerId = pointerId;
    this.#setActiveDragInstance(target.instanceId, { render: false });
    this.#dragCameraLock = this.#camera;
    this.#setCameraInteractionActive(false);
    const claimed = sink.begin(pointerId, target.instanceId, target.position);
    if (claimed) {
      this.#claimDragCamera();
      if (!touch) void pulseHaptic("tick");
      this.#render();
      // deck.gl ignores the layer handler's return value; only a handled
      // event stops its controller from turning the same gesture into a pan.
      event.stopPropagation?.();
    } else {
      if (touch) this.#touchDrag.cancel(pointerId);
      this.#activeDragPointerId = null;
      this.#setActiveDragInstance(null);
      this.#dragCameraLock = null;
    }
    return claimed;
  }

  #updateEntityDrag(info: DeckRuntimePickingInfo, event: DeckRuntimePointerEvent): boolean {
    const sink = this.#nodeDragSink;
    const pointerId = pointerIdFromRuntimeEvent(event);
    const instanceId = this.#activeDragInstanceId;
    if (!sink || pointerId === null || pointerId !== this.#activeDragPointerId || !instanceId) {
      return false;
    }
    // Picking is only needed at pickup. The owned pointer remains attached to
    // the original instance even when the pointer leaves its previous footprint.
    event.stopPropagation?.();
    const point = screenPointFromPicking(info);
    const position = point && this.#dragPositionForInstance(instanceId, point);
    if (position) sink.update(pointerId, position);
    return true;
  }

  #endEntityDrag(event: DeckRuntimePointerEvent): boolean {
    const sink = this.#nodeDragSink;
    const pointerId = pointerIdFromRuntimeEvent(event) ?? this.#activeDragPointerId;
    if (!sink || pointerId === null || pointerId !== this.#activeDragPointerId) {
      return false;
    }

    event.stopPropagation?.();
    // Keep direct-manipulation mode active through release because the sink
    // may synchronously publish the final pinned frame. Clearing it first
    // would re-enable geometry transitions for that frame and recreate the
    // label-leading/node-lagging effect at pointer-up.
    const released = sink.release(pointerId);
    if (released) {
      this.#armDragClickSuppression();
      this.#retainDragPresentation();
    }
    this.#activeDragPointerId = null;
    this.#clearDragFlash({ render: false });
    this.#setActiveDragInstance(null);
    void pulseHaptic("release");
    return released;
  }

  /**
   * Releasing a long-press that opened authoring makes the browser replay a
   * compatibility `mousedown` on this canvas, which would move focus off the
   * composer input the hold just focused. Swallow that one event.
   */
  #keepFocusAcrossAuthoringRelease(): void {
    const container = this.#container;
    const keep = (event: Event): void => event.preventDefault();
    const stop = (): void => {
      container.removeEventListener?.("mousedown", keep, true);
      if (this.#authoringFocusGuardTimer !== null) {
        globalThis.clearTimeout(this.#authoringFocusGuardTimer);
        this.#authoringFocusGuardTimer = null;
      }
    };
    stop();
    container.addEventListener?.("mousedown", keep, true);
    this.#authoringFocusGuard = stop;
    this.#authoringFocusGuardTimer = globalThis.setTimeout(stop, WORLD_AUTHORING_FOCUS_GUARD_MS);
  }

  #clearTouchHoldTimer(): void {
    if (this.#touchHoldTimer !== null) {
      globalThis.clearTimeout(this.#touchHoldTimer);
      this.#touchHoldTimer = null;
    }
    if (this.#touchHoldCommitTimer !== null) {
      globalThis.clearTimeout(this.#touchHoldCommitTimer);
      this.#touchHoldCommitTimer = null;
    }
  }

  #clearDragFlashTimer(): void {
    if (this.#dragFlashTimer === null) return;
    globalThis.clearTimeout(this.#dragFlashTimer);
    this.#dragFlashTimer = null;
  }

  #armDragClickSuppression(): void {
    if (this.#dragClickSuppressionTimer !== null) {
      globalThis.clearTimeout(this.#dragClickSuppressionTimer);
    }
    this.#suppressNextDeckClick = true;
    // Mirrors d3-drag's noclick behavior: consume only the click dispatched
    // immediately after pointer-up, then restore ordinary click selection.
    this.#dragClickSuppressionTimer = globalThis.setTimeout(() => {
      this.#dragClickSuppressionTimer = null;
      this.#suppressNextDeckClick = false;
    }, 0);
  }

  #clearDragClickSuppression(): void {
    if (this.#dragClickSuppressionTimer !== null) {
      globalThis.clearTimeout(this.#dragClickSuppressionTimer);
      this.#dragClickSuppressionTimer = null;
    }
    this.#suppressNextDeckClick = false;
  }

  #clearDragFlash({ render = true }: { readonly render?: boolean } = {}): void {
    this.#clearDragFlashTimer();
    if (this.#dragFlashInstanceId === null) return;
    this.#dragFlashInstanceId = null;
    this.#dragPresentationRevision += 1;
    if (render && !this.#destroyed) this.#render();
  }

  #retainDragPresentation(): void {
    const held = this.#dragPresentation;
    if (!held) return;
    const datum = this.#entityDatumCache.get(held.instanceId);
    if (!datum) return;
    // The next force frame may normalize spacing differently. Hand off from
    // the held scale/altitude using the existing continuity path.
    this.#projectionHandoffPresentation.set(held.instanceId, {
      position: {
        longitude: datum.position[0],
        latitude: datum.position[1],
        altitudeMeters: datum.position[2],
      },
      offsetScale: held.offsetScale,
      floatMeters: held.floatMeters,
    });
    this.#projectionHandoffFresh = true;
  }

  #setActiveDragInstance(
    instanceId: WorldInstanceId | null,
    { render = true }: { readonly render?: boolean } = {},
  ): void {
    if (this.#activeDragInstanceId === instanceId) return;
    const instance = this.#projection.instances.find((candidate) => candidate.id === instanceId);
    if (instance) {
      // Collision normalization can change as the live force offsets grow.
      // Freeze the held node's conversion and float until the pointer releases.
      this.#dragPresentation = {
        instanceId: instance.id,
        offsetScale: this.#offsetScaleForInstance(instance),
        floatMeters: this.#floatMetersForInstance(instance),
      };
    } else {
      this.#dragPresentation = null;
    }
    this.#activeDragInstanceId = instanceId;
    this.#dragPresentationRevision += 1;
    if (render && !this.#destroyed) this.#render();
  }

  #flashDragPickup(instanceId: WorldInstanceId): void {
    this.#clearDragFlashTimer();
    this.#dragFlashInstanceId = instanceId;
    this.#dragPresentationRevision += 1;
    if (!this.#destroyed) this.#render();
    this.#dragFlashTimer = globalThis.setTimeout(() => {
      this.#dragFlashTimer = null;
      if (this.#dragFlashInstanceId !== instanceId) return;
      this.#dragFlashInstanceId = null;
      this.#dragPresentationRevision += 1;
      if (!this.#destroyed) this.#render();
    }, WORLD_DRAG_PICKUP_FLASH_MS);
  }

  #setTouchDragState(state: "holding" | "active" | null): void {
    const dataset = (this.#container as { dataset?: DOMStringMap }).dataset;
    if (!dataset) return;
    if (state === null) delete dataset.worldTouchDrag;
    else dataset.worldTouchDrag = state;
  }

  /**
   * A deferred globe/local swap replaces deck.gl's controller. Wheel and
   * trackpad streams keep delivering events straight after deck.gl first
   * reports the camera idle, and those land on a controller that is being torn
   * down. Flush only after the camera input has stayed quiet.
   */
  #scheduleSpatialModeFlush(): void {
    this.#cancelSpatialModeFlush();
    this.#spatialModeFlushTimer = globalThis.setTimeout(() => {
      this.#spatialModeFlushTimer = null;
      if (this.#destroyed || this.#cameraInteractionActive || this.#transitionStartPending) return;
      if (this.#pendingSpatialModeSync) this.#syncSpatialMode();
    }, WORLD_SPATIAL_MODE_QUIET_MS);
  }

  #cancelSpatialModeFlush(): void {
    if (this.#spatialModeFlushTimer === null) return;
    globalThis.clearTimeout(this.#spatialModeFlushTimer);
    this.#spatialModeFlushTimer = null;
  }

  #markTransitionStartPending(): void {
    this.#transitionStartPending = true;
    if (this.#transitionStartTimer !== null) globalThis.clearTimeout(this.#transitionStartTimer);
    // Safety net: a target that never starts moving must not strand a deferred swap.
    this.#transitionStartTimer = globalThis.setTimeout(() => {
      this.#transitionStartTimer = null;
      this.#transitionStartPending = false;
      if (this.#destroyed || this.#cameraInteractionActive) return;
      if (this.#pendingSpatialModeSync) this.#scheduleSpatialModeFlush();
    }, WORLD_TRANSITION_START_GRACE_MS);
  }

  #clearTransitionStartPending(): void {
    this.#transitionStartPending = false;
    if (this.#transitionStartTimer === null) return;
    globalThis.clearTimeout(this.#transitionStartTimer);
    this.#transitionStartTimer = null;
  }

  #syncSpatialMode({
    deferDuringInteraction = false,
  }: {
    readonly deferDuringInteraction?: boolean;
  } = {}): void {
    const nextMode =
      this.#localView === null ? "globe" : selectWorldSpatialMode(this.#camera, this.#spatialMode);
    if (nextMode === this.#spatialMode) {
      this.#pendingSpatialModeSync = false;
      return;
    }
    if (deferDuringInteraction && (this.#cameraInteractionActive || this.#transitionStartPending)) {
      this.#pendingSpatialModeSync = true;
      return;
    }
    this.#pendingSpatialModeSync = false;

    // A node drag mid-flight has no well-defined meaning across a
    // globe<->local view swap (the drag's screen-space geometry is tied to
    // the view it started under), so a crossing cleanly cancels an ongoing
    // drag rather than leaving dangling pointer-capture/drag state.
    if (this.#activeDragPointerId !== null) {
      this.#nodeDragSink?.cancel("pointercancel");
      this.#activeDragPointerId = null;
      this.#clearDragFlash({ render: false });
      this.#setActiveDragInstance(null);
      this.#dragCameraLock = null;
    }

    this.#spatialMode = nextMode;
    // Camera continuity: pass the current camera explicitly alongside the
    // view swap so longitude/latitude/zoom/bearing/pitch carry over into the
    // new view rather than relying on it implicitly surviving a separate
    // setProps call.
    this.#deck.setProps({
      views: [nextMode === "local" ? this.#localView : this.#globeView],
      controller: deckControllerOptions(
        nextMode,
        this.#runtime.createGlobeControllerType?.(),
        this.#runtime.createMapControllerType?.(),
      ),
      viewState: deckViewState(this.#camera),
    });
  }

  #reclusterIfZoomCrossedThreshold(): void {
    this.#syncClusterLifecycle();
    if (this.#zoomNeedsRender()) this.#render();
  }

  #zoomNeedsRender(includeCameraFacing = true): boolean {
    const presentationZoom = this.#presentationZoom();
    const budget = worldLabelBudget(presentationZoom);
    const lodChanged =
      budget !== this.#labelBudgetLastRender &&
      Math.min(budget, this.#labelBudgetLastRender) < this.#lodCandidateCountLastRender;
    const screenScaleChanged =
      screenScaleZoomStep(presentationZoom) !== this.#screenScaleZoomLastRender;
    const cameraFacingChanged =
      includeCameraFacing && cameraFacingStep(this.#camera) !== this.#cameraFacingStepLastRender;
    const placeLabelVisibilityChanged =
      worldShowsOrdinaryPlaceLabels(presentationZoom) !== this.#placeLabelsVisibleLastRender;
    return (
      this.#clusterPhase !== this.#clusterPhaseLastRender ||
      lodChanged ||
      placeLabelVisibilityChanged ||
      screenScaleChanged ||
      cameraFacingChanged ||
      this.#nextOffsetScale(presentationZoom) !== this.#offsetScale ||
      this.#nextFloatMeters(presentationZoom) !== this.#floatMeters
    );
  }

  /**
   * Container size without forcing a synchronous reflow on every frame: the
   * first read measures, a ResizeObserver invalidates it on layout changes.
   */
  #viewportSize(): { readonly width: number; readonly height: number } {
    if (this.#viewport) return this.#viewport;
    const measured = {
      width: Number(this.#container.clientWidth) || 1024,
      height: Number(this.#container.clientHeight) || 768,
    };
    if (typeof ResizeObserver === "function" && !this.#destroyed) {
      if (!this.#viewportObserver) {
        const observer = new ResizeObserver(() => {
          this.#viewport = null;
        });
        observer.observe(this.#container);
        this.#viewportObserver = observer;
      }
      this.#viewport = measured;
    }
    return measured;
  }

  #viewportGraphRadiusLimitPx(): number {
    const { width, height } = this.#viewportSize();
    const shortSide = Math.min(width, height);
    return Math.max(120, Math.min(WORLD_LOCAL_GRAPH_RADIUS_PX * 2, shortSide * 0.5));
  }

  #clusterEntityFootprintCache: {
    readonly projection: WorldProjection;
    readonly radiusPx: number;
  } | null = null;

  #clusterEntityFootprintRadiusPx(): number {
    const projection = this.#projection;
    if (this.#clusterEntityFootprintCache?.projection === projection) {
      return this.#clusterEntityFootprintCache.radiusPx;
    }
    const radii = projection.instances.map((instance) =>
      worldNodeVisualFootprintRadiusPx({
        ...(instance.kind === undefined ? {} : { type: instance.kind }),
        attributes: instance.style ? { style: instance.style } : undefined,
        visualWeight: instance.visualWeight,
      }),
    );
    const radiusPx = Math.max(1, representativeWorldNodeRadiusPx(radii));
    this.#clusterEntityFootprintCache = { projection, radiusPx };
    return radiusPx;
  }

  #clusterRadiusPx(): number {
    return worldPlaceClusterRadiusPx(
      this.#clusterEntityFootprintRadiusPx(),
      this.#viewportGraphRadiusLimitPx(),
    );
  }

  #availableLocalGraphRadiusPx(): number {
    return Math.min(
      worldFloatingGraphRadiusPx(this.#camera.zoom),
      this.#viewportGraphRadiusLimitPx(),
    );
  }

  #clusterMergeRadiusPx(): number {
    // Two independently expanded local graphs each consume their own readable
    // radius, so their anchors need roughly the combined diameter before the
    // renderer should stop presenting them as one neighbourhood.
    return Math.max(WORLD_CLUSTER_MERGE_PX, this.#clusterRadiusPx() * 2);
  }

  /**
   * Presentation magnification of local offsets for the current zoom (see
   * `worldPresentationOffsetScale`). Scenes without local offsets keep 1 so
   * zooming them never invalidates memoized datums.
   */
  #nextOffsetScale(zoom = this.#camera.zoom, latitude = 0): number {
    const typical = this.#typicalOffsetMeters();
    const scale = worldPresentationOffsetScale(
      zoom,
      this.#projection.instances.length,
      typical,
      latitude,
      this.#viewportGraphRadiusLimitPx(),
    );

    // Keep presentation scale continuous while D3 gathers/scatters the actual
    // local offsets. Crossing a cluster threshold must never snap offsets to 1x.
    const nearest = this.#nearestPlaceMeters();
    if (nearest <= 0 || typical <= 0) return scale;
    const cap = Math.max(1, (WORLD_LOCAL_GRAPH_MAX_PLACE_SHARE * nearest) / typical);
    return Math.min(scale, cap);
  }

  /**
   * Entities float above the terrain (places stay on it), but the apparent
   * separation tapers as the camera moves into detail. Screen-space conversion
   * remains continuous; D3 still owns cluster gather/scatter altitude while
   * semantic zoom controls only the presentation lift.
   */
  #nextFloatMeters(zoom = this.#camera.zoom, latitude = 0): number {
    if (this.#projection.instances.length === 0 || this.#typicalOffsetMeters() <= 0) return 0;
    return worldLocalRadiusPx(1, zoom, latitude) ** -1 * worldEntityFloatPx(zoom);
  }

  #instanceLatitude(instance: ProjectedWorldInstance): number {
    return worldPrimarySpatialAnchor(instance)?.latitude ?? 0;
  }

  #baseOffsetScaleForInstance(instance: ProjectedWorldInstance, zoom = this.#camera.zoom): number {
    return this.#nextOffsetScale(zoom, this.#instanceLatitude(instance));
  }

  #baseFloatMetersForInstance(instance: ProjectedWorldInstance, zoom = this.#camera.zoom): number {
    return this.#nextFloatMeters(zoom, this.#instanceLatitude(instance));
  }

  #offsetScaleForInstance(
    instance: ProjectedWorldInstance,
    zoom = this.#presentationZoom(),
  ): number {
    if (this.#dragPresentation?.instanceId === instance.id) {
      return this.#dragPresentation.offsetScale;
    }
    if (zoom === this.#camera.zoom) {
      const handoff = this.#projectionHandoffPresentation.get(instance.id);
      if (handoff) return handoff.offsetScale;
    }
    return this.#baseOffsetScaleForInstance(instance, zoom);
  }

  #floatMetersForInstance(
    instance: ProjectedWorldInstance,
    zoom = this.#presentationZoom(),
  ): number {
    if (this.#dragPresentation?.instanceId === instance.id) {
      return this.#dragPresentation.floatMeters;
    }
    if (zoom === this.#camera.zoom) {
      const handoff = this.#projectionHandoffPresentation.get(instance.id);
      if (handoff) return handoff.floatMeters;
    }
    return this.#baseFloatMetersForInstance(instance, zoom);
  }

  #discardProjectionHandoffPresentation(): void {
    this.#projectionHandoffPresentation.clear();
    this.#projectionHandoffFresh = false;
  }

  #advanceProjectionHandoffPresentation(): void {
    if (this.#projectionHandoffPresentation.size === 0) return;
    if (this.#projectionHandoffFresh) {
      this.#projectionHandoffFresh = false;
      return;
    }

    const byId = new Map(
      this.#projection.instances.map((instance) => [instance.id, instance] as const),
    );
    for (const [instanceId, current] of this.#projectionHandoffPresentation) {
      const instance = byId.get(instanceId);
      if (!instance) {
        this.#projectionHandoffPresentation.delete(instanceId);
        continue;
      }

      const targetScale = this.#baseOffsetScaleForInstance(instance);
      const targetFloat = this.#baseFloatMetersForInstance(instance);
      const offsetScale =
        current.offsetScale +
        (targetScale - current.offsetScale) * WORLD_PROJECTION_HANDOFF_PRESENTATION_BLEND;
      const floatMeters =
        current.floatMeters +
        (targetFloat - current.floatMeters) * WORLD_PROJECTION_HANDOFF_PRESENTATION_BLEND;
      const scaleSettled =
        Math.abs(targetScale - offsetScale) <=
        Math.max(WORLD_PROJECTION_HANDOFF_PRESENTATION_EPSILON, targetScale * 0.001);
      const floatSettled =
        Math.abs(targetFloat - floatMeters) <=
        Math.max(WORLD_PROJECTION_HANDOFF_PRESENTATION_EPSILON, targetFloat * 0.001);

      if (scaleSettled && floatSettled) {
        this.#projectionHandoffPresentation.delete(instanceId);
        continue;
      }

      this.#projectionHandoffPresentation.set(
        instanceId,
        Object.freeze({
          position: current.position,
          offsetScale,
          floatMeters,
        }),
      );
    }
  }

  #spreadCache: {
    readonly key: string;
    readonly projection: WorldProjection;
    readonly offsets: ReadonlyMap<WorldInstanceId, readonly [number, number]>;
    /** Geographic anchor each offset was solved for; a changed anchor drops its offset during gestures. */
    readonly anchors: ReadonlyMap<WorldInstanceId, WorldRenderPosition>;
  } | null = null;

  /**
   * Screen-space collision spacing (see `world-screen-spread.ts`). Every marker
   * gets its own space; displaced markers keep their true anchor, which the
   * tether layer joins to them. Memoized per projection, zoom and pins so
   * panning and idle frames cost nothing.
   */
  #spreadAdjuster(): (
    instance: ProjectedWorldInstance,
    position: WorldRenderPosition,
  ) => WorldRenderPosition {
    const holdPlacement = this.#cameraInteractionActive || this.#transitionStartPending;
    const offsets = holdPlacement ? this.#spreadCache?.offsets : this.#screenSpreadOffsets();
    const temporal = this.#temporalPreviewActive || this.#temporalCommit;
    if (!offsets?.size && !temporal) return (_instance, position) => position;
    return (instance, position) => {
      // Continuity samples already include screen spread. Applying the new
      // membership's spread again would move survivors on each reversal.
      if (temporal && instance.id !== this.#activeDragInstanceId) {
        const pose = this.#projectionHandoffPresentation.get(instance.id)?.position;
        if (pose) return [pose.longitude, pose.latitude, pose.altitudeMeters];
      }
      const shift = offsets?.get(instance.id);
      if (!shift) return position;
      // A concurrent projection can remove or replace a marker under the same
      // canonical ID. Never drag a changed geographic position back to its old
      // screen-spread location while the camera owns the viewport.
      if (holdPlacement) {
        const base = anchorPosition(instance);
        const placed = this.#spreadCache?.anchors.get(instance.id);
        if (!base || !placed || !positionEquals(placed, base)) return position;
      }
      // Offsets are geographic deltas from the marker's own layout position, so
      // they follow it when the zoom-dependent offset scale moves the layout.
      const longitude = ((((position[0] + shift[0] + 180) % 360) + 360) % 360) - 180;
      const latitude = Math.max(-90, Math.min(90, position[1] + shift[1]));
      return Object.freeze([longitude, latitude, position[2]]);
    };
  }

  /** Most markers one placement pass will consider; the rest keep their layout position. */
  static readonly #SPREAD_PARTICIPANT_CAP = 1_500;
  /** Camera presentation may lag the deck viewport by at most this many zoom levels. */
  static readonly #SPREAD_MAX_VIEWPORT_LAG = 0.3;
  #placementDiagnostics: DeckWorldPlacementDiagnostics = Object.freeze({
    participants: 0,
    displaced: 0,
    capped: false,
    truncated: false,
    iterations: 0,
    pairChecks: 0,
  });

  /** Measurable fallback state of the last placement pass (see `docs/SPATIOTEMPORAL-PROJECTION.md`). */
  getPlacementDiagnostics(): DeckWorldPlacementDiagnostics {
    return this.#placementDiagnostics;
  }

  /**
   * One explicit placement contract: the D3 layout (metres, offset scale) owns
   * where a marker belongs; this pass only adds a bounded, stable *screen*
   * adjustment measured with the deck viewport itself, so globe curvature,
   * bearing, pitch, altitude and the antimeridian are honoured. Results are
   * stored as geographic positions (not pixels), recomputed only when the zoom
   * band, orientation band, drag, projection or roughly half a screen of
   * panning changes. Selection is emphasis only. Camera gestures and inertia
   * reuse settled placement instead of solving against a moving viewport.
   */
  #screenSpreadOffsets(): ReadonlyMap<WorldInstanceId, readonly [number, number]> {
    const projection = this.#projection;
    if (projection.instances.length < 2) {
      // The next camera gesture must not reuse offsets from an older scene.
      this.#spreadCache = null;
      return new Map();
    }
    const viewport = this.#deck.getViewports()[0] as
      | (DeckRuntimeViewport & {
          readonly zoom?: number;
          readonly bearing?: number;
          readonly pitch?: number;
          readonly width?: number;
          readonly height?: number;
        })
      | undefined;
    const cached = this.#spreadCache?.projection === projection ? this.#spreadCache : null;
    const none = cached ? cached.offsets : new Map();
    if (!viewport) return none;
    // During a gesture or the zoom ease after it, keep the last result; the
    // solve runs once the camera settles (the ease ends with a full render).
    if (cached && (this.#cameraInteractionActive || this.#presentationEaseFrame !== null)) {
      return cached.offsets;
    }

    const zoom = this.#presentationZoom();
    if (
      typeof viewport.zoom === "number" &&
      Math.abs(viewport.zoom - zoom) > DeckWorldSurface.#SPREAD_MAX_VIEWPORT_LAG &&
      this.#spreadCache?.projection === projection
    ) {
      return this.#spreadCache.offsets;
    }
    const { width, height } = this.#viewportSize();
    const cell = Math.max(1e-6, worldPixelsToDegrees(Math.max(width, 1), zoom));
    const key = [
      Math.round(zoom * 4),
      Math.round((this.#camera.bearing ?? 0) / 5),
      Math.round((this.#camera.pitch ?? 0) / 5),
      Math.floor(this.#camera.longitude / cell),
      Math.floor(this.#camera.latitude / cell),
      Math.round(width),
      Math.round(height),
      this.#activeDragInstanceId ?? "",
      this.#projectionHandoffPresentation.size,
      this.#clusterPhase,
      this.#revealedClusterMemberIds.size,
      this.#revealedClusterPlaceIds.size,
      this.#groupObstacleSignature,
    ].join("|");
    if (this.#spreadCache?.projection === projection && this.#spreadCache.key === key) {
      return this.#spreadCache.offsets;
    }

    const previous = this.#spreadCache;
    const sameGeometry =
      previous &&
      (previous.projection === projection ||
        (previous.projection.instances.length === projection.instances.length &&
          JSON.stringify(previous.projection.placeAnchors ?? []) ===
            JSON.stringify(projection.placeAnchors ?? []) &&
          previous.projection.edges.length === projection.edges.length &&
          previous.projection.edges.every((edge, index) => {
            const current = projection.edges[index];
            return (
              current &&
              edge.id === current.id &&
              edge.sourceInstanceId === current.sourceInstanceId &&
              edge.targetInstanceId === current.targetInstanceId &&
              edge.visible === current.visible
            );
          }) &&
          previous.projection.instances.every((prior) => {
            const current = this.#topologyIndex.instanceById.get(prior.id);
            if (
              !current ||
              current.canonicalId !== prior.canonicalId ||
              current.kind !== prior.kind ||
              current.visualWeight !== prior.visualWeight ||
              current.retained !== prior.retained ||
              current.visualAltitude !== prior.visualAltitude ||
              JSON.stringify(current.geographicAnchors) !==
                JSON.stringify(prior.geographicAnchors) ||
              JSON.stringify(current.localOffset) !== JSON.stringify(prior.localOffset) ||
              !styleEqual(current.style, prior.style)
            )
              return false;
            const before = anchorPosition(prior);
            const after = anchorPosition(current);
            return before && after ? positionEquals(before, after) : before === after;
          })));
    // A replacement with identical geometry in the same camera cell needs
    // neither a cold solve nor a warm solve. Adopt the new projection identity.
    if (previous && sameGeometry && previous.key === key) {
      this.#spreadCache = { ...previous, projection };
      return previous.offsets;
    }

    interface Candidate {
      readonly instance: ProjectedWorldInstance;
      readonly base: WorldRenderPosition;
      readonly x: number;
      readonly y: number;
      readonly radius: number;
      readonly pinned: boolean;
    }
    const candidates: Candidate[] = [];
    // Members folded into a group marker are not drawn, so they must not take
    // room from the markers that are.
    const hiddenInGroups = this.#membersHiddenInGroups();
    const left = -width;
    const right = width * 2;
    const top = -height;
    const bottom = height * 2;
    for (const instance of projection.instances) {
      if (hiddenInGroups.has(instance.id)) continue;
      const base = anchorPosition(
        instance,
        this.#offsetScaleForInstance(instance, zoom),
        this.#floatMetersForInstance(instance, zoom),
      );
      if (!base || !this.#facesCamera(base)) continue;
      const projected = viewport.project([base[0], base[1], base[2]]);
      const x = projected[0];
      const y = projected[1];
      if (
        typeof x !== "number" ||
        typeof y !== "number" ||
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        x < left ||
        x > right ||
        y < top ||
        y > bottom
      ) {
        continue;
      }
      candidates.push({
        instance,
        base,
        x,
        y,
        // The size deck really draws, not the nominal one.
        radius:
          worldBillboardScale(viewport, base) *
          worldNodeSpacingRadiusPx({
            ...(instance.kind === undefined ? {} : { type: instance.kind }),
            attributes: instance.style ? { style: instance.style } : undefined,
            visualWeight: instance.visualWeight,
          }),
        // A selected marker keeps its existing rendered position. Only an
        // acquired drag pin is physical input to the spread solver.
        pinned:
          instance.id === this.#activeDragInstanceId ||
          ((this.#temporalPreviewActive || this.#temporalCommit) &&
            this.#projectionHandoffPresentation.has(instance.id)),
      });
    }

    let capped = false;
    if (candidates.length > DeckWorldSurface.#SPREAD_PARTICIPANT_CAP) {
      capped = true;
      candidates.sort(
        (a, b) =>
          Number(b.pinned) - Number(a.pinned) ||
          b.instance.visualWeight - a.instance.visualWeight ||
          String(a.instance.id).localeCompare(String(b.instance.id)),
      );
      candidates.length = DeckWorldSurface.#SPREAD_PARTICIPANT_CAP;
    }

    const byId = new Map(candidates.map((candidate) => [String(candidate.instance.id), candidate]));
    // Warm start: the previous deltas, re-measured at the current zoom.
    const initial = new Map<string, { dx: number; dy: number }>();
    if (previous && sameGeometry) {
      for (const candidate of candidates) {
        const prior = previous.offsets.get(candidate.instance.id);
        const anchor = anchorPosition(candidate.instance);
        const priorAnchor = previous.anchors.get(candidate.instance.id);
        // A new projection object may represent the same geometry after a
        // timeline refresh during a camera gesture. Seed its settled solve
        // with the last arrangement, never offsets for a changed anchor.
        if (!prior || !anchor || !priorAnchor || !positionEquals(priorAnchor, anchor)) continue;
        const moved = viewport.project([
          candidate.base[0] + prior[0],
          candidate.base[1] + prior[1],
          candidate.base[2],
        ]);
        const mx = moved[0];
        const my = moved[1];
        if (typeof mx !== "number" || typeof my !== "number") continue;
        if (!Number.isFinite(mx) || !Number.isFinite(my)) continue;
        initial.set(String(candidate.instance.id), { dx: mx - candidate.x, dy: my - candidate.y });
      }
    }
    const groupObstacles = this.#groupObstacles.map((obstacle, index) => ({
      id: `group-marker:${index}`,
      x: obstacle.x,
      y: obstacle.y,
      radius: obstacle.r,
    }));
    const pinObstacles = this.#placePinObstacles.map((obstacle, index) => ({
      id: `place-pin:${index}`,
      x: obstacle.x,
      y: obstacle.y,
      radius: obstacle.r,
    }));
    const result = spreadWorldPixels(
      [
        ...candidates.map((candidate) => ({
          id: String(candidate.instance.id),
          x: candidate.x,
          y: candidate.y,
          radius: candidate.radius,
        })),
        ...groupObstacles,
        ...pinObstacles,
      ],
      {
        gapPx: this.#groupIsOpen() ? WORLD_OPEN_GROUP_GAP_PX : WORLD_NODE_SCREEN_GAP_PX,
        // Zoom adds a little room, as it does for the local graph radius.
        maxDisplacementPx: worldSpreadBudgetPx(
          candidates.length,
          WORLD_ENTITY_MIN_HIT_RADIUS_PX,
          WORLD_NODE_SCREEN_GAP_PX,
          this.#viewportGraphRadiusLimitPx() *
            (worldFloatingGraphRadiusPx(zoom) / WORLD_LOCAL_GRAPH_RADIUS_PX),
          Math.max(width, height) * 0.7,
        ),
        pinned: new Set([
          ...candidates.filter((c) => c.pinned).map((c) => String(c.instance.id)),
          ...groupObstacles.map((obstacle) => obstacle.id),
          ...pinObstacles.map((obstacle) => obstacle.id),
        ]),
        initial,
        // An opened group stays inside the part of the map the viewer can see.
        ...(this.#groupIsOpen()
          ? {
              bounds: {
                left: WORLD_GROUP_VIEW_INSETS_PX.left,
                top: WORLD_GROUP_VIEW_INSETS_PX.top,
                right: width - WORLD_GROUP_VIEW_INSETS_PX.right,
                bottom: height - WORLD_GROUP_VIEW_INSETS_PX.bottom,
              },
              // Markers anchored anywhere in the view are pulled in, so none is cut off by an edge.
              boundsStart: { left: 0, top: 0, right: width, bottom: height },
            }
          : {}),
      },
    );
    const offsets = new Map<WorldInstanceId, readonly [number, number]>();
    const anchors = new Map<WorldInstanceId, WorldRenderPosition>();
    for (const [id, moved] of result.offsets) {
      const candidate = byId.get(id);
      if (!candidate) continue;
      const ground = viewport.unproject([candidate.x + moved.dx, candidate.y + moved.dy], {
        targetZ: candidate.base[2],
      });
      const lng = ground[0];
      const lat = ground[1];
      if (typeof lng !== "number" || typeof lat !== "number") continue;
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
      let dLng = lng - candidate.base[0];
      if (dLng > 180) dLng -= 360;
      if (dLng < -180) dLng += 360;
      offsets.set(candidate.instance.id, [dLng, lat - candidate.base[1]]);
      const geographicBase = anchorPosition(candidate.instance);
      if (geographicBase) anchors.set(candidate.instance.id, geographicBase);
    }
    this.#placementDiagnostics = Object.freeze({
      participants: candidates.length,
      displaced: offsets.size,
      capped,
      truncated: result.truncated,
      iterations: result.iterations,
      pairChecks: result.pairChecks,
    });
    this.#spreadCache = { key, projection, offsets, anchors };
    return offsets;
  }

  #nearestPlaceCache: { readonly projection: WorldProjection; readonly meters: number } | null =
    null;

  #nearestPlaceMeters(): number {
    const projection = this.#projection;
    if (this.#nearestPlaceCache?.projection === projection) return this.#nearestPlaceCache.meters;
    const seen = new Map<string, readonly [number, number]>();
    for (const instance of projection.instances) {
      const anchor = instance.geographicAnchors[0];
      if (anchor && !seen.has(anchor.placeId)) {
        seen.set(anchor.placeId, [anchor.longitude, anchor.latitude]);
      }
    }
    const meters = medianNearestPlaceMeters([...seen.values()]);
    this.#nearestPlaceCache = { projection, meters };
    return meters;
  }

  #typicalOffsetCache: { readonly projection: WorldProjection; readonly meters: number } | null =
    null;

  #typicalOffsetMeters(): number {
    const projection = this.#projection;
    if (this.#typicalOffsetCache?.projection === projection) return this.#typicalOffsetCache.meters;
    const meters = typicalLocalOffsetMeters(
      projection.instances.flatMap((instance) =>
        instance.localOffset ? [instance.localOffset] : [],
      ),
    );
    this.#typicalOffsetCache = { projection, meters };
    return meters;
  }

  #instanceIndex(): WorldInstanceIndex {
    const positions = new Map<WorldInstanceId, WorldRenderPosition>();
    const entityIds = new Map<WorldInstanceId, EntityId>();
    const adjustPosition = this.#spreadAdjuster();
    for (const instance of this.#projection.instances) {
      const basePosition = anchorPosition(
        instance,
        this.#offsetScaleForInstance(instance),
        this.#floatMetersForInstance(instance),
      );
      if (!basePosition) continue;
      const position = adjustPosition(instance, basePosition);
      positions.set(instance.id, position);
      entityIds.set(instance.id, instance.canonicalId);
    }
    return { positions, entityIds };
  }

  #temporalRelationshipDatums(
    activeRelationships: readonly DeckWorldRelationshipDatum[],
  ): readonly DeckWorldTemporalRelationshipDatum[] {
    const activeIds = new Set<RelationshipId>();
    const activeRows: {
      readonly slot: number;
      readonly datum: DeckWorldTemporalRelationshipDatum;
    }[] = [];
    let temporalChanged = false;
    let pathChanged = false;
    let styleChanged = false;

    for (const relationship of activeRelationships) {
      const id = relationship.relationshipId;
      activeIds.add(id);

      // Keep lightweight row identity and relative order across temporal travel,
      // but never put inactive rows or their path geometry in the draw list.
      let record = this.#temporalRelationshipSlots.get(id);
      if (
        !record ||
        record.datum.selected !== relationship.selected ||
        record.datum.emphasized !== relationship.emphasized
      ) {
        record = Object.freeze({
          slot: record?.slot ?? this.#nextTemporalRelationshipSlot++,
          datum: Object.freeze({
            kind: "relationship" as const,
            relationshipId: id,
            selected: relationship.selected,
            emphasized: relationship.emphasized,
          }),
        });
        this.#temporalRelationshipSlots.set(id, record);
      }
      activeRows.push(record);

      const previous = this.#temporalRelationshipState.get(id);
      if (!previous) temporalChanged = true;
      if (!previous || !worldPathEquals(previous.edge.path, relationship.path)) {
        pathChanged = true;
      }
      if (
        !previous ||
        previous.edge.label !== relationship.label ||
        previous.edge.predicate !== relationship.predicate ||
        previous.edge.selected !== relationship.selected ||
        previous.edge.emphasized !== relationship.emphasized ||
        !styleEqual(previous.edge.style, relationship.style)
      ) {
        styleChanged = true;
      }

      if (previous?.edge !== relationship) {
        this.#temporalRelationshipState.set(id, Object.freeze({ edge: relationship }));
      }
    }

    // Only the previous active scene is scanned. Historical paths can be
    // collected immediately, and old GPU accessor calls safely return zero.
    for (const id of this.#temporalRelationshipState.keys()) {
      if (activeIds.has(id)) continue;
      this.#temporalRelationshipState.delete(id);
      temporalChanged = true;
    }

    if (temporalChanged) this.#temporalRelationshipRevision += 1;
    if (pathChanged) this.#relationshipPathRevision += 1;
    if (styleChanged) this.#relationshipStyleRevision += 1;

    return Object.freeze(
      activeRows.sort((left, right) => left.slot - right.slot).map((record) => record.datum),
    );
  }

  #temporalRelationshipStateFor(
    datum: DeckWorldTemporalRelationshipDatum,
  ): DeckWorldTemporalRelationshipState {
    const state = this.#temporalRelationshipState.get(datum.relationshipId);
    if (!state) {
      throw new Error(`Missing temporal relationship state for ${datum.relationshipId}`);
    }
    return state;
  }

  clearFocus(): void {
    this.#assertAlive();
    if (!this.#focus) return;
    this.#focus = null;
    this.#render();
  }

  #setLabelFocus(kind: WorldSelection["kind"], id: string): void {
    this.#assertAlive();
    if (this.#focus?.kind === kind && this.#focus.id === id) return;
    this.#focus = Object.freeze({ kind, id });
    this.#render();
  }

  #render(withCamera = false): void {
    this.#cancelHoverRender();
    const presentationZoom = this.#presentationZoom();
    this.#offsetScale = this.#nextOffsetScale(presentationZoom);
    this.#floatMeters = this.#nextFloatMeters(presentationZoom);
    const neighborhood = this.#topologyIndex.interactionNeighborhood([
      this.#selection,
      this.#hoverSelection,
      ...[...this.#contextRelationshipIds].map((id) => ({ kind: "relationship", id }) as const),
    ]);
    const placeResult = placeDatums(
      this.#projection,
      this.#selection,
      this.#placeDatumCache,
      neighborhood.placeIds,
    );
    const entityResult = entityDatums(
      this.#projection.instances,
      this.#selection,
      this.#entityDatumCache,
      (instance) => this.#offsetScaleForInstance(instance),
      (instance) => this.#floatMetersForInstance(instance),
      neighborhood.entityIds,
      this.#spreadAdjuster(),
    );

    const clusterPlaces = new Set(this.#clusterPlaceIds);
    const overviewGroups = this.#overviewGroupIds();
    const clusterDisabled = this.#clusterPresentationDisabled() || this.#temporalPreviewActive;
    const selectedEdge =
      this.#selection?.kind === "relationship"
        ? this.#projection.edges.find((edge) => edge.id === this.#selection?.id)
        : undefined;
    const selectedEntityId = this.#selection?.kind === "entity" ? this.#selection.id : null;
    const placeReveal = placeInteractionReveal(this.#projection, this.#selection);
    const candidateMemberIds = new Set<WorldInstanceId>(
      clusterDisabled
        ? []
        : this.#projection.instances
            .filter((instance) => {
              const placeId = instance.geographicAnchors[0]?.placeId;
              return (
                placeId !== undefined &&
                clusterPlaces.has(placeId) &&
                overviewGroups.has(instance.id) &&
                !this.#revealedClusterMemberIds.has(instance.id) &&
                instance.canonicalId !== selectedEntityId &&
                instance.id !== selectedEdge?.sourceInstanceId &&
                instance.id !== selectedEdge?.targetInstanceId
              );
            })
            .map((instance) => instance.id),
    );

    // Relationship geometry always consumes the exact force-resolved positions.
    // Cluster lifecycle never interpolates endpoints in the renderer.
    const relationshipResult = relationshipDatums(
      this.#projection,
      instanceIndexFromEntities(entityResult.datums),
      this.#topologyIndex,
      this.#selection,
      this.#relationshipDatumCache,
      neighborhood.relationshipIds,
      {
        routes: this.#relationshipRouteHints,
        offsetScaleForInstance: (instance) => this.#offsetScaleForInstance(instance),
        floatMetersForInstance: (instance) => this.#floatMetersForInstance(instance),
        activeDragInstanceId: this.#activeDragInstanceId,
      },
    );
    const places = placeResult.datums;
    const relationships = relationshipResult.datums;
    const temporalRelationships = this.#temporalRelationshipDatums(relationships);

    // Only topology that exceeds the shared readability budget belongs to the
    // collapsed representation. Very-near place pins are handled separately,
    // so sparse nodes can use surrounding whitespace without losing location
    // aggregation. Interaction reveal is applied before cardinality so a
    // three-member cluster dissolves immediately when only a pair remains.
    const clusteredEntitySource = entityResult.datums.filter(
      (entity) =>
        candidateMemberIds.has(entity.worldInstanceId) &&
        !placeReveal.instanceIds.has(entity.worldInstanceId),
    );
    const unclusteredEntities = entityResult.datums.filter(
      (entity) =>
        !candidateMemberIds.has(entity.worldInstanceId) ||
        placeReveal.instanceIds.has(entity.worldInstanceId),
    );
    const byGroup = new Map<WorldInstanceId, DeckWorldEntityDatum[]>();
    for (const datum of clusteredEntitySource) {
      const group = overviewGroups.get(datum.worldInstanceId);
      if (group === undefined) continue;
      const members = byGroup.get(group) ?? [];
      members.push(datum);
      byGroup.set(group, members);
    }
    const mergedClusters = [...byGroup].flatMap(([group, members]) =>
      clusterEntityDatumsByPlace(
        members,
        members.flatMap((member) => {
          const instance = this.#topologyIndex.instanceById.get(member.worldInstanceId);
          return instance ? [instance] : [];
        }),
        worldPixelsToDegrees(this.#clusterMergeRadiusPx(), presentationZoom),
      ).map((datum) =>
        datum.kind === "cluster" ? { ...datum, clusterId: `${datum.clusterId}:${group}` } : datum,
      ),
    );
    // Nearby places merge into one group marker; one that is too big for the
    // screen to show legibly once opened is split into equal parts.
    const subgroupCapacity = this.#overviewGroups?.capacity ?? WORLD_OVERVIEW_SUBGROUP_MAX_MEMBERS;
    const unfannedClusters = mergedClusters.flatMap((datum) => {
      if (datum.kind !== "cluster" || datum.clusterMembers.length <= subgroupCapacity) {
        return [datum];
      }
      const parts = splitByCapacity(
        datum.clusterMembers,
        subgroupCapacity,
        (member) =>
          String(
            this.#topologyIndex.instanceById.get(member.worldInstanceId)?.geographicAnchors[0]
              ?.placeId ?? "",
          ),
        (member) => String(member.worldInstanceId),
      );
      return parts.map((members, index) => {
        const placeIds = [
          ...new Set(
            members.flatMap((member) => {
              const placeId = this.#topologyIndex.instanceById.get(member.worldInstanceId)
                ?.geographicAnchors[0]?.placeId;
              return placeId === undefined ? [] : [placeId];
            }),
          ),
        ];
        return {
          ...datum,
          clusterId: `${datum.clusterId}#${index}`,
          clusterMembers: members,
          placeIds,
        };
      });
    });
    // Groups that share a spot become separate markers, each with its own count.
    const placeClusters = this.#fanSharedClusters(unfannedClusters, (instanceId) => {
      const entity = entityResult.byId.get(instanceId);
      return entity
        ? worldNodeFootprintRadiusPx({
            ...(entity.entityKind === undefined ? {} : { type: entity.entityKind }),
            attributes: entity.style ? { style: entity.style } : undefined,
            visualWeight: entity.visualWeight,
          })
        : WORLD_ENTITY_MIN_HIT_RADIUS_PX;
    });
    const topologyClusters = placeClusters.filter(
      (datum): datum is DeckWorldClusterDatum => datum.kind === "cluster",
    );
    const memberIds = new Set<WorldInstanceId>(
      topologyClusters.flatMap((cluster) =>
        cluster.clusterMembers.map((member) => member.worldInstanceId),
      ),
    );
    const clusterPhase: WorldClusterLifecyclePhase =
      memberIds.size > 0 ? this.#clusterPhase : "expanded";
    // The single markers keep clear of the group markers: tell the solver
    // where they are, and lay the markers out again once if that changed.
    const obstacles = this.#groupObstaclesFor(
      clusterPhase === "collapsed" && !this.#groupIsOpen() ? topologyClusters : [],
      (instanceId) => {
        const entity = entityResult.byId.get(instanceId);
        return entity
          ? worldNodeFootprintRadiusPx({
              ...(entity.entityKind === undefined ? {} : { type: entity.entityKind }),
              attributes: entity.style ? { style: entity.style } : undefined,
              visualWeight: entity.visualWeight,
            })
          : WORLD_ENTITY_MIN_HIT_RADIUS_PX;
      },
    );
    if (obstacles !== null && !this.#groupObstacleRerun) {
      this.#groupObstacleRerun = true;
      try {
        this.#spreadCache = null;
        this.#render(withCamera);
      } finally {
        this.#groupObstacleRerun = false;
      }
      return;
    }
    const showMembers = worldClusterShowsMembers(clusterPhase);
    const muteMembers = worldClusterMutesMembers(clusterPhase);
    const showActiveClusterEdges = worldClusterShowsActiveEdges(clusterPhase);
    const showReleasingClusterEdges = worldClusterShowsReleasingEdges(clusterPhase);
    const edgeIsClusterAffected = (
      edge: Pick<DeckWorldRelationshipDatum, "sourceInstanceId" | "targetInstanceId">,
    ): boolean => memberIds.has(edge.sourceInstanceId) || memberIds.has(edge.targetInstanceId);

    const clusterEligibleTemporalRelationships = temporalRelationships.filter((datum) => {
      const edge = this.#temporalRelationshipStateFor(datum).edge;
      return (
        !edgeIsClusterAffected(edge) ||
        showActiveClusterEdges ||
        placeReveal.relationshipIds.has(edge.relationshipId) ||
        this.#contextRelationshipIds.has(edge.relationshipId)
      );
    });
    const clusterReleasingRelationships = showReleasingClusterEdges
      ? relationships.filter(
          (relationship) =>
            edgeIsClusterAffected(relationship) &&
            !placeReveal.relationshipIds.has(relationship.relationshipId) &&
            !this.#contextRelationshipIds.has(relationship.relationshipId),
        )
      : Object.freeze([] as DeckWorldRelationshipDatum[]);
    // A summary is drawn only when it replaces actual hidden members.
    const entities: readonly DeckWorldEntityRenderDatum[] =
      clusterPhase === "collapsed"
        ? Object.freeze([
            // While one group is open the others' rings would only sit behind its markers.
            ...(this.#groupIsOpen() ? [] : placeClusters),
            ...unclusteredEntities,
          ])
        : Object.freeze([
            ...entityResult.datums.filter(
              (entity) => !memberIds.has(entity.worldInstanceId) || showMembers,
            ),
          ]);
    const emphasizedClusterIds = new Set(
      entities.flatMap((datum) =>
        datum.kind === "cluster" &&
        (datum.clusterMembers.some((member) => neighborhood.entityIds.has(member.entityId)) ||
          datum.placeIds?.some((id) => neighborhood.placeIds.has(id)))
          ? [datum.clusterId]
          : [],
      ),
    );
    const renderedPlaceClusters = clusterPhase === "collapsed" ? topologyClusters : [];
    const renderedPlaces = this.#declutteredPlaces(
      placeDatumsForClusterPresentation(places, renderedPlaceClusters, this.#focus),
    );

    const focus = this.#focus;
    const pinnedEntity = (entity: DeckWorldEntityDatum) =>
      (focus?.kind === "entity" && focus.id === entity.entityId) ||
      (this.#selection?.kind === "entity" && this.#selection.id === entity.entityId);
    const iconSource = entities.filter(
      (datum): datum is DeckWorldEntityDatum => datum.kind === "entity",
    );
    const nodeMarkerDatums = selectPrioritizedLabels(iconSource, {
      budget:
        iconSource.length >= DENSE_CLUSTER_ENTITY_THRESHOLD
          ? worldLabelBudget(presentationZoom)
          : Number.POSITIVE_INFINITY,
      isPinned: pinnedEntity,
      importance: (entity) => entity.visualWeight,
      key: (entity) => entity.worldInstanceId,
    });
    const visibleNodeMarkerDatums = this.#cameraFacingEntities(nodeMarkerDatums);
    const visibleNodeInstanceIds = new Set(
      visibleNodeMarkerDatums.map((datum) => datum.worldInstanceId),
    );
    const edgeEndpointVisibility = (
      edge: Pick<DeckWorldRelationshipDatum, "sourceInstanceId" | "targetInstanceId">,
    ): number => {
      if (
        !visibleNodeInstanceIds.has(edge.sourceInstanceId) ||
        !visibleNodeInstanceIds.has(edge.targetInstanceId)
      ) {
        return 0;
      }
      const source = entityResult.byId.get(edge.sourceInstanceId);
      const target = entityResult.byId.get(edge.targetInstanceId);
      if (!source || !target) return 0;
      return Math.min(
        this.#cameraFacingOpacity(source.position),
        this.#cameraFacingOpacity(target.position),
      );
    };
    const edgeHasVisibleEndpoints = (
      edge: Pick<DeckWorldRelationshipDatum, "sourceInstanceId" | "targetInstanceId">,
    ): boolean => edgeEndpointVisibility(edge) > 0;
    const activeTemporalRelationships = clusterEligibleTemporalRelationships.filter((datum) =>
      edgeHasVisibleEndpoints(this.#temporalRelationshipStateFor(datum).edge),
    );
    this.#temporalVisibleNodes = visibleNodeInstanceIds;
    this.#lastVisibleRelationships = activeTemporalRelationships;
    this.#temporalVisibleEdges.clear();
    if (this.#temporalEdges.size) {
      for (const row of activeTemporalRelationships) {
        if (this.#temporalEdges.has(row.relationshipId))
          this.#temporalVisibleEdges.add(row.relationshipId);
      }
    }
    const releasingRelationships = clusterReleasingRelationships.filter(edgeHasVisibleEndpoints);
    const releasingSegments = releasingRelationshipSegments(releasingRelationships);

    this.#placeDatumCache = placeResult.byId;
    this.#relationshipDatumCache = relationshipResult.byId;
    this.#entityDatumCache = entityResult.byId;
    this.#clusterPhaseLastRender = clusterPhase;
    this.#screenScaleZoomLastRender = screenScaleZoomStep(presentationZoom);
    this.#cameraFacingStepLastRender = cameraFacingStep(this.#camera);
    this.#labelBudgetLastRender = worldLabelBudget(presentationZoom);
    this.#placeLabelsVisibleLastRender = worldShowsOrdinaryPlaceLabels(presentationZoom);
    this.#lodCandidateCountLastRender = Math.max(
      places.length,
      relationships.length,
      entityResult.datums.length,
    );
    const visibleEntityRadiusPx = (instanceId: WorldInstanceId): number => {
      const entity = entityResult.byId.get(instanceId);
      if (!entity) return WORLD_ENTITY_MIN_HIT_RADIUS_PX;
      return worldNodeFootprintRadiusPx({
        ...(entity.entityKind === undefined ? {} : { type: entity.entityKind }),
        attributes: entity.style ? { style: entity.style } : undefined,
        visualWeight: entity.visualWeight,
      });
    };
    const renderedEntityRadiusPx = (instanceId: WorldInstanceId): number =>
      visibleEntityRadiusPx(instanceId) *
      (this.#dragFlashInstanceId === instanceId ? WORLD_DRAG_PICKUP_FLASH_SCALE : 1);
    const openedGroup = this.#openedGroupInstanceIds();
    const edgeAlpha = (edge: DeckWorldRelationshipDatum): number =>
      !edge.selected && edge.emphasized && this.#contextRelationshipIds.has(edge.relationshipId)
        ? 242
        : deckGraphEdgeAlpha(
            edge.selected,
            edge.emphasized,
            openedGroup.has(edge.sourceInstanceId) && openedGroup.has(edge.targetInstanceId),
          );
    const visibleDirectionRelationships = relationships.filter(
      (relationship) =>
        edgeHasVisibleEndpoints(relationship) &&
        (!edgeIsClusterAffected(relationship) ||
          showActiveClusterEdges ||
          placeReveal.relationshipIds.has(relationship.relationshipId) ||
          this.#contextRelationshipIds.has(relationship.relationshipId)),
    );
    const directionResult = directionDatums(
      visibleDirectionRelationships,
      presentationZoom,
      this.#focus,
      this.#directionDatumCache,
      (edge) => {
        const target = edge.path[edge.path.length - 1];
        const latitude = target?.[1] ?? this.#camera.latitude;
        return worldArrowLengthDegrees(this.#camera.zoom, latitude);
      },
      (edge) => {
        const targetRadiusPx = renderedEntityRadiusPx(edge.targetInstanceId);
        const target = edge.path[edge.path.length - 1];
        const latitude = target?.[1] ?? this.#camera.latitude;
        return worldNodeClearanceDegreesForRadius(targetRadiusPx + 4, this.#camera.zoom, latitude);
      },
    );
    this.#directionDatumCache = directionResult.byId;
    const edgeExpansion = (
      edge: Pick<
        DeckWorldRelationshipDatum,
        "relationshipId" | "sourceInstanceId" | "targetInstanceId"
      >,
    ): number =>
      edgeHasVisibleEndpoints(edge) &&
      (!edgeIsClusterAffected(edge) ||
        showActiveClusterEdges ||
        placeReveal.relationshipIds.has(edge.relationshipId) ||
        this.#contextRelationshipIds.has(edge.relationshipId))
        ? 1
        : 0;
    const entityExpansion = (entity: DeckWorldEntityDatum): number =>
      memberIds.has(entity.worldInstanceId) &&
      !showMembers &&
      !placeReveal.instanceIds.has(entity.worldInstanceId)
        ? 0
        : 1;
    const clusterVisibility = clusterPhase === "collapsed" ? 1 : 0;

    const labelInteractionKey = [
      this.#selection?.kind ?? "",
      this.#selection?.id ?? "",
      this.#hoverSelection?.kind ?? "",
      this.#hoverSelection?.id ?? "",
      this.#hoverClusterId ?? "",
      this.#focus?.kind ?? "",
      this.#focus?.id ?? "",
      [...this.#contextRelationshipIds].sort().join(","),
    ].join(":");
    const labelInteractionEmphasized = (datum: DeckWorldLabelDatum): boolean => {
      if (datum.kind === "cluster-label") return datum.emphasized;
      if (datum.kind === "place-label") {
        return (
          neighborhood.placeIds.has(datum.placeId) ||
          (this.#focus?.kind === "place" && this.#focus.id === datum.placeId)
        );
      }
      if (datum.kind === "relationship-label") {
        return (
          neighborhood.relationshipIds.has(datum.relationshipId) ||
          (this.#focus?.kind === "relationship" && this.#focus.id === datum.relationshipId)
        );
      }
      return (
        neighborhood.entityIds.has(datum.entityId) ||
        (this.#focus?.kind === "entity" && this.#focus.id === datum.entityId)
      );
    };

    const iconDatums = this.#runtime.createIconLayer ? visibleNodeMarkerDatums : null;
    // Ordinary labels follow the rendered/LOD entity set. Hidden clustered members
    // are resolved through entityResult.byEntityId only when interaction/focus needs
    // a specific canonical entity, avoiding an extra all-entity label pass on hover.
    const labelEntities = iconSource;
    const labelClusters = entities.filter(
      (datum): datum is DeckWorldClusterDatum => datum.kind === "cluster",
    );
    const labelRelationships = relationships.filter(
      (relationship) =>
        edgeHasVisibleEndpoints(relationship) &&
        (!edgeIsClusterAffected(relationship) ||
          showActiveClusterEdges ||
          showReleasingClusterEdges ||
          (this.#selection?.kind === "relationship" &&
            this.#selection.id === relationship.relationshipId) ||
          (this.#hoverSelection?.kind === "relationship" &&
            this.#hoverSelection.id === relationship.relationshipId) ||
          this.#contextRelationshipIds.has(relationship.relationshipId)),
    );
    const labelResult = this.#runtime.createTextLayer
      ? labelDatums({
          places,
          clusters: labelClusters,
          relationships: labelRelationships,
          entities: labelEntities,
          entitiesByEntityId: entityResult.byEntityId,
          clustered: clusterPhase === "collapsed",
          zoom: presentationZoom,
          focus: this.#focus,
          selection: this.#selection,
          hoverSelection: this.#hoverSelection,
          hoveredClusterId: this.#hoverClusterId,
          contextEntityIds: new Set(
            [...placeReveal.instanceIds]
              .map((instanceId) => entityResult.byId.get(instanceId)?.entityId)
              .filter((entityId): entityId is EntityId => entityId !== undefined),
          ),
          contextRelationshipIds: placeReveal.relationshipIds,
          activeRelationshipIds: this.#contextRelationshipIds,
          previous: this.#labelDatumCache,
          entityMarkerRadiusPx: visibleEntityRadiusPx,
          placeMarkerRadiusPx: (placeId) => {
            const place = placeResult.byId.get(placeId);
            return place ? worldNodeMarker(this.#placeStyle(place)).size / 2 : 0;
          },
          clusterLeadLabel: (cluster) => {
            const first = cluster.clusterMembers[0];
            const lead = first ? overviewGroups.get(first.worldInstanceId) : undefined;
            return lead ? this.#topologyIndex.instanceById.get(lead)?.label : undefined;
          },
          clusterMarkerRadiusPx: (cluster) => {
            const memberRadius = cluster.clusterMembers.reduce(
              (radius, member) => Math.max(radius, visibleEntityRadiusPx(member.worldInstanceId)),
              0,
            );
            return worldClusterMarkerRadiusPx(memberRadius, cluster.clusterMembers.length);
          },
        })
      : null;
    this.#labelDatumCache = labelResult?.byKey ?? new Map();
    const visibleLabels = labelResult
      ? this.#cameraFacingLabels(
          this.#withoutObscuredLabels(
            labelResult.datums,
            clusterPhase === "collapsed"
              ? entityResult.datums.filter((entity) => !memberIds.has(entity.worldInstanceId))
              : entityResult.datums,
            visibleEntityRadiusPx,
            clusterPhase === "collapsed"
              ? topologyClusters.map((cluster) => ({
                  position: cluster.position,
                  radius: worldClusterMarkerRadiusPx(
                    cluster.clusterMembers.reduce(
                      (radius, member) =>
                        Math.max(radius, visibleEntityRadiusPx(member.worldInstanceId)),
                      0,
                    ),
                    cluster.clusterMembers.length,
                  ),
                }))
              : [],
          ),
        )
      : [];

    // Tethers follow force-resolved member positions and are removed only at
    // final cluster cleanup; their geometry is never renderer-interpolated.
    const tetherEntities =
      clusterPhase === "collapsed"
        ? entityResult.datums.filter((entity) => !memberIds.has(entity.worldInstanceId))
        : entityResult.datums;
    const tethers = this.#tethers(tetherEntities);
    this.#pathDashExtension ??= this.#runtime.createPathDashExtension?.();
    this.#temporalLabels.clear();
    if (this.#temporalNodes.size || this.#temporalEdges.size) {
      for (const label of visibleLabels) this.#temporalLabels.set(label.key, label);
    }
    const steadyLabels =
      this.#temporalNodes.size || this.#temporalEdges.size
        ? visibleLabels.filter(
            (datum) =>
              (datum.kind !== "entity-label" || !this.#temporalNodes.has(datum.worldInstanceId)) &&
              (datum.kind !== "relationship-label" ||
                !this.#temporalEdges.has(datum.relationshipId)),
          )
        : visibleLabels;
    const layers = [
      // Earth base: orientation on light and dark hosts, and depth-occludes
      // the far side of the globe. Never pickable.
      ...(this.#runtime.createSolidPolygonLayer
        ? [
            this.#runtime.createSolidPolygonLayer({
              id: DECK_WORLD_LAYER_IDS.earth,
              data: EARTH_POLYGON,
              getPolygon: (polygon: unknown) => polygon,
              filled: true,
              stroked: false,
              pickable: false,
              getFillColor: this.#theme.earth,
            }),
            // Vector geography lives on the earth base; without one there
            // is nothing to orient against.
            this.#runtime.createPathLayer({
              id: DECK_WORLD_LAYER_IDS.graticule,
              data: this.#visibleLines("graticule", GRATICULE),
              pickable: false,
              widthUnits: "pixels",
              getPath: (path: unknown) => path,
              getWidth: 1,
              getColor: this.#theme.graticule,
              parameters: { cullMode: "none" },
            }),
            ...(this.#basemap
              ? [
                  this.#runtime.createPathLayer({
                    id: DECK_WORLD_LAYER_IDS.borders,
                    data: this.#visibleLines("borders", this.#basemap.borders),
                    pickable: false,
                    widthUnits: "pixels",
                    getPath: (path: unknown) => path,
                    getWidth: WORLD_MIN_VISIBLE_STROKE_PX,
                    getColor: this.#theme.border,
                    parameters: { cullMode: "none" },
                  }),
                  this.#runtime.createPathLayer({
                    id: DECK_WORLD_LAYER_IDS.coastlines,
                    data: this.#visibleLines("coastlines", this.#basemap.coastlines),
                    pickable: false,
                    widthUnits: "pixels",
                    getPath: (path: unknown) => path,
                    getWidth: 1.25,
                    getColor: this.#theme.coastline,
                    parameters: { cullMode: "none" },
                  }),
                ]
              : []),
          ]
        : []),
      ...(this.#storyRoutes.length
        ? [
            this.#runtime.createPathLayer({
              id: DECK_WORLD_LAYER_IDS.storyRoutes,
              data: this.#storyRoutes,
              pickable: false,
              getPath: (route: StoryRoutePath) => route.path,
              getColor: (route: StoryRoutePath) =>
                worldColorBytes(
                  route.status === "missed"
                    ? this.#palette.muted
                    : route.status === "observed"
                      ? this.#palette.focus
                      : this.#palette.story,
                  route.status === "schematic" ? 205 : 255,
                ),
              getWidth: (route: StoryRoutePath) => (route.status === "missed" ? 6 : 2.5),
              widthUnits: "pixels",
              positionFormat: "XY",
              wrapLongitude: true,
              ...(this.#pathDashExtension
                ? {
                    extensions: [this.#pathDashExtension],
                    dashUnits: "pixels",
                    getDashArray: (route: StoryRoutePath) =>
                      route.status === "missed"
                        ? [5, 6]
                        : route.status === "estimated"
                          ? [2, 4]
                          : [0, 0],
                  }
                : {}),
              updateTriggers: { getColor: this.#palette },
            }),
          ]
        : []),
      ...(this.#storyPlaybackTrail?.paths.length
        ? [
            this.#runtime.createPathLayer({
              id: DECK_WORLD_LAYER_IDS.recordedJourneyTrail,
              data: this.#storyPlaybackTrail.paths,
              pickable: false,
              getPath: (path: readonly RouteCoordinate[]) => path,
              getColor: worldColorBytes(this.#palette.focus),
              getWidth: 5,
              widthUnits: "pixels",
              positionFormat: "XY",
              wrapLongitude: true,
            }),
          ]
        : []),
      this.#runtime.createScatterplotLayer({
        id: DECK_WORLD_LAYER_IDS.places,
        data: renderedPlaces,
        dataComparator: sameDatumSequence,
        pickable: true,
        // Screen-constant acquisition target. IconLayer owns the visible
        // node-like marker when available; ScatterplotLayer remains the
        // >=44px fallback and pick body.
        radiusUnits: "pixels",
        getPosition: (datum: DeckWorldPlaceDatum) => datum.position,
        getRadius: (datum: DeckWorldPlaceDatum) => worldPlaceFootprintRadiusPx(datum.style),
        stroked: true,
        lineWidthUnits: "pixels",
        getLineWidth: (datum: DeckWorldPlaceDatum) =>
          this.#runtime.createIconLayer ? 0 : this.#placeStyle(datum).borderWidth,
        getLineColor: (datum: DeckWorldPlaceDatum) =>
          this.#runtime.createIconLayer
            ? this.#theme.hit
            : worldColorBytes(
                this.#placeStyle(datum).border,
                datum.selected ? 255 : datum.emphasized ? 229 : 215,
              ),
        getFillColor: (datum: DeckWorldPlaceDatum) =>
          this.#runtime.createIconLayer
            ? this.#theme.hit
            : worldColorBytes(
                this.#placeStyle(datum).fill,
                datum.selected ? 255 : datum.emphasized ? 229 : 215,
              ),
        updateTriggers: {
          getRadius: this.#palette,
          getLineWidth: this.#palette,
          getLineColor: this.#palette,
          getFillColor: this.#palette,
        },
      }),
      ...(this.#runtime.createIconLayer
        ? [
            this.#runtime.createIconLayer({
              id: DECK_WORLD_LAYER_IDS.placeIcons,
              data: this.#cameraFacingPlaces(renderedPlaces),
              dataComparator: sameDatumSequence,
              pickable: true,
              billboard: true,
              sizeUnits: "pixels",
              getPosition: (datum: DeckWorldPlaceDatum) =>
                liftedPlaceIconPosition(datum.position, this.#camera.zoom),
              getIcon: (datum: DeckWorldPlaceDatum) => worldNodeMarker(this.#placeStyle(datum)),
              getSize: (datum: DeckWorldPlaceDatum) =>
                worldNodeMarker(this.#placeStyle(datum)).size,
              getColor: (datum: DeckWorldPlaceDatum) => [
                255,
                255,
                255,
                Math.round(
                  (datum.selected ? 255 : datum.emphasized ? 229 : 215) *
                    this.#cameraFacingOpacity(datum.position),
                ),
              ],
              updateTriggers: {
                getPosition: [screenScaleZoomStep(this.#camera.zoom)],
                getIcon: this.#palette,
                getSize: this.#palette,
                getColor: [this.#palette, cameraFacingStep(this.#camera)],
              },
              // Far-side markers are filtered explicitly, so visible place
              // billboards can share entity-marker depth behavior safely.
              parameters: { cullMode: "none", depthCompare: "always" },
            }),
          ]
        : []),
      deckGraphPath(this.#runtime, {
        id: DECK_WORLD_LAYER_IDS.relationships,
        data: activeTemporalRelationships,
        dataComparator: sameDatumSequence,
        pickable: true,
        widthUnits: "pixels",
        getPath: (datum: DeckWorldTemporalRelationshipDatum) =>
          this.#temporalRelationshipState.get(datum.relationshipId)?.edge.path ?? [],
        // Colour/width by relationship type unless the
        // relationship carries its own style. Temporal membership is only
        // presentation state here; WorldProjection already contains truth.
        getWidth: (datum: DeckWorldTemporalRelationshipDatum) => {
          const state = this.#temporalRelationshipState.get(datum.relationshipId);
          if (!state) return 0;
          const width = this.#edgeStyle(state.edge).width * edgeExpansion(state.edge);
          // Edges between members of an opened group are the point of opening it.
          return openedGroup.has(state.edge.sourceInstanceId) &&
            openedGroup.has(state.edge.targetInstanceId)
            ? Math.max(width, DECK_GRAPH_OPENED_EDGE_WIDTH_PX)
            : width;
        },
        getColor: (datum: DeckWorldTemporalRelationshipDatum) => {
          const state = this.#temporalRelationshipState.get(datum.relationshipId);
          if (!state || this.#temporalEdges.has(datum.relationshipId)) return [0, 0, 0, 0];
          return worldColorBytes(
            this.#edgeStyle(state.edge).color,
            Math.round(edgeAlpha(state.edge) * edgeExpansion(state.edge)),
          );
        },
        updateTriggers: {
          getPath: this.#relationshipPathRevision,
          getWidth: [
            this.#palette,
            this.#temporalRelationshipRevision,
            this.#relationshipStyleRevision,
            this.#contextRelationshipIds,
            clusterPhase,
            openedGroup.size,
          ],
          getColor: [
            this.#palette,
            this.#temporalVisualRevision,
            this.#temporalRelationshipRevision,
            this.#relationshipStyleRevision,
            this.#contextRelationshipIds,
            clusterPhase,
            openedGroup.size,
          ],
        },
        parameters: { cullMode: "none" },
      }),
      ...(releasingSegments.length > 0
        ? [
            this.#runtime.createPathLayer({
              id: DECK_WORLD_LAYER_IDS.releasingRelationships,
              data: releasingSegments,
              pickable: false,
              widthUnits: "pixels",
              getPath: (segment: DeckWorldReleasingRelationshipSegment) => segment.path,
              getWidth: (segment: DeckWorldReleasingRelationshipSegment) =>
                Math.max(1, this.#edgeStyle(segment.edge).width * 0.7),
              getColor: () => worldColorBytes(this.#palette.muted, 180),
              updateTriggers: { getColor: this.#palette, getWidth: clusterPhase },
              parameters: { cullMode: "none" },
            }),
          ]
        : []),
      // Thin lines, drawn beneath the markers, tie the sub-groups of a split spot to its true place.
      ...(this.#groupLeaders.length > 0 && clusterVisibility > 0 && !this.#groupIsOpen()
        ? [
            this.#runtime.createPathLayer({
              id: DECK_WORLD_LAYER_IDS.groupLeaders,
              data: this.#groupLeaders,
              pickable: false,
              widthUnits: "pixels",
              getPath: (leader: { path: readonly WorldRenderPosition[] }) => leader.path,
              getWidth: 1.5,
              getColor: scaleAlpha(this.#theme.labelText, clusterVisibility * 0.55),
              parameters: { cullMode: "none", depthCompare: "always" },
            }),
          ]
        : []),
      this.#runtime.createScatterplotLayer({
        id: DECK_WORLD_LAYER_IDS.entities,
        data: entities,
        dataComparator: sameDatumSequence,
        _dataDiff: changedEntityDatumRanges,
        pickable: true,
        radiusUnits: "pixels",
        getPosition: (datum: DeckWorldEntityRenderDatum) => datum.position,
        // Individual entities are drawn by the styled marker layer; this
        // layer mirrors that exact visible footprint for picking/dragging.
        // A collapsed cluster is the aggregate marker for both its member
        // entities and represented place anchors, so duplicate place pins are
        // omitted underneath it.
        getRadius: (datum: DeckWorldEntityRenderDatum) => {
          if (datum.kind === "cluster") {
            const memberRadius = datum.clusterMembers.reduce(
              (radius, member) => Math.max(radius, visibleEntityRadiusPx(member.worldInstanceId)),
              0,
            );
            return (
              worldClusterMarkerRadiusPx(memberRadius, datum.clusterMembers.length) *
              clusterVisibility
            );
          }
          const expansion = entityExpansion(datum);
          if (expansion <= 0) return 0;
          // Rendering, picking, and force collision share one physical node
          // radius. There is no invisible oversized node hit body.
          return visibleEntityRadiusPx(datum.worldInstanceId) * expansion;
        },
        stroked: true,
        lineWidthUnits: "pixels",
        getLineWidth: (datum: DeckWorldEntityRenderDatum) =>
          datum.kind === "cluster"
            ? (emphasizedClusterIds.has(datum.clusterId) ? 2 : 1.5) * clusterVisibility
            : 0,
        getLineColor: (datum: DeckWorldEntityRenderDatum) =>
          datum.kind === "cluster"
            ? scaleAlpha(this.#theme.clusterBorder, clusterVisibility)
            : this.#theme.clusterBorder,
        getFillColor: (datum: DeckWorldEntityRenderDatum) =>
          datum.kind === "cluster" ? scaleAlpha(this.#theme.cluster, 0) : this.#theme.hit,
        updateTriggers: {
          getPosition: [this.#dragPresentationRevision],
          getRadius: [this.#palette, clusterPhase],
          getLineWidth: [clusterPhase, labelInteractionKey],
          getLineColor: [this.#palette, clusterPhase],
          getFillColor: [this.#palette, clusterPhase],
        },
        ...(this.#nodeDragSink
          ? {
              onDragStart: (info: DeckRuntimePickingInfo, event: DeckRuntimePointerEvent) =>
                this.#beginEntityDrag(info, event),
              onDrag: (info: DeckRuntimePickingInfo, event: DeckRuntimePointerEvent) =>
                this.#updateEntityDrag(info, event),
              onDragEnd: (_info: DeckRuntimePickingInfo, event: DeckRuntimePointerEvent) =>
                this.#endEntityDrag(event),
            }
          : {}),
      }),
      // Tethers: each floating entity hangs from its place on the terrain,
      // making the altitude readable. Presentation only, never pickable, and
      // only created when something floats (an extra layer still costs a
      // picking pass).
      ...(tethers.length > 0
        ? [
            this.#runtime.createPathLayer({
              id: DECK_WORLD_LAYER_IDS.tethers,
              data: this.#temporalNodes.size
                ? tethers.filter((row) => !this.#temporalNodes.has(row.worldInstanceId))
                : tethers,
              dataComparator: sameDatumSequence,
              pickable: false,
              widthUnits: "pixels",
              getPath: (tether: DeckWorldTether) => tether.path,
              getWidth: WORLD_TETHER_WIDTH_PX,
              getColor: this.#theme.tether,
              updateTriggers: {
                getWidth: [clusterPhase],
                getColor: [this.#palette, clusterPhase],
              },
              parameters: { cullMode: "none" },
            }),
          ]
        : []),
      ...(iconDatums && this.#runtime.createIconLayer
        ? [
            deckGraphMarker(this.#runtime, {
              id: DECK_WORLD_LAYER_IDS.entityIcons,
              data: iconDatums,
              dataComparator: sameDatumSequence,
              _dataDiff: changedEntityDatumRanges,
              pickable: true,
              billboard: true,
              sizeUnits: "pixels",
              getPosition: (datum: DeckWorldEntityDatum) => datum.position,
              // Styled node markers: shape, fill, border and icon/image from
              // the entity's own style or the type default.
              getIcon: (datum: DeckWorldEntityDatum) =>
                worldNodeMarker(
                  this.#entityStyle(datum, muteMembers && memberIds.has(datum.worldInstanceId)),
                ),
              getSize: (datum: DeckWorldEntityDatum) =>
                worldNodeMarker(
                  this.#entityStyle(datum, muteMembers && memberIds.has(datum.worldInstanceId)),
                ).size *
                entityExpansion(datum) *
                (this.#dragFlashInstanceId === datum.worldInstanceId
                  ? WORLD_DRAG_PICKUP_FLASH_SCALE
                  : 1),
              getColor: (datum: DeckWorldEntityDatum) => {
                // Keep the authored fill visibly distinct from the app background.
                // Horizon visibility is camera-derived and never uses renderer transitions.
                const emphasisAlpha = deckGraphMarkerAlpha(datum.selected, datum.emphasized);
                return [
                  255,
                  255,
                  255,
                  this.#temporalNodes.has(datum.worldInstanceId)
                    ? 0
                    : Math.round(emphasisAlpha * this.#cameraFacingOpacity(datum.position)),
                ] as Rgba;
              },
              updateTriggers: {
                getPosition: [this.#dragPresentationRevision],
                getIcon: this.#palette,
                getSize: [
                  this.#palette,
                  clusterPhase,
                  clusterPhase,
                  this.#dragPresentationRevision,
                ],
                getColor: [
                  clusterPhase,
                  cameraFacingStep(this.#camera),
                  this.#temporalVisualRevision,
                ],
              },
              // GlobeView culls back faces; billboarded icon quads vanish
              // without this (same as the label TextLayer). Markers draw
              // without depth testing so the invisible earth never clips
              // their lower half; far-side markers are filtered out above.
              parameters: { cullMode: "none", depthCompare: "always" },
              ...(this.#nodeDragSink
                ? {
                    onDragStart: (info: DeckRuntimePickingInfo, event: DeckRuntimePointerEvent) =>
                      this.#beginEntityDrag(info, event),
                    onDrag: (info: DeckRuntimePickingInfo, event: DeckRuntimePointerEvent) =>
                      this.#updateEntityDrag(info, event),
                    onDragEnd: (_info: DeckRuntimePickingInfo, event: DeckRuntimePointerEvent) =>
                      this.#endEntityDrag(event),
                  }
                : {}),
            }),
          ]
        : []),
      deckGraphDirection(this.#runtime, {
        id: DECK_WORLD_LAYER_IDS.relationshipDirections,
        data: directionResult.datums.filter(
          (datum) =>
            !this.#temporalEdges.has(datum.edge.relationshipId) &&
            this.#edgeStyle(datum.edge).arrow,
        ),
        dataComparator: sameDatumSequence,
        pickable: true,
        widthUnits: "pixels",
        widthMinPixels: 0,
        jointRounded: true,
        capRounded: true,
        getPath: (datum: DeckWorldDirectionDatum) => datum.path,
        getWidth: (datum: DeckWorldDirectionDatum) =>
          worldArrowStrokeWidthPx() * edgeExpansion(datum),
        getColor: (datum: DeckWorldDirectionDatum) =>
          worldColorBytes(
            this.#edgeStyle(datum.edge).color,
            Math.round(edgeAlpha(datum.edge) * edgeExpansion(datum)),
          ),
        updateTriggers: {
          getWidth: [this.#palette, clusterPhase, this.#dragPresentationRevision],
          getColor: [this.#palette, clusterPhase, this.#contextRelationshipIds, openedGroup.size],
        },
        parameters: { cullMode: "none" },
      }),
      ...(visibleLabels.length > 0 && this.#runtime.createTextLayer
        ? [
            deckGraphLabel(this.#runtime, {
              id: DECK_WORLD_LAYER_IDS.labels,
              data: steadyLabels,
              dataComparator: sameDatumSequence,
              pickable: false,
              billboard: true,
              characterSet: "auto",
              sizeUnits: "pixels",
              fontFamily: this.#labelFontFamily,
              fontWeight: 700,
              fontSettings: { sdf: true, fontSize: 64, buffer: 8, radius: 16 },
              outlineWidth: LABEL_HALO_PX,
              outlineColor: this.#theme.labelHalo,
              ...(this.#labelCollisionExtension
                ? {
                    extensions: [this.#labelCollisionExtension],
                    collisionGroup: "lum-world-labels",
                    // CPU LOD/placement already owns collision handling. The
                    // extra GPU collision pass can suppress the whole TextLayer
                    // under GlobeView, so keep it inert until that path is
                    // independently certified.
                    collisionEnabled: false,
                    getCollisionPriority: worldLabelCollisionPriority,
                  }
                : {}),
              getText: (datum: DeckWorldLabelDatum) => datum.text,
              getPosition: (datum: DeckWorldLabelDatum) => datum.position,
              getSize: worldGraphLabelSize,
              getColor: (datum: DeckWorldLabelDatum) => {
                const facing = this.#cameraFacingOpacity(datum.position);
                const emphasized = labelInteractionEmphasized(datum);
                if (datum.kind === "relationship-label") {
                  const edge = relationshipResult.byId.get(datum.relationshipId);
                  const edgeColor = edge
                    ? worldColorBytes(this.#edgeStyle(edge).color)
                    : this.#theme.labelRelationship;
                  return scaleAlpha(edgeColor, facing * (edge ? edgeExpansion(edge) : 0));
                }
                if (datum.kind === "place-label") {
                  const place = placeResult.byId.get(datum.placeId);
                  const base =
                    emphasized && place
                      ? worldColorBytes(this.#placeStyle(place).fill)
                      : this.#theme.labelPlace;
                  return scaleAlpha(base, facing);
                }
                if (datum.kind === "cluster-label") {
                  // Clusters may contain several semantic colours, so they stay
                  // neutral rather than inventing a generic active/focus colour.
                  const base = emphasized ? this.#theme.labelText : this.#theme.labelPlace;
                  return scaleAlpha(base, facing * clusterVisibility);
                }
                const entity = entityResult.byId.get(datum.worldInstanceId);
                const directlyInteracted =
                  (this.#selection?.kind === "entity" && this.#selection.id === datum.entityId) ||
                  (this.#hoverSelection?.kind === "entity" &&
                    this.#hoverSelection.id === datum.entityId) ||
                  (this.#focus?.kind === "entity" && this.#focus.id === datum.entityId);
                const semanticBase =
                  (emphasized || directlyInteracted) && entity
                    ? worldColorBytes(this.#entityStyle(entity).fill)
                    : this.#theme.labelPlace;
                const entityBase =
                  muteMembers && memberIds.has(datum.worldInstanceId) && !directlyInteracted
                    ? this.#theme.labelPlace
                    : semanticBase;
                const visibility = directlyInteracted ? 1 : entity ? entityExpansion(entity) : 0;
                return scaleAlpha(entityBase, facing * visibility);
              },
              getTextAnchor: "middle",
              getAlignmentBaseline: "center",
              getPixelOffset: labelPixelOffset,
              updateTriggers: {
                // Interaction updates invalidate color only. Position is
                // supplied directly by force-resolved topology and must
                // never get a second deck transition on hover/selection.
                getColor: [
                  this.#palette,
                  clusterPhase,
                  this.#relationshipStyleRevision,
                  labelInteractionKey,
                  cameraFacingStep(this.#camera),
                ],
              },
              // GlobeView culls back faces; billboarded glyph quads are
              // wound the other way and vanish without this. Labels draw
              // over marks (far-side labels are filtered out above) so
              // entity dots never bite chunks out of the text.
              parameters: { cullMode: "none", depthCompare: "always" },
            }),
          ]
        : []),
      // The member count sits in the middle of each group marker, so a group
      // always says how much it holds, even when its name label is hidden.
      ...(clusterVisibility > 0 && !this.#groupIsOpen() && this.#runtime.createTextLayer
        ? this.#clusterCountLayer(entities, clusterVisibility, (cluster) =>
            worldClusterMarkerRadiusPx(
              cluster.clusterMembers.reduce(
                (radius, member) => Math.max(radius, visibleEntityRadiusPx(member.worldInstanceId)),
                0,
              ),
              cluster.clusterMembers.length,
            ),
          )
        : []),
    ];

    this.#temporalBaseLayers = this.#temporalNodes.size || this.#temporalEdges.size ? layers : null;
    const composedLayers = this.#temporalBaseLayers
      ? [...layers, ...this.#temporalOverlay(this.#temporalNow())]
      : layers;
    this.#deck.setProps(
      withCamera
        ? { layers: composedLayers, viewState: deckViewState(this.#camera) }
        : { layers: composedLayers },
    );
    this.#scheduleTemporalFrame();

    this.#warmUpPicking();
    this.#updateLiveRegion();
  }

  #clusterCountLayer(
    entities: readonly DeckWorldEntityRenderDatum[],
    visibility: number,
    ringRadiusPx: (cluster: DeckWorldClusterDatum) => number,
  ): readonly unknown[] {
    const clusters = entities.filter(
      (datum): datum is DeckWorldClusterDatum =>
        datum.kind === "cluster" && this.#facesCamera(datum.position),
    );
    if (clusters.length === 0) return [];
    // Several groups can share one spot; their rings are concentric. Put each
    // count on its own ring at its own angle so none hides another.
    const spots = new Map<string, DeckWorldClusterDatum[]>();
    for (const cluster of clusters) {
      const key = `${Math.round(cluster.position[0] * 20)}:${Math.round(cluster.position[1] * 20)}`;
      const spot = spots.get(key);
      if (spot) spot.push(cluster);
      else spots.set(key, [cluster]);
    }
    const offsets = new Map<string, readonly [number, number]>();
    for (const spot of spots.values()) {
      if (spot.length < 2) continue;
      spot.sort(
        (a, b) =>
          b.clusterMembers.length - a.clusterMembers.length ||
          a.clusterId.localeCompare(b.clusterId),
      );
      spot.forEach((cluster, index) => {
        const angle = -Math.PI / 2 + (2 * Math.PI * index) / spot.length;
        const radius = ringRadiusPx(cluster);
        offsets.set(cluster.clusterId, [Math.cos(angle) * radius, Math.sin(angle) * radius]);
      });
    }
    return [
      deckGraphLabel(this.#runtime, {
        id: DECK_WORLD_LAYER_IDS.clusterCounts,
        data: clusters,
        pickable: false,
        fontFamily: this.#labelFontFamily,
        outlineWidth: LABEL_HALO_PX,
        outlineColor: this.#theme.labelHalo,
        getText: (datum: DeckWorldClusterDatum) => String(datum.clusterMembers.length),
        getPosition: (datum: DeckWorldClusterDatum) => datum.position,
        getPixelOffset: (datum: DeckWorldClusterDatum) => offsets.get(datum.clusterId) ?? [0, 0],
        getSize: 15,
        getColor: scaleAlpha(this.#theme.labelText, visibility),
        getTextAnchor: "middle",
        getAlignmentBaseline: "center",
        updateTriggers: {
          getColor: [this.#palette, visibility],
          getPixelOffset: [offsets.size, clusters.length],
        },
      }),
    ];
  }

  #pickingWarm = false;
  #pickingWarmScheduled = false;

  /**
   * deck.gl compiles picking shaders lazily on the first pick, which can
   * take hundreds of milliseconds on software GPUs and would land on the
   * user's first tap (delaying a swipe's events until it reads as a long
   * press). Warm asynchronously. A synchronous readback blocks timeline input
   * even when scheduled in a separate task.
   */
  #warmUpPicking(): void {
    if (this.#pickingWarm || this.#pickingWarmScheduled) return;
    this.#pickingWarmScheduled = true;
  }

  /** Runs after deck's first frame with layers (see `onAfterRender`). */
  #afterRender = (): void => {
    if (this.#pickingWarm || !this.#pickingWarmScheduled || this.#destroyed) return;
    this.#pickingWarm = true;
    // Next task, so the throwaway pick never lengthens the frame itself.
    const warm = () => {
      if (this.#destroyed) return;
      // WebGL can still block inside async buffer readback. Give direct
      // manipulation priority over speculative shader compilation.
      if (this.#container.ownerDocument?.querySelector('[data-scene-state="interacting"]')) {
        globalThis.setTimeout(warm, 100);
        return;
      }
      void this.#pickAsyncOnly({ x: 1, y: 1 }, { depth: false });
    };
    globalThis.setTimeout(warm, 0);
  };

  #updateLiveRegion(): void {
    if (!this.#liveRegion) return;
    const snapshot = this.getAccessibleSnapshot();
    this.#liveRegion.textContent = accessibleSnapshotSummary(snapshot, this.#rendererState);
    this.#accessibleMirror?.sync(buildWorldAccessibleOutline(snapshot));
  }

  #detailFocusZoom(minimumZoom = focusZoom(this.#camera.zoom)): number {
    const markerThreshold =
      this.#projection.instances.length >= WORLD_CLUSTER_MIN_MEMBER_COUNT
        ? clusterZoomThresholdForNodeRadius(this.#clusterEntityFootprintRadiusPx())
        : 0;
    const denseThreshold =
      this.#projection.instances.length >= DENSE_CLUSTER_ENTITY_THRESHOLD
        ? DENSE_CLUSTER_ZOOM_THRESHOLD
        : 0;
    return Math.max(
      minimumZoom,
      markerThreshold > 0 ? markerThreshold + 0.25 : 0,
      denseThreshold > 0 ? denseThreshold + 0.25 : 0,
    );
  }

  #focusRegion(positions: readonly WorldRenderPosition[]): void {
    if (this.#storyPlaybackFollowing) return;
    // A region spans at least 18 degrees with additional viewport padding.
    // Keep multi-country relationships in frame instead of following one city.
    // A guide can resize its stage and request focus in the same task.
    // Read the new dimensions before ResizeObserver invalidates the cache.
    this.#viewport = null;
    const camera = fitWorldCamera(positions, this.#viewportSize(), this.#camera, 18);
    if (camera) this.setCamera(camera);
  }

  #focusPosition(position: WorldRenderPosition | null, zoom = this.#detailFocusZoom()): void {
    this.#assertAlive();
    if (!position || this.#storyPlaybackFollowing) return;

    this.setCamera({
      ...this.#camera,
      longitude: position[0],
      latitude: position[1],
      zoom,
    });
  }

  /**
   * Far-side labels are dropped (labels draw without depth testing). The
   * previous array is reused while the visible set is unchanged so the
   * TextLayer is not rebuilt on every force-simulation frame.
   */
  /**
   * Hide a label rather than show it clipped by the screen edge or sitting on
   * another node's marker. A label that is emphasised (selected or hovered) is
   * always kept; the rest return when there is room, for example after zooming.
   */
  #withoutObscuredLabels(
    datums: readonly DeckWorldLabelDatum[],
    entities: readonly {
      readonly worldInstanceId: WorldInstanceId;
      readonly entityId: EntityId;
      readonly label?: string;
      readonly position: WorldRenderPosition;
      readonly visualWeight?: number;
    }[],
    radiusPx: (instanceId: WorldInstanceId) => number,
    groupMarkers: readonly {
      readonly position: WorldRenderPosition;
      readonly radius: number;
    }[] = [],
  ): readonly DeckWorldLabelDatum[] {
    const viewport = this.#deck.getViewports()[0];
    if (!viewport || typeof viewport.project !== "function") return datums;
    const { width, height } = this.#viewportSize();
    if (width <= 0 || height <= 0) return datums;
    const markers: {
      x: number;
      y: number;
      r: number;
      id: WorldInstanceId;
      at?: WorldRenderPosition;
    }[] = [];
    for (const entity of entities) {
      if (!this.#facesCamera(entity.position)) continue;
      const point = viewport.project([entity.position[0], entity.position[1], entity.position[2]]);
      const x = point[0];
      const y = point[1];
      if (
        typeof x !== "number" ||
        typeof y !== "number" ||
        !Number.isFinite(x) ||
        !Number.isFinite(y)
      )
        continue;
      if (x < -80 || x > width + 80 || y < -80 || y > height + 80) continue;
      markers.push({
        x,
        y,
        r: radiusPx(entity.worldInstanceId) * worldBillboardScale(viewport, entity.position),
        id: entity.worldInstanceId,
      });
    }
    // The few most significant members on screen get a name even when the
    // planner dropped it, but only in a clear slot: a name never covers a
    // marker or runs off the screen.
    const onScreen = new Set(markers.map((marker) => marker.id));
    // Group markers are obstacles too: a name never runs through a ring or its count.
    groupMarkers.forEach((group, index) => {
      if (!this.#facesCamera(group.position)) return;
      const point = viewport.project([group.position[0], group.position[1], group.position[2]]);
      if (typeof point[0] !== "number" || typeof point[1] !== "number") return;
      if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) return;
      markers.push({
        x: point[0],
        y: point[1],
        r: group.radius * worldBillboardScale(viewport, group.position),
        id: `group:${index}` as WorldInstanceId,
        at: group.position,
      });
    });
    const strongest = entities
      .filter((entity) => onScreen.has(entity.worldInstanceId))
      .sort(
        (a, b) =>
          (b.visualWeight ?? 0) - (a.visualWeight ?? 0) ||
          String(a.worldInstanceId).localeCompare(String(b.worldInstanceId)),
      )
      .slice(0, WORLD_LEADER_LABEL_COUNT);
    const named = new Set(
      datums.flatMap((datum) => (datum.kind === "entity-label" ? [datum.worldInstanceId] : [])),
    );
    const added: DeckWorldLabelDatum[] = strongest
      .filter((entity) => !named.has(entity.worldInstanceId))
      .map((entity) =>
        Object.freeze({
          kind: "entity-label" as const,
          key: `leader:${entity.worldInstanceId}`,
          entityId: entity.entityId,
          worldInstanceId: entity.worldInstanceId,
          text: entity.label?.trim() || String(entity.entityId),
          position: entity.position,
          emphasized: false,
        }),
      );
    // Names keep out from under the Back button too.
    const accepted = this.#groupBackBox();
    const result: DeckWorldLabelDatum[] = [];
    for (const datum of [...added, ...datums]) {
      if (
        (this.#temporalPreviewActive || this.#temporalCommit) &&
        datum.kind === "entity-label" &&
        this.#selection?.kind === "entity" &&
        this.#selection.id === datum.entityId
      ) {
        const prior = this.#visibleLabelCache.find((label) => label.key === datum.key);
        if (prior) {
          result.push(withLabelPixelOffset(datum, labelPixelOffset(prior)));
          continue;
        }
      }
      if (datum.emphasized || datum.kind === "relationship-label") {
        result.push(datum);
        continue;
      }
      const point = viewport.project([datum.position[0], datum.position[1], datum.position[2]]);
      const px = point[0];
      const py = point[1];
      if (
        typeof px !== "number" ||
        typeof py !== "number" ||
        !Number.isFinite(px) ||
        !Number.isFinite(py)
      ) {
        result.push(datum);
        continue;
      }
      const footprint = labelFootprint(datum);
      const own = datum.kind === "entity-label" ? datum.worldInstanceId : null;
      const ownRadius = own === null ? 0 : radiusPx(own);
      // Size and offset are nominal; deck draws both this much larger.
      const drawn = worldBillboardScale(viewport, datum.position);
      // The planned slot first, then the other slots around the marker.
      const slots: readonly (readonly [number, number])[] = [
        // Without a planned slot the default one ignores the marker it must clear.
        ...(datum.kind === "entity-label" && !datum.pixelOffset ? [] : [labelPixelOffset(datum)]),
        ...(datum.kind === "entity-label" || datum.kind === "place-label"
          ? labelOffsetCandidates(datum, footprint.width, footprint.height, ownRadius)
          : []),
      ];
      const drawnSlots = slots.map(([x, y]) => [x * drawn, y * drawn] as const);
      const choice = chooseLabelSlot({
        anchor: { x: px, y: py },
        footprint: { width: footprint.width * drawn, height: footprint.height * drawn },
        slots: drawnSlots,
        viewport: { width, height },
        obstacles: markers.map((marker) => ({
          x: marker.x,
          y: marker.y,
          r: marker.r,
          // A label never collides with its own marker, nor a group's name with its own ring.
          ignore:
            marker.id === own ||
            (datum.kind === "cluster-label" &&
              marker.at !== undefined &&
              marker.at[0] === datum.position[0] &&
              marker.at[1] === datum.position[1]),
        })),
        placed: accepted,
      });
      const chosen = choice ? (slots[drawnSlots.indexOf(choice.slot)] ?? null) : null;
      const chosenBox = choice?.box ?? null;
      if (!chosen) continue;
      if (chosenBox) accepted.push(chosenBox);
      result.push(withLabelPixelOffset(datum, chosen));
    }
    return result;
  }

  #cameraFacingLabels(datums: readonly DeckWorldLabelDatum[]): readonly DeckWorldLabelDatum[] {
    const visible = datums.filter((datum) => this.#facesCamera(datum.position));
    const previous = this.#visibleLabelCache;
    if (
      previous.length === visible.length &&
      previous.every((datum, index) => datum === visible[index])
    ) {
      return previous;
    }
    this.#visibleLabelCache = visible;
    return visible;
  }

  /**
   * Reference lines limited to the neighbourhood of the view. The window is
   * quantised (to a quarter of its own size) so panning reuses the same
   * arrays and deck only re-uploads when the view has moved noticeably.
   */
  #visibleLines(
    id: string,
    lines: readonly (readonly WorldRenderPosition[])[],
  ): readonly (readonly WorldRenderPosition[])[] {
    const zoom = this.#camera.zoom;
    if (zoom < 3) return lines;
    const { width, height } = this.#viewportSize();
    const degreesPerPixel = 360 / (512 * 2 ** zoom);
    const halfSpan = Math.max(width, height) * degreesPerPixel * 0.75;
    const quantum = Math.max(halfSpan / 4, 1e-3);
    const centerLongitude = Math.round(this.#camera.longitude / quantum) * quantum;
    const centerLatitude = Math.round(this.#camera.latitude / quantum) * quantum;
    const key = `${Math.round(zoom * 2)}:${centerLongitude}:${centerLatitude}`;
    const cached = this.#lineClipCache.get(id);
    if (cached && cached.key === key && cached.source === lines) return cached.lines;
    const wrap = (longitude: number) => ((((longitude + 180) % 360) + 360) % 360) - 180;
    const bounds: WorldLineBounds =
      halfSpan >= 180
        ? { west: -180, east: 180, south: -90, north: 90 }
        : {
            west: wrap(centerLongitude - halfSpan),
            east: wrap(centerLongitude + halfSpan),
            south: Math.max(-90, centerLatitude - halfSpan),
            north: Math.min(90, centerLatitude + halfSpan),
          };
    const clipped = clipWorldLines(lines, bounds);
    this.#lineClipCache.set(id, { key, source: lines, lines: clipped });
    return clipped;
  }

  #visiblePlaceCache: readonly DeckWorldPlaceDatum[] = [];
  #visibleEntityCache: readonly DeckWorldEntityDatum[] = [];
  #tetherCache = new WeakMap<DeckWorldEntityDatum, DeckWorldTether>();

  /** Place-to-entity tethers, reused per (memoized) entity datum. */
  #tethers(entities: readonly DeckWorldEntityDatum[]): readonly DeckWorldTether[] {
    if (entities.length === 0 || (this.#floatMeters <= 0 && this.#spreadCache?.offsets.size === 0))
      return [];
    const anchors = new Map<WorldInstanceId, WorldRenderPosition>();
    for (const instance of this.#projection.instances) {
      const anchor = instance.geographicAnchors[0];
      if (anchor) {
        anchors.set(instance.id, [anchor.longitude, anchor.latitude, anchor.sourceAltitude ?? 0]);
      }
    }
    const result: DeckWorldTether[] = [];
    for (const entity of entities) {
      const cached = this.#tetherCache.get(entity);
      if (cached) {
        result.push(cached);
        continue;
      }
      const anchor = anchors.get(entity.worldInstanceId);
      if (!anchor) continue;
      const tether: DeckWorldTether = Object.freeze({
        worldInstanceId: entity.worldInstanceId,
        path: Object.freeze([anchor, entity.position]) as readonly [
          WorldRenderPosition,
          WorldRenderPosition,
        ],
      });
      this.#tetherCache.set(entity, tether);
      result.push(tether);
    }
    return result;
  }

  /** Near-side places only (markers skip depth testing), reusing the array. */
  /**
   * Place pins sit on their true anchors, so nearby places would cover each other's glyphs. At the
   * current zoom the pin that comes first (selected, then emphasized, then register order) keeps its
   * spot and a pin that would overlap it waits until zooming in separates them. Anchors never move.
   */
  #declutteredPlaces(datums: readonly DeckWorldPlaceDatum[]): readonly DeckWorldPlaceDatum[] {
    if (datums.length < 2 || datums.length > DeckWorldSurface.#PLACE_DECLUTTER_CAP) return datums;
    const viewport = this.#deck.getViewports()[0];
    if (!viewport) return datums;
    const ranked = datums
      .map((datum, index) => ({ datum, index }))
      .sort(
        (a, b) =>
          Number(b.datum.selected) - Number(a.datum.selected) ||
          Number(b.datum.emphasized) - Number(a.datum.emphasized) ||
          a.index - b.index,
      );
    const kept: { x: number; y: number; r: number }[] = [];
    const keep = new Set<DeckWorldPlaceDatum>();
    for (const { datum } of ranked) {
      const lifted = liftedPlaceIconPosition(datum.position, this.#camera.zoom);
      const projected = viewport.project([...lifted]);
      const x = projected[0];
      const y = projected[1];
      if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x + y)) {
        keep.add(datum);
        continue;
      }
      const r =
        worldBillboardScale(viewport, lifted) * worldPlaceVisualFootprintRadiusPx(datum.style);
      // The pin's tip stands on the anchor, so its round head is about 1.1 radii above it.
      const head = { x, y: y - r * 1.1, r: r * 0.85 };
      const covered =
        !datum.selected &&
        (kept.some(
          (other) =>
            Math.hypot(other.x - head.x, other.y - head.y) <
            (other.r + head.r) * DeckWorldSurface.#PLACE_PIN_OVERLAP,
        ) ||
          // A group's count and ring are drawn over its place; the pin gives way to them.
          this.#groupObstacles.some(
            (group) =>
              Math.hypot(group.x - head.x, group.y - head.y) < group.r * 0.5 + head.r * 0.8,
          ));
      if (covered) continue;
      kept.push(head);
      keep.add(datum);
    }
    this.#placePinObstacles = Object.freeze(kept);
    return keep.size === datums.length ? datums : Object.freeze(datums.filter((d) => keep.has(d)));
  }

  static readonly #PLACE_DECLUTTER_CAP = 400;
  /** Two pins may touch a little (their heads are narrower than their footprint) before one waits. */
  static readonly #PLACE_PIN_OVERLAP = 0.75;

  #cameraFacingPlaces(datums: readonly DeckWorldPlaceDatum[]): readonly DeckWorldPlaceDatum[] {
    const visible = datums.filter((datum) => this.#facesCamera(datum.position));
    const previous = this.#visiblePlaceCache;
    if (
      previous.length === visible.length &&
      previous.every((datum, index) => datum === visible[index])
    ) {
      return previous;
    }
    this.#visiblePlaceCache = visible;
    return visible;
  }

  /** Near-side entities only (markers skip depth testing), reusing the array. */
  #cameraFacingEntities(datums: readonly DeckWorldEntityDatum[]): readonly DeckWorldEntityDatum[] {
    const visible = datums.filter((datum) => this.#facesCamera(datum.position));
    const previous = this.#visibleEntityCache;
    if (
      previous.length === visible.length &&
      previous.every((datum, index) => datum === visible[index])
    ) {
      return previous;
    }
    this.#visibleEntityCache = visible;
    return visible;
  }

  /** Camera-facing opacity: fully visible away from the limb, smoothly zero at the horizon. */
  #cameraFacingOpacity(position: WorldRenderPosition): number {
    const radians = Math.PI / 180;
    const latitude = position[1] * radians;
    const cameraLatitude = this.#camera.latitude * radians;
    const deltaLongitude = (position[0] - this.#camera.longitude) * radians;
    const facing =
      Math.sin(latitude) * Math.sin(cameraLatitude) +
      Math.cos(latitude) * Math.cos(cameraLatitude) * Math.cos(deltaLongitude);
    return Math.max(0, Math.min(1, facing / WORLD_CAMERA_FACING_FADE_END));
  }

  /** True when a position is at least partially visible on the camera-facing hemisphere. */
  #facesCamera(position: WorldRenderPosition): boolean {
    return this.#cameraFacingOpacity(position) > 0;
  }

  #assertAlive(): void {
    if (this.#destroyed) throw new Error("DeckWorldSurface has been destroyed.");
  }
}
