/**
 * Story-scoped graph layout.
 *
 * A story can opt into a structured graph (a family tree, an ownership chart)
 * through `extensions.graph`. The graph view then shows only that story's
 * entities and arranges them in generation rows or around a named hub. Which relationship predicates
 * mean "ancestor of", "descendant of" or "partner of" is declared by the story,
 * so the layout carries no domain vocabulary of its own.
 */
import {
  type GenerationLink,
  type GenerationPosition,
  layoutGenerations,
} from "./generation-layout.ts";

interface StoryGraphScope {
  readonly entityIds: readonly string[];
  /** Predicates whose subject is the ancestor (subject → object runs down the page). */
  readonly descent: readonly string[];
  /** Predicates whose object is the ancestor. */
  readonly descentInverse: readonly string[];
  /** Predicates joining two nodes of one generation. */
  readonly peer: readonly string[];
}

export type StoryGraphConfig = StoryGraphScope &
  (
    | { readonly layout: "generations" }
    | {
        readonly layout: "radial";
        readonly centerId: string;
        /** Derived focus scope, never part of authored story configuration. */
        readonly relationshipIds?: readonly string[];
      }
  );

export type StructureGraphConfig =
  | StoryGraphConfig
  | {
      readonly layout: "comparison";
      readonly graphs: readonly StoryGraphConfig[];
    };

export interface StoryGraphNode {
  readonly id: string | number;
}

export interface StoryGraphEdge {
  readonly id: string | number;
  readonly start: string | number;
  readonly end: string | number;
  readonly label?: string;
  readonly temporalState?: string;
  readonly oriented?: boolean;
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? [
        ...new Set(
          value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0),
        ),
      ]
    : [];
}

export function storyGraphConfig(story: unknown): StoryGraphConfig | null {
  const extensions = (story as { extensions?: unknown } | null)?.extensions;
  const graph = (extensions as { graph?: unknown } | null | undefined)?.graph as
    | Record<string, unknown>
    | null
    | undefined;
  if (!graph || typeof graph !== "object") return null;
  const entityIds = strings(graph["entityIds"]);
  if (!entityIds.length) return null;
  const scope = {
    entityIds,
    descent: strings(graph["descent"]),
    descentInverse: strings(graph["descentInverse"]),
    peer: strings(graph["peer"]),
  };
  if (graph["layout"] === "generations") return { layout: "generations", ...scope };
  const centerId = graph["centerId"];
  if (
    graph["layout"] === "radial" &&
    typeof centerId === "string" &&
    entityIds.includes(centerId)
  ) {
    return { layout: "radial", ...scope, centerId };
  }
  return null;
}

interface FocusedRadialRelationship {
  readonly id: string | number;
  readonly subjectId: string | number;
  readonly objectId: string | number;
  readonly predicate: string;
  readonly itemIds?: readonly (string | number)[];
  readonly placeId?: string | number | null;
}

/**
 * Prefer topology when the focused records form a connected, geographically
 * local hub. Count distinct neighbours and unordered pairs, not repeated facts.
 * Use canonical action IDs to avoid importing unrelated edges between members.
 * A route or an intentional multi-place comparison always takes precedence.
 */
export function inferFocusedRadialGraph(input: {
  readonly occurrenceIds: readonly (string | number)[];
  readonly relationships: readonly FocusedRadialRelationship[];
  readonly placeIds?: readonly (string | number)[];
  readonly geographicPriority?: boolean;
}): StoryGraphConfig | null {
  if (input.geographicPriority) return null;
  const occurrenceIds = new Set(input.occurrenceIds.map(String));
  if (!occurrenceIds.size) return null;
  const represented = new Set<string>();
  const places = new Set((input.placeIds ?? []).map(String));
  const adjacency = new Map<string, Set<string>>();
  const relationshipIds = new Set<string>();
  const predicates = new Set<string>();
  const pairs = new Set<string>();
  for (const relationship of input.relationships) {
    const linked = (relationship.itemIds ?? []).map(String).filter((id) => occurrenceIds.has(id));
    if (!linked.length) continue;
    const a = String(relationship.subjectId);
    const b = String(relationship.objectId);
    if (a === b || !a || !b || !relationship.predicate) continue;
    for (const id of linked) represented.add(id);
    if (relationship.placeId != null) places.add(String(relationship.placeId));
    relationshipIds.add(String(relationship.id));
    predicates.add(relationship.predicate);
    pairs.add(JSON.stringify([a, b].sort()));
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      if (from === undefined || to === undefined) continue;
      const neighbours = adjacency.get(from) ?? new Set<string>();
      neighbours.add(to);
      adjacency.set(from, neighbours);
    }
  }
  if (places.size > 1 || represented.size !== occurrenceIds.size) return null;
  const ranked = [...adjacency].sort(
    ([a, left], [b, right]) => right.size - left.size || a.localeCompare(b),
  );
  const first = ranked[0];
  if (!first) return null;
  const [centerId, neighbours] = first;
  // A genuinely dominant centre must cover at least 80% of the distinct pairs
  // and participants. Ties and small two-spoke shapes are not meaningful hubs.
  if (
    neighbours.size < 3 ||
    neighbours.size === ranked[1]?.[1].size ||
    neighbours.size * 5 < pairs.size * 4 ||
    neighbours.size * 5 < (adjacency.size - 1) * 4
  )
    return null;
  const visited = new Set([centerId]);
  const queue = [centerId];
  for (const id of queue) {
    for (const neighbour of adjacency.get(id) ?? []) {
      if (visited.has(neighbour)) continue;
      visited.add(neighbour);
      queue.push(neighbour);
    }
  }
  if (visited.size !== adjacency.size) return null;
  return {
    layout: "radial",
    centerId,
    entityIds: [centerId, ...[...adjacency.keys()].filter((id) => id !== centerId).sort()],
    relationshipIds: [...relationshipIds].sort(),
    descent: [],
    descentInverse: [],
    peer: [...predicates].sort(),
  };
}

