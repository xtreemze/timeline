import type { PlaceId, RelationshipId } from "../domain/ids.ts";
import type {
  ProjectedWorldEdge,
  ProjectedWorldInstance,
  SpatialAnchor,
  WorldInstanceId,
  WorldProjection,
} from "../projection/world-projection.ts";
import {
  type LayeredLayoutResult,
  type LayeredLink,
  type LayeredSlot,
  layoutLayeredDag,
} from "./layered-dag.ts";
import type { WorldDagExpertOptions } from "./world-dag-expert.ts";

export interface WorldDagLayoutNodeSize {
  readonly widthMeters: number;
  readonly heightMeters: number;
}

export type WorldDagLayoutOrientation = "top-to-bottom" | "left-to-right";

export type WorldDagLayoutAlgorithm = "sugiyama" | "zherebko" | "grid";
export type WorldDagCoordinateStrategy = "greedy" | "simplex" | "quad" | "center";
export type WorldDagEdgeStyle = "routed" | "curved" | "straight" | "orthogonal";
export const DEFAULT_WORLD_DAG_EDGE_STYLE: WorldDagEdgeStyle = "straight";

export type WorldDagLayoutStrategy =
  | "auto"
  | "longest-auto-greedy"
  | "longest-opt-greedy"
  | "longest-two-layer-greedy"
  | "simplex-two-layer-greedy";

export interface WorldDagLayoutPlaceOverride {
  readonly orientation?: WorldDagLayoutOrientation;
  readonly algorithm?: WorldDagLayoutAlgorithm;
  readonly strategy?: WorldDagLayoutStrategy;
  readonly coordinate?: WorldDagCoordinateStrategy;
  readonly edgeStyle?: WorldDagEdgeStyle;
}

export interface WorldDagLayoutOptions {
  /**
   * Direction of structural flow in the rendered world region. Sugiyama still
   * runs in its native top-to-bottom coordinate system; targets and route hints
   * are rotated into geographic tangent space after layout.
   */
  readonly orientation?: WorldDagLayoutOrientation;
  /** Layout family. Sugiyama remains the default layered relationship layout. */
  readonly algorithm?: WorldDagLayoutAlgorithm;
  /**
   * Longest-path layering with bounded automatic decross is the default.
   * The broader "auto" strategy remains available for operator comparison
   * across layering families.
   */
  readonly strategy?: WorldDagLayoutStrategy;
  /** Horizontal coordinate assignment used by Sugiyama. */
  readonly coordinate?: WorldDagCoordinateStrategy;
  /** Presentation-only route geometry derived from the selected layout. */
  readonly edgeStyle?: WorldDagEdgeStyle;
  /**
   * Per-place overrides affect only the disposable local layout around that
   * authored geographic anchor. They never move or rewrite the place itself.
   */
  readonly placeOverrides?: ReadonlyMap<PlaceId, WorldDagLayoutPlaceOverride>;
  readonly nodeSizes?: ReadonlyMap<WorldInstanceId, WorldDagLayoutNodeSize>;
  /** Layout-only footprint reserved around each authored geographic anchor. */
  readonly placeSizes?: ReadonlyMap<PlaceId, WorldDagLayoutNodeSize>;
  /**
   * Explicit operator-requested reorganization. Bypasses the per-place result
   * cache and stability hysteresis for this pass, but remains deterministic.
   * Geographic anchors still define the local coordinate frame and are never
   * rewritten or promoted into DAG nodes.
   */
  readonly reorganize?: boolean;
  /** Bypass cache/hysteresis for one selected place without disturbing other places. */
  readonly reorganizePlaceId?: PlaceId;
}

export interface WorldDagLayoutTarget {
  readonly instanceId: WorldInstanceId;
  readonly placeId: PlaceId;
  readonly eastMeters: number;
  readonly northMeters: number;
}

export interface WorldDagRoutePoint {
  readonly eastMeters: number;
  readonly northMeters: number;
}

export interface WorldDagLayoutRoute {
  readonly relationshipId: RelationshipId;
  readonly placeId: PlaceId;
  readonly sourceId: WorldInstanceId;
  readonly targetId: WorldInstanceId;
  readonly points: readonly WorldDagRoutePoint[];
}

export interface WorldDagLayoutMetrics {
  readonly placeCount: number;
  readonly nodeCount: number;
  readonly localEdgeCount: number;
  readonly routedEdgeCount: number;
  readonly crossingCount: number | null;
  readonly meanEdgeLengthMeters: number;
  readonly minSeparationMeters: number | null;
  readonly meanStableDisplacementMeters: number;
  readonly algorithmCounts: Readonly<Record<string, number>>;
}

export interface WorldDagLayoutResult {
  readonly targets: readonly WorldDagLayoutTarget[];
  readonly routes: readonly WorldDagLayoutRoute[];
  readonly metrics: WorldDagLayoutMetrics;
}

/**
 * A structural positional preference. Geographic anchors, collision, semantic
 * links and drag still own final motion; this force only biases the local
 * equilibrium toward the layered organization.
 */
export const WORLD_DAG_TARGET_STRENGTH = 0.00125;

const DAG_FALLBACK_NODE_SIZE_METERS = 720;
const DAG_MIN_GAP_METERS = 320;
const DAG_MAX_GAP_METERS = 1_400;
const DAG_TARGET_BASE_RADIUS_METERS = 2_000;
const DAG_TARGET_RADIUS_PER_SQRT_NODE_METERS = 1_100;
const DAG_EARTH_RADIUS_METERS = 6_371_008.8;
const DAG_CACHE_RETENTION_REVISIONS = 8;
const EXACT_DECROSS_MAX_NODES = 8;
const EXACT_DECROSS_MAX_EDGES = 32;
const COMPARE_LAYERING_MAX_NODES = 24;
const COMPARE_LAYERING_MAX_EDGES = 96;
const SIMPLEX_LAYER_MAX_NODES = 128;
const SIMPLEX_LAYER_MAX_EDGES = 384;
/**
 * Automatic Sugiyama remains the default for sparse/ordinary topology, but
 * two-layer decrossing becomes disproportionately expensive once relationship
 * density is high. Dense defaults use Zherebko; explicit operator choices are
 * never rewritten.
 */
const DENSE_AUTO_MIN_EDGES = 96;
const DENSE_AUTO_EDGES_PER_NODE = 4;
const PAIRWISE_METRIC_MAX_NODES = 256;
const ROUTE_METRIC_MAX_SEGMENTS = 512;
const LAYOUT_HYSTERESIS_SCORE_RATIO = 1.12;
const COMPARE_LAYERING_HYSTERESIS_NODES = 4;
const COMPARE_LAYERING_HYSTERESIS_EDGES = 16;
const SIMPLEX_LAYER_HYSTERESIS_NODES = 16;
const SIMPLEX_LAYER_HYSTERESIS_EDGES = 64;
const DAG_PORT_LANE_MIN_PITCH_METERS = 180;
const DAG_PORT_LANE_MAX_PITCH_METERS = 420;
const DAG_PORT_STUB_MIN_METERS = 180;
const DAG_PORT_STUB_MAX_METERS = 720;
const DAG_CURVED_EDGE_BEND_RATIO = 0.16;
const DAG_CURVED_EDGE_BEND_MIN_METERS = 160;
const DAG_CURVED_EDGE_BEND_MAX_METERS = 720;

interface LocalDagEdge {
  readonly relationshipId: RelationshipId;
  readonly sourceId: WorldInstanceId;
  readonly targetId: WorldInstanceId;
  readonly temporalWeight: number;
  readonly retained: boolean;
}

type DagRelationshipData = RelationshipId | null;

type DagExpertModule = typeof import("./world-dag-expert.ts");
let dagExpertModule: DagExpertModule | null = null;
let dagExpertLoading: Promise<DagExpertModule> | null = null;

/**
 * The d3-dag operators behind the layout inspector's expert choices load on
 * demand so the default chart path never downloads the LP and QP solvers.
 */
export function loadWorldDagExpertEngine(): Promise<void> {
  dagExpertLoading ??= import("./world-dag-expert.ts").then((module) => {
    dagExpertModule = module;
    for (const listener of [...dagExpertListeners]) listener();
    return module;
  });
  return dagExpertLoading.then(() => undefined);
}

const dagExpertListeners = new Set<() => void>();
let dagExpertFallbacks = 0;

/** How many layouts used the default path while the expert engine was loading. */
export function worldDagExpertFallbackCount(): number {
  return dagExpertFallbacks;
}

/**
 * Calls `listener` once the expert engine has loaded. A layout that asked for
 * an expert operator before then used the default path, so hosts re-run it.
 */
export function onWorldDagExpertEngineLoaded(listener: () => void): () => void {
  dagExpertListeners.add(listener);
  return () => dagExpertListeners.delete(listener);
}

export function worldDagExpertEngineLoaded(): boolean {
  return dagExpertModule !== null;
}

/** True when these settings need operators outside the default chart path. */
export function worldDagLayoutNeedsExpertEngine(settings: {
  readonly algorithm?: WorldDagLayoutAlgorithm | undefined;
  readonly strategy?: WorldDagLayoutStrategy | undefined;
  readonly coordinate?: WorldDagCoordinateStrategy | undefined;
}): boolean {
  return (
    (settings.algorithm !== undefined && settings.algorithm !== "sugiyama") ||
    (settings.coordinate !== undefined && settings.coordinate !== "greedy") ||
    settings.strategy === "simplex-two-layer-greedy"
  );
}

interface LayoutIndex {
  readonly instancesByPlace: ReadonlyMap<PlaceId, readonly ProjectedWorldInstance[]>;
  readonly edgesByPlace: ReadonlyMap<PlaceId, readonly ProjectedWorldEdge[]>;
  readonly primaryPlaceByInstance: ReadonlyMap<WorldInstanceId, PlaceId>;
  readonly structuralEdges: readonly ProjectedWorldEdge[];
  readonly crossPlaceInstanceIds: ReadonlySet<WorldInstanceId>;
}

interface DagPlaceObstacle {
  readonly id: string;
  readonly placeId: PlaceId;
  readonly nodeIds: readonly WorldInstanceId[];
  readonly size: readonly [number, number];
}

interface RawTarget {
  readonly id: string;
  readonly eastMeters: number;
  readonly northMeters: number;
}

interface RawRoute {
  readonly relationshipId: RelationshipId;
  readonly sourceId: WorldInstanceId;
  readonly targetId: WorldInstanceId;
  /** Structural importance used only to break ties between crossing-equivalent layouts. */
  readonly importance: number;
  readonly points: readonly WorldDagRoutePoint[];
}

