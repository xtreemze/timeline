interface VisibilityChange {
  readonly from: number;
  readonly to: 0 | 1;
  readonly start: number;
}

// A critically damped step response normalized to reach its target at the deadline.
const TEMPORAL_DAMPING_RATE = 6;
const TEMPORAL_RESPONSE_AT_END = 1 - (1 + TEMPORAL_DAMPING_RATE) * Math.exp(-TEMPORAL_DAMPING_RATE);

/** Retargetable presentation opacity. Membership and positions belong to the projection. */
export class WorldTemporalVisibility<Id> {
  readonly #changes = new Map<Id, VisibilityChange>();
  readonly #duration: number;
  readonly #enterDelay: number;
  readonly #exitDelay: number;

  constructor(duration: number, enterDelay: number, exitDelay: number) {
    this.#duration = duration;
    this.#enterDelay = enterDelay;
    this.#exitDelay = exitDelay;
  }

  get size(): number {
    return this.#changes.size;
  }

  has(id: Id): boolean {
    return this.#changes.has(id);
  }

  keys(): IterableIterator<Id> {
    return this.#changes.keys();
  }

  retarget(id: Id, present: boolean, now: number): void {
    const to = present ? 1 : 0;
    const previous = this.#changes.get(id);
    if (previous?.to === to) return;
    const from = previous ? this.opacity(id, now) : 1 - to;
    const delay = previous ? 0 : present ? this.#enterDelay : this.#exitDelay;
    this.#changes.set(id, { from, to, start: now + delay });
  }

  opacity(id: Id, now: number): number {
    const change = this.#changes.get(id);
    if (!change) return 1;
    const progress = Math.max(0, Math.min(1, (now - change.start) / this.#duration));
    // Sample the current opacity on reversal, then ease toward the new target.
    const time = progress * TEMPORAL_DAMPING_RATE;
    const eased = (1 - (1 + time) * Math.exp(-time)) / TEMPORAL_RESPONSE_AT_END;
    return change.from + (change.to - change.from) * eased;
  }

  finish(now: number): readonly Id[] {
    const finished: Id[] = [];
    for (const [id, change] of this.#changes) {
      if (now < change.start + this.#duration) continue;
      this.#changes.delete(id);
      finished.push(id);
    }
    return finished;
  }

  clear(): void {
    this.#changes.clear();
  }
}
