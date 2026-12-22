import { HttpError } from "./service.mjs";

function recordSort(a, b) {
  return (
    a.collection.localeCompare(b.collection, "en") || a.record_id.localeCompare(b.record_id, "en")
  );
}

export class MemoryRepository {
  #revisions = new Map();
  #accountPreferences = new Map();
  async listProjectGrantKeys() {
    // This synthetic repository has no grant storage. API test fixtures may supply candidates.
    return [];
  }
  async loadLastProject({ issuer, subject }) {
    return this.#accountPreferences.get(JSON.stringify([issuer, subject])) ?? null;
  }
  async saveLastProject({ issuer, subject }, key) {
    this.#accountPreferences.set(JSON.stringify([issuer, subject]), key);
  }
  async health() {}
  async loadHead(key) {
    const list = this.#revisions.get(key);
    if (!list?.length) return null;
    const { snapshot, projection } = list.at(-1);
    return {
      projectKey: key,
      revision: snapshot.revision,
      digest: snapshot.digest,
      savedAt: snapshot.savedAt,
      counts: structuredClone(projection.counts),
    };
  }
  async loadSnapshot(key, revision) {
    const found = this.#revisions.get(key)?.find((x) => x.snapshot.revision === revision);
    return found ? structuredClone(found.snapshot) : null;
  }
  async save(snapshot, expectedRevision, projection, _principal, { beforeCommit } = {}) {
    await beforeCommit?.();
    let list = this.#revisions.get(snapshot.projectKey);
    if ((list?.at(-1)?.snapshot.revision ?? 0) !== expectedRevision)
      throw new HttpError(409, "revision_conflict");
    if (!list) {
      list = [];
      this.#revisions.set(snapshot.projectKey, list);
    }
    list.push(structuredClone({ snapshot, projection }));
  }
  #projection(key, revision) {
    return this.#revisions.get(key)?.find((x) => x.snapshot.revision === revision)?.projection;
  }
  async listRows(key, revision, opts, offset, limit) {
    const rows = this.#projection(key, revision)?.rows.map((r) => r.data) ?? [];
    return rows
      .filter(
        (r) =>
          (!opts.collection || r.collection === opts.collection) &&
          (!opts.text || r.search_text.includes(opts.text)) &&
          (!opts.ids || opts.ids.includes(r.record_id)),
      )
      .sort(recordSort)
      .slice(offset, offset + limit);
  }
  async neighborhood(key, revision, opts, offset, limit) {
    const projection = this.#projection(key, revision);
    if (!projection) return [];
    const edges = projection.edges
      .map((p) => p.data)
      .sort((a, b) => a.record_id.localeCompare(b.record_id, "en"));
    const selected = new Set([opts.entityId]),
      actions = new Set();
    let frontier = [opts.entityId];
    for (let d = 0; d < opts.depth; d++) {
      const next = new Set();
      for (const edge of edges
        .filter((e) => frontier.includes(e.subject_id) || frontier.includes(e.object_id))
        .slice(0, 250)) {
        actions.add(edge.record_id);
        for (const id of [edge.subject_id, edge.object_id]) {
          if (!selected.has(id)) next.add(id);
          selected.add(id);
        }
      }
      frontier = [...next];
    }
    return projection.rows
      .map((r) => r.data)
      .filter(
        (r) =>
          (r.collection === "entities" && selected.has(r.record_id)) ||
          (r.collection === "relationships" && actions.has(r.record_id)),
      )
      .sort(recordSort)
      .slice(offset, offset + limit);
  }
}
