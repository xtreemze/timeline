/**
 * Where a label can go on the screen: the first slot around its anchor that is
 * not clipped by the screen edge, does not cover a marker or group ring, and
 * does not collide with a label already placed. Pure; works in screen pixels.
 * A place name (`edgeOnly`) sits by its own pin and is only kept off the edge.
 */

export interface LabelBox {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface LabelObstacle {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** Obstacles that belong to the label itself never block it. */
  readonly ignore?: boolean;
}

export interface LabelClearanceInput {
  readonly anchor: { readonly x: number; readonly y: number };
  readonly footprint: { readonly width: number; readonly height: number };
  /** Candidate centre offsets from the anchor, in order of preference. */
  readonly slots: readonly (readonly [number, number])[];
  readonly viewport: { readonly width: number; readonly height: number };
  readonly obstacles: readonly LabelObstacle[];
  readonly placed: readonly LabelBox[];
  readonly edgeOnly?: boolean;
  /** Distance kept between a label and the screen edge. */
  readonly edgeMarginPx?: number;
}

export interface LabelChoice {
  readonly slot: readonly [number, number];
  /** Null when the label lies wholly off screen, so there is nothing to reserve. */
  readonly box: LabelBox | null;
}

const overlap = (a: LabelBox, b: LabelBox): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

export function chooseLabelSlot(input: LabelClearanceInput): LabelChoice | null {
  const { anchor, footprint, viewport } = input;
  const margin = input.edgeMarginPx ?? 8;
  for (const slot of input.slots) {
    const box: LabelBox = {
      left: anchor.x + slot[0] - footprint.width / 2,
      right: anchor.x + slot[0] + footprint.width / 2,
      top: anchor.y + slot[1] - footprint.height / 2,
      bottom: anchor.y + slot[1] + footprint.height / 2,
    };
    const inside =
      box.left >= margin &&
      box.right <= viewport.width - margin &&
      box.top >= margin &&
      box.bottom <= viewport.height - margin;
    const anywhere =
      box.right > 0 && box.left < viewport.width && box.bottom > 0 && box.top < viewport.height;
    // Wholly off screen is the camera's business; partly clipped is hidden.
    if (!anywhere) return { slot, box: null };
    if (!inside) continue;
    if (!input.edgeOnly) {
      const covered = input.obstacles.some((obstacle) => {
        if (obstacle.ignore) return false;
        const nearestX = Math.max(box.left, Math.min(obstacle.x, box.right));
        const nearestY = Math.max(box.top, Math.min(obstacle.y, box.bottom));
        return Math.hypot(obstacle.x - nearestX, obstacle.y - nearestY) < obstacle.r;
      });
      if (covered) continue;
    }
    if (input.placed.some((other) => overlap(box, other))) continue;
    return { slot, box };
  }
  return null;
}
