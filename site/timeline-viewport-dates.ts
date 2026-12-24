/** Stable presentation slots for the two viewport edges. No canonical state. */
import type { ViewportDateFields } from "./timeline-clustering.ts";

type Edge = "left" | "right";
type Unit = keyof ViewportDateFields;
const UNITS: readonly Unit[] = ["day", "month", "year"];

interface DateSlot {
  readonly field: HTMLSpanElement;
  readonly current: HTMLSpanElement;
  readonly outgoing: HTMLSpanElement;
  /** Animations this slot started. Element.getAnimations() would force a style recalculation. */
  animations: Animation[];
}

/** One small detent per rendered change, never a delayed or queued pulse. */
export class TimelineDateDetent {
  private lastAt = Number.NEGATIVE_INFINITY;

  admit(changed: boolean, userInitiated: boolean, now: number): boolean {
    if (!changed || !userInitiated || now - this.lastAt < 140) return false;
    this.lastAt = now;
    return true;
  }
}

export class TimelineViewportDates {
  readonly root: HTMLDivElement;
  private readonly slots = new Map<string, DateSlot>();
  private readonly edgeTimes = new Map<Edge, number>();

  constructor(owner: Document) {
    this.root = owner.createElement("div");
    this.root.className = "timeline-viewport-dates";
    // The existing accessible viewport readout supplies this context to AT.
    this.root.setAttribute("aria-hidden", "true");
    this.root.hidden = true;
    for (const edge of ["left", "right"] as const) {
      const anchor = owner.createElement("div");
      anchor.className = "timeline-viewport-date-anchor";
      anchor.dataset.dateEdge = edge;
      for (const unit of UNITS) {
        const field = owner.createElement("span");
        field.className = "timeline-viewport-date-field";
        field.dataset.dateUnit = unit;
        const current = owner.createElement("span");
        current.className = "timeline-viewport-date-current";
        current.dataset.dateCurrent = "";
        const outgoing = owner.createElement("span");
        outgoing.className = "timeline-viewport-date-outgoing";
        outgoing.hidden = true;
        field.append(current, outgoing);
        anchor.append(field);
        this.slots.set(`${edge}:${unit}`, { field, current, outgoing, animations: [] });
      }
      this.root.append(anchor);
    }
  }

  update(
    plan: {
      left: ViewportDateFields;
      right: ViewportDateFields;
      showDay: boolean;
      showMonth: boolean;
    } | null,
    viewport: { start: number; end: number },
    reducedMotion: boolean,
  ): boolean {
    let changed = false;
    this.root.hidden = !plan;
    if (!plan) {
      this.edgeTimes.clear();
      for (const slot of this.slots.values()) this.setSlot(slot, "", false, 0);
      return false;
    }
    for (const edge of ["left", "right"] as const) {
      const time = edge === "left" ? viewport.start : viewport.end;
      const previousTime = this.edgeTimes.get(edge);
      const direction = previousTime === undefined ? 0 : Math.sign(time - previousTime);
      this.edgeTimes.set(edge, time);
      for (const unit of UNITS) {
        const slot = this.slots.get(`${edge}:${unit}`);
        if (!slot) continue;
        const visible = unit === "year" || (unit === "month" ? plan.showMonth : plan.showDay);
        const wasVisible = !slot.field.hidden;
        slot.field.hidden = !visible;
        const changedValue = this.setSlot(
          slot,
          plan[edge][unit],
          visible && !reducedMotion,
          direction,
        );
        changed ||= visible && wasVisible && changedValue;
      }
    }
    return changed;
  }

  private setSlot(
    slot: DateSlot,
    next: string,
    animateChanges: boolean,
    direction: number,
  ): boolean {
    const { current, outgoing } = slot;
    const previous = current.textContent ?? "";
    if (previous === next) return false;
    const changedValue = Boolean(direction && previous && next);
    // Cancel what this slot started rather than asking the document (getAnimations flushes
    // style, which costs tens of milliseconds in a drag frame).
    for (const animation of slot.animations) animation.cancel();
    slot.animations = [];
    current.textContent = next;
    outgoing.hidden = true;
    outgoing.textContent = "";
    // Shared or newly exposed slots appear directly; changed values roll as a unit.
    // Chronological direction (not the displayed digit) handles 31 → 1, DEC → JAN and BCE.
    if (
      !animateChanges ||
      !direction ||
      !previous ||
      !next ||
      typeof current.animate !== "function"
    )
      return changedValue;
    outgoing.textContent = previous;
    outgoing.hidden = false;
    const timing = { duration: 180, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" };
    const incoming = current.animate(
      [
        { transform: `translateY(${direction * 100}%)`, opacity: 0 },
        { transform: "translateY(0)", opacity: 1 },
      ],
      timing,
    );
    const leaving = outgoing.animate(
      [
        { transform: "translateY(0)", opacity: 1 },
        { transform: `translateY(${-direction * 100}%)`, opacity: 0 },
      ],
      timing,
    );
    slot.animations = [incoming, leaving];
    leaving.addEventListener(
      "finish",
      () => {
        outgoing.hidden = true;
        outgoing.textContent = "";
        leaving.cancel();
        incoming.cancel();
      },
      { once: true },
    );
    return changedValue;
  }
}
