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
  /** Largest allowed distance a marker may be pushed from its true position. */
  readonly maxDisplacementPx: number;
  /** Markers physically pinned at their supplied positions (for example during an acquired drag). */
  readonly pinned?: ReadonlySet<string>;
  readonly maxIterations?: number;
  /**
   * Hard work budget: total pair distance checks across all iterations. A dense
   * same-anchor pile stops here with a best-effort, still bounded, result
   * instead of costing quadratic time. Default keeps one pass well under a
   * millisecond on a phone.
   */
  readonly maxPairChecks?: number;
  /**
   * Warm start: offsets from an earlier solve (clamped to the budget). A re-solve
   * after a small camera change then needs a couple of iterations instead of
   * dozens, and unchanged markers keep their previous offsets.
   */
  readonly initial?: ReadonlyMap<string, WorldSpreadOffset>;
  /**
   * Screen rectangle that markers starting inside it must stay inside (whole
   * marker, edge included). Markers that start outside it are left alone, so
   * the solver never drags off-screen content into view. When the rectangle
   * is too small for its markers they overlap rather than leave it.
   * `boundsStart` widens "starts inside": markers anywhere in it are pulled
   * into `bounds` (the whole view, so none is left cut off by an edge).
   */
  readonly bounds?: {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  };
  readonly boundsStart?: {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  };
}

export interface WorldSpreadResult {
  readonly offsets: ReadonlyMap<string, WorldSpreadOffset>;
  readonly iterations: number;
  readonly pairChecks: number;
  /** True when the pair-check budget ended the solve before every overlap settled. */
  readonly truncated: boolean;
}

export const DEFAULT_WORLD_SPREAD_MAX_PAIR_CHECKS = 150_000;

export interface WorldSpreadOffset {
  readonly dx: number;
  readonly dy: number;
}

const DEFAULT_MAX_ITERATIONS = 160;
const SETTLED_OVERLAP_PX = 1;
const MIN_REPORTED_DISPLACEMENT_PX = 0.01;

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

  const { gapPx, maxDisplacementPx } = options;
  const iterations = options.maxIterations ?? DEFAULT_MAX_ITERATIONS;
  const pinned = nodes.map((node) => options.pinned?.has(node.id) === true);
  const dx = new Float64Array(count);
  const dy = new Float64Array(count);
  if (options.initial) {
    for (let index = 0; index < count; index += 1) {
      const node = nodes[index];
      const start = node ? options.initial.get(node.id) : undefined;
      if (!start || pinned[index]) continue;
      const length = Math.hypot(start.dx, start.dy);
      const scale = length > maxDisplacementPx ? maxDisplacementPx / length : 1;
      dx[index] = start.dx * scale;
      dy[index] = start.dy * scale;
    }
  }
  const bounds = options.bounds;
  const startRect = options.boundsStart ?? bounds;
  const insideStart = nodes.map(
    (node) =>
      bounds !== undefined &&
      startRect !== undefined &&
      node.x >= startRect.left &&
      node.x <= startRect.right &&
      node.y >= startRect.top &&
      node.y <= startRect.bottom,
  );
  const clampToBounds = (index: number): void => {
    const node = nodes[index];
    if (!bounds || !node || !insideStart[index] || pinned[index]) return;
    const place = (low: number, high: number, value: number): number =>
      low > high ? (low + high) / 2 : Math.min(high, Math.max(low, value));
    dx[index] =
      place(bounds.left + node.radius, bounds.right - node.radius, node.x + (dx[index] ?? 0)) -
      node.x;
    dy[index] =
      place(bounds.top + node.radius, bounds.bottom - node.radius, node.y + (dy[index] ?? 0)) -
      node.y;
  };
  for (let index = 0; index < count; index += 1) clampToBounds(index);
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
      dx[index] = nx;
      dy[index] = ny;
      clampToBounds(index);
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

/**
 * Displacement budget that grows with the number of markers to place. A fixed
 * viewport-sized budget fits about 34 markers; beyond that the markers cannot all
 * keep their own space and overlap (measured in
 * `tests/dense-cluster-readability.test.mjs`). The budget is the radius of a disc
 * that packs the markers at about 35% density (what the solver reaches in practice), never below `baseBudgetPx` and
 * never above `ceilingPx`, so the work and the drift from the true position stay
 * bounded.
 */
export function worldSpreadBudgetPx(
  count: number,
  radiusPx: number,
  gapPx: number,
  baseBudgetPx: number,
  ceilingPx: number,
): number {
  if (!Number.isFinite(count) || count < 1) return baseBudgetPx;
  const pitch = radiusPx + gapPx / 2;
  const needed = Math.sqrt((count * pitch * pitch) / 0.35);
  return Math.min(Math.max(baseBudgetPx, ceilingPx), Math.max(baseBudgetPx, needed));
}
