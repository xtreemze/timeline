const LANE_STACK_TOP = 100;
const LANE_STACK_FLOOR = 10;

/**
 * Stacking order for a card or cluster tile by its lane (0 is nearest the rail).
 * Each card is its own stacking context, so its stem cannot be ordered against other
 * cards directly. Ordering whole cards instead keeps a farther card's stem behind every
 * nearer card, and a stem never reaches a card farther out than its own.
 */
export function laneStackOrder(laneIndex: number): number {
  const lane = Number.isFinite(laneIndex) ? Math.max(0, Math.trunc(laneIndex)) : 0;
  return Math.max(LANE_STACK_FLOOR, LANE_STACK_TOP - lane);
}
