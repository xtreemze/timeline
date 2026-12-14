/**
 * Generation rows for family trees and ownership charts.
 *
 * Pure geometry, no renderer types. Every node gets a rank (its generation) and
 * an x position; y is the rank times the level gap, so each generation lies on
 * one horizontal row with ancestors above descendants. "Peer" links (partners,
 * co-owners) share a row and sit side by side. Disconnected families are laid
 * out side by side. The result is deterministic for a given input order.
 */

export interface GenerationLink {
  readonly from: string;
  readonly to: string;
  /** "descent" runs from ancestor to descendant; "peer" joins two nodes of one generation. */
  readonly kind: "descent" | "peer";
}

export interface GenerationPosition {
  readonly x: number;
  readonly y: number;
  readonly rank: number;
}

export interface GenerationLayoutInput {
  readonly nodeIds: readonly string[];
  readonly links: readonly GenerationLink[];
  readonly levelGap?: number;
  readonly nodeGap?: number;
}

const DEFAULT_LEVEL_GAP = 160;
const DEFAULT_NODE_GAP = 140;

function dropBackEdges(
  nodeIds: readonly string[],
  children: ReadonlyMap<string, string[]>,
): ReadonlyMap<string, string[]> {
  const state = new Map<string, 0 | 1 | 2>();
  const kept = new Map<string, string[]>(nodeIds.map((id) => [id, []]));
  for (const start of nodeIds) {
    if (state.has(start)) continue;
    const stack: { id: string; next: number }[] = [{ id: start, next: 0 }];
    state.set(start, 1);
    while (stack.length) {
      const frame = stack[stack.length - 1];
      if (!frame) break;
      const list = children.get(frame.id) ?? [];
      if (frame.next >= list.length) {
        state.set(frame.id, 2);
        stack.pop();
        continue;
      }
      const child = list[frame.next];
      frame.next += 1;
      if (child === undefined) continue;
      if (state.get(child) === 1) continue;
      kept.get(frame.id)?.push(child);
      if (!state.has(child)) {
        state.set(child, 1);
        stack.push({ id: child, next: 0 });
      }
    }
  }
  return kept;
}

