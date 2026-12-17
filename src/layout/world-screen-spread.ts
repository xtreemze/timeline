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
 * Placement contract: the solver itself knows nothing about the map. The
 * caller supplies positions in the *renderer's* screen space (deck.gl viewport
 * projection, so globe curvature, bearing and pitch are honoured) and turns the
 * returned pixel offsets back into stable geographic offsets with the same
 * viewport. It also bounds the participant count; this function bounds the work.
 *
 * Properties the tests pin: no overlaps (within the displacement budget),
 * untouched markers when there is already room, pinned markers never move,
 * and the result does not depend on input order.
 */

export interface WorldSpreadNode {
  readonly id: string;
  /** Screen position in pixels (one consistent origin). */
  readonly x: number;
  readonly y: number;
  /** Visible marker radius in pixels. */
  readonly radius: number;
}

export interface WorldSpreadOptions {
  /** Minimum empty pixels between two marker edges. */
  readonly gapPx: number;
  /** Reserve a little more room for the visible relationship and its arrow. */
  readonly links?: { readonly gapPx: number; has(a: string, b: string): boolean };
  /** Largest allowed distance a marker may be pushed from its true position. */
  readonly maxDisplacementPx: number;
  /** Keep visible markers inside the canvas when resolving an overlap. */
  readonly viewport?: { readonly width: number; readonly height: number };
  /** Markers that must stay where they are (selected / being dragged). */
  readonly pinned?: ReadonlySet<string>;
  readonly maxIterations?: number;
  /**
   * Hard work budget: total pair distance checks across all iterations. A dense
   * same-anchor pile stops here with a best-effort, still bounded, result
   * instead of costing quadratic time. Default keeps one pass well under a
   * millisecond on a phone.
   */
  readonly maxPairChecks?: number;
}

export interface WorldSpreadResult {
  readonly offsets: ReadonlyMap<string, WorldSpreadOffset>;
  readonly iterations: number;
  readonly pairChecks: number;
  /** True when the pair-check budget ended the solve before every overlap settled. */
  readonly truncated: boolean;
}

export const DEFAULT_WORLD_SPREAD_MAX_PAIR_CHECKS = 60_000;

export interface WorldSpreadOffset {
  readonly dx: number;
  readonly dy: number;
}

const DEFAULT_MAX_ITERATIONS = 48;
const SETTLED_OVERLAP_PX = 0.25;
const MIN_REPORTED_DISPLACEMENT_PX = 0.01;

interface DisplacementBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

function displacementBounds(
  node: WorldSpreadNode,
  viewport: NonNullable<WorldSpreadOptions["viewport"]>,
): DisplacementBounds | null {
  const { x, y, radius } = node;
  const { width, height } = viewport;
  if (x < 0 || x > width || y < 0 || y > height) return null;
  // Use the original pose as a bound if the camera already clipped the
  // marker. Collision can reduce that clipping without making it worse.
  const horizontalInset = Math.min(radius, width / 2);
  const verticalInset = Math.min(radius, height / 2);
  return {
    minX: Math.min(0, horizontalInset - x),
    maxX: Math.max(0, width - horizontalInset - x),
    minY: Math.min(0, verticalInset - y),
    maxY: Math.max(0, height - verticalInset - y),
  };
}

