import type { WorldInstanceId, WorldProjection } from "../projection/world-projection.ts";

export const WORLD_OVERVIEW_VISIBLE_MEMBERS = 5;
export const WORLD_OVERVIEW_MIN_CLUSTER_MEMBERS = 5;
/**
 * Largest group one cluster marker may hold. Measured on fictional dense
 * fixtures (tests/dense-cluster-readability.test.mjs): up to about 40 markers
 * settle with no overlap and few hidden edges inside the phone spacing budget.
 */
export const WORLD_OVERVIEW_SUBGROUP_MAX_MEMBERS = 40;

/** Keep a connected reading path visible in each large component. Only its remaining
 * members can be geographically aggregated. */
export function overviewClusterGroups(
  projection: WorldProjection,
  maxSubgroupMembers: number = WORLD_OVERVIEW_SUBGROUP_MAX_MEMBERS,
): ReadonlyMap<WorldInstanceId, WorldInstanceId> {
  const adjacency = new Map(
    projection.instances.map((instance) => [instance.id, new Set<WorldInstanceId>()]),
  );
  for (const edge of projection.edges) {
    if (!edge.visible || edge.temporalWeight <= 0) continue;
    adjacency.get(edge.sourceInstanceId)?.add(edge.targetInstanceId);
    adjacency.get(edge.targetInstanceId)?.add(edge.sourceInstanceId);
  }
  const weights = new Map(projection.instances.map(({ id, visualWeight }) => [id, visualWeight]));
  const placeOf = new Map(
    projection.instances.map((instance) => [
      instance.id,
      String(instance.geographicAnchors[0]?.placeId ?? ""),
    ]),
  );
  const compare = (a: WorldInstanceId, b: WorldInstanceId): number =>
    (weights.get(b) ?? 0) - (weights.get(a) ?? 0) ||
    (adjacency.get(b)?.size ?? 0) - (adjacency.get(a)?.size ?? 0) ||
    a.localeCompare(b);
  const highestPriority = (ids: Iterable<WorldInstanceId>): WorldInstanceId | undefined => {
    let best: WorldInstanceId | undefined;
    for (const id of ids) {
      if (best === undefined || compare(id, best) < 0) best = id;
    }
    return best;
  };
  const clustered = new Map<WorldInstanceId, WorldInstanceId>();
  const visited = new Set<WorldInstanceId>();
  const minimum = WORLD_OVERVIEW_VISIBLE_MEMBERS + WORLD_OVERVIEW_MIN_CLUSTER_MEMBERS;
  for (const id of adjacency.keys()) {
    if (visited.has(id)) continue;
    const component = [id];
    visited.add(id);
    for (const member of component) {
      for (const neighbour of adjacency.get(member) ?? []) {
        if (visited.has(neighbour)) continue;
        visited.add(neighbour);
        component.push(neighbour);
      }
    }
    if (component.length < minimum) continue;
    const first = highestPriority(component);
    if (!first) continue;
    const keep = new Set([first]);
    const frontier = new Set(adjacency.get(first));
    while (keep.size < WORLD_OVERVIEW_VISIBLE_MEMBERS) {
      const next = highestPriority(frontier);
      if (!next) break;
      frontier.delete(next);
      keep.add(next);
      for (const neighbour of adjacency.get(next) ?? []) {
        if (!keep.has(neighbour)) frontier.add(neighbour);
      }
    }
    const rest = component.filter((member) => !keep.has(member));
    // Markers are clustered per place, so a place is the unit that gets crowded:
    // a place that fits keeps the component's lead; a crowded place is split into
    // connected parts, each led by its most significant member and grown outward
    // from it (strongest neighbour first).
    const byPlace = new Map<string, WorldInstanceId[]>();
    for (const member of rest) {
      const place = placeOf.get(member) ?? "";
      const bucket = byPlace.get(place);
      if (bucket) bucket.push(member);
      else byPlace.set(place, [member]);
    }
    for (const bucket of byPlace.values()) {
      if (bucket.length <= maxSubgroupMembers) {
        for (const member of bucket) clustered.set(member, first);
        continue;
      }
      const unassigned = new Set(bucket);
      for (const lead of [...bucket].sort(compare)) {
        if (!unassigned.has(lead)) continue;
        const part = new Set<WorldInstanceId>([lead]);
        unassigned.delete(lead);
        const border = new Set<WorldInstanceId>();
        const expand = (id: WorldInstanceId): void => {
          for (const neighbour of adjacency.get(id) ?? []) {
            if (unassigned.has(neighbour)) border.add(neighbour);
          }
        };
        expand(lead);
        while (part.size < maxSubgroupMembers) {
          // When the connected part runs out before it can form a cluster, borrow
          // the strongest unassigned member of the same place.
          const next =
            highestPriority(border) ??
            (part.size < WORLD_OVERVIEW_MIN_CLUSTER_MEMBERS
              ? highestPriority(unassigned)
              : undefined);
          if (next === undefined) break;
          border.delete(next);
          unassigned.delete(next);
          part.add(next);
          expand(next);
        }
        for (const member of part) clustered.set(member, lead);
      }
    }
  }
  // Strays: members of small groups that are too few at their place to form a
  // cluster of their own would stay piled up as individual markers. Pool them per
  // place, strongest first, into groups of clusterable size.
  const sizeAtPlace = new Map<string, number>();
  const keyOf = (member: WorldInstanceId, lead: WorldInstanceId): string =>
    `${String(lead)}|${placeOf.get(member) ?? ""}`;
  for (const [member, lead] of clustered) {
    const key = keyOf(member, lead);
    sizeAtPlace.set(key, (sizeAtPlace.get(key) ?? 0) + 1);
  }
  const strays = new Map<string, WorldInstanceId[]>();
  for (const [member, lead] of clustered) {
    if ((sizeAtPlace.get(keyOf(member, lead)) ?? 0) >= WORLD_OVERVIEW_MIN_CLUSTER_MEMBERS) continue;
    const place = placeOf.get(member) ?? "";
    const list = strays.get(place);
    if (list) list.push(member);
    else strays.set(place, [member]);
  }
  for (const [place, list] of strays) {
    if (list.length < WORLD_OVERVIEW_MIN_CLUSTER_MEMBERS) {
      // Too few to form a group: join the smallest real group at the same place
      // that has room; with none, they stay as a few single markers.
      let target: WorldInstanceId | undefined;
      let targetSize = Number.POSITIVE_INFINITY;
      for (const [member, lead] of clustered) {
        if (placeOf.get(member) !== place) continue;
        const size = sizeAtPlace.get(keyOf(member, lead)) ?? 0;
        if (
          size >= WORLD_OVERVIEW_MIN_CLUSTER_MEMBERS &&
          size + list.length <= maxSubgroupMembers &&
          size < targetSize
        ) {
          target = lead;
          targetSize = size;
        }
      }
      if (target !== undefined) for (const member of list) clustered.set(member, target);
      continue;
    }
    list.sort(compare);
    for (let start = 0; start < list.length; start += maxSubgroupMembers) {
      let chunk = list.slice(start, start + maxSubgroupMembers);
      // A short tail joins the previous chunk instead of forming a too-small group.
      if (chunk.length < WORLD_OVERVIEW_MIN_CLUSTER_MEMBERS && start > 0) {
        chunk = list.slice(start);
        const previousLead = clustered.get(list[start - 1] as WorldInstanceId);
        for (const member of chunk) {
          if (previousLead !== undefined) clustered.set(member, previousLead);
        }
        continue;
      }
      const lead = chunk[0];
      if (lead === undefined) continue;
      for (const member of chunk) clustered.set(member, lead);
    }
  }
  return clustered;
}