interface CandidateLayout {
  readonly name: string;
  readonly targets: readonly RawTarget[];
  readonly routes: readonly RawRoute[];
  readonly width: number;
  readonly height: number;
  readonly crossingCount: number | null;
  readonly weightedCrossingCost: number;
  readonly meanEdgeLengthMeters: number;
  readonly minSeparationMeters: number | null;
  readonly meanStableDisplacementMeters: number;
}

interface PlaceLayoutCache {
  readonly topologyKey: string;
  readonly result: {
    readonly targets: readonly WorldDagLayoutTarget[];
    readonly routes: readonly WorldDagLayoutRoute[];
    readonly metrics: Omit<
      WorldDagLayoutMetrics,
      "placeCount" | "nodeCount" | "algorithmCounts"
    > & {
      readonly algorithm: string;
      readonly nodeCount: number;
    };
  };
  readonly lastSeenRevision: number;
}

const placeCache = new Map<string, PlaceLayoutCache>();
interface CrossPlaceLayoutCache {
  readonly topologyKey: string;
  readonly targets: readonly WorldDagLayoutTarget[];
  readonly routes: readonly WorldDagLayoutRoute[];
  readonly algorithm: string;
  readonly lastSeenRevision: number;
}
let crossPlaceCache: CrossPlaceLayoutCache | null = null;
let layoutRevision = 0;

function primaryAnchor(instance: ProjectedWorldInstance): SpatialAnchor | null {
  if (!instance.geographicAnchors.length) return null;

  return (
    [...instance.geographicAnchors].sort(
      (left, right) =>
        right.influence - left.influence ||
        (right.certainty ?? -1) - (left.certainty ?? -1) ||
        String(left.placeId).localeCompare(String(right.placeId)),
    )[0] ?? null
  );
}

function buildLayoutIndex(projection: WorldProjection): LayoutIndex {
  const mutableInstancesByPlace = new Map<PlaceId, ProjectedWorldInstance[]>();
  const primaryPlaceByInstance = new Map<WorldInstanceId, PlaceId>();
  const crossPlaceInstanceIds = new Set<WorldInstanceId>();

  for (const instance of projection.instances) {
    const anchor = primaryAnchor(instance);
    if (!anchor) continue;
    primaryPlaceByInstance.set(instance.id, anchor.placeId);
    const group = mutableInstancesByPlace.get(anchor.placeId);
    if (group) group.push(instance);
    else mutableInstancesByPlace.set(anchor.placeId, [instance]);
  }

  const mutableEdgesByPlace = new Map<PlaceId, ProjectedWorldEdge[]>();
  const structuralEdges: ProjectedWorldEdge[] = [];
  for (const edge of projection.edges) {
    if (
      !edge.visible ||
      edge.temporalWeight <= 0 ||
      edge.sourceInstanceId === edge.targetInstanceId
    ) {
      continue;
    }
    const sourcePlace = primaryPlaceByInstance.get(edge.sourceInstanceId);
    const targetPlace = primaryPlaceByInstance.get(edge.targetInstanceId);
    if (!sourcePlace || !targetPlace) continue;
    structuralEdges.push(edge);
    if (sourcePlace !== targetPlace) {
      crossPlaceInstanceIds.add(edge.sourceInstanceId);
      crossPlaceInstanceIds.add(edge.targetInstanceId);
      continue;
    }
    const group = mutableEdgesByPlace.get(sourcePlace);
    if (group) group.push(edge);
    else mutableEdgesByPlace.set(sourcePlace, [edge]);
  }

  const instancesByPlace = new Map<PlaceId, readonly ProjectedWorldInstance[]>();
  for (const [placeId, instances] of mutableInstancesByPlace) {
    instancesByPlace.set(
      placeId,
      Object.freeze(
        [...instances].sort((left, right) => String(left.id).localeCompare(String(right.id))),
      ),
    );
  }

  const edgesByPlace = new Map<PlaceId, readonly ProjectedWorldEdge[]>();
  for (const [placeId, edges] of mutableEdgesByPlace) {
    edgesByPlace.set(
      placeId,
      Object.freeze(
        [...edges].sort(
          (left, right) =>
            right.temporalWeight - left.temporalWeight ||
            Number(right.retained) - Number(left.retained) ||
            String(left.id).localeCompare(String(right.id)),
        ),
      ),
    );
  }

  return {
    instancesByPlace,
    edgesByPlace,
    primaryPlaceByInstance,
    structuralEdges: Object.freeze(
      structuralEdges.sort(
        (left, right) =>
          right.temporalWeight - left.temporalWeight ||
          Number(right.retained) - Number(left.retained) ||
          String(left.id).localeCompare(String(right.id)),
      ),
    ),
    crossPlaceInstanceIds: Object.freeze(crossPlaceInstanceIds),
  };
}

function radians(value: number): number {
  return (value * Math.PI) / 180;
}

function shortestLongitudeDelta(from: number, to: number): number {
  const raw = to - from;
  return ((((raw + 180) % 360) + 360) % 360) - 180;
}

function anchorDistanceMeters(left: SpatialAnchor, right: SpatialAnchor): number {
  const leftLatitude = radians(left.latitude);
  const rightLatitude = radians(right.latitude);
  const deltaLatitude = rightLatitude - leftLatitude;
  const deltaLongitude = radians(shortestLongitudeDelta(left.longitude, right.longitude));
  const sinLatitude = Math.sin(deltaLatitude / 2);
  const sinLongitude = Math.sin(deltaLongitude / 2);
  const a =
    sinLatitude * sinLatitude +
    Math.cos(leftLatitude) * Math.cos(rightLatitude) * sinLongitude * sinLongitude;
  return 2 * DAG_EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(Math.max(0, a))));
}

function placeNeighborhoodRadiusMeters(
  placeId: PlaceId,
  instances: readonly ProjectedWorldInstance[],
  options: WorldDagLayoutOptions,
): number {
  const nodeRadius = instances.reduce((radius, instance) => {
    const [width, height] = finitePositiveSize(options.nodeSizes?.get(instance.id));
    return Math.max(radius, width / 2, height / 2);
  }, DAG_FALLBACK_NODE_SIZE_METERS / 2);
  const precisionRadius = instances.reduce(
    (radius, instance) => Math.max(radius, primaryAnchor(instance)?.precisionRadiusMeters ?? 0),
    0,
  );
  const [placeWidth, placeHeight] = finitePositiveSize(options.placeSizes?.get(placeId));
  const placeRadius = Math.max(placeWidth, placeHeight) / 2;
  const populationRadius =
    DAG_TARGET_BASE_RADIUS_METERS +
    Math.sqrt(Math.max(1, instances.length)) * DAG_TARGET_RADIUS_PER_SQRT_NODE_METERS;

  return Math.max(
    populationRadius,
    precisionRadius,
    placeRadius + nodeRadius * Math.max(2, Math.sqrt(Math.max(1, instances.length))),
  );
}

function reaches(
  adjacency: ReadonlyMap<WorldInstanceId, ReadonlySet<WorldInstanceId>>,
  start: WorldInstanceId,
  target: WorldInstanceId,
): boolean {
  const pending = [start];
  const visited = new Set<WorldInstanceId>();

  while (pending.length) {
    const current = pending.pop();
    if (current === undefined) break;
    if (current === target) return true;
    if (visited.has(current)) continue;
    visited.add(current);

    for (const child of adjacency.get(current) ?? []) {
      if (!visited.has(child)) pending.push(child);
    }
  }

  return false;
}

function stronglyConnectedComponentIndex(
  nodeIds: ReadonlySet<WorldInstanceId>,
  candidates: readonly ProjectedWorldEdge[],
): ReadonlyMap<WorldInstanceId, number> {
  const orderedNodes = [...nodeIds].sort((left, right) =>
    String(left).localeCompare(String(right)),
  );
  const adjacency = new Map<WorldInstanceId, WorldInstanceId[]>(
    orderedNodes.map((id) => [id, []] as const),
  );
  const reverseAdjacency = new Map<WorldInstanceId, WorldInstanceId[]>(
    orderedNodes.map((id) => [id, []] as const),
  );

  for (const edge of candidates) {
    if (!nodeIds.has(edge.sourceInstanceId) || !nodeIds.has(edge.targetInstanceId)) continue;
    adjacency.get(edge.sourceInstanceId)?.push(edge.targetInstanceId);
    reverseAdjacency.get(edge.targetInstanceId)?.push(edge.sourceInstanceId);
  }
  for (const entries of adjacency.values()) {
    entries.sort((left, right) => String(left).localeCompare(String(right)));
  }
  for (const entries of reverseAdjacency.values()) {
    entries.sort((left, right) => String(left).localeCompare(String(right)));
  }

  // Kosaraju with explicit stacks avoids tying valid graph depth to the
  // JavaScript call-stack limit. Component identity is used only for equality
  // below; deterministic traversal keeps results stable across runs.
  const visited = new Set<WorldInstanceId>();
  const finishOrder: WorldInstanceId[] = [];
  for (const root of orderedNodes) {
    if (visited.has(root)) continue;
    visited.add(root);
    const stack: Array<{ node: WorldInstanceId; nextChild: number }> = [
      { node: root, nextChild: 0 },
    ];

    while (stack.length) {
      const frame = stack[stack.length - 1];
      if (!frame) break;
      const children = adjacency.get(frame.node) ?? [];
      if (frame.nextChild < children.length) {
        const child = children[frame.nextChild];
        frame.nextChild += 1;
        if (child !== undefined && !visited.has(child)) {
          visited.add(child);
          stack.push({ node: child, nextChild: 0 });
        }
        continue;
      }

      finishOrder.push(frame.node);
      stack.pop();
    }
  }

  const componentByNode = new Map<WorldInstanceId, number>();
  let nextComponent = 0;
  for (let index = finishOrder.length - 1; index >= 0; index -= 1) {
    const root = finishOrder[index];
    if (root === undefined || componentByNode.has(root)) continue;
    componentByNode.set(root, nextComponent);
    const stack = [root];

    while (stack.length) {
      const node = stack.pop();
      if (node === undefined) break;
      for (const parent of reverseAdjacency.get(node) ?? []) {
        if (componentByNode.has(parent)) continue;
        componentByNode.set(parent, nextComponent);
        stack.push(parent);
      }
    }

    nextComponent += 1;
  }

  return componentByNode;
}

/**
 * Build an acyclic structural view without letting one arbitrary cycle-closing
 * choice redefine the hierarchy outside that cycle. Strongly connected
 * components are identified first; all unique inter-component relationships
 * are retained, while cycle breaking is confined to relationships inside an
 * SCC. The semantic/force graph remains untouched.
 */