function clearanceAlong(
  bounds: DisplacementBounds | null | undefined,
  x: number,
  y: number,
  ux: number,
  uy: number,
): number {
  if (!bounds) return 1;
  const xRoom = ux < 0 ? x - bounds.minX : bounds.maxX - x;
  const yRoom = uy < 0 ? y - bounds.minY : bounds.maxY - y;
  return (
    Math.min(xRoom, Math.abs(ux)) * Math.abs(ux) + Math.min(yRoom, Math.abs(uy)) * Math.abs(uy)
  );
}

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
): WorldSpreadResult {
  const nodes = [...input].sort((left, right) => (left.id < right.id ? -1 : 1));
  const count = nodes.length;
  const result = new Map<string, WorldSpreadOffset>();
  if (count < 2) return { offsets: result, iterations: 0, pairChecks: 0, truncated: false };
  const budget = options.maxPairChecks ?? DEFAULT_WORLD_SPREAD_MAX_PAIR_CHECKS;
  let pairChecks = 0;
  let truncated = false;
  let iterationsRun = 0;

  const { gapPx, links, maxDisplacementPx, viewport } = options;
  const linkedGap = Math.max(gapPx, links?.gapPx ?? 0);
  const iterations = options.maxIterations ?? DEFAULT_MAX_ITERATIONS;
  const pinned = nodes.map((node) => options.pinned?.has(node.id) === true);
  const bounds =
    viewport && viewport.width > 0 && viewport.height > 0
      ? nodes.map((node) => displacementBounds(node, viewport))
      : [];
  const dx = new Float64Array(count);
  const dy = new Float64Array(count);
  const pushX = new Float64Array(count);
  const pushY = new Float64Array(count);
  let maxRadius = 0;
  for (const node of nodes) maxRadius = Math.max(maxRadius, node.radius);
  const cell = Math.max(1, 2 * maxRadius + linkedGap);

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
    if (pairChecks >= budget) {
      truncated = true;
      break;
    }
    iterationsRun += 1;
    pushX.fill(0);
    pushY.fill(0);
    let worst = 0;
    pairSearch: for (let index = 0; index < count; index += 1) {
      if (pairChecks >= budget) {
        truncated = true;
        break;
      }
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
            if (pairChecks >= budget) {
              truncated = true;
              break pairSearch;
            }
            pairChecks += 1;
            const ox = b.x + (dx[other] ?? 0) - ax;
            const oy = b.y + (dy[other] ?? 0) - ay;
            const distance = Math.hypot(ox, oy);
            const bodyWidth = a.radius + b.radius;
            const gap =
              links && distance < bodyWidth + linkedGap && links.has(a.id, b.id)
                ? linkedGap
                : gapPx;
            const required = bodyWidth + gap;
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
            if (bounds.length > 0) {
              const aBounds = bounds[index];
              const bBounds = bounds[other];
              const aRoom = aPinned
                ? 0
                : clearanceAlong(aBounds, dx[index] ?? 0, dy[index] ?? 0, -ux, -uy);
              const bRoom = bPinned
                ? 0
                : clearanceAlong(bBounds, dx[other] ?? 0, dy[other] ?? 0, ux, uy);
              if (aRoom + bRoom < MIN_REPORTED_DISPLACEMENT_PX) {
                // A wall blocks the normal. Slide along it when one of the
                // tangent directions can separate the markers.
                const tx = -uy;
                const ty = ux;
                const tangentRoom = (direction: number) =>
                  (aPinned
                    ? 0
                    : clearanceAlong(
                        aBounds,
                        dx[index] ?? 0,
                        dy[index] ?? 0,
                        -direction * tx,
                        -direction * ty,
                      )) +
                  (bPinned
                    ? 0
                    : clearanceAlong(
                        bBounds,
                        dx[other] ?? 0,
                        dy[other] ?? 0,
                        direction * tx,
                        direction * ty,
                      ));
                const direction = tangentRoom(1) >= tangentRoom(-1) ? 1 : -1;
                ux = tx * direction;
                uy = ty * direction;
              }
            }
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
    if (iteration === iterations - 1) truncated = true;
    for (let index = 0; index < count; index += 1) {
      if (pinned[index]) continue;
      let nx = (dx[index] ?? 0) + (pushX[index] ?? 0) * 0.9;
      let ny = (dy[index] ?? 0) + (pushY[index] ?? 0) * 0.9;
      const length = Math.hypot(nx, ny);
      if (length > maxDisplacementPx) {
        nx = (nx / length) * maxDisplacementPx;
        ny = (ny / length) * maxDisplacementPx;
      }
      const limit = bounds[index];
      if (limit) {
        nx = Math.max(limit.minX, Math.min(limit.maxX, nx));
        ny = Math.max(limit.minY, Math.min(limit.maxY, ny));
      }
      dx[index] = nx;
      dy[index] = ny;
    }
    if (truncated) break;
  }

  for (let index = 0; index < count; index += 1) {
    const node = nodes[index];
    const x = dx[index] ?? 0;
    const y = dy[index] ?? 0;
    if (node && Math.hypot(x, y) > MIN_REPORTED_DISPLACEMENT_PX) {
      result.set(node.id, Object.freeze({ dx: x, dy: y }));
    }
  }
  return { offsets: result, iterations: iterationsRun, pairChecks, truncated };
}
