import type { WorldInstanceId, WorldProjection } from "../projection/world-projection.ts";

export const WORLD_OVERVIEW_VISIBLE_MEMBERS = 5;
export const WORLD_OVERVIEW_MIN_CLUSTER_MEMBERS = 5;

/** Keep a connected reading path visible in each large component. Only its remaining
 * members can be geographically aggregated. */
export function overviewClusterGroups(
  projection: WorldProjection,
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
    for (const member of component) {
      if (!keep.has(member)) clustered.set(member, first);
    }
  }
  return clustered;
}
