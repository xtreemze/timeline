/**
 * Lūm-owned layered (Sugiyama-style) layout for the default chart path.
 *
 * Pipeline: longest-path layering from the sources, dummy nodes for edges that
 * span several layers, two-layer crossing reduction (median ordering with
 * adjacent-swap refinement, several initial orders, best result kept) or a
 * bounded exact search for tiny graphs, and greedy coordinate assignment.
 *
 * The behaviour follows the d3-dag defaults Lūm used before so existing charts
 * keep their shape. The optional LP/QP based operators (simplex layering and
 * coordinates, Zherebko, grid) live in `world-dag-expert.ts` and load on demand.
 */

export type LayeredSize = readonly [width: number, height: number];

export interface LayeredLink<T> {
  readonly source: string;
  readonly target: string;
  readonly data: T;
}

/**
 * Ordering hint for one slot in a layer. Slots are either real nodes or the
 * dummy nodes that carry a long edge across layers.
 */
export type LayeredSlot =
  | { readonly kind: "node"; readonly id: string }
  | { readonly kind: "link"; readonly source: string; readonly target: string };

export interface LayeredLayoutOptions {
  /** Horizontal and vertical gap between node boxes, in layout units. */
  readonly gap: LayeredSize;
  readonly nodeSize: (id: string) => LayeredSize;
  readonly decross: "two-layer" | "exact";
  /** Crossing-reduction sweeps; stops early once a sweep changes nothing. */
  readonly passes?: number;
  /** Sort key giving the previous accepted order, used as one starting order. */
  readonly priorOrder?: (slot: LayeredSlot) => number;
}

export interface LayeredLayoutLink<T> {
  readonly data: T;
  readonly source: string;
  readonly target: string;
  readonly points: readonly (readonly [number, number])[];
}

export interface LayeredLayoutResult<T> {
  readonly width: number;
  readonly height: number;
  readonly positions: ReadonlyMap<string, { readonly x: number; readonly y: number }>;
  readonly links: readonly LayeredLayoutLink<T>[];
  /** Node ids in first-appearance order. */
  readonly nodeIds: readonly string[];
}

interface SugiNode {
  readonly role: "node" | "link";
  readonly id: string;
  readonly source: string;
  readonly target: string;
  layer: number;
  x: number;
  y: number;
  readonly parents: SugiNode[];
  readonly children: SugiNode[];
}

const DEFAULT_PASSES = 24;
const EXACT_MAX_LAYER_NODES = 6;
const EXACT_MAX_TRANSITIONS = 600_000;

function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? sorted[middle]
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

function weightedMedian(indices: readonly number[]): number | undefined {
  const values = [...indices].sort((left, right) => left - right);
  if (values.length === 0) return undefined;
  if (values.length === 2) return ((values[0] as number) + (values[1] as number)) / 2;
  if (values.length % 2 === 0) {
    const index = values.length / 2;
    const first = values[0] as number;
    const left = values[index - 1] as number;
    const right = values[index] as number;
    const last = values[values.length - 1] as number;
    const leftDiff = left - first;
    const rightDiff = last - right;
    return (left * rightDiff + right * leftDiff) / (leftDiff + rightDiff);
  }
  return values[(values.length - 1) / 2];
}

