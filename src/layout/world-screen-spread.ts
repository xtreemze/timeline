/**
 * Screen-space collision spacing for world-map markers.
 *
 * Place-local graph layouts live in metres, so at regional zoom many markers of
 * a fixed pixel size land on top of each other and hide the edges between them.
 * This pass gives every marker its own space *on screen*: it computes a small,
 * bounded, deterministic pixel displacement per marker. The canonical anchor and
 * the stored layout offset are never changed; the renderer draws a leader line
 * from the true anchor to the displaced marker, so geography stays readable.
 *
 * Properties the tests pin: no overlaps (within the displacement budget),
 * untouched markers when there is already room, pinned markers never move,
 * and the result does not depend on input order.
 */

export interface WorldSpreadNode {
  readonly id: string;
  /** Screen position in pixels (any consistent origin). */
  readonly x: number;
  readonly y: number;
  /** Visible marker radius in pixels. */
  readonly radius: number;
}

export interface WorldSpreadOptions {
  /** Minimum empty pixels between two marker edges. */
  readonly gapPx: number;
  /** Largest allowed distance a marker may be pushed from its true position. */
  readonly maxDisplacementPx: number;
  /** Markers that must stay where they are (selected / being dragged). */
  readonly pinned?: ReadonlySet<string>;
  readonly maxIterations?: number;
}

export interface WorldSpreadOffset {
  readonly dx: number;
  readonly dy: number;
}

const DEFAULT_MAX_ITERATIONS = 48;
const SETTLED_OVERLAP_PX = 0.25;
const MIN_REPORTED_DISPLACEMENT_PX = 0.01;
const WORLD_TILE_PX = 512;

function hashPair(a: string, b: string): number {
  let hash = 2_166_136_261;
  const text = a < b ? `${a}|${b}` : `${b}|${a}`;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

export function spreadWorldPixels(
  input: readonly WorldSpreadNode[],
  options: WorldSpreadOptions,
): ReadonlyMap<string, WorldSpreadOffset> {
  const nodes = [...input].sort((left, right) => (left.id < right.id ? -1 : 1));
  const count = nodes.length;
  const result = new Map<string, WorldSpreadOffset>();
  if (count < 2) return result;

  const { gapPx, maxDisplacementPx } = options;
  const iterations = options.maxIterations ?? DEFAULT_MAX_ITERATIONS;
  const pinned = nodes.map((node) => options.pinned?.has(node.id) === true);
  const dx = new Float64Array(count);
  const dy = new Float64Array(count);
  const pushX = new Float64Array(count);
  const pushY = new Float64Array(count);
  let maxRadius = 0;
  for (const node of nodes) maxRadius = Math.max(maxRadius, node.radius);
  const cell = Math.max(1, 2 * maxRadius + gapPx);

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const grid = new Map<number, number[]>();
    for (let index = 0; index < count; index += 1) {
      const node = nodes[index];
      if (!node) continue;
      const cx = Math.floor((node.x + (dx[index] ?? 0)) / cell);
      const cy = Math.floor((node.y + (dy[index] ?? 0)) / cell);
      const key = cx * 73_856_093 + cy * 19_349_663;
      const bucket = grid.get(key);
      if (bucket) bucket.push(index);
      else grid.set(key, [index]);
    }
    pushX.fill(0);
    pushY.fill(0);
    let worst = 0;
    for (let index = 0; index < count; index += 1) {
      const a = nodes[index];
      if (!a) continue;
      const ax = a.x + (dx[index] ?? 0);
      const ay = a.y + (dy[index] ?? 0);
      const cx = Math.floor(ax / cell);
      const cy = Math.floor(ay / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx += 1) {
        for (let gy = cy - 1; gy <= cy + 1; gy += 1) {
          const bucket = grid.get(gx * 73_856_093 + gy * 19_349_663);
          if (!bucket) continue;
          for (const other of bucket) {
            if (other <= index) continue;
            const b = nodes[other];
            if (!b) continue;
            const ox = b.x + (dx[other] ?? 0) - ax;
            const oy = b.y + (dy[other] ?? 0) - ay;
            const distance = Math.hypot(ox, oy);
            const required = a.radius + b.radius + gapPx;
            const overlap = required - distance;
            if (overlap <= 0) continue;
            worst = Math.max(worst, overlap);
            let ux: number;
            let uy: number;
            if (distance < 1e-6) {
              const angle = ((hashPair(a.id, b.id) % 3600) / 3600) * Math.PI * 2;
              // The lexicographically first id always takes the negative side.
              ux = Math.cos(angle);
              uy = Math.sin(angle);
            } else {
              ux = ox / distance;
              uy = oy / distance;
            }
            const aPinned = pinned[index] === true;
            const bPinned = pinned[other] === true;
            if (aPinned && bPinned) continue;
            const shareA = aPinned ? 0 : bPinned ? 1 : 0.5;
            const shareB = bPinned ? 0 : aPinned ? 1 : 0.5;
            pushX[index] = (pushX[index] ?? 0) - ux * overlap * shareA;
            pushY[index] = (pushY[index] ?? 0) - uy * overlap * shareA;
            pushX[other] = (pushX[other] ?? 0) + ux * overlap * shareB;
            pushY[other] = (pushY[other] ?? 0) + uy * overlap * shareB;
          }
        }
      }
    }
    if (worst <= SETTLED_OVERLAP_PX) break;
    for (let index = 0; index < count; index += 1) {
      if (pinned[index]) continue;
      let nx = (dx[index] ?? 0) + (pushX[index] ?? 0) * 0.9;
      let ny = (dy[index] ?? 0) + (pushY[index] ?? 0) * 0.9;
      const length = Math.hypot(nx, ny);
      if (length > maxDisplacementPx) {
        nx = (nx / length) * maxDisplacementPx;
        ny = (ny / length) * maxDisplacementPx;
      }
      dx[index] = nx;
      dy[index] = ny;
    }
  }

  for (let index = 0; index < count; index += 1) {
    const node = nodes[index];
    const x = dx[index] ?? 0;
    const y = dy[index] ?? 0;
    if (node && Math.hypot(x, y) > MIN_REPORTED_DISPLACEMENT_PX) {
      result.set(node.id, Object.freeze({ dx: x, dy: y }));
    }
  }
  return result;
}

/** Web-Mercator world pixels at `zoom` (512px tiles, y grows southwards). */
export function lngLatToWorldPixels(
  longitude: number,
  latitude: number,
  zoom: number,
): readonly [number, number] {
  const size = WORLD_TILE_PX * 2 ** zoom;
  const clamped = Math.max(-85.0511, Math.min(85.0511, latitude));
  const sine = Math.sin((clamped * Math.PI) / 180);
  const x = ((longitude + 180) / 360) * size;
  const y = (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * size;
  return [x, y];
}

export function worldPixelsToLngLat(x: number, y: number, zoom: number): readonly [number, number] {
  const size = WORLD_TILE_PX * 2 ** zoom;
  const longitude = (x / size) * 360 - 180;
  const latitude = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI;
  return [longitude, latitude];
}
