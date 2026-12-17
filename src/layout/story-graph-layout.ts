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
  ({ readonly layout: "generations" } | { readonly layout: "radial"; readonly centerId: string });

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

export function scopeToStoryGraph<N extends StoryGraphNode, E extends StoryGraphEdge>(
  config: StoryGraphConfig,
  data: { nodes: N[]; edges: E[] },
): { nodes: N[]; edges: E[] } {
  const members = new Set(config.entityIds);
  const inScope = new Set(
    data.nodes.map((node) => String(node.id)).filter((id) => members.has(id)),
  );
  // A relation outside the visible time range is not part of the chart at that moment, so a member
  // appears only while at least one of its relations holds.
  const drawn = new Set([...config.descent, ...config.descentInverse, ...config.peer]);
  const edges = data.edges.filter(
    (edge) =>
      inScope.has(String(edge.start)) &&
      inScope.has(String(edge.end)) &&
      drawn.has(String(edge.label ?? "")) &&
      edge.temporalState !== "inactive",
  );
  if (config.layout === "radial") {
    const connected = new Set(edges.flatMap((edge) => [String(edge.start), String(edge.end)]));
    connected.add(config.centerId);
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

export function storyGraphPositions(
  config: StoryGraphConfig,
  data: { nodes: readonly StoryGraphNode[]; edges: readonly StoryGraphEdge[] },
): ReadonlyMap<string, GenerationPosition> {
  if (config.layout === "radial") {
    const visible = new Set(data.nodes.map((node) => String(node.id)));
    const members = config.entityIds.filter((id) => id !== config.centerId);
    const positions = new Map<string, GenerationPosition>();
    if (visible.has(config.centerId)) positions.set(config.centerId, { x: 0, y: 0, rank: 0 });
    const radius = Math.max(220, (members.length * 195) / (2 * Math.PI));
    members.forEach((id, index) => {
      if (!visible.has(id)) return;
      const angle = (2 * Math.PI * index) / members.length - Math.PI / 2;
      positions.set(id, { x: radius * Math.cos(angle), y: radius * Math.sin(angle), rank: 1 });
    });
    return positions;
  }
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
