/**
 * How much larger (or smaller) than its nominal pixel size deck draws a
 * billboard at a position. Perspective applies to "pixel" sizes too: a marker
 * raised above the globe, or on the near side of a tilted view, is drawn
 * bigger. Layout that ignores this lets markers touch and names run off the
 * screen. Pure; 1 when the viewport does not expose its matrices.
 */

export interface WorldBillboardViewport {
  readonly focalDistance?: number;
  /** Column-major 4x4 matrix from common space to clip space. */
  readonly viewProjectionMatrix?: ArrayLike<number>;
  projectPosition?(position: number[]): ArrayLike<number>;
}

const MIN_SCALE = 0.25;
const MAX_SCALE = 4;

export function worldBillboardScale(viewport: object, position: ArrayLike<number>): number {
  const view = viewport as WorldBillboardViewport;
  const matrix = view.viewProjectionMatrix;
  const focal = view.focalDistance;
  if (!matrix || matrix.length < 16 || typeof focal !== "number") return 1;
  if (typeof view.projectPosition !== "function") return 1;
  const common = view.projectPosition([position[0] ?? 0, position[1] ?? 0, position[2] ?? 0]);
  const depth =
    (matrix[3] ?? 0) * (common[0] ?? 0) +
    (matrix[7] ?? 0) * (common[1] ?? 0) +
    (matrix[11] ?? 0) * (common[2] ?? 0) +
    (matrix[15] ?? 0);
  const scale = focal / depth;
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale));
}
