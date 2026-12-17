/** Screen-space marker separation for Cartesian hierarchy slots.
 * Automatic nodes keep their exact y coordinate (generation/level). Only x
 * can move, so no collision can reverse a parent/child relationship's rank.
 */
export interface StructureCollisionNode {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
}

export interface StructureCollisionPosition {
  readonly x: number;
  readonly y: number;
}

type TextAnchor = "start" | "middle" | "end";

interface LabelPlacement {
  readonly offset: readonly [number, number];
  readonly anchor: TextAnchor;
}

interface StructureLabel extends StructureCollisionNode, LabelPlacement {
  readonly width: number;
  readonly height: number;
  readonly priority: number;
}

interface LabelBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Use nearby free space for captions, reserving room for hubs and shared nodes first. */
export function placeStructureLabels(
  labels: readonly StructureLabel[],
  markers: readonly StructureCollisionNode[],
  viewport: LabelBounds,
): ReadonlyMap<string, LabelPlacement> {
  const occupied: LabelBounds[] = markers.map(({ x, y, radiusPx }) => ({
    left: x - radiusPx,
    top: y - radiusPx,
    right: x + radiusPx,
    bottom: y + radiusPx,
  }));
  const placed = new Map<string, LabelPlacement>();
  for (const label of [...labels].sort((a, b) => b.priority - a.priority)) {
    const gap = label.radiusPx + 10;
    const options: LabelPlacement[] = [
      label,
      { offset: [0, -gap], anchor: "middle" },
      { offset: [0, gap], anchor: "middle" },
      { offset: [-gap, 0], anchor: "end" },
      { offset: [gap, 0], anchor: "start" },
      { offset: [-gap, -gap], anchor: "end" },
      { offset: [gap, -gap], anchor: "start" },
      { offset: [-gap, gap], anchor: "end" },
      { offset: [gap, gap], anchor: "start" },
    ];
    if (label.priority >= 3) {
      for (const distance of [gap + 26, gap + 52, gap + 78]) {
        options.push(
          { offset: [0, distance], anchor: "middle" },
          { offset: [0, -distance], anchor: "middle" },
        );
      }
    }
    for (const { offset, anchor } of options) {
      const x = label.x + offset[0];
      const y = label.y + offset[1];
      const left = x - (anchor === "middle" ? label.width / 2 : anchor === "end" ? label.width : 0);
      const box = {
        left,
        right: left + label.width,
        top: y - label.height / 2,
        bottom: y + label.height / 2,
      };
      if (
        box.left < viewport.left ||
        box.right > viewport.right ||
        box.top < viewport.top ||
        box.bottom > viewport.bottom
      )
        continue;
      if (
        occupied.some(
          (other) =>
            box.left < other.right &&
            box.right > other.left &&
            box.top < other.bottom &&
            box.bottom > other.top,
        )
      )
        continue;
      occupied.push(box);
      placed.set(label.id, { offset, anchor });
      break;
    }
  }
  return placed;
}

const GAP_PX = 6;

/** Two disks on fixed rows only need the horizontal component of their clearance. */
function clearance(a: StructureCollisionNode, b: StructureCollisionNode, scale: number): number {
  const diameter = a.radiusPx + b.radiusPx + GAP_PX;
  const dy = (a.y - b.y) * scale;
  return Math.abs(dy) >= diameter ? 0 : Math.sqrt(diameter ** 2 - dy ** 2) / scale;
}

/**
 * Resolve all intersecting pairs with a deterministic horizontal ordering.
 * A forward and backward packing, averaged, distribute the displacement rather
 * than pushing the entire chart in one direction. With a held/dropped node,
 * pack outwards from that exact position instead. The input is never mutated.
 */
export function separateStructureNodes(
  nodes: readonly StructureCollisionNode[],
  zoom: number,
  pinnedId?: string,
): ReadonlyMap<string, StructureCollisionPosition> {
  const scale = 2 ** zoom;
  const sorted = [...nodes].sort((a, b) => a.x - b.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const pin = sorted.findIndex((node) => node.id === pinnedId);
  const x = sorted.map((node) => node.x);

  const packRight = (positions: number[], start: number) => {
    for (let i = start; i < sorted.length; i++) {
      for (let j = 0; j < i; j++) {
        const node = sorted[i];
        const neighbor = sorted[j];
        const current = positions[i];
        const previous = positions[j];
        if (!node || !neighbor || current === undefined || previous === undefined) continue;
        const gap = clearance(node, neighbor, scale);
        if (gap > 0) positions[i] = Math.max(current, previous + gap);
      }
    }
  };
  const packLeft = (positions: number[], start: number, end: number) => {
    for (let i = start; i >= 0; i--) {
      for (let j = i + 1; j <= end; j++) {
        const node = sorted[i];
        const neighbor = sorted[j];
        const current = positions[i];
        const next = positions[j];
        if (!node || !neighbor || current === undefined || next === undefined) continue;
        const gap = clearance(node, neighbor, scale);
        if (gap > 0) positions[i] = Math.min(current, next - gap);
      }
    }
  };

  if (pin >= 0) {
    packLeft(x, pin - 1, pin);
    packRight(x, pin + 1);
  } else {
    const left = [...x];
    packRight(x, 0);
    packLeft(left, sorted.length - 1, sorted.length - 1);
    // Each packing satisfies the same linear separation constraints. Their
    // average does too, while independently separated nodes remain unchanged.
    for (const [i, right] of x.entries()) {
      const other = left[i];
      if (other !== undefined) x[i] = (right + other) / 2;
    }
  }
  return new Map(sorted.map((node, i) => [node.id, { x: x[i] ?? node.x, y: node.y }]));
}
