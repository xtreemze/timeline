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

interface Fan {
  readonly markers: readonly WorldFanMarker[];
  readonly x: number;
  readonly y: number;
  /** Radius of the circle the marker centres stand on. */
  readonly ring: number;
  /** Radius of everything the fan covers. */
  readonly reach: number;
}

function fanAround(
  markers: readonly WorldFanMarker[],
  x: number,
  y: number,
  gapPx: number,
  hub: number | undefined,
): Fan {
  const centre = markers[0] as WorldFanMarker;
  const around = hub === undefined ? markers.slice(1) : markers;
  const widest = around.reduce((radius, marker) => Math.max(radius, marker.radius), 0);
  const ring = Math.max(
    (hub === undefined ? centre.radius : hub) + widest + gapPx,
    ((2 * widest + gapPx) * around.length) / (2 * Math.PI),
  );
  return { markers: around, x, y, ring, reach: ring + widest };
}

/** Two rings that would run into each other become one, around their common middle. */
function mergeOverlappingFans(fans: Fan[], gapPx: number, hub: number): Fan[] {
  for (let i = 0; i < fans.length; i += 1) {
    for (let j = i + 1; j < fans.length; j += 1) {
      const a = fans[i] as Fan;
      const b = fans[j] as Fan;
      if (Math.hypot(a.x - b.x, a.y - b.y) >= a.reach + b.reach + gapPx) continue;
      const markers = [...a.markers, ...b.markers];
      const total = markers.reduce((sum, marker) => sum + marker.weight, 0) || 1;
      const x = markers.reduce((sum, marker) => sum + marker.x * marker.weight, 0) / total;
      const y = markers.reduce((sum, marker) => sum + marker.y * marker.weight, 0) / total;
      // Around the ring in the order of their own places, so the leader lines do not tangle.
      const bearing = (marker: WorldFanMarker): number =>
        (Math.atan2(marker.y - y, marker.x - x) + 2.5 * Math.PI) % (2 * Math.PI);
      markers.sort(
        (m, n) => bearing(m) - bearing(n) || n.weight - m.weight || (m.id < n.id ? -1 : 1),
      );
      const rest = fans.filter((fan) => fan !== a && fan !== b);
      return mergeOverlappingFans([fanAround(markers, x, y, gapPx, hub), ...rest], gapPx, hub);
    }
  }
  return fans;
}

export function fanSharedMarkers(
  markers: readonly WorldFanMarker[],
  gapPx: number,
  options: WorldFanOptions = {},
): ReadonlyMap<string, WorldFanPosition> {
  const result = new Map<string, WorldFanPosition>();
  const hub = options.hubPx;
  const spots = sharedSpots(markers, gapPx);
  let fans = spots.map((set) => {
    const centre = set[0] as WorldFanMarker;
    return fanAround(set, centre.x, centre.y, gapPx, hub);
  });
  if (hub !== undefined) {
    // A marker alone at its place stays there unless a ring would run into it.
    const fanned = new Set(spots.flatMap((set) => set.map((marker) => marker.id)));
    const alone = markers
      .filter((marker) => !fanned.has(marker.id))
      .map((marker) => ({
        markers: [marker],
        x: marker.x,
        y: marker.y,
        ring: 0,
        reach: marker.radius,
      }));
    fans = mergeOverlappingFans([...fans, ...alone], gapPx, hub);
  }
  for (const fan of fans) {
    if (fan.ring === 0) continue;
    fan.markers.forEach((marker, index) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / fan.markers.length;
      result.set(marker.id, {
        x: fan.x + Math.cos(angle) * fan.ring,
        y: fan.y + Math.sin(angle) * fan.ring,
      });
    });
  }
  return result;
}