function localAcyclicEdges(
  nodeIds: ReadonlySet<WorldInstanceId>,
  candidates: readonly ProjectedWorldEdge[],
): readonly LocalDagEdge[] {
  const componentByNode = stronglyConnectedComponentIndex(nodeIds, candidates);
  const accepted: LocalDagEdge[] = [];
  const acceptedPairs = new Set<string>();
  const internalAdjacency = new Map<WorldInstanceId, Set<WorldInstanceId>>(
    [...nodeIds].map((id) => [id, new Set()] as const),
  );

  const append = (edge: ProjectedWorldEdge): void => {
    const pairKey = JSON.stringify([String(edge.sourceInstanceId), String(edge.targetInstanceId)]);
    if (acceptedPairs.has(pairKey)) return;
    acceptedPairs.add(pairKey);
    accepted.push(
      Object.freeze({
        relationshipId: edge.id,
        sourceId: edge.sourceInstanceId,
        targetId: edge.targetInstanceId,
        temporalWeight: edge.temporalWeight,
        retained: edge.retained,
      }),
    );
  };

  for (const edge of candidates) {
    if (!nodeIds.has(edge.sourceInstanceId) || !nodeIds.has(edge.targetInstanceId)) continue;
    const sourceComponent = componentByNode.get(edge.sourceInstanceId);
    const targetComponent = componentByNode.get(edge.targetInstanceId);
    if (sourceComponent === undefined || targetComponent === undefined) continue;

    if (sourceComponent !== targetComponent) {
      append(edge);
      continue;
    }

    if (reaches(internalAdjacency, edge.targetInstanceId, edge.sourceInstanceId)) continue;
    append(edge);
    internalAdjacency.get(edge.sourceInstanceId)?.add(edge.targetInstanceId);
  }

  return Object.freeze(accepted);
}

function placeObstacleId(placeId: PlaceId): string {
  return `__lum-place:${JSON.stringify(String(placeId))}`;
}

function finitePositiveSize(size: WorldDagLayoutNodeSize | undefined): readonly [number, number] {
  const width = size?.widthMeters;
  const height = size?.heightMeters;
  return Object.freeze([
    typeof width === "number" && Number.isFinite(width) && width > 0
      ? width
      : DAG_FALLBACK_NODE_SIZE_METERS,
    typeof height === "number" && Number.isFinite(height) && height > 0
      ? height
      : DAG_FALLBACK_NODE_SIZE_METERS,
  ]);
}

function nodeSizeMap(
  nodeIds: readonly WorldInstanceId[],
  sizes: ReadonlyMap<WorldInstanceId, WorldDagLayoutNodeSize> | undefined,
): ReadonlyMap<string, readonly [number, number]> {
  return new Map(nodeIds.map((id) => [String(id), finitePositiveSize(sizes?.get(id))] as const));
}

function layoutGap(
  sizes: ReadonlyMap<string, readonly [number, number]>,
): readonly [number, number] {
  const diameters = [...sizes.values()]
    .map(([width, height]) => Math.max(width, height))
    .sort((left, right) => left - right);
  const median = diameters[Math.floor(diameters.length / 2)] ?? DAG_FALLBACK_NODE_SIZE_METERS;
  const horizontal = Math.max(DAG_MIN_GAP_METERS, Math.min(DAG_MAX_GAP_METERS, median * 0.65));
  return Object.freeze([horizontal, horizontal * 1.15]);
}

function topologyKey(
  placeId: PlaceId,
  nodeIds: readonly WorldInstanceId[],
  edges: readonly LocalDagEdge[],
  sizes: ReadonlyMap<string, readonly [number, number]>,
  placeSize: readonly [number, number],
  orientation: WorldDagLayoutOrientation,
  algorithm: WorldDagLayoutAlgorithm,
  strategy: WorldDagLayoutStrategy,
  coordinate: WorldDagCoordinateStrategy,
  edgeStyle: WorldDagEdgeStyle,
): string {
  return JSON.stringify([
    String(placeId),
    orientation,
    algorithm,
    strategy,
    coordinate,
    edgeStyle,
    [Math.round(placeSize[0]), Math.round(placeSize[1])],
    nodeIds.map((id) => {
      const [width, height] = sizes.get(String(id)) ?? [
        DAG_FALLBACK_NODE_SIZE_METERS,
        DAG_FALLBACK_NODE_SIZE_METERS,
      ];
      return [String(id), Math.round(width), Math.round(height)];
    }),
    edges
      .map((edge) => [String(edge.relationshipId), String(edge.sourceId), String(edge.targetId)])
      .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
  ]);
}

function properSegmentIntersection(
  a: readonly [number, number],
  b: readonly [number, number],
  c: readonly [number, number],
  d: readonly [number, number],
): boolean {
  const orient = (
    p: readonly [number, number],
    q: readonly [number, number],
    r: readonly [number, number],
  ) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const abC = orient(a, b, c);
  const abD = orient(a, b, d);
  const cdA = orient(c, d, a);
  const cdB = orient(c, d, b);
  return abC * abD < 0 && cdA * cdB < 0;
}

function routeSegments(
  route: RawRoute,
): readonly (readonly [WorldDagRoutePoint, WorldDagRoutePoint])[] {
  const segments: Array<readonly [WorldDagRoutePoint, WorldDagRoutePoint]> = [];
  for (let index = 1; index < route.points.length; index += 1) {
    const source = route.points[index - 1];
    const target = route.points[index];
    if (source && target) segments.push(Object.freeze([source, target]));
  }
  return Object.freeze(segments);
}

function routingDemand(
  nodeIds: readonly WorldInstanceId[],
  edges: readonly LocalDagEdge[],
): ReadonlyMap<string, { readonly incoming: number; readonly outgoing: number }> {
  const demand = new Map<string, { incoming: number; outgoing: number }>(
    nodeIds.map((id) => [String(id), { incoming: 0, outgoing: 0 }]),
  );
  for (const edge of edges) {
    const source = demand.get(String(edge.sourceId));
    const target = demand.get(String(edge.targetId));
    if (source) demand.set(String(edge.sourceId), { ...source, outgoing: source.outgoing + 1 });
    if (target) demand.set(String(edge.targetId), { ...target, incoming: target.incoming + 1 });
  }
  return demand;
}

function routingAwareNodeSizes(
  nodeIds: readonly WorldInstanceId[],
  edges: readonly LocalDagEdge[],
  sizes: ReadonlyMap<string, readonly [number, number]>,
  orientation: WorldDagLayoutOrientation,
): ReadonlyMap<string, readonly [number, number]> {
  const demand = routingDemand(nodeIds, edges);
  return new Map(
    nodeIds.map((id) => {
      const key = String(id);
      const [width, height] = sizes.get(key) ?? [
        DAG_FALLBACK_NODE_SIZE_METERS,
        DAG_FALLBACK_NODE_SIZE_METERS,
      ];
      const ports = demand.get(key);
      const portCount = Math.max(ports?.incoming ?? 0, ports?.outgoing ?? 0);
      if (portCount <= 1) {
        return [key, Object.freeze([width, height]) as readonly [number, number]] as const;
      }

      const crossSize = orientation === "left-to-right" ? height : width;
      const pitch = Math.max(
        DAG_PORT_LANE_MIN_PITCH_METERS,
        Math.min(DAG_PORT_LANE_MAX_PITCH_METERS, crossSize * 0.35),
      );
      const expandedCross = crossSize + (portCount - 1) * pitch;
      return [
        key,
        orientation === "left-to-right"
          ? (Object.freeze([width, expandedCross]) as readonly [number, number])
          : (Object.freeze([expandedCross, height]) as readonly [number, number]),
      ] as const;
    }),
  );
}

