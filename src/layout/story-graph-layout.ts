/**
 * Story-scoped graph layout.
 *
 * A story can opt into a structured graph (a family tree, an ownership chart)
 * through `extensions.graph`. The graph view then shows only that story's
 * entities and arranges them in generation rows. Which relationship predicates
 * mean "ancestor of", "descendant of" or "partner of" is declared by the story,
 * so the layout carries no domain vocabulary of its own.
 */
import {
  type GenerationLink,
  type GenerationPosition,
  layoutGenerations,
} from "./generation-layout.ts";

export interface StoryGraphConfig {
  readonly layout: "generations";
  readonly entityIds: readonly string[];
  /** Predicates whose subject is the ancestor (subject → object runs down the page). */
  readonly descent: readonly string[];
  /** Predicates whose object is the ancestor. */
  readonly descentInverse: readonly string[];
  /** Predicates joining two nodes of one generation. */
  readonly peer: readonly string[];
}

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
    ? [...new Set(value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0))]
    : [];
}

export function storyGraphConfig(story: unknown): StoryGraphConfig | null {
  const extensions = (story as { extensions?: unknown } | null)?.extensions;
  const graph = (extensions as { graph?: unknown } | null | undefined)?.graph as
    | Record<string, unknown>
    | null
    | undefined;
  if (!graph || typeof graph !== "object" || graph["layout"] !== "generations") return null;
  const entityIds = strings(graph["entityIds"]);
  if (!entityIds.length) return null;
  return {
    layout: "generations",
    entityIds,
    descent: strings(graph["descent"]),
    descentInverse: strings(graph["descentInverse"]),
    peer: strings(graph["peer"]),
  };
}

export function scopeToStoryGraph<N extends StoryGraphNode, E extends StoryGraphEdge>(
  config: StoryGraphConfig,
  data: { nodes: N[]; edges: E[] },
): { nodes: N[]; edges: E[] } {
  const members = new Set(config.entityIds);
  const inScope = new Set(
    data.nodes.map((node) => String(node.id)).filter((id) => members.has(id)),
  );
  // A relation outside the timeline window is not part of the chart at that moment, so a member
  // appears only while at least one of its relations holds.
  const drawn = new Set([...config.descent, ...config.descentInverse, ...config.peer]);
  const edges = data.edges.filter(
    (edge) =>
      inScope.has(String(edge.start)) &&
      inScope.has(String(edge.end)) &&
      drawn.has(String(edge.label ?? "")) &&
      edge.temporalState !== "inactive",
  );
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