function layerOrdering(layer: SugiNode[], positions: ReadonlyMap<SugiNode, number>): void {
  // Group by value and keep the incoming order inside a group so ties resolve
  // the way the layer already was.
  const groups = new Map<number, SugiNode[]>();
  for (const node of layer) {
    const value = positions.get(node);
    if (value === undefined) continue;
    const group = groups.get(value);
    if (group) group.push(node);
    else groups.set(value, [node]);
  }
  const ordered = [...groups.entries()]
    .sort(([left], [right]) => left - right)
    .flatMap(([, nodes]) => nodes);

  const indices = new Map(layer.map((node, index) => [node, index] as const));
  const unassigned = layer.filter((node) => positions.get(node) === undefined);
  const placements: number[] = new Array(unassigned.length).fill(0);

  // Recursively split the best placement of nodes without neighbours.
  const place = (unassignedStart: number, unassignedEnd: number, start: number, end: number) => {
    if (unassignedEnd <= unassignedStart) return;
    const mid = Math.floor((unassignedStart + unassignedEnd) / 2);
    const node = unassigned[mid] as SugiNode;
    const nodeIndex = indices.get(node) as number;
    let running = 0;
    let bestValue = 0;
    let bestOffset = 0;
    for (let offset = 0; offset < end - start; offset += 1) {
      running += (indices.get(ordered[start + offset] as SugiNode) as number) < nodeIndex ? -1 : 1;
      if (running < bestValue) {
        bestValue = running;
        bestOffset = offset + 1;
      }
    }
    const placement = start + bestOffset;
    placements[mid] = placement;
    place(unassignedStart, mid, start, placement);
    place(mid + 1, unassignedEnd, placement, end);
  };
  place(0, unassigned.length, 0, ordered.length);

  const result: SugiNode[] = [];
  let next = 0;
  for (let index = 0; index < ordered.length; index += 1) {
    while (next < unassigned.length && placements[next] === index) {
      result.push(unassigned[next++] as SugiNode);
    }
    result.push(ordered[index] as SugiNode);
  }
  while (next < unassigned.length && placements[next] === ordered.length) {
    result.push(unassigned[next++] as SugiNode);
  }
  for (let index = 0; index < result.length; index += 1) layer[index] = result[index] as SugiNode;
}

function medianOrder(top: SugiNode[], bottom: SugiNode[], topDown: boolean): void {
  const [reordered, reference] = topDown ? [bottom, top] : [top, bottom];
  const indices = new Map(reference.map((node, index) => [node, index] as const));
  const positions = new Map<SugiNode, number | undefined>();
  for (const node of reordered) {
    const own = indices.get(node);
    if (own !== undefined) {
      positions.set(node, own);
      continue;
    }
    const neighbours = topDown ? node.parents : node.children;
    positions.set(
      node,
      weightedMedian(neighbours.map((neighbour) => indices.get(neighbour) as number)),
    );
  }
  layerOrdering(reordered, positions as ReadonlyMap<SugiNode, number>);
}

function adjacentSwapRefine(top: SugiNode[], bottom: SugiNode[], topDown: boolean): void {
  const layer = topDown ? bottom : top;
  const stationary = topDown ? top : bottom;
  const indices = new Map(stationary.map((node, index) => [node, index] as const));
  const neighbours = (node: SugiNode) => (topDown ? node.parents : node.children);
  const cache = new Map<SugiNode, Map<SugiNode, number>>();
  const swapChange = (left: SugiNode, right: SugiNode): number => {
    const cached = cache.get(left)?.get(right);
    if (cached !== undefined) return cached;
    let delta = 0;
    for (const leftNeighbour of neighbours(left)) {
      const leftIndex = indices.get(leftNeighbour) as number;
      for (const rightNeighbour of neighbours(right)) {
        delta += Math.sign(leftIndex - (indices.get(rightNeighbour) as number));
      }
    }
    const record = (from: SugiNode, to: SugiNode, value: number) => {
      const entry = cache.get(from);
      if (entry) entry.set(to, value);
      else cache.set(from, new Map([[to, value]]));
    };
    record(left, right, delta);
    record(right, left, -delta);
    return delta;
  };

  const ranges: Array<readonly [number, number]> = [[0, layer.length]];
  while (ranges.length > 0) {
    const [start, end] = ranges.pop() as readonly [number, number];
    if (start >= end) continue;
    let max = 0;
    let at = end;
    for (let index = start; index < end - 1; index += 1) {
      const diff = swapChange(layer[index] as SugiNode, layer[index + 1] as SugiNode);
      if (diff > max) {
        max = diff;
        at = index;
      }
    }
    if (at !== end) {
      const held = layer[at + 1] as SugiNode;
      layer[at + 1] = layer[at] as SugiNode;
      layer[at] = held;
      ranges.push([start, at + 1], [at + 1, end]);
    }
  }
}