function allocateRoutePorts(
  routes: readonly RawRoute[],
  targets: readonly RawTarget[],
  sizes: ReadonlyMap<string, readonly [number, number]>,
  orientation: WorldDagLayoutOrientation,
): readonly RawRoute[] {
  if (routes.length === 0) return routes;

  const targetById = new Map(targets.map((target) => [target.id, target] as const));
  const outgoing = new Map<string, RawRoute[]>();
  const incoming = new Map<string, RawRoute[]>();
  for (const route of routes) {
    const sourceKey = String(route.sourceId);
    const targetKey = String(route.targetId);
    const sourceGroup = outgoing.get(sourceKey);
    if (sourceGroup) sourceGroup.push(route);
    else outgoing.set(sourceKey, [route]);
    const targetGroup = incoming.get(targetKey);
    if (targetGroup) targetGroup.push(route);
    else incoming.set(targetKey, [route]);
  }

  const crossCoordinate = (target: RawTarget | undefined): number => {
    if (!target) return Number.POSITIVE_INFINITY;
    return orientation === "left-to-right" ? target.northMeters : target.eastMeters;
  };
  const pitchFor = (nodeId: string, count: number): number => {
    if (count <= 1) return 0;
    const [width, height] = sizes.get(nodeId) ?? [
      DAG_FALLBACK_NODE_SIZE_METERS,
      DAG_FALLBACK_NODE_SIZE_METERS,
    ];
    const crossSize = orientation === "left-to-right" ? height : width;
    return Math.max(
      DAG_PORT_LANE_MIN_PITCH_METERS,
      Math.min(DAG_PORT_LANE_MAX_PITCH_METERS, crossSize / (count + 1)),
    );
  };
  const sourceOffsets = new Map<RelationshipId, number>();
  const targetOffsets = new Map<RelationshipId, number>();

  for (const [sourceId, group] of outgoing) {
    group.sort(
      (left, right) =>
        crossCoordinate(targetById.get(String(left.targetId))) -
          crossCoordinate(targetById.get(String(right.targetId))) ||
        String(left.relationshipId).localeCompare(String(right.relationshipId)),
    );
    const pitch = pitchFor(sourceId, group.length);
    group.forEach((route, index) => {
      sourceOffsets.set(route.relationshipId, (index - (group.length - 1) / 2) * pitch);
    });
  }
  for (const [targetId, group] of incoming) {
    group.sort(
      (left, right) =>
        crossCoordinate(targetById.get(String(left.sourceId))) -
          crossCoordinate(targetById.get(String(right.sourceId))) ||
        String(left.relationshipId).localeCompare(String(right.relationshipId)),
    );
    const pitch = pitchFor(targetId, group.length);
    group.forEach((route, index) => {
      targetOffsets.set(route.relationshipId, (index - (group.length - 1) / 2) * pitch);
    });
  }

  return Object.freeze(
    routes.map((route) => {
      const sourceId = String(route.sourceId);
      const targetId = String(route.targetId);
      const sourceGroupCount = outgoing.get(sourceId)?.length ?? 0;
      const targetGroupCount = incoming.get(targetId)?.length ?? 0;
      if (sourceGroupCount <= 1 && targetGroupCount <= 1) return route;

      const source = targetById.get(sourceId);
      const target = targetById.get(targetId);
      if (!source || !target) return route;
      const [sourceWidth, sourceHeight] = sizes.get(sourceId) ?? [
        DAG_FALLBACK_NODE_SIZE_METERS,
        DAG_FALLBACK_NODE_SIZE_METERS,
      ];
      const [targetWidth, targetHeight] = sizes.get(targetId) ?? [
        DAG_FALLBACK_NODE_SIZE_METERS,
        DAG_FALLBACK_NODE_SIZE_METERS,
      ];
      const sourceHalfFlow = (orientation === "left-to-right" ? sourceWidth : sourceHeight) / 2;
      const targetHalfFlow = (orientation === "left-to-right" ? targetWidth : targetHeight) / 2;
      const flowDistance =
        orientation === "left-to-right"
          ? target.eastMeters - source.eastMeters
          : source.northMeters - target.northMeters;
      const clearFlow = flowDistance - sourceHalfFlow - targetHalfFlow;
      if (!(clearFlow > 2)) return route;

      const preferredStub = Math.max(
        DAG_PORT_STUB_MIN_METERS,
        Math.min(DAG_PORT_STUB_MAX_METERS, Math.min(sourceHalfFlow, targetHalfFlow) * 0.8),
      );
      const stub = Math.max(1, Math.min(preferredStub, clearFlow * 0.28));
      const sourceOffset = sourceOffsets.get(route.relationshipId) ?? 0;
      const targetOffset = targetOffsets.get(route.relationshipId) ?? 0;
      const sourcePort: WorldDagRoutePoint =
        orientation === "left-to-right"
          ? Object.freeze({
              eastMeters: source.eastMeters + sourceHalfFlow + stub,
              northMeters: source.northMeters + sourceOffset,
            })
          : Object.freeze({
              eastMeters: source.eastMeters + sourceOffset,
              northMeters: source.northMeters - sourceHalfFlow - stub,
            });
      const targetPort: WorldDagRoutePoint =
        orientation === "left-to-right"
          ? Object.freeze({
              eastMeters: target.eastMeters - targetHalfFlow - stub,
              northMeters: target.northMeters + targetOffset,
            })
          : Object.freeze({
              eastMeters: target.eastMeters + targetOffset,
              northMeters: target.northMeters + targetHalfFlow + stub,
            });

      const interior = route.points
        .slice(1, -1)
        .filter((point) =>
          orientation === "left-to-right"
            ? point.eastMeters > sourcePort.eastMeters + 1 &&
              point.eastMeters < targetPort.eastMeters - 1
            : point.northMeters < sourcePort.northMeters - 1 &&
              point.northMeters > targetPort.northMeters + 1,
        );
      return Object.freeze({
        ...route,
        points: Object.freeze([
          Object.freeze({ eastMeters: source.eastMeters, northMeters: source.northMeters }),
          sourcePort,
          ...interior,
          targetPort,
          Object.freeze({ eastMeters: target.eastMeters, northMeters: target.northMeters }),
        ]),
      });
    }),
  );
}

function candidateMetrics(
  targets: readonly RawTarget[],
  routes: readonly RawRoute[],
  previousTargets: ReadonlyMap<string, WorldDagLayoutTarget>,
): Pick<
  CandidateLayout,
  | "crossingCount"
  | "weightedCrossingCost"
  | "meanEdgeLengthMeters"
  | "minSeparationMeters"
  | "meanStableDisplacementMeters"
> {
  const segmentedRoutes = routes.map((route) => ({ route, segments: routeSegments(route) }));
  let totalLength = 0;
  let measuredRoutes = 0;
  let segmentCount = 0;

  for (const { segments } of segmentedRoutes) {
    if (segments.length === 0) continue;
    measuredRoutes += 1;
    segmentCount += segments.length;
    for (const [source, target] of segments) {
      totalLength += Math.hypot(
        target.eastMeters - source.eastMeters,
        target.northMeters - source.northMeters,
      );
    }
  }

  let crossingCount: number | null = 0;
  let weightedCrossingCost = 0;
  if (segmentCount > ROUTE_METRIC_MAX_SEGMENTS) {
    crossingCount = null;
  } else {
    for (let leftIndex = 0; leftIndex < segmentedRoutes.length; leftIndex += 1) {
      const left = segmentedRoutes[leftIndex];
      if (!left) continue;
      for (let rightIndex = leftIndex + 1; rightIndex < segmentedRoutes.length; rightIndex += 1) {
        const right = segmentedRoutes[rightIndex];
        if (
          !right ||
          left.route.sourceId === right.route.sourceId ||
          left.route.sourceId === right.route.targetId ||
          left.route.targetId === right.route.sourceId ||
          left.route.targetId === right.route.targetId
        ) {
          continue;
        }

        for (const [leftSource, leftTarget] of left.segments) {
          for (const [rightSource, rightTarget] of right.segments) {
            if (
              properSegmentIntersection(
                [leftSource.eastMeters, leftSource.northMeters],
                [leftTarget.eastMeters, leftTarget.northMeters],
                [rightSource.eastMeters, rightSource.northMeters],
                [rightTarget.eastMeters, rightTarget.northMeters],
              )
            ) {
              crossingCount += 1;
              weightedCrossingCost += left.route.importance * right.route.importance;
            }
          }
        }
      }
    }
  }

  let minSeparationMeters: number | null = targets.length <= 1 ? null : Number.POSITIVE_INFINITY;
  if (targets.length > PAIRWISE_METRIC_MAX_NODES) {
    minSeparationMeters = null;
  } else {
    for (let leftIndex = 0; leftIndex < targets.length; leftIndex += 1) {
      const left = targets[leftIndex];
      if (!left) continue;
      for (let rightIndex = leftIndex + 1; rightIndex < targets.length; rightIndex += 1) {
        const right = targets[rightIndex];
        if (!right) continue;
        minSeparationMeters = Math.min(
          minSeparationMeters ?? Number.POSITIVE_INFINITY,
          Math.hypot(right.eastMeters - left.eastMeters, right.northMeters - left.northMeters),
        );
      }
    }
    if (minSeparationMeters === Number.POSITIVE_INFINITY) minSeparationMeters = null;
  }

  let stableDisplacement = 0;
  let stableCount = 0;
  for (const target of targets) {
    const previous = previousTargets.get(target.id);
    if (!previous) continue;
    stableDisplacement += Math.hypot(
      target.eastMeters - previous.eastMeters,
      target.northMeters - previous.northMeters,
    );
    stableCount += 1;
  }

  return {
    crossingCount,
    weightedCrossingCost,
    meanEdgeLengthMeters: measuredRoutes > 0 ? totalLength / measuredRoutes : 0,
    minSeparationMeters,
    meanStableDisplacementMeters: stableCount > 0 ? stableDisplacement / stableCount : 0,
  };
}

function mirrorForStability(
  targets: readonly RawTarget[],
  routes: readonly RawRoute[],
  previousTargets: ReadonlyMap<string, WorldDagLayoutTarget>,
  orientation: WorldDagLayoutOrientation,
): { readonly targets: readonly RawTarget[]; readonly routes: readonly RawRoute[] } {
  let directCost = 0;
  let mirroredCost = 0;
  let comparisons = 0;

  const mirroredCoordinates = (
    eastMeters: number,
    northMeters: number,
  ): readonly [eastMeters: number, northMeters: number] =>
    orientation === "left-to-right"
      ? Object.freeze([eastMeters, -northMeters])
      : Object.freeze([-eastMeters, northMeters]);

  for (const target of targets) {
    const previous = previousTargets.get(target.id);
    if (!previous) continue;
    directCost +=
      (target.eastMeters - previous.eastMeters) ** 2 +
      (target.northMeters - previous.northMeters) ** 2;
    const [mirroredEast, mirroredNorth] = mirroredCoordinates(
      target.eastMeters,
      target.northMeters,
    );
    mirroredCost +=
      (mirroredEast - previous.eastMeters) ** 2 + (mirroredNorth - previous.northMeters) ** 2;
    comparisons += 1;
  }

  if (comparisons === 0 || directCost <= mirroredCost) {
    return { targets, routes };
  }

  return {
    targets: Object.freeze(
      targets.map((target) => {
        const [eastMeters, northMeters] = mirroredCoordinates(
          target.eastMeters,
          target.northMeters,
        );
        return Object.freeze({ ...target, eastMeters, northMeters });
      }),
    ),
    routes: Object.freeze(
      routes.map((route) =>
        Object.freeze({
          ...route,
          points: Object.freeze(
            route.points.map((point) => {
              const [eastMeters, northMeters] = mirroredCoordinates(
                point.eastMeters,
                point.northMeters,
              );
              return Object.freeze({ eastMeters, northMeters });
            }),
          ),
        }),
      ),
    ),
  };
}

function minimumNonOverlappingScale(
  targets: readonly RawTarget[],
  sizes: ReadonlyMap<string, readonly [number, number]>,
): number {
  if (targets.length > PAIRWISE_METRIC_MAX_NODES) return 1;

  let minimumScale = 0;
  for (let leftIndex = 0; leftIndex < targets.length; leftIndex += 1) {
    const left = targets[leftIndex];
    if (!left) continue;
    const [leftWidth, leftHeight] = sizes.get(left.id) ?? [
      DAG_FALLBACK_NODE_SIZE_METERS,
      DAG_FALLBACK_NODE_SIZE_METERS,
    ];

    for (let rightIndex = leftIndex + 1; rightIndex < targets.length; rightIndex += 1) {
      const right = targets[rightIndex];
      if (!right) continue;
      const [rightWidth, rightHeight] = sizes.get(right.id) ?? [
        DAG_FALLBACK_NODE_SIZE_METERS,
        DAG_FALLBACK_NODE_SIZE_METERS,
      ];
      const dx = Math.abs(right.eastMeters - left.eastMeters);
      const dy = Math.abs(right.northMeters - left.northMeters);
      const requiredX = (leftWidth + rightWidth) / 2;
      const requiredY = (leftHeight + rightHeight) / 2;
      const scaleX = dx > 0 ? requiredX / dx : Number.POSITIVE_INFINITY;
      const scaleY = dy > 0 ? requiredY / dy : Number.POSITIVE_INFINITY;
      minimumScale = Math.max(minimumScale, Math.min(scaleX, scaleY));
    }
  }

  return Math.min(1, minimumScale);
}

