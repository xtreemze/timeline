export type ApplicationSelectionKind = "entity" | "relationship" | "place";
export type ApplicationSelectionSource = "world" | "timeline" | "app";
export type ApplicationSelectionIntent = "replace" | "toggle" | "retain";

export interface ApplicationSelection {
  readonly kind: ApplicationSelectionKind;
  readonly id: string;
  readonly itemId?: string;
}

export interface ApplicationSelectionChange {
  readonly selection: ApplicationSelection | null;
  readonly source: ApplicationSelectionSource;
  readonly members?: readonly ApplicationSelection[];
  readonly intent?: ApplicationSelectionIntent;
}

export interface TimelineSelectionRelationship {
  readonly id?: unknown;
  readonly itemIds?: readonly unknown[];
}

export type ApplicationSelectionListener = (change: ApplicationSelectionChange) => void;

function normalizedId(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function normalizeSelection(
  selection: ApplicationSelection | null | undefined,
): ApplicationSelection | null {
  if (!selection) return null;
  const id = normalizedId(selection.id);
  if (!id) return null;
  const itemId = normalizedId(selection.itemId);
  return Object.freeze({
    kind: selection.kind,
    id,
    ...(itemId ? { itemId } : {}),
  });
}

function sameSelection(
  left: ApplicationSelection | null,
  right: ApplicationSelection | null,
): boolean {
  if (left === null || right === null) return left === right;
  return (
    left.kind === right.kind && left.id === right.id && (left.itemId ?? "") === (right.itemId ?? "")
  );
}

/**
 * Resolve timeline focus to canonical relationship identity without guessing.
 *
 * A projected relationship occurrence uses the relationship id directly.
 * Ordinary chronology items map only when exactly one relationship owns them,
 * unless the rendered occurrence already carries the canonical relationship
 * identity that produced its sentence/context.
 */
export function selectionForTimelineFocus(
  focusId: unknown,
  relationships: readonly TimelineSelectionRelationship[],
  preferredRelationshipId?: unknown,
): ApplicationSelection | null {
  const id = normalizedId(focusId);
  if (!id) return null;

  const preferredId = normalizedId(preferredRelationshipId);
  if (preferredId) {
    const preferred = relationships.find(
      (relationship) => normalizedId(relationship.id) === preferredId,
    );
    if (preferred) {
      if (preferredId === id) {
        return Object.freeze({ kind: "relationship", id: preferredId });
      }
      const ownsItem =
        Array.isArray(preferred.itemIds) &&
        preferred.itemIds.some((itemId) => normalizedId(itemId) === id);
      if (ownsItem) {
        return Object.freeze({ kind: "relationship", id: preferredId, itemId: id });
      }
    }
  }

  const exact = relationships.find((relationship) => normalizedId(relationship.id) === id);
  if (exact) {
    return Object.freeze({ kind: "relationship", id });
  }

  const owners = relationships
    .filter((relationship) =>
      Array.isArray(relationship.itemIds)
        ? relationship.itemIds.some((itemId) => normalizedId(itemId) === id)
        : false,
    )
    .map((relationship) => normalizedId(relationship.id))
    .filter(Boolean);

  const uniqueOwners = [...new Set(owners)];
  const [owner] = uniqueOwners;
  return uniqueOwners.length === 1 && owner
    ? Object.freeze({ kind: "relationship", id: owner, itemId: id })
    : null;
}

/** Canonical tagged identity for membership; itemId is single-selection context, not another member. */
function sameMember(left: ApplicationSelection, right: ApplicationSelection): boolean {
  return left.kind === right.kind && left.id === right.id;
}

/**
 * Renderer-neutral canonical application selection.
 *
 * Renderers publish user-originated changes into this controller. The
 * controller fans state back out programmatically, and renderer sinks stay
 * silent, preventing world/timeline feedback loops.
 */
export class ApplicationSelectionController {
  #selection: ApplicationSelection | null = null;
  #members: readonly ApplicationSelection[] = Object.freeze([]);
  readonly #listeners = new Set<ApplicationSelectionListener>();

  get current(): ApplicationSelection | null {
    return this.#selection;
  }

  /** A frozen, insertion-ordered projection of the single canonical selection owner. */
  get members(): readonly ApplicationSelection[] {
    return this.#members;
  }

  select(
    selection: ApplicationSelection | null | undefined,
    source: ApplicationSelectionSource = "app",
    intent: "replace" | "toggle" = "replace",
  ): boolean {
    const next = normalizeSelection(selection);
    if (intent === "toggle") {
      // A modifier background click, place or aggregate is not an additive canonical node/edge.
      if (!next || (next.kind !== "entity" && next.kind !== "relationship")) return false;
      const graphMembers = this.#members.filter((member) => member.kind !== "place");
      const existing = graphMembers.find((member) => sameMember(member, next));
      const members = existing
        ? graphMembers.filter((member) => !sameMember(member, next))
        : [...graphMembers, next];
      const previousPrimary = this.#selection;
      const primary =
        previousPrimary && members.some((member) => sameMember(member, previousPrimary))
          ? previousPrimary
          : (members.at(-1) ?? null);
      return this.#publish(primary, members, source, intent);
    }
    return this.#publish(next, next ? [next] : [], source, intent);
  }

  clear(source: ApplicationSelectionSource = "app"): boolean {
    return this.select(null, source);
  }

  subscribe(listener: ApplicationSelectionListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  retain(valid: Readonly<Record<ApplicationSelectionKind, ReadonlySet<string>>>): boolean {
    const members = this.#members.filter((member) => valid[member.kind].has(member.id));
    const primary =
      this.#selection && valid[this.#selection.kind].has(this.#selection.id)
        ? this.#selection
        : (members.at(-1) ?? null);
    return this.#publish(primary, members, "app", "retain");
  }

  #publish(
    selection: ApplicationSelection | null,
    members: readonly ApplicationSelection[],
    source: ApplicationSelectionSource,
    intent: ApplicationSelectionIntent,
  ): boolean {
    if (
      sameSelection(selection, this.#selection) &&
      members.length === this.#members.length &&
      members.every((member, index) => sameSelection(member, this.#members[index] ?? null))
    )
      return false;
    this.#selection = selection;
    this.#members = Object.freeze([...members]);
    const change = Object.freeze({ selection, source, members: this.#members, intent });
    for (const listener of this.#listeners) listener(change);
    return true;
  }
}

export function createApplicationSelectionController(): ApplicationSelectionController {
  return new ApplicationSelectionController();
}

export type EmphasisSource =
  "world" | "world-focus" | "structure" | "timeline-pointer" | "timeline-focus";
export interface ApplicationEmphasis {
  readonly selection: ApplicationSelection;
  readonly source: EmphasisSource;
}

/** Disposable reading emphasis. It neither owns focus nor changes committed selection. */
export class ApplicationEmphasisController {
  #current: ApplicationEmphasis | null = null;
  readonly #activeBySource = new Map<EmphasisSource, ApplicationEmphasis>();
  readonly #listeners = new Set<(value: ApplicationEmphasis | null) => void>();

  get current(): ApplicationEmphasis | null {
    return this.#current;
  }

  preview(selection: ApplicationSelection, source: EmphasisSource): boolean {
    const next = normalizeSelection(selection);
    if (!next) return this.clear(source);
    if (this.#current?.source === source && sameSelection(this.#current.selection, next)) {
      return false;
    }
    this.#activeBySource.delete(source);
    const value = Object.freeze({ selection: next, source });
    this.#activeBySource.set(source, value);
    return this.#publish(value);
  }

  clear(source: EmphasisSource, expected?: ApplicationSelection): boolean {
    const active = this.#activeBySource.get(source);
    if (!active || (expected && !sameSelection(active.selection, normalizeSelection(expected)))) {
      return false;
    }
    this.#activeBySource.delete(source);
    if (this.#current !== active) return false;
    const remaining = [...this.#activeBySource.values()].at(-1) ?? null;
    return this.#publish(remaining);
  }

  reset(): boolean {
    this.#activeBySource.clear();
    return this.#current ? this.#publish(null) : false;
  }

  subscribe(listener: (value: ApplicationEmphasis | null) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #publish(value: ApplicationEmphasis | null): boolean {
    this.#current = value;
    for (const listener of this.#listeners) listener(value);
    return true;
  }
}

export function createApplicationEmphasisController(): ApplicationEmphasisController {
  return new ApplicationEmphasisController();
}
