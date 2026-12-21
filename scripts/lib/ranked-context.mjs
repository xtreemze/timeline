import { COLLECTIONS, documentDigest } from "../../hosted/server/service.mjs";

// For authorized local snapshots only. No network, snippets, or inferred edges.
export function rankedContext(document, batches, limit = 20) {
  function check(condition) {
    if (!condition) throw new Error("Invalid ranked context or snapshot mismatch");
  }
  check(Array.isArray(batches) && batches.length > 0 && batches.length <= 24);
  check(Number.isInteger(limit) && limit >= 1 && limit <= 100);
  const { project, projectKey } = document;
  const digest = documentDigest(document);
  const revision = batches[0].revision;
  check(
    typeof projectKey === "string" && projectKey && Number.isSafeInteger(revision) && revision > 0,
  );
  const index = new Map(
    COLLECTIONS.map((type) => [type, new Map((project[type] ?? []).map((row) => [row.id, row]))]),
  );
  const links = new Map();
  function link(type, id, eventId) {
    const row = index.get(type)?.get(id);
    check(row && index.get("occurrences").has(eventId));
    if (!links.has(row)) links.set(row, new Set());
    links.get(row).add(eventId);
  }
  for (const event of project.occurrences) {
    link("occurrences", event.id, event.id);
    for (const id of event.sourceIds ?? []) link("sources", id, event.id);
    for (const id of event.relationshipIds ?? []) link("relationships", id, event.id);
  }
  for (const edge of project.relationships ?? []) {
    for (const id of edge.itemIds ?? []) link("relationships", edge.id, id);
  }
  const paths = new Map();
  const direct = new Set();
  const runs = batches.map((batch, i) => {
    check(
      batch.projectKey === projectKey && batch.revision === revision && batch.digest === digest,
    );
    check(["fulltext", "semantic", "hybrid"].includes(batch.mode));
    check(Array.isArray(batch.items) && batch.items.length <= 20);
    const seen = new Set(),
      ids = [];
    for (const [j, { collection, id }] of batch.items.entries()) {
      const row = index.get(collection)?.get(id);
      check(typeof id === "string" && id && row && !seen.has(row));
      seen.add(row);
      if (collection === "occurrences") {
        ids.push(id);
        direct.add(id);
      }
      for (const eventId of links.get(row) ?? []) {
        if (!paths.has(eventId)) paths.set(eventId, []);
        paths.get(eventId).push([i, j + 1, collection]);
      }
    }
    return { mode: batch.mode, direct: ids };
  });
  const selected = new Set([...direct, ...paths.keys()]);
  const events = [...selected].slice(0, limit).map((id) => ({
    id,
    sourceIds: index.get("occurrences").get(id).sourceIds ?? [],
    via: paths.get(id),
  }));
  return { projectKey, digest, revision, runs, events, truncated: selected.size > limit };
}