function scaledCandidate(
  candidate: Omit<
    CandidateLayout,
    | "crossingCount"
    | "weightedCrossingCost"
    | "meanEdgeLengthMeters"
    | "minSeparationMeters"
    | "meanStableDisplacementMeters"
  >,
  nodeCount: number,
  sizes: ReadonlyMap<string, readonly [number, number]>,
  previousTargets: ReadonlyMap<string, WorldDagLayoutTarget>,
  orientation: WorldDagLayoutOrientation,
): CandidateLayout {
  const maxRawRadius = candidate.targets.reduce(
    (radius, target) => Math.max(radius, Math.hypot(target.eastMeters, target.northMeters)),
    0,
  );
  const preferredTargetRadius =
    DAG_TARGET_BASE_RADIUS_METERS +
    Math.sqrt(Math.max(1, nodeCount)) * DAG_TARGET_RADIUS_PER_SQRT_NODE_METERS;
  const desiredScale =
    maxRawRadius > preferredTargetRadius && maxRawRadius > 0
      ? preferredTargetRadius / maxRawRadius
      : 1;
  const safeScale = minimumNonOverlappingScale(candidate.targets, sizes);
  // The preferred radius is only a density preference. If preserving rendered
  // node footprints needs a larger domain, keep the Sugiyama solution and let
  // geography act as the restoring constraint instead of dropping to force-only.
  const scale = Math.min(1, Math.max(desiredScale, safeScale));

  const targets =
    scale === 1
      ? candidate.targets
      : Object.freeze(
          candidate.targets.map((target) =>
            Object.freeze({
              ...target,
              eastMeters: target.eastMeters * scale,
              northMeters: target.northMeters * scale,
            }),
          ),
        );
  const routes =
    scale === 1
      ? candidate.routes
      : Object.freeze(
          candidate.routes.map((route) =>
            Object.freeze({
              ...route,
              points: Object.freeze(
                route.points.map((point) =>
                  Object.freeze({
                    eastMeters: point.eastMeters * scale,
                    northMeters: point.northMeters * scale,
                  }),
                ),
              ),
            }),
          ),
        );

  const stable = mirrorForStability(targets, routes, previousTargets, orientation);
  return Object.freeze({
    ...candidate,
    targets: stable.targets,
    routes: stable.routes,
    ...candidateMetrics(stable.targets, stable.routes, previousTargets),
  });
}

function candidateScore(candidate: CandidateLayout): number {
  if (candidate.targets.length === 0) return Number.POSITIVE_INFINITY;
  const crossings = candidate.crossingCount ?? 0;
  const aspect =
    Math.max(candidate.width, candidate.height) /
    Math.max(1, Math.min(candidate.width, candidate.height));
  return (
    crossings * 100_000 +
    candidate.weightedCrossingCost * 25_000 +
    candidate.meanEdgeLengthMeters +
    Math.max(0, aspect - 3) * 500 +
    candidate.meanStableDisplacementMeters * 0.5
  );
}

function priorOrderKey(
  previousTargets: ReadonlyMap<string, WorldDagLayoutTarget>,
  orientation: WorldDagLayoutOrientation,
): (slot: LayeredSlot) => number {
  const crossCoordinate = (target: WorldDagLayoutTarget | undefined): number => {
    if (!target) return Number.POSITIVE_INFINITY;
    // The layout orders nodes along its X axis. After a left-to-right rotation,
    // that axis maps to negative local north; otherwise it maps to local east.
    return orientation === "left-to-right" ? -target.northMeters : target.eastMeters;
  };
  return (slot) => {
    if (slot.kind === "node") return crossCoordinate(previousTargets.get(slot.id));
    const sourceValue = crossCoordinate(previousTargets.get(slot.source));
    const targetValue = crossCoordinate(previousTargets.get(slot.target));
    if (Number.isFinite(sourceValue) && Number.isFinite(targetValue)) {
      return (sourceValue + targetValue) / 2;
    }
    return Number.isFinite(sourceValue) ? sourceValue : targetValue;
  };
}

function curvedEdgePoints(
  points: readonly WorldDagRoutePoint[],
  orientation: WorldDagLayoutOrientation,
): readonly WorldDagRoutePoint[] {
  const source = points[0];
  const target = points.at(-1);
  if (!source || !target) return points;

  let controls = points;
  if (points.length === 2) {
    const east = target.eastMeters - source.eastMeters;
    const north = target.northMeters - source.northMeters;
    const distance = Math.hypot(east, north);
    const bend = Math.max(
      DAG_CURVED_EDGE_BEND_MIN_METERS,
      Math.min(DAG_CURVED_EDGE_BEND_MAX_METERS, distance * DAG_CURVED_EDGE_BEND_RATIO),
    );
    const midpoint = Object.freeze({
      eastMeters:
        (source.eastMeters + target.eastMeters) / 2 + (orientation === "top-to-bottom" ? bend : 0),
      northMeters:
        (source.northMeters + target.northMeters) / 2 +
        (orientation === "left-to-right" ? bend : 0),
    });
    controls = Object.freeze([source, midpoint, target]);
  }

  if (controls.length < 3) return controls;

  const smoothed: WorldDagRoutePoint[] = [controls[0] as WorldDagRoutePoint];
  for (let index = 0; index < controls.length - 1; index += 1) {
    const left = controls[index];
    const right = controls[index + 1];
    if (!left || !right) continue;
    smoothed.push(
      Object.freeze({
        eastMeters: left.eastMeters * 0.75 + right.eastMeters * 0.25,
        northMeters: left.northMeters * 0.75 + right.northMeters * 0.25,
      }),
      Object.freeze({
        eastMeters: left.eastMeters * 0.25 + right.eastMeters * 0.75,
        northMeters: left.northMeters * 0.25 + right.northMeters * 0.75,
      }),
    );
  }
  smoothed.push(controls.at(-1) as WorldDagRoutePoint);
  return Object.freeze(smoothed);
}

function applyEdgeStyle(
  routes: readonly RawRoute[],
  orientation: WorldDagLayoutOrientation,
  edgeStyle: WorldDagEdgeStyle,
): readonly RawRoute[] {
  if (edgeStyle === "routed" || edgeStyle === "curved") return routes;

  return Object.freeze(
    routes.map((route) => {
      const source = route.points[0];
      const target = route.points.at(-1);
      if (!source || !target) return route;

      if (edgeStyle === "straight") {
        return Object.freeze({
          ...route,
          points: Object.freeze([source, target]),
        });
      }

      const points: WorldDagRoutePoint[] =
        orientation === "left-to-right"
          ? [
              source,
              Object.freeze({
                eastMeters: (source.eastMeters + target.eastMeters) / 2,
                northMeters: source.northMeters,
              }),
              Object.freeze({
                eastMeters: (source.eastMeters + target.eastMeters) / 2,
                northMeters: target.northMeters,
              }),
              target,
            ]
          : [
              source,
              Object.freeze({
                eastMeters: source.eastMeters,
                northMeters: (source.northMeters + target.northMeters) / 2,
              }),
              Object.freeze({
                eastMeters: target.eastMeters,
                northMeters: (source.northMeters + target.northMeters) / 2,
              }),
              target,
            ];

      return Object.freeze({
        ...route,
        points: Object.freeze(
          points.filter(
            (point, index) =>
              index === 0 ||
              point.eastMeters !== points[index - 1]?.eastMeters ||
              point.northMeters !== points[index - 1]?.northMeters,
          ),
        ),
      });
    }),
  );
}