function countCrossings(layers: readonly (readonly SugiNode[])[]): number {
  let crossings = 0;
  for (let index = 0; index + 1 < layers.length; index += 1) {
    const top = layers[index] as readonly SugiNode[];
    const bottom = layers[index + 1] as readonly SugiNode[];
    const bottomIndex = new Map(bottom.map((node, position) => [node, position] as const));
    const tree = new Array<number>(bottom.length + 1).fill(0);
    let total = 0;
    for (const node of top) {
      const positions = node.children.map((child) => (bottomIndex.get(child) as number) + 1);
      for (const position of positions) {
        let atMost = 0;
        for (let cursor = position; cursor > 0; cursor -= cursor & -cursor) {
          atMost += tree[cursor] as number;
        }
        crossings += total - atMost;
      }
      for (const position of positions) {
        for (let cursor = position; cursor < tree.length; cursor += cursor & -cursor) {
          tree[cursor] = (tree[cursor] as number) + 1;
        }
        total += 1;
      }
    }
  }
  return crossings;
}

function depthFirstOrder(layers: SugiNode[][], topDown: boolean): void {
  const seen = new Set<SugiNode>();
  const order: SugiNode[] = [];
  const queue: SugiNode[] = [];
  if (topDown) {
    for (const layer of layers) {
      queue.push(
        ...layer
          .filter((node) => node.parents.length === 0)
          .sort((left, right) => right.children.length - left.children.length),
      );
    }
  } else {
    for (let index = layers.length - 1; index >= 0; index -= 1) {
      queue.push(
        ...(layers[index] as SugiNode[])
          .filter((node) => node.children.length === 0)
          .sort((left, right) => right.parents.length - left.parents.length),
      );
    }
  }
  while (queue.length > 0) {
    const node = queue.pop() as SugiNode;
    if (seen.has(node)) continue;
    seen.add(node);
    order.push(node);
    const next = topDown
      ? [...node.children].sort((left, right) => right.children.length - left.children.length)
      : [...node.parents].sort((left, right) => right.parents.length - left.parents.length);
    for (const neighbour of next) queue.push(neighbour);
  }
  for (const layer of layers) layer.length = 0;
  for (const entry of order) (layers[entry.layer] as SugiNode[]).push(entry);
}

function twoLayerDecross(
  layers: SugiNode[][],
  passes: number,
  priorOrder: ((slot: LayeredSlot) => number) | undefined,
): void {
  const reversed = layers.slice().reverse();
  let best = layers.map((layer) => layer.slice());
  let bestCrossings = countCrossings(layers);

  const inits: Array<() => void> = [];
  if (priorOrder) {
    inits.push(() => {
      const value = (node: SugiNode): number =>
        priorOrder(
          node.role === "node"
            ? { kind: "node", id: node.id }
            : { kind: "link", source: node.source, target: node.target },
        );
      for (const layer of layers) layer.sort((left, right) => value(left) - value(right));
    });
  }
  inits.push(
    () => depthFirstOrder(layers, true),
    () => depthFirstOrder(layers, false),
  );

  for (const init of inits) {
    init();
    let changed = true;
    for (let pass = 0; pass < passes && changed; pass += 1) {
      changed = false;
      for (let index = 0; index + 1 < layers.length; index += 1) {
        const top = layers[index] as SugiNode[];
        const bottom = layers[index + 1] as SugiNode[];
        const before = bottom.slice();
        medianOrder(top, bottom, true);
        adjacentSwapRefine(top, bottom, true);
        if (bottom.some((node, position) => before[position] !== node)) changed = true;
      }
      const downCrossings = countCrossings(layers);
      if (downCrossings < bestCrossings) {
        bestCrossings = downCrossings;
        best = layers.map((layer) => layer.slice());
      }
      for (let index = 0; index + 1 < reversed.length; index += 1) {
        const lower = reversed[index] as SugiNode[];
        const top = reversed[index + 1] as SugiNode[];
        const before = top.slice();
        medianOrder(top, lower, false);
        adjacentSwapRefine(top, lower, false);
        if (top.some((node, position) => before[position] !== node)) changed = true;
      }
      const upCrossings = countCrossings(layers);
      if (upCrossings < bestCrossings) {
        bestCrossings = upCrossings;
        best = layers.map((layer) => layer.slice());
      }
    }
  }
  layers.splice(0, layers.length, ...best);
}