export function scopeToStoryGraph<N extends StoryGraphNode, E extends StoryGraphEdge>(
  config: StructureGraphConfig,
  data: { nodes: N[]; edges: E[] },
): { nodes: N[]; edges: E[] } {
  if (config.layout !== "comparison") return scopeStructure(config, data);
  const ids = new Set<string>();
  const edgeIds = new Set<string | number>();
  for (const graph of config.graphs) {
    const scoped = scopeStructure(graph, data, true);
    for (const node of scoped.nodes) ids.add(String(node.id));
    for (const edge of scoped.edges) edgeIds.add(edge.id);
  }
  return {
    nodes: data.nodes.filter((node) => ids.has(String(node.id))),
    edges: data.edges.filter((edge) => edgeIds.has(edge.id)),
  };
}

function scopeStructure<N extends StoryGraphNode, E extends StoryGraphEdge>(
  config: StoryGraphConfig,
  data: { nodes: N[]; edges: E[] },
  compare = false,
): { nodes: N[]; edges: E[] } {
  const members = new Set(config.entityIds);
  const inScope = new Set(
    data.nodes.map((node) => String(node.id)).filter((id) => members.has(id)),
  );
  // A relation outside the visible time range is not part of the chart at that moment, so a member
  // appears only while at least one of its relations holds.
  const drawn = new Set([...config.descent, ...config.descentInverse, ...config.peer]);
  const focusedIds =
    config.layout === "radial" && config.relationshipIds ? new Set(config.relationshipIds) : null;
  const edges = data.edges.filter(
    (edge) =>
      (!focusedIds || focusedIds.has(String(edge.id))) &&
      inScope.has(String(edge.start)) &&
      inScope.has(String(edge.end)) &&
      drawn.has(String(edge.label ?? "")) &&
      edge.temporalState !== "inactive",
  );
  if (config.layout === "radial" || compare) {
    const connected = new Set(edges.flatMap((edge) => [String(edge.start), String(edge.end)]));
    if (config.layout === "radial" && !focusedIds) connected.add(config.centerId);
    return { nodes: data.nodes.filter((node) => connected.has(String(node.id))), edges };
  }
  // One line per pair of nodes: the first declared relation (descent before inverse descent
  // before peer) wins, so a person who both owns and manages a firm is drawn once, at the owner level.
  const priority = [...config.descent, ...config.descentInverse, ...config.peer];
  const rank = (edge: E) => priority.indexOf(String(edge.label ?? ""));
  const byPair = new Map<string, E>();
  for (const edge of edges) {
    const key = [String(edge.start), String(edge.end)].sort().join("\u0000");
    const kept = byPair.get(key);
    if (!kept || rank(edge) < rank(kept)) byPair.set(key, edge);
  }
  const inverse = new Set(config.descentInverse);
  // Arrows run from the higher level (owner, parent, authority) to the lower one.
  const unique = [...byPair.values()].map((edge) =>
    inverse.has(String(edge.label ?? ""))
      ? ({ ...edge, start: edge.end, end: edge.start, oriented: true } as E)
      : edge,
  );
  const connected = new Set(unique.flatMap((edge) => [String(edge.start), String(edge.end)]));
  const nodes = data.nodes.filter((node) => connected.has(String(node.id)));
  return { nodes, edges: unique };
}

type StructureData = { nodes: readonly StoryGraphNode[]; edges: readonly StoryGraphEdge[] };

function radialPositions(ids: readonly string[], centerId: string) {
  const positions = new Map<string, GenerationPosition>();
  if (ids.includes(centerId)) positions.set(centerId, { x: 0, y: 0, rank: 0 });
  const members = ids.filter((id) => id !== centerId);
  const radius = Math.max(220, (members.length * 195) / (2 * Math.PI));
  members.forEach((id, index) => {
    const angle = (2 * Math.PI * index) / members.length - Math.PI / 2;
    positions.set(id, { x: radius * Math.cos(angle), y: radius * Math.sin(angle), rank: 1 });
  });
  return positions;
}

export function storyGraphPositions(
  config: StructureGraphConfig,
  data: StructureData,
): ReadonlyMap<string, GenerationPosition> {
  return storyGraphPlacement(config, data).positions;
}