function runLayoutCandidate(
  name: string,
  nodeIds: readonly WorldInstanceId[],
  edges: readonly LocalDagEdge[],
  sizes: ReadonlyMap<string, readonly [number, number]>,
  gap: readonly [number, number],
  previousTargets: ReadonlyMap<string, WorldDagLayoutTarget>,
  orientation: WorldDagLayoutOrientation,
  layering: "longest" | "simplex",
  decross: "opt" | "two-layer",
  placeObstacles: readonly DagPlaceObstacle[] = Object.freeze([]),
  rootSize: readonly [number, number] = Object.freeze([1, 1]),
  algorithm: WorldDagLayoutAlgorithm = "sugiyama",
  coordinate: WorldDagCoordinateStrategy = "greedy",
  edgeStyle: WorldDagEdgeStyle = DEFAULT_WORLD_DAG_EDGE_STYLE,
): CandidateLayout {
  const rootId = "__lum-layout-root__";
  const indegree = new Map<WorldInstanceId, number>(nodeIds.map((id) => [id, 0] as const));
  for (const edge of edges) {
    indegree.set(edge.targetId, (indegree.get(edge.targetId) ?? 0) + 1);
  }

  const layoutSizes = new Map<string, readonly [number, number]>(
    routingAwareNodeSizes(nodeIds, edges, sizes, orientation),
  );
  layoutSizes.set(rootId, rootSize);
  for (const obstacle of placeObstacles) layoutSizes.set(obstacle.id, obstacle.size);
  const dagSizes = new Map(
    [...layoutSizes].map(
      ([id, [width, height]]) =>
        [
          id,
          orientation === "left-to-right"
            ? (Object.freeze([height, width]) as readonly [number, number])
            : (Object.freeze([width, height]) as readonly [number, number]),
        ] as const,
    ),
  );
  const dagGap =
    orientation === "left-to-right"
      ? (Object.freeze([gap[1], gap[0]]) as readonly [number, number])
      : gap;

  const links: Array<readonly [string, string, DagRelationshipData]> = [];
  if (placeObstacles.length === 0) {
    for (const id of nodeIds) {
      if ((indegree.get(id) ?? 0) === 0) links.push([rootId, String(id), null]);
    }
  } else {
    for (const obstacle of placeObstacles) {
      links.push([rootId, obstacle.id, null]);
      const members = obstacle.nodeIds.filter((id) => indegree.has(id));
      const roots = members.filter((id) => (indegree.get(id) ?? 0) === 0);
      const entryNodes =
        roots.length > 0
          ? roots
          : [...members]
              .sort(
                (left, right) =>
                  (indegree.get(left) ?? 0) - (indegree.get(right) ?? 0) ||
                  String(left).localeCompare(String(right)),
              )
              .slice(0, 1);
      for (const id of entryNodes) links.push([obstacle.id, String(id), null]);
    }
  }
  for (const edge of edges) {
    links.push([String(edge.sourceId), String(edge.targetId), edge.relationshipId]);
  }

  const dagLinks: LayeredLink<DagRelationshipData>[] = links.map(([source, target, data]) => ({
    source,
    target,
    data,
  }));
  const nodeSize = (id: string): readonly [number, number] => dagSizes.get(id) ?? [1, 1];
  const passes = nodeIds.length > 64 ? 8 : nodeIds.length > 24 ? 16 : 24;
  const priorOrder = priorOrderKey(previousTargets, orientation);

  let layoutResult: LayeredLayoutResult<DagRelationshipData>;
  const defaultPath = algorithm === "sugiyama" && layering === "longest" && coordinate === "greedy";
  if (defaultPath) {
    layoutResult = layoutLayeredDag(dagLinks, {
      gap: dagGap,
      nodeSize,
      decross: decross === "opt" ? "exact" : "two-layer",
      passes,
      priorOrder,
    });
  } else if (dagExpertModule) {
    const expert: WorldDagExpertOptions = {
      gap: dagGap,
      nodeSize,
      algorithm,
      layering,
      decross: decross === "opt" ? "exact" : "two-layer",
      coordinate,
      passes,
      priorOrder,
    };
    layoutResult = dagExpertModule.layoutWorldDagExpert(dagLinks, expert);
  } else {
    // The expert operators are still downloading: lay out with the default
    // path now. Hosts re-run the layout once the engine has loaded.
    dagExpertFallbacks += 1;
    void loadWorldDagExpertEngine();
    layoutResult = layoutLayeredDag(dagLinks, {
      gap: dagGap,
      nodeSize,
      decross: "two-layer",
      passes,
      priorOrder,
    });
  }
  const dimensions = { width: layoutResult.width, height: layoutResult.height };

  const graphNodeIds = layoutResult.nodeIds;
  const root = layoutResult.positions.get(rootId);
  if (!root) {
    return Object.freeze({
      name,
      targets: Object.freeze([]),
      routes: Object.freeze([]),
      width: orientation === "left-to-right" ? dimensions.height : dimensions.width,
      height: orientation === "left-to-right" ? dimensions.width : dimensions.height,
      crossingCount: 0,
      weightedCrossingCost: 0,
      meanEdgeLengthMeters: 0,
      minSeparationMeters: null,
      meanStableDisplacementMeters: 0,
    });
  }

  const toWorldCoordinates = (
    x: number,
    y: number,
  ): readonly [eastMeters: number, northMeters: number] => {
    const cross = x - root.x;
    const layer = y - root.y;
    return orientation === "left-to-right"
      ? Object.freeze([layer, -cross])
      : Object.freeze([cross, -layer]);
  };

  const targets = Object.freeze(
    graphNodeIds
      .map((id) => {
        const position = layoutResult.positions.get(id) as { x: number; y: number };
        const [eastMeters, northMeters] = toWorldCoordinates(position.x, position.y);
        return Object.freeze({
          id,
          eastMeters,
          northMeters,
        });
      })
      .sort((left, right) => left.id.localeCompare(right.id)),
  );

  const edgeByRelationship = new Map(
    edges.map((edge) => [String(edge.relationshipId), edge] as const),
  );
  const routes: RawRoute[] = [];
  for (const link of layoutResult.links) {
    const relationshipId = link.data;
    if (!relationshipId) continue;
    const semantic = edgeByRelationship.get(String(relationshipId));
    if (!semantic) continue;
    routes.push(
      Object.freeze({
        relationshipId,
        sourceId: semantic.sourceId,
        targetId: semantic.targetId,
        importance:
          Math.max(0.1, Math.min(1, semantic.temporalWeight)) * (semantic.retained ? 1.25 : 1),
        points: Object.freeze(
          link.points.map(([x, y]) => {
            const [eastMeters, northMeters] = toWorldCoordinates(x, y);
            return Object.freeze({ eastMeters, northMeters });
          }),
        ),
      }),
    );
  }

  const styledRoutes = applyEdgeStyle(routes, orientation, edgeStyle);
  // Straight routes connect the endpoints directly. Curved routes smooth
  // the port-aware geometry and keep parallel edges separated.
  const portRouted =
    edgeStyle === "straight"
      ? styledRoutes
      : allocateRoutePorts(styledRoutes, targets, layoutSizes, orientation);
  const presentationRoutes =
    edgeStyle === "curved"
      ? Object.freeze(
          portRouted.map((route) =>
            Object.freeze({
              ...route,
              points: curvedEdgePoints(route.points, orientation),
            }),
          ),
        )
      : portRouted;

  return scaledCandidate(
    {
      name,
      targets,
      routes: Object.freeze(
        [...presentationRoutes].sort((left, right) =>
          String(left.relationshipId).localeCompare(String(right.relationshipId)),
        ),
      ),
      width: orientation === "left-to-right" ? dimensions.height : dimensions.width,
      height: orientation === "left-to-right" ? dimensions.width : dimensions.height,
    },
    nodeIds.length + placeObstacles.length,
    layoutSizes,
    previousTargets,
    orientation,
  );
}

function stableAlgorithmName(name: string | undefined): string | null {
  if (!name) return null;
  return name.endsWith("-force-only") ? name.slice(0, -"-force-only".length) : name;
}

function preferPreviousCandidate(
  previousAlgorithm: string | undefined,
  candidates: readonly CandidateLayout[],
): CandidateLayout {
  const best = [...candidates].sort(
    (left, right) =>
      candidateScore(left) - candidateScore(right) || left.name.localeCompare(right.name),
  )[0];
  if (!best) {
    throw new Error("World DAG candidate selection requires at least one candidate.");
  }

  const priorName = stableAlgorithmName(previousAlgorithm);
  const prior = candidates.find((candidate) => candidate.name === priorName);
  if (!prior || prior.targets.length === 0) return best;

  return candidateScore(prior) <= candidateScore(best) * LAYOUT_HYSTERESIS_SCORE_RATIO
    ? prior
    : best;
}

function automaticLayoutAlgorithm(
  explicitAlgorithm: WorldDagLayoutAlgorithm | undefined,
  nodeCount: number,
  edgeCount: number,
): WorldDagLayoutAlgorithm {
  if (explicitAlgorithm) return explicitAlgorithm;
  return edgeCount >= DENSE_AUTO_MIN_EDGES &&
    edgeCount > Math.max(1, nodeCount) * DENSE_AUTO_EDGES_PER_NODE
    ? "zherebko"
    : "sugiyama";
}

function chooseCandidate(
  nodeIds: readonly WorldInstanceId[],
  edges: readonly LocalDagEdge[],
  sizes: ReadonlyMap<string, readonly [number, number]>,
  previousTargets: ReadonlyMap<string, WorldDagLayoutTarget>,
  orientation: WorldDagLayoutOrientation,
  algorithm: WorldDagLayoutAlgorithm = "sugiyama",
  strategy: WorldDagLayoutStrategy = "longest-auto-greedy",
  coordinate: WorldDagCoordinateStrategy = "greedy",
  edgeStyle: WorldDagEdgeStyle = DEFAULT_WORLD_DAG_EDGE_STYLE,
  previousAlgorithm?: string,
  placeObstacles: readonly DagPlaceObstacle[] = Object.freeze([]),
  rootSize: readonly [number, number] = Object.freeze([1, 1]),
): CandidateLayout {
  const gapSizes = new Map<string, readonly [number, number]>(sizes);
  for (const obstacle of placeObstacles) gapSizes.set(obstacle.id, obstacle.size);
  const gap = layoutGap(gapSizes);
  const previousName = stableAlgorithmName(previousAlgorithm);
  const run = (
    name: string,
    layering: "longest" | "simplex",
    decross: "opt" | "two-layer",
  ): CandidateLayout =>
    runLayoutCandidate(
      name,
      nodeIds,
      edges,
      sizes,
      gap,
      previousTargets,
      orientation,
      layering,
      decross,
      placeObstacles,
      rootSize,
      algorithm,
      coordinate,
      edgeStyle,
    );

  if (nodeIds.length === 0) {
    return Object.freeze({
      name: "sparse-force-only",
      targets: Object.freeze([]),
      routes: Object.freeze([]),
      width: 0,
      height: 0,
      crossingCount: null,
      weightedCrossingCost: 0,
      meanEdgeLengthMeters: 0,
      minSeparationMeters: null,
      meanStableDisplacementMeters: 0,
    });
  }

  if (algorithm !== "sugiyama") {
    return run(algorithm, "longest", "two-layer");
  }

  if (strategy === "longest-auto-greedy") {
    const candidates: CandidateLayout[] = [];
    if (nodeIds.length <= EXACT_DECROSS_MAX_NODES && edges.length <= EXACT_DECROSS_MAX_EDGES) {
      try {
        candidates.push(run("longest-opt-greedy", "longest", "opt"));
      } catch {
        // Exact decross is optional; the bounded two-layer pass is always available.
      }
    }
    candidates.push(run("longest-two-layer-greedy", "longest", "two-layer"));
    return preferPreviousCandidate(previousAlgorithm, candidates);
  }

  if (strategy !== "auto") {
    const explicit =
      strategy === "simplex-two-layer-greedy"
        ? { layering: "simplex" as const, decross: "two-layer" as const }
        : strategy === "longest-opt-greedy"
          ? { layering: "longest" as const, decross: "opt" as const }
          : { layering: "longest" as const, decross: "two-layer" as const };
    const boundedOpt =
      explicit.decross !== "opt" ||
      (nodeIds.length <= EXACT_DECROSS_MAX_NODES && edges.length <= EXACT_DECROSS_MAX_EDGES);
    if (boundedOpt) {
      try {
        return run(strategy, explicit.layering, explicit.decross);
      } catch {
        // Exact decross may reject pathological tiny graphs; fall through to
        // the bounded longest-path/two-layer operator fallback below.
      }
    }
    return run("longest-two-layer-greedy", "longest", "two-layer");
  }

  if (nodeIds.length <= EXACT_DECROSS_MAX_NODES && edges.length <= EXACT_DECROSS_MAX_EDGES) {
    const candidates: CandidateLayout[] = [];
    try {
      candidates.push(run("longest-opt-greedy", "longest", "opt"));
    } catch {
      // Exact decross can reject pathological tiny graphs; bounded heuristics remain available.
    }
    candidates.push(
      run("longest-two-layer-greedy", "longest", "two-layer"),
      run("simplex-two-layer-greedy", "simplex", "two-layer"),
    );
    return preferPreviousCandidate(previousAlgorithm, candidates);
  }

  const compareLayering =
    (nodeIds.length <= COMPARE_LAYERING_MAX_NODES && edges.length <= COMPARE_LAYERING_MAX_EDGES) ||
    ((previousName === "longest-two-layer-greedy" || previousName === "simplex-two-layer-greedy") &&
      nodeIds.length <= COMPARE_LAYERING_MAX_NODES + COMPARE_LAYERING_HYSTERESIS_NODES &&
      edges.length <= COMPARE_LAYERING_MAX_EDGES + COMPARE_LAYERING_HYSTERESIS_EDGES);

  if (compareLayering) {
    return preferPreviousCandidate(previousAlgorithm, [
      run("longest-two-layer-greedy", "longest", "two-layer"),
      run("simplex-two-layer-greedy", "simplex", "two-layer"),
    ]);
  }

  const previousUsedSimplexLayering = previousName === "simplex-two-layer-greedy";
  const useSimplexLayering =
    (nodeIds.length <= SIMPLEX_LAYER_MAX_NODES && edges.length <= SIMPLEX_LAYER_MAX_EDGES) ||
    (previousUsedSimplexLayering &&
      nodeIds.length <= SIMPLEX_LAYER_MAX_NODES + SIMPLEX_LAYER_HYSTERESIS_NODES &&
      edges.length <= SIMPLEX_LAYER_MAX_EDGES + SIMPLEX_LAYER_HYSTERESIS_EDGES);
  return run(
    useSimplexLayering ? "simplex-two-layer-greedy" : "longest-two-layer-greedy",
    useSimplexLayering ? "simplex" : "longest",
    "two-layer",
  );
}