function permutations<V>(items: readonly V[]): V[][] {
  const result: V[][] = [];
  const working = items.slice();
  const permute = (size: number) => {
    if (size <= 1) {
      result.push(working.slice());
      return;
    }
    for (let index = 0; index < size; index += 1) {
      permute(size - 1);
      const swapIndex = size % 2 === 0 ? index : 0;
      const held = working[swapIndex] as V;
      working[swapIndex] = working[size - 1] as V;
      working[size - 1] = held;
    }
  };
  permute(working.length);
  return result;
}

/**
 * Exact crossing minimisation for tiny graphs: a Viterbi search over whole-layer
 * permutations. Throws when a layer or the search is too large, so callers fall
 * back to the two-layer heuristic.
 */
function exactDecross(layers: SugiNode[][]): void {
  if (layers.some((layer) => layer.length > EXACT_MAX_LAYER_NODES)) {
    throw new Error("Exact crossing minimisation is limited to small layers.");
  }
  const candidates = layers.map((layer) => {
    const all = permutations(layer);
    // Keep the current order first so ties never reshuffle needlessly.
    const identity = all.findIndex((order) => order.every((node, index) => node === layer[index]));
    if (identity > 0) all.unshift(all.splice(identity, 1)[0] as SugiNode[]);
    return all;
  });
  for (let index = 0; index + 1 < candidates.length; index += 1) {
    const size =
      (candidates[index] as SugiNode[][]).length * (candidates[index + 1] as SugiNode[][]).length;
    if (size > EXACT_MAX_TRANSITIONS) throw new Error("Exact crossing search is too large.");
  }

  const pairCost = (top: readonly SugiNode[], bottom: readonly SugiNode[]): number => {
    const bottomIndex = new Map(bottom.map((node, position) => [node, position] as const));
    const edges: Array<readonly [number, number]> = [];
    top.forEach((node, topPosition) => {
      for (const child of node.children)
        edges.push([topPosition, bottomIndex.get(child) as number]);
    });
    let crossings = 0;
    for (let left = 0; left < edges.length; left += 1) {
      for (let right = left + 1; right < edges.length; right += 1) {
        const a = edges[left] as readonly [number, number];
        const b = edges[right] as readonly [number, number];
        if ((a[0] - b[0]) * (a[1] - b[1]) < 0) crossings += 1;
      }
    }
    return crossings;
  };

  let costs = (candidates[0] as SugiNode[][]).map(() => 0);
  const choices: number[][] = [];
  for (let index = 1; index < candidates.length; index += 1) {
    const previous = candidates[index - 1] as SugiNode[][];
    const current = candidates[index] as SugiNode[][];
    const nextCosts: number[] = [];
    const choice: number[] = [];
    for (const order of current) {
      let bestCost = Number.POSITIVE_INFINITY;
      let bestPrevious = 0;
      for (let previousIndex = 0; previousIndex < previous.length; previousIndex += 1) {
        const cost =
          (costs[previousIndex] as number) + pairCost(previous[previousIndex] as SugiNode[], order);
        if (cost < bestCost) {
          bestCost = cost;
          bestPrevious = previousIndex;
        }
      }
      nextCosts.push(bestCost);
      choice.push(bestPrevious);
    }
    costs = nextCosts;
    choices.push(choice);
  }
  let cursor = costs.reduce(
    (best, cost, index) => (cost < (costs[best] as number) ? index : best),
    0,
  );
  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const order = (candidates[index] as SugiNode[][])[cursor] as SugiNode[];
    layers[index] = order.slice();
    if (index > 0) cursor = (choices[index - 1] as number[])[cursor] as number;
  }
}