export function storyGraphPlacement(config: StructureGraphConfig, data: StructureData) {
  const radialOrigins = new Map<string, { x: number; y: number }>();
  const visible = new Set(data.nodes.map((node) => String(node.id)));
  if (config.layout === "generations") {
    return { positions: generationPositions(config, data), radialOrigins, sharedIds: undefined };
  }
  if (config.layout === "radial") {
    const positions = radialPositions(config.entityIds, config.centerId);
    for (const id of positions.keys()) {
      if (visible.has(id)) radialOrigins.set(id, { x: 0, y: 0 });
      else positions.delete(id);
    }
    return { positions, radialOrigins, sharedIds: undefined };
  }

  // Authored membership reserves slots even while a member is out of the viewport.
  const counts = new Map<string, number>();
  for (const graph of config.graphs) {
    for (const id of graph.entityIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const shared = [...counts].flatMap(([id, count]) => (count > 1 ? [id] : []));
  const sharedColumns = Math.max(1, Math.ceil(shared.length / 8));
  const groups = config.graphs.map((graph) => {
    const ids = graph.entityIds.filter((id) => counts.get(id) === 1);
    if (graph.layout === "radial") {
      return { graph, positions: radialPositions(ids, graph.centerId), midY: 0 };
    }
    const scoped = scopeStructure(graph, { nodes: [...data.nodes], edges: [...data.edges] }, true);
    const all = generationPositions(graph, {
      nodes: graph.entityIds.map((id) => ({ id })),
      edges: scoped.edges,
    });
    const positions = new Map([...all].filter(([id]) => counts.get(id) === 1));
    const ys = [...positions.values()].map(({ y }) => y);
    return { graph, positions, midY: (Math.min(0, ...ys) + Math.max(0, ...ys)) / 2 };
  });
  const extent = Math.max(
    220,
    ...groups.flatMap(({ positions, midY }) =>
      [...positions.values()].map(({ x, y }) => Math.hypot(x, y - midY)),
    ),
  );
  const separation = extent + 125 + sharedColumns * 155;
  const positions = new Map<string, GenerationPosition>();
  groups.forEach(({ graph, positions: local, midY }, index) => {
    const angle = Math.PI + (2 * Math.PI * index) / groups.length;
    const radius =
      groups.length <= 2
        ? separation
        : Math.max(separation, extent / Math.sin(Math.PI / groups.length) + 155);
    const origin = {
      x: radius * Math.cos(angle),
      y: groups.length === 2 ? 0 : radius * Math.sin(angle),
    };
    for (const [id, point] of local) {
      if (!visible.has(id)) continue;
      positions.set(id, { ...point, x: point.x + origin.x, y: point.y + origin.y - midY });
      if (graph.layout === "radial") radialOrigins.set(id, origin);
    }
  });
  shared.forEach((id, index) => {
    if (!visible.has(id)) return;
    const row = Math.floor(index / sharedColumns);
    positions.set(id, {
      x: ((index % sharedColumns) - (sharedColumns - 1) / 2) * 195,
      y: (row - (Math.ceil(shared.length / sharedColumns) - 1) / 2) * 220,
      rank: 0,
    });
  });
  return { positions, radialOrigins, sharedIds: shared };
}

function generationPositions(
  config: StoryGraphConfig,
  data: StructureData,
): ReadonlyMap<string, GenerationPosition> {
  const descent = new Set(config.descent);
  const inverse = new Set(config.descentInverse);
  const peer = new Set(config.peer);
  const links: GenerationLink[] = [];
  for (const edge of data.edges) {
    const label = String(edge.label ?? "");
    const start = String(edge.start);
    const end = String(edge.end);
    if (descent.has(label)) links.push({ from: start, to: end, kind: "descent" });
    else if (inverse.has(label))
      links.push(
        edge.oriented
          ? { from: start, to: end, kind: "descent" }
          : { from: end, to: start, kind: "descent" },
      );
    else if (peer.has(label)) links.push({ from: start, to: end, kind: "peer" });
  }
  return layoutGenerations({
    nodeIds: data.nodes.map((node) => String(node.id)),
    links,
    levelGap: 170,
    nodeGap: 210,
  });
}

// The sign follows each edge's direction, so reciprocal edges use opposite physical lanes.
export function parallelStructureEdgeLanes(
  edges: readonly StoryGraphEdge[],
): ReadonlyMap<string | number, number> {
  const groups = new Map<string, StoryGraphEdge[]>();
  for (const edge of edges) {
    const pair = JSON.stringify([String(edge.start), String(edge.end)].sort());
    const group = groups.get(pair);
    if (group) group.push(edge);
    else groups.set(pair, [edge]);
  }
  const lanes = new Map<string | number, number>();
  for (const group of groups.values()) {
    group.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    group.forEach((edge, index) => {
      const direction = String(edge.start) <= String(edge.end) ? 1 : -1;
      const lane = index - (group.length - 1) / 2;
      lanes.set(edge.id, lane === 0 ? 0 : direction * lane);
    });
  }
  return lanes;
}