export function layoutGenerations(
  input: GenerationLayoutInput,
): ReadonlyMap<string, GenerationPosition> {
  const levelGap = input.levelGap ?? DEFAULT_LEVEL_GAP;
  const nodeGap = input.nodeGap ?? DEFAULT_NODE_GAP;
  const nodeIds = [...new Set(input.nodeIds)];
  const known = new Set(nodeIds);

  const rawChildren = new Map<string, string[]>(nodeIds.map((id) => [id, []]));
  const peers = new Map<string, string[]>(nodeIds.map((id) => [id, []]));
  for (const link of input.links) {
    if (!known.has(link.from) || !known.has(link.to) || link.from === link.to) continue;
    if (link.kind === "peer") {
      if (!peers.get(link.from)?.includes(link.to)) peers.get(link.from)?.push(link.to);
      if (!peers.get(link.to)?.includes(link.from)) peers.get(link.to)?.push(link.from);
    } else if (!rawChildren.get(link.from)?.includes(link.to)) {
      rawChildren.get(link.from)?.push(link.to);
    }
  }
  const children = dropBackEdges(nodeIds, rawChildren);
  const parents = new Map<string, string[]>(nodeIds.map((id) => [id, []]));
  for (const [parent, list] of children) for (const child of list) parents.get(child)?.push(parent);

  // Generation ranks: longest descent path, then partners are aligned to one row.
  const rank = new Map<string, number>(nodeIds.map((id) => [id, 0]));
  const pushDown = () => {
    let changed = true;
    let guard = nodeIds.length * nodeIds.length + 1;
    while (changed && guard-- > 0) {
      changed = false;
      for (const [parent, list] of children) {
        for (const child of list) {
          const wanted = (rank.get(parent) ?? 0) + 1;
          if ((rank.get(child) ?? 0) < wanted) {
            rank.set(child, wanted);
            changed = true;
          }
        }
      }
    }
  };
  pushDown();

  const pairs: [string, string][] = [];
  for (const id of nodeIds) {
    for (const other of peers.get(id) ?? []) {
      if (id < other) pairs.push([id, other]);
    }
  }
  // Partners where one side has parents anchor the row first; the other follows.
  const anchored = (pair: [string, string]) =>
    Number((parents.get(pair[0])?.length ?? 0) > 0 || (parents.get(pair[1])?.length ?? 0) > 0);
  pairs.sort((a, b) => anchored(b) - anchored(a));
  const locked = new Set<string>();
  for (const [a, b] of pairs) {
    const target = Math.max(rank.get(a) ?? 0, rank.get(b) ?? 0);
    const aFree = (parents.get(a)?.length ?? 0) === 0 && !locked.has(a);
    const bFree = (parents.get(b)?.length ?? 0) === 0 && !locked.has(b);
    // Moving a partner who has children drags their lineage down, so it only happens when the
    // other partner is anchored by ancestors of their own (a married-in parent).
    const aMovable = (children.get(a)?.length ?? 0) === 0 || (parents.get(b)?.length ?? 0) > 0;
    const bMovable = (children.get(b)?.length ?? 0) === 0 || (parents.get(a)?.length ?? 0) > 0;
    const move = (id: string) => {
      rank.set(id, target);
      locked.add(id);
    };
    if (aFree && bFree) {
      move(a);
      move(b);
    } else if (aFree && (rank.get(a) ?? 0) < target && aMovable) move(a);
    else if (bFree && (rank.get(b) ?? 0) < target && bMovable) move(b);
    else {
      locked.add(a);
      locked.add(b);
    }
    pushDown();
  }

  const units: string[][] = [];
  const unitOf = new Map<string, string[]>();

  // Horizontal order: depth-first over family units (a node plus its same-row partners).
  const placedX = new Map<string, number>();
  const cursor = new Map<string, number>();
  const rowCursor = (row: number) => cursor.get(String(row)) ?? 0;

  const visit = (id: string): void => {
    if (placedX.has(id)) return;
    const row = rank.get(id) ?? 0;
    const unit = [id];
    const queue = [id];
    while (queue.length) {
      const current = queue.shift() as string;
      for (const other of peers.get(current) ?? []) {
        if (placedX.has(other) || unit.includes(other) || (rank.get(other) ?? 0) !== row) continue;
        unit.push(other);
        queue.push(other);
      }
    }
    // Reserve the unit so a child that lists a partner as parent does not recurse into it.
    for (const member of unit) placedX.set(member, Number.NaN);
    const below: string[] = [];
    for (const member of unit) {
      for (const child of children.get(member) ?? []) {
        if (!placedX.has(child) && !below.includes(child)) below.push(child);
      }
    }
    for (const child of below) visit(child);
    const placedBelow = below.filter((child) => Number.isFinite(placedX.get(child) ?? Number.NaN));
    const width = (unit.length - 1) * nodeGap;
    let left = rowCursor(row);
    if (placedBelow.length) {
      const mean =
        placedBelow.reduce((sum, child) => sum + (placedX.get(child) as number), 0) /
        placedBelow.length;
      left = Math.max(left, mean - width / 2);
    }
    for (const [index, member] of unit.entries()) placedX.set(member, left + index * nodeGap);
    units.push(unit);
    for (const member of unit) unitOf.set(member, unit);
    cursor.set(String(row), left + width + nodeGap);
  };

  const roots = nodeIds.filter((id) => (parents.get(id)?.length ?? 0) === 0);
  for (const id of roots) visit(id);
  for (const id of nodeIds) visit(id);

  // A node with several parents (a company with many partners) is centred under all of them, with
  // its descendants moving along; each row is then pushed apart so nothing overlaps.
  const xOf = (id: string) => placedX.get(id) ?? 0;
  const descendantsOf = (unit: readonly string[]): Set<string> => {
    const found = new Set<string>(unit);
    const queue = [...unit];
    while (queue.length) {
      const current = queue.shift() as string;
      for (const child of children.get(current) ?? []) {
        if (found.has(child)) continue;
        found.add(child);
        for (const partner of unitOf.get(child) ?? [child]) {
          if (!found.has(partner)) {
            found.add(partner);
            queue.push(partner);
          }
        }
        queue.push(child);
      }
    }
    return found;
  };
  const byRank = [...units].sort(
    (a, b) => (rank.get(a[0] as string) ?? 0) - (rank.get(b[0] as string) ?? 0),
  );
  for (const unit of byRank) {
    const shared = unit.filter((member) => (parents.get(member)?.length ?? 0) > 1);
    if (!shared.length) continue;
    const wanted: number[] = [];
    for (const member of shared) {
      const sources = parents.get(member) ?? [];
      const mean = sources.reduce((sum, parent) => sum + xOf(parent), 0) / sources.length;
      wanted.push(mean - xOf(member));
    }
    const delta = wanted.reduce((sum, value) => sum + value, 0) / wanted.length;
    if (Math.abs(delta) < 1e-9) continue;
    for (const id of descendantsOf(unit)) placedX.set(id, xOf(id) + delta);
  }
  const rowsByRank = new Map<number, string[][]>();
  for (const unit of units) {
    const row = rank.get(unit[0] as string) ?? 0;
    rowsByRank.set(row, [...(rowsByRank.get(row) ?? []), unit]);
  }
  for (const row of [...rowsByRank.keys()].sort((a, b) => a - b)) {
    const ordered = (rowsByRank.get(row) ?? []).sort((a, b) => xOf(a[0] as string) - xOf(b[0] as string));
    let floor = Number.NEGATIVE_INFINITY;
    for (const unit of ordered) {
      const left = xOf(unit[0] as string);
      const shift = Math.max(0, floor - left);
      if (shift > 0) for (const member of unit) placedX.set(member, xOf(member) + shift);
      floor = xOf(unit[unit.length - 1] as string) + nodeGap;
    }
  }

  const result = new Map<string, GenerationPosition>();
  for (const id of nodeIds) {
    const row = rank.get(id) ?? 0;
    result.set(id, { x: placedX.get(id) ?? 0, y: row * levelGap, rank: row });
  }
  return result;
}