function assignCoordinates(
  layers: readonly (readonly SugiNode[])[],
  separation: (left: SugiNode | undefined, right: SugiNode | undefined) => number,
): number {
  const ordered = layers.map((layer) => layer as SugiNode[]);

  const space = (layer: SugiNode[]): void => {
    let last = layer[layer.length - 1] as SugiNode;
    let lastX = last.x;
    const after: number[] = [lastX];
    for (let index = layer.length - 2; index >= 0; index -= 1) {
      const node = layer[index] as SugiNode;
      const next = Math.min(node.x, lastX - separation(node, last));
      after.push(next);
      last = node;
      lastX = next;
    }
    after.reverse();
    last = layer[0] as SugiNode;
    lastX = last.x;
    last.x = (lastX + (after[0] as number)) / 2;
    for (let index = 1; index < layer.length; index += 1) {
      const node = layer[index] as SugiNode;
      const next = Math.max(node.x, lastX + separation(last, node));
      node.x = (next + (after[index] as number)) / 2;
      last = node;
      lastX = next;
    }
  };

  const assign = (layer: SugiNode[], ancestors: (node: SugiNode) => SugiNode[]): void => {
    for (const node of layer) {
      const value = median(ancestors(node).map((ancestor) => ancestor.x));
      if (value !== undefined) node.x = value;
    }
  };

  const straighten = (layer: SugiNode[], ancestors: (node: SugiNode) => SugiNode[]): void => {
    for (const node of layer) {
      const ancestor = ancestors(node)[0];
      if (ancestor && node.role === "link" && ancestor.role === "link") node.x = ancestor.x;
    }
  };

  const parentsOf = (node: SugiNode) => node.parents;
  const childrenOf = (node: SugiNode) => node.children;
  const downward = () => {
    for (let index = 1; index < ordered.length; index += 1) {
      assign(ordered[index] as SugiNode[], parentsOf);
      space(ordered[index] as SugiNode[]);
    }
  };

  for (const layer of ordered) for (const node of layer) node.x = 0;
  for (const layer of ordered) space(layer);
  downward();
  for (let index = ordered.length - 2; index >= 0; index -= 1) {
    assign(ordered[index] as SugiNode[], childrenOf);
    space(ordered[index] as SugiNode[]);
  }

  for (let round = 0; round < ordered.length; round += 1) {
    const snapshot = ordered.map((layer) => layer.map((node) => node.x));
    for (let index = 1; index < ordered.length; index += 1) {
      straighten(ordered[index] as SugiNode[], parentsOf);
      space(ordered[index] as SugiNode[]);
    }
    for (let index = ordered.length - 2; index >= 0; index -= 1) {
      straighten(ordered[index] as SugiNode[], childrenOf);
      space(ordered[index] as SugiNode[]);
    }
    const unchanged = ordered.every((layer, layerIndex) =>
      layer.every((node, position) => (snapshot[layerIndex] as number[])[position] === node.x),
    );
    if (unchanged) break;
  }

  let start = Number.POSITIVE_INFINITY;
  let finish = Number.NEGATIVE_INFINITY;
  for (const layer of ordered) {
    const first = layer[0] as SugiNode;
    const last = layer[layer.length - 1] as SugiNode;
    start = Math.min(start, first.x - separation(undefined, first));
    finish = Math.max(finish, last.x + separation(last, undefined));
  }
  for (const layer of ordered) for (const node of layer) node.x -= start;
  return finish - start;
}

/**
 * Lays out a directed acyclic graph given as links, creating nodes in order of
 * first appearance. Throws on cycles; callers break cycles first.
 */