function layoutPlace(
  placeId: PlaceId,
  instances: readonly ProjectedWorldInstance[],
  candidateEdges: readonly ProjectedWorldEdge[],
  options: WorldDagLayoutOptions,
  revision: number,
): PlaceLayoutCache["result"] {
  const placeOverride = options.placeOverrides?.get(placeId);
  const orientation = placeOverride?.orientation ?? options.orientation ?? "top-to-bottom";
  const explicitAlgorithm = placeOverride?.algorithm ?? options.algorithm;
  const strategy = placeOverride?.strategy ?? options.strategy ?? "longest-auto-greedy";
  const coordinate = placeOverride?.coordinate ?? options.coordinate ?? "greedy";
  const edgeStyle = placeOverride?.edgeStyle ?? options.edgeStyle ?? DEFAULT_WORLD_DAG_EDGE_STYLE;
  const reorganize = options.reorganize === true || options.reorganizePlaceId === placeId;
  const nodeIds = instances.map((instance) => instance.id);
  const nodeIdSet = new Set(nodeIds);
  const sizes = nodeSizeMap(nodeIds, options.nodeSizes);
  const placeSize = finitePositiveSize(options.placeSizes?.get(placeId));
  const edges = localAcyclicEdges(nodeIdSet, candidateEdges);
  const algorithm = automaticLayoutAlgorithm(explicitAlgorithm, nodeIds.length, edges.length);
  // Every entity sharing a geographic layout domain participates in D3 DAG
  // spacing. Semantic edges still determine hierarchy; isolated entities enter
  // as roots so they reserve real layout territory instead of becoming force-only
  // obstacles that can drift back through routed topology.
  const structuredNodeIds = nodeIds;
  const key = topologyKey(
    placeId,
    nodeIds,
    edges,
    sizes,
    placeSize,
    orientation,
    algorithm,
    strategy,
    coordinate,
    edgeStyle,
  );
  const cacheKey = String(placeId);
  const cached = placeCache.get(cacheKey);

  if (!reorganize && cached?.topologyKey === key) {
    placeCache.set(cacheKey, { ...cached, lastSeenRevision: revision });
    return cached.result;
  }

  const previousTargets = new Map(
    (reorganize ? [] : (cached?.result.targets ?? [])).map(
      (target) => [String(target.instanceId), target] as const,
    ),
  );
  const candidate = chooseCandidate(
    structuredNodeIds,
    edges,
    sizes,
    previousTargets,
    orientation,
    algorithm,
    strategy,
    coordinate,
    edgeStyle,
    reorganize ? undefined : cached?.result.metrics.algorithm,
    Object.freeze([]),
    placeSize,
  );
  const originalIds = new Map(nodeIds.map((id) => [String(id), id] as const));

  const targets = Object.freeze(
    candidate.targets
      .map((target): WorldDagLayoutTarget | null => {
        const instanceId = originalIds.get(target.id);
        if (!instanceId) return null;
        return Object.freeze({
          instanceId,
          placeId,
          eastMeters: target.eastMeters,
          northMeters: target.northMeters,
        });
      })
      .filter((target): target is WorldDagLayoutTarget => target !== null)
      .sort((left, right) => String(left.instanceId).localeCompare(String(right.instanceId))),
  );

  const routes = Object.freeze(
    candidate.routes
      .map((route) =>
        Object.freeze({
          relationshipId: route.relationshipId,
          placeId,
          sourceId: route.sourceId,
          targetId: route.targetId,
          points: route.points,
        }),
      )
      .sort((left, right) =>
        String(left.relationshipId).localeCompare(String(right.relationshipId)),
      ),
  );

  const result: PlaceLayoutCache["result"] = Object.freeze({
    targets,
    routes,
    metrics: Object.freeze({
      localEdgeCount: edges.length,
      routedEdgeCount: routes.length,
      crossingCount: candidate.crossingCount,
      meanEdgeLengthMeters: candidate.meanEdgeLengthMeters,
      minSeparationMeters: candidate.minSeparationMeters,
      meanStableDisplacementMeters: candidate.meanStableDisplacementMeters,
      algorithm: candidate.name,
      nodeCount: nodeIds.length,
    }),
  });
  placeCache.set(cacheKey, { topologyKey: key, result, lastSeenRevision: revision });
  return result;
}

function layoutNeighborhoodNodeIds(
  index: LayoutIndex,
  options: WorldDagLayoutOptions,
): ReadonlySet<WorldInstanceId> {
  const adjacency = new Map<WorldInstanceId, Set<WorldInstanceId>>();
  for (const edge of index.structuralEdges) {
    const source = adjacency.get(edge.sourceInstanceId);
    if (source) source.add(edge.targetInstanceId);
    else adjacency.set(edge.sourceInstanceId, new Set([edge.targetInstanceId]));

    const target = adjacency.get(edge.targetInstanceId);
    if (target) target.add(edge.sourceInstanceId);
    else adjacency.set(edge.targetInstanceId, new Set([edge.sourceInstanceId]));
  }

  const pending = [...index.crossPlaceInstanceIds];
  const places = [...index.instancesByPlace.entries()]
    .map(([placeId, instances]) => {
      const anchor = instances.map(primaryAnchor).find((candidate) => candidate !== null) ?? null;
      return anchor
        ? {
            placeId,
            instances,
            anchor,
            radiusMeters: placeNeighborhoodRadiusMeters(placeId, instances, options),
          }
        : null;
    })
    .filter(
      (
        entry,
      ): entry is {
        placeId: PlaceId;
        instances: readonly ProjectedWorldInstance[];
        anchor: SpatialAnchor;
        radiusMeters: number;
      } => entry !== null,
    );

  const orderedPlaces = [...places].sort(
    (left, right) =>
      left.anchor.latitude - right.anchor.latitude ||
      String(left.placeId).localeCompare(String(right.placeId)),
  );
  const maximumRadiusMeters = orderedPlaces.reduce(
    (radius, entry) => Math.max(radius, entry.radiusMeters),
    0,
  );
  for (let leftIndex = 0; leftIndex < orderedPlaces.length; leftIndex += 1) {
    const left = orderedPlaces[leftIndex];
    if (!left) continue;
    for (let rightIndex = leftIndex + 1; rightIndex < orderedPlaces.length; rightIndex += 1) {
      const right = orderedPlaces[rightIndex];
      if (!right) continue;
      const northSeparationMeters =
        radians(right.anchor.latitude - left.anchor.latitude) * DAG_EARTH_RADIUS_METERS;
      if (northSeparationMeters > left.radiusMeters + maximumRadiusMeters) break;
      if (
        anchorDistanceMeters(left.anchor, right.anchor) >
        left.radiusMeters + right.radiusMeters
      ) {
        continue;
      }
      pending.push(...left.instances.map((instance) => instance.id));
      pending.push(...right.instances.map((instance) => instance.id));
    }
  }

  const connected = new Set<WorldInstanceId>();
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined || connected.has(current)) continue;
    connected.add(current);
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!connected.has(neighbor)) pending.push(neighbor);
    }
  }
  return connected;
}

function crossPlaceTopologyKey(
  nodeIds: readonly WorldInstanceId[],
  edges: readonly LocalDagEdge[],
  sizes: ReadonlyMap<string, readonly [number, number]>,
  places: ReadonlyMap<WorldInstanceId, PlaceId>,
  placeSizes: ReadonlyMap<PlaceId, WorldDagLayoutNodeSize> | undefined,
  orientation: WorldDagLayoutOrientation,
  algorithm: WorldDagLayoutAlgorithm,
  strategy: WorldDagLayoutStrategy,
  coordinate: WorldDagCoordinateStrategy,
  edgeStyle: WorldDagEdgeStyle,
): string {
  const usedPlaces = [
    ...new Set(nodeIds.map((id) => places.get(id)).filter((id): id is PlaceId => id !== undefined)),
  ].sort((left, right) => String(left).localeCompare(String(right)));

  return JSON.stringify([
    "cross-place",
    orientation,
    algorithm,
    strategy,
    coordinate,
    edgeStyle,
    nodeIds.map((id) => {
      const [width, height] = sizes.get(String(id)) ?? [
        DAG_FALLBACK_NODE_SIZE_METERS,
        DAG_FALLBACK_NODE_SIZE_METERS,
      ];
      return [String(id), String(places.get(id) ?? ""), Math.round(width), Math.round(height)];
    }),
    usedPlaces.map((placeId) => {
      const [width, height] = finitePositiveSize(placeSizes?.get(placeId));
      return [String(placeId), Math.round(width), Math.round(height)];
    }),
    edges
      .map((edge) => [String(edge.relationshipId), String(edge.sourceId), String(edge.targetId)])
      .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
  ]);
}

