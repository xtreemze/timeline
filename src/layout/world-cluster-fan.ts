/**
 * Several group markers can sit on one spot (one place holding many sub-groups).
 * Drawn on top of each other they read as a single ring with a jumble of
 * numbers. This lays them out as separate markers: the largest stays on the
 * spot and the others take a ring around it, far enough out that no two touch.
 * Pure; works in screen pixels.
 */

export interface WorldFanMarker {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** Sort key: larger groups stay closest to the spot. */
  readonly weight: number;
}

export interface WorldFanPosition {
  readonly x: number;
  readonly y: number;
}

/**
 * Markers that touch or overlap belong to one spot. Returns each spot of two
 * or more markers, heaviest first (the one that keeps the true place).
 */
export function sharedSpots(
  markers: readonly WorldFanMarker[],
  gapPx: number,
): readonly (readonly WorldFanMarker[])[] {
  const count = markers.length;
  const parent = markers.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root] as number;
    return root;
  };
  for (let i = 0; i < count; i += 1) {
    for (let j = i + 1; j < count; j += 1) {
      const a = markers[i] as WorldFanMarker;
      const b = markers[j] as WorldFanMarker;
      if (Math.hypot(a.x - b.x, a.y - b.y) < a.radius + b.radius + gapPx) {
        parent[find(i)] = find(j);
      }
    }
  }
  const sets = new Map<number, WorldFanMarker[]>();
  markers.forEach((marker, index) => {
    const root = find(index);
    const list = sets.get(root);
    if (list) list.push(marker);
    else sets.set(root, [marker]);
  });
  const spots: WorldFanMarker[][] = [];
  for (const set of sets.values()) {
    if (set.length < 2) continue;
    set.sort((a, b) => b.weight - a.weight || (a.id < b.id ? -1 : 1));
    spots.push(set);
  }
  return spots;
}

export interface WorldFanOptions {
  /**
   * Keep a clear circle of this radius around the spot: every group moves out
   * onto the ring, so single markers that belong to the spot have room in the
   * middle. Without it the largest group stays on the spot.
   */
  readonly hubPx?: number;
}

export function fanSharedMarkers(
  markers: readonly WorldFanMarker[],
  gapPx: number,
  options: WorldFanOptions = {},
): ReadonlyMap<string, WorldFanPosition> {
  const result = new Map<string, WorldFanPosition>();
  const hub = options.hubPx;
  for (const set of sharedSpots(markers, gapPx)) {
    const centre = set[0] as WorldFanMarker;
    const around = hub === undefined ? set.slice(1) : set;
    const widest = around.reduce((radius, marker) => Math.max(radius, marker.radius), 0);
    const ring = Math.max(
      (hub === undefined ? centre.radius : hub) + widest + gapPx,
      ((2 * widest + gapPx) * around.length) / (2 * Math.PI),
    );
    around.forEach((marker, index) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / around.length;
      result.set(marker.id, {
        x: centre.x + Math.cos(angle) * ring,
        y: centre.y + Math.sin(angle) * ring,
      });
    });
  }
  return result;
}
