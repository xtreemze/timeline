/**
 * Optional d3-dag operators for the layout inspector's expert choices:
 * simplex layering, simplex/quadratic/centred coordinates, optimal decrossing,
 * Zherebko and grid. The default chart path never imports this module; it is
 * loaded on demand by `loadWorldDagExpertEngine()` in `world-dag-layout.ts`.
 */
import {
  coordCenter,
  coordGreedy,
  coordQuad,
  coordSimplex,
  type Decross,
  decrossOpt,
  decrossTwoLayer,
  type GraphNode,
  graphConnect,
  grid,
  layeringLongestPath,
  layeringSimplex,
  sugiyama,
  zherebko,
} from "d3-dag";

import type {
  LayeredLayoutLink,
  LayeredLayoutOptions,
  LayeredLayoutResult,
  LayeredLink,
  LayeredSize,
  LayeredSlot,
} from "./layered-dag.ts";

export type WorldDagExpertAlgorithm = "sugiyama" | "zherebko" | "grid";
export type WorldDagExpertCoordinate = "greedy" | "simplex" | "quad" | "center";

export interface WorldDagExpertOptions extends Omit<LayeredLayoutOptions, "decross"> {
  readonly algorithm: WorldDagExpertAlgorithm;
  readonly layering: "longest" | "simplex";
  readonly decross: "two-layer" | "exact";
  readonly coordinate: WorldDagExpertCoordinate;
}

function priorOrderInitializer(
  priorOrder: (slot: LayeredSlot) => number,
): Decross<string, readonly unknown[]> {
  return (layers) => {
    const value = (node: (typeof layers)[number][number]): number => {
      const data = node.data;
      return data.role === "node"
        ? priorOrder({ kind: "node", id: String(data.node.data) })
        : priorOrder({
            kind: "link",
            source: String(data.link.source.data),
            target: String(data.link.target.data),
          });
    };
    for (const layer of layers) layer.sort((left, right) => value(left) - value(right));
  };
}

export function layoutWorldDagExpert<T>(
  links: readonly LayeredLink<T>[],
  options: WorldDagExpertOptions,
): LayeredLayoutResult<T> {
  const tuples = links.map((link): [string, string, T] => [link.source, link.target, link.data]);
  const graph = graphConnect()(tuples);
  const nodeSize = (node: GraphNode<string, [string, string, T]>): LayeredSize =>
    options.nodeSize(String(node.data));

  let dimensions: { readonly width: number; readonly height: number };
  if (options.algorithm === "zherebko") {
    dimensions = zherebko().nodeSize(nodeSize).gap(options.gap)(graph);
  } else if (options.algorithm === "grid") {
    dimensions = grid().nodeSize(nodeSize).gap(options.gap)(graph);
  } else {
    const defaults = decrossTwoLayer();
    const passes = options.passes ?? 24;
    const inits = options.priorOrder
      ? [priorOrderInitializer(options.priorOrder), ...defaults.inits()]
      : defaults.inits();
    const base = sugiyama()
      .layering(options.layering === "longest" ? layeringLongestPath() : layeringSimplex())
      .decross(
        options.decross === "exact" ? decrossOpt() : defaults.passes(passes).inits(inits as never),
      )
      .nodeSize(nodeSize)
      .gap(options.gap);
    const coordinate =
      options.coordinate === "simplex"
        ? coordSimplex()
        : options.coordinate === "quad"
          ? coordQuad()
          : options.coordinate === "center"
            ? coordCenter()
            : coordGreedy();
    dimensions = base.coord(coordinate)(graph);
  }

  const nodes = [...graph.nodes()];
  const positions = new Map(
    nodes.map((node) => [String(node.data), { x: node.x, y: node.y }] as const),
  );
  const result: LayeredLayoutLink<T>[] = [...graph.links()].map((link) => ({
    data: link.data[2],
    source: String(link.source.data),
    target: String(link.target.data),
    points: link.points.map(([x, y]) => [x, y] as const),
  }));
  return {
    width: dimensions.width,
    height: dimensions.height,
    positions,
    links: result,
    nodeIds: nodes.map((node) => String(node.data)),
  };
}