function layoutCrossPlaceTopology(
  projection: WorldProjection,
  index: LayoutIndex,
  options: WorldDagLayoutOptions,
  revision: number,
): CrossPlaceLayoutCache | null {
  const selectedOverride =
    options.reorganizePlaceId === undefined
      ? undefined
      : options.placeOverrides?.get(options.reorganizePlaceId);
  const orientation = selectedOverride?.orientation ?? options.orientation ?? "top-to-bottom";
  const explicitAlgorithm = selectedOverride?.algorithm ?? options.algorithm;
  const strategy = selectedOverride?.strategy ?? options.strategy ?? "longest-auto-greedy";
  const coordinate = selectedOverride?.coordinate ?? options.coordinate ?? "greedy";
  const edgeStyle =
    selectedOverride?.edgeStyle ?? options.edgeStyle ?? DEFAULT_WORLD_DAG_EDGE_STYLE;
  const reorganize = options.reorganize === true || options.reorganizePlaceId !== undefined;
  const connectedIds = layoutNeighborhoodNodeIds(index, options);
  if (connectedIds.size === 0) {
    crossPlaceCache = null;
    return null;
  }

  const nodeIds = projection.instances
    .map((instance) => instance.id)
    .filter((id) => connectedIds.has(id) && index.primaryPlaceByInstance.has(id));
  if (nodeIds.length === 0) return null;

  const nodeIdSet = new Set(nodeIds);
  const candidateEdges = index.structuralEdges.filter(
    (edge) => nodeIdSet.has(edge.sourceInstanceId) && nodeIdSet.has(edge.targetInstanceId),
  );
  const edges = localAcyclicEdges(nodeIdSet, candidateEdges);
  const algorithm = automaticLayoutAlgorithm(explicitAlgorithm, nodeIds.length, edges.length);
  const sizes = nodeSizeMap(nodeIds, options.nodeSizes);
  const placeIds = [
    ...new Set(
      nodeIds
        .map((id) => index.primaryPlaceByInstance.get(id))
        .filter((id): id is PlaceId => id !== undefined),
    ),
  ].sort((left, right) => String(left).localeCompare(String(right)));
  const placeObstacles = Object.freeze(
    placeIds.map((placeId) =>
      Object.freeze({
        id: placeObstacleId(placeId),
        placeId,
        nodeIds: Object.freeze(
          nodeIds.filter((id) => index.primaryPlaceByInstance.get(id) === placeId),
        ),
        size: finitePositiveSize(options.placeSizes?.get(placeId)),
      }),
    ),
  );
  const key = crossPlaceTopologyKey(
    nodeIds,
    edges,
    sizes,
    index.primaryPlaceByInstance,
    options.placeSizes,
    orientation,
    algorithm,
    strategy,
    coordinate,
    edgeStyle,
  );

  if (!reorganize && crossPlaceCache?.topologyKey === key) {
    crossPlaceCache = { ...crossPlaceCache, lastSeenRevision: revision };
    return crossPlaceCache;
  }

  const previousTargets = new Map(
    (reorganize ? [] : (crossPlaceCache?.targets ?? [])).map(
      (target) => [String(target.instanceId), target] as const,
    ),
  );
  const candidate = chooseCandidate(
    nodeIds,
    edges,
    sizes,
    previousTargets,
    orientation,
    algorithm,
    strategy,
    coordinate,
    edgeStyle,
    reorganize ? undefined : crossPlaceCache?.algorithm,
    placeObstacles,
  );
  if (candidate.targets.length === 0) {
    crossPlaceCache = {
      topologyKey: key,
      targets: Object.freeze([]),
      routes: Object.freeze([]),
      algorithm: candidate.name,
      lastSeenRevision: revision,
    };
    return crossPlaceCache;
  }

  const rawById = new Map(candidate.targets.map((target) => [target.id, target] as const));
  const placeOrigins = new Map(
    placeObstacles.flatMap((obstacle) => {
      const origin = rawById.get(obstacle.id);
      return origin ? [[obstacle.placeId, origin] as const] : [];
    }),
  );

  const centeredTargets = Object.freeze(
    nodeIds.flatMap((instanceId) => {
      const raw = rawById.get(String(instanceId));
      const placeId = index.primaryPlaceByInstance.get(instanceId);
      const origin = placeId ? placeOrigins.get(placeId) : undefined;
      if (!raw || !placeId || !origin) return [];
      return [
        Object.freeze({
          instanceId,
          placeId,
          eastMeters: raw.eastMeters - origin.eastMeters,
          northMeters: raw.northMeters - origin.northMeters,
        }),
      ];
    }),
  );

  const centeredRoutes = Object.freeze(
    candidate.routes.flatMap((route): readonly WorldDagLayoutRoute[] => {
      const sourcePlace = index.primaryPlaceByInstance.get(route.sourceId);
      const targetPlace = index.primaryPlaceByInstance.get(route.targetId);
      if (!sourcePlace || sourcePlace !== targetPlace) return [];
      const origin = placeOrigins.get(sourcePlace);
      if (!origin) return [];
      return [
        Object.freeze({
          relationshipId: route.relationshipId,
          placeId: sourcePlace,
          sourceId: route.sourceId,
          targetId: route.targetId,
          points: Object.freeze(
            route.points.map((point) =>
              Object.freeze({
                eastMeters: point.eastMeters - origin.eastMeters,
                northMeters: point.northMeters - origin.northMeters,
              }),
            ),
          ),
        }),
      ];
    }),
  );

  crossPlaceCache = {
    topologyKey: key,
    targets: centeredTargets,
    routes: centeredRoutes,
    algorithm: candidate.name,
    lastSeenRevision: revision,
  };
  return crossPlaceCache;
}

function prunePlaceCache(revision: number): void {
  for (const [key, cached] of placeCache) {
    if (revision - cached.lastSeenRevision > DAG_CACHE_RETENTION_REVISIONS) {
      placeCache.delete(key);
    }
  }
}

/**
 * Derive deterministic, size-aware D3 DAG organization while keeping each
 * primary geographic anchor authoritative. Local-only neighborhoods are laid
 * out per place. Any connected component that crosses a place boundary is
 * additionally laid out as one structural DAG containing layout-only place
 * obstacles. Entity coordinates are measured from their corresponding place
 * obstacle so topology and decrossing can propagate through geography without
 * relocating authored anchors or promoting places into semantic graph nodes.
 */
export function createWorldDagLayout(
  projection: WorldProjection,
  options: WorldDagLayoutOptions = {},
): WorldDagLayoutResult {
  const revision = ++layoutRevision;
  const index = buildLayoutIndex(projection);
  const targets: WorldDagLayoutTarget[] = [];
  const routes: WorldDagLayoutRoute[] = [];
  const algorithms: Record<string, number> = {};

  let localEdgeCount = 0;
  let routedEdgeCount = 0;
  let totalCrossings = 0;
  let hasUnknownCrossings = false;
  let weightedEdgeLength = 0;
  let edgeLengthWeight = 0;
  let minSeparationMeters: number | null = null;
  let weightedStableDisplacement = 0;
  let stableNodeWeight = 0;

  for (const [placeId, instances] of [...index.instancesByPlace.entries()].sort(([left], [right]) =>
    String(left).localeCompare(String(right)),
  )) {
    const result = layoutPlace(
      placeId,
      instances,
      index.edgesByPlace.get(placeId) ?? Object.freeze([]),
      options,
      revision,
    );
    targets.push(...result.targets);
    routes.push(...result.routes);
    localEdgeCount += result.metrics.localEdgeCount;
    routedEdgeCount += result.metrics.routedEdgeCount;
    if (result.metrics.crossingCount === null) hasUnknownCrossings = true;
    else totalCrossings += result.metrics.crossingCount;
    weightedEdgeLength += result.metrics.meanEdgeLengthMeters * result.metrics.localEdgeCount;
    edgeLengthWeight += result.metrics.localEdgeCount;
    if (result.metrics.minSeparationMeters !== null) {
      minSeparationMeters =
        minSeparationMeters === null
          ? result.metrics.minSeparationMeters
          : Math.min(minSeparationMeters, result.metrics.minSeparationMeters);
    }
    weightedStableDisplacement +=
      result.metrics.meanStableDisplacementMeters * result.metrics.nodeCount;
    stableNodeWeight += result.metrics.nodeCount;
    algorithms[result.metrics.algorithm] = (algorithms[result.metrics.algorithm] ?? 0) + 1;
  }

  const crossPlace = layoutCrossPlaceTopology(projection, index, options, revision);
  if (crossPlace) {
    const crossTargetIds = new Set(crossPlace.targets.map((target) => target.instanceId));
    const crossRouteIds = new Set(crossPlace.routes.map((route) => route.relationshipId));
    for (let index = targets.length - 1; index >= 0; index -= 1) {
      const target = targets[index];
      if (target && crossTargetIds.has(target.instanceId)) targets.splice(index, 1);
    }
    for (let index = routes.length - 1; index >= 0; index -= 1) {
      const route = routes[index];
      if (
        route &&
        (crossTargetIds.has(route.sourceId) ||
          crossTargetIds.has(route.targetId) ||
          crossRouteIds.has(route.relationshipId))
      ) {
        routes.splice(index, 1);
      }
    }
    targets.push(...crossPlace.targets);
    routes.push(...crossPlace.routes);
    algorithms[`cross-place:${crossPlace.algorithm}`] =
      (algorithms[`cross-place:${crossPlace.algorithm}`] ?? 0) + 1;
  }

  prunePlaceCache(revision);
  if (
    crossPlaceCache &&
    revision - crossPlaceCache.lastSeenRevision > DAG_CACHE_RETENTION_REVISIONS
  ) {
    crossPlaceCache = null;
  }

  return Object.freeze({
    targets: Object.freeze(
      targets.sort((left, right) =>
        String(left.instanceId).localeCompare(String(right.instanceId)),
      ),
    ),
    routes: Object.freeze(
      routes.sort((left, right) =>
        String(left.relationshipId).localeCompare(String(right.relationshipId)),
      ),
    ),
    metrics: Object.freeze({
      placeCount: index.instancesByPlace.size,
      nodeCount: stableNodeWeight,
      localEdgeCount,
      routedEdgeCount,
      crossingCount: hasUnknownCrossings ? null : totalCrossings,
      meanEdgeLengthMeters: edgeLengthWeight > 0 ? weightedEdgeLength / edgeLengthWeight : 0,
      minSeparationMeters,
      meanStableDisplacementMeters:
        stableNodeWeight > 0 ? weightedStableDisplacement / stableNodeWeight : 0,
      algorithmCounts: Object.freeze({ ...algorithms }),
    }),
  });
}

/** Compatibility helper for call sites that only need node targets. */
export function createWorldDagLayoutTargets(
  projection: WorldProjection,
  options: WorldDagLayoutOptions = {},
): readonly WorldDagLayoutTarget[] {
  return createWorldDagLayout(projection, options).targets;
}