export function layoutLayeredDag<T>(
  links: readonly LayeredLink<T>[],
  options: LayeredLayoutOptions,
): LayeredLayoutResult<T> {
  const nodeIds: string[] = [];
  const known = new Set<string>();
  const childMap = new Map<string, Map<string, true>>();
  const parentMap = new Map<string, Map<string, true>>();
  const touch = (id: string) => {
    if (known.has(id)) return;
    known.add(id);
    nodeIds.push(id);
    childMap.set(id, new Map());
    parentMap.set(id, new Map());
  };
  for (const link of links) {
    touch(link.source);
    touch(link.target);
    if (link.source === link.target) continue;
    childMap.get(link.source)?.set(link.target, true);
    parentMap.get(link.target)?.set(link.source, true);
  }
  if (nodeIds.length === 0) {
    return { width: 0, height: 0, positions: new Map(), links: [], nodeIds };
  }

  // Longest-path layering: sources on layer zero, every node one past its
  // deepest parent.
  const indegree = new Map(nodeIds.map((id) => [id, parentMap.get(id)?.size ?? 0] as const));
  const layerOf = new Map<string, number>();
  const queue = nodeIds.filter((id) => (indegree.get(id) ?? 0) === 0);
  for (const id of queue) layerOf.set(id, 0);
  let processed = 0;
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const id = queue[cursor] as string;
    processed += 1;
    for (const child of childMap.get(id)?.keys() ?? []) {
      layerOf.set(child, Math.max(layerOf.get(child) ?? 0, (layerOf.get(id) ?? 0) + 1));
      const remaining = (indegree.get(child) ?? 0) - 1;
      indegree.set(child, remaining);
      if (remaining === 0) queue.push(child);
    }
  }
  if (processed !== nodeIds.length) throw new Error("Layered layout requires an acyclic graph.");
  const layerCount = Math.max(...layerOf.values()) + 1;

  // Sugify: one slot per real node, one dummy per crossed layer on long links.
  const sugi = new Map<string, SugiNode>();
  for (const id of nodeIds) {
    sugi.set(id, {
      role: "node",
      id,
      source: id,
      target: id,
      layer: layerOf.get(id) as number,
      x: 0,
      y: 0,
      parents: [],
      children: [],
    });
  }
  const dummies: SugiNode[] = [];
  const chains = new Map<string, SugiNode[]>();
  for (const id of nodeIds) {
    for (const child of childMap.get(id)?.keys() ?? []) {
      const from = sugi.get(id) as SugiNode;
      const to = sugi.get(child) as SugiNode;
      const chain: SugiNode[] = [];
      let last = from;
      for (let layer = from.layer + 1; layer < to.layer; layer += 1) {
        const dummy: SugiNode = {
          role: "link",
          id: `${id}\u0000${child}\u0000${layer}`,
          source: id,
          target: child,
          layer,
          x: 0,
          y: 0,
          parents: [],
          children: [],
        };
        dummies.push(dummy);
        chain.push(dummy);
        last.children.push(dummy);
        dummy.parents.push(last);
        last = dummy;
      }
      last.children.push(to);
      to.parents.push(last);
      chains.set(`${id}\u0000${child}`, chain);
    }
  }
  const layers: SugiNode[][] = Array.from({ length: layerCount }, () => []);
  for (const node of [...sugi.values(), ...dummies]) (layers[node.layer] as SugiNode[]).push(node);

  // Vertical placement: each layer is as tall as its tallest real node.
  const [gapX, gapY] = options.gap;
  let height = -gapY;
  for (const layer of layers) {
    height += gapY;
    let layerHeight = -gapY;
    for (const node of layer) {
      if (node.role === "node") layerHeight = Math.max(layerHeight, options.nodeSize(node.id)[1]);
    }
    const y = height + layerHeight / 2;
    for (const node of layer) node.y = y;
    height += layerHeight;
  }

  if (options.decross === "exact") exactDecross(layers);
  else twoLayerDecross(layers, options.passes ?? DEFAULT_PASSES, options.priorOrder);

  const half = (node: SugiNode | undefined): number =>
    node && node.role === "node" ? options.nodeSize(node.id)[0] / 2 : 0;
  const separation = (left: SugiNode | undefined, right: SugiNode | undefined): number => {
    const base = half(left) + half(right);
    return left && right ? base + gapX : base;
  };
  const width = assignCoordinates(layers, separation);

  const positions = new Map<string, { x: number; y: number }>();
  for (const id of nodeIds) {
    const node = sugi.get(id) as SugiNode;
    positions.set(id, { x: node.x, y: node.y });
  }
  const result: LayeredLayoutLink<T>[] = links.map((link) => {
    const source = positions.get(link.source) as { x: number; y: number };
    const target = positions.get(link.target) as { x: number; y: number };
    if (link.source === link.target) {
      return { data: link.data, source: link.source, target: link.target, points: [] };
    }
    const chain = chains.get(`${link.source}\u0000${link.target}`) ?? [];
    return {
      data: link.data,
      source: link.source,
      target: link.target,
      points: [
        [source.x, source.y] as const,
        ...chain.map((dummy) => [dummy.x, dummy.y] as const),
        [target.x, target.y] as const,
      ],
    };
  });
  return { width, height, positions, links: result, nodeIds };
}
