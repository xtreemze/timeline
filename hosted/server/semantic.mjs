/** Optional, restricted local semantic retrieval. No canonical record writes. */
import { createHash, randomUUID } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import {
  artifactParams,
  assertRankedCapacity,
  DEFAULT_RANKED_RECORDS,
  FINISH_ARTIFACT,
  RANKED_HEAD_GUARD,
  TRACK_ARTIFACT,
} from "./ranked-artifacts.mjs";
import { assertSchema } from "./schema-metadata.mjs";

const sha = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const HEX = /^[a-f0-9]{64}$/;
const MAX_DIMENSIONS = 4096;
const PAGE = 100,
  BATCH = 16,
  MAX_TEXT_BYTES = 1200,
  MAX_QUERY_BYTES = 1024;
const POLICY = "lum-semantic-fields-v1";
const FIELDS = Object.freeze({
  entities: ["type", "name", "alternateNames"],
  relationships: ["predicate", "role", "occurrenceType"],
  occurrences: ["title", "occurrenceType"],
  trajectories: [],
  places: ["name", "geographicIdentifier"],
  sources: ["kind", "title", "sourceName"],
  categories: ["name"],
  stories: ["title", "description"],
});
const hasCollection = (value) => typeof value === "string" && Object.hasOwn(FIELDS, value);
const ERROR_STATUS = Object.freeze({
  semantic_not_enabled: 403,
  semantic_request_invalid: 400,
  semantic_revision_conflict: 409,
  semantic_corpus_too_large: 413,
  semantic_index_busy: 409,
  semantic_index_unavailable: 409,
});
export class SemanticError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
    this.status = ERROR_STATUS[code] ?? 503;
  }
}
function fail(code) {
  throw new SemanticError(code);
}
function validId(value, max = 512) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    Buffer.byteLength(value) <= max &&
    !/[\x00-\x1f\x7f]/.test(value)
  );
}
function validConfig({ model, modelDigest, dimensions }) {
  if (
    typeof model !== "string" ||
    !/^[-a-z0-9_.]{1,64}:[-a-z0-9_.]{1,64}$/.test(model) ||
    model.includes("cloud") ||
    !HEX.test(modelDigest ?? "") ||
    !Number.isInteger(dimensions) ||
    dimensions < 2 ||
    dimensions > MAX_DIMENSIONS
  )
    fail("semantic_configuration_invalid");
}
function clipped(value, maxPoints = 200, maxBytes = 800) {
  let text = "";
  // Bound work before Unicode normalization. Never serialize nested objects.
  for (const cp of value
    .slice(0, maxPoints * 4)
    .normalize("NFC")
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .trim()) {
    if ([...text].length >= maxPoints || Buffer.byteLength(text + cp) > maxBytes) break;
    text += cp;
  }
  return text;
}
export function embeddingText(row) {
  if (
    !hasCollection(row.collection) ||
    typeof row.field_json !== "string" ||
    Buffer.byteLength(row.field_json) > 40 * 1024 * 1024
  )
    fail("semantic_projection_integrity");
  let fields;
  try {
    fields = JSON.parse(row.field_json);
  } catch {
    fail("semantic_projection_integrity");
  }
  if (!fields || typeof fields !== "object" || Array.isArray(fields))
    fail("semantic_projection_integrity");
  const parts = [];
  for (const field of FIELDS[row.collection]) {
    const raw = fields[field];
    const strings =
      typeof raw === "string"
        ? [raw]
        : field === "alternateNames" && Array.isArray(raw)
          ? raw.slice(0, 4)
          : [];
    for (const value of strings)
      if (typeof value === "string") {
        const part = clipped(value, 200, 600);
        if (part) parts.push(part);
      }
  }
  return clipped(parts.join("\n").replace(/\n/g, "\u2028"), 800, MAX_TEXT_BYTES).replace(
    /\u2028/g,
    "\n",
  );
}
export function normalizeVector(v, dimensions) {
  if (
    !Array.isArray(v) ||
    v.length !== dimensions ||
    v.some((x) => typeof x !== "number" || !Number.isFinite(x))
  )
    fail("semantic_vector_invalid");
  const norm = Math.hypot(...v);
  if (!Number.isFinite(norm) || norm === 0) fail("semantic_vector_invalid");
  return v.map((x) => x / norm);
}
function privateIp(address) {
  if (isIP(address) !== 4) return false;
  const [a, b] = address.split(".").map(Number);
  return (
    address === "127.0.0.1" ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}
function directFetch(url, options) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      url,
      { method: options.method, headers: options.headers, signal: options.signal, agent: false },
      (res) => {
        try {
          if (res.statusCode !== 200) {
            res.destroy();
            reject(new SemanticError("semantic_model_unavailable"));
            return;
          }
          resolve(new Response(Readable.toWeb(res), { status: res.statusCode }));
        } catch (error) {
          res.destroy();
          reject(error);
        }
      },
    );
    req.on("error", reject);
    req.end(options.body);
  });
}
async function boundedJson(response, cap) {
  if (!response?.ok || response.redirected || !response.body) {
    await response?.body?.cancel();
    fail("semantic_model_unavailable");
  }
  const reader = response.body.getReader(),
    chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > cap) {
        await reader.cancel();
        fail("semantic_model_unavailable");
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    fail("semantic_model_unavailable");
  }
}
export function createOllamaEmbedder({
  endpoint,
  model,
  modelDigest,
  dimensions,
  lookup = dnsLookup,
  fetchImpl = directFetch,
  timeoutMs = 120000,
}) {
  validConfig({ model, modelDigest, dimensions });
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    fail("semantic_configuration_invalid");
  }
  if (
    url.protocol !== "http:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    !url.port ||
    (endpoint !== url.origin && endpoint !== url.origin + "/") ||
    !(url.hostname === "ollama" || privateIp(url.hostname)) ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1000 ||
    timeoutMs > 180000
  )
    fail("semantic_configuration_invalid");
  let pinned;
  function localOrigin() {
    if (!pinned)
      pinned = (async () => {
        if (privateIp(url.hostname)) return url.origin;
        const addresses = await lookup(url.hostname, { all: true, verbatim: true });
        if (!Array.isArray(addresses) || addresses.length !== 1 || !privateIp(addresses[0].address))
          fail("semantic_model_unavailable");
        return "http://" + addresses[0].address + ":" + url.port;
      })();
    return pinned;
  }
  async function request(path, body, cap) {
    try {
      const response = await fetchImpl(new URL(path, await localOrigin()), {
        method: body ? "POST" : "GET",
        headers: {
          accept: "application/json",
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      return await boundedJson(response, cap);
    } catch {
      fail("semantic_model_unavailable");
    }
  }
  return Object.freeze({
    model,
    modelDigest,
    dimensions,
    async verify() {
      const data = await request("/api/tags", null, 1024 * 1024);
      const matches = Array.isArray(data?.models)
        ? data.models.filter((x) => x?.name === model)
        : [];
      if (matches.length !== 1 || matches[0].digest !== modelDigest)
        fail("semantic_model_mismatch");
    },
    async embed(inputs) {
      if (
        !Array.isArray(inputs) ||
        inputs.length < 1 ||
        inputs.length > BATCH ||
        inputs.some(
          (x) => typeof x !== "string" || !x.trim() || Buffer.byteLength(x) > MAX_TEXT_BYTES,
        )
      )
        fail("semantic_request_invalid");
      const data = await request(
        "/api/embed",
        { model, input: inputs, truncate: false },
        4 * 1024 * 1024,
      );
      if (
        data?.model !== model ||
        !Array.isArray(data.embeddings) ||
        data.embeddings.length !== inputs.length
      )
        fail("semantic_model_mismatch");
      return data.embeddings.map((v) => normalizeVector(v, dimensions));
    },
  });
}
export function makeScope(head, model) {
  validConfig(model);
  if (
    !validId(head?.projectKey, 128) ||
    !Number.isSafeInteger(head?.revision) ||
    head.revision < 1 ||
    !HEX.test(head?.digest ?? "")
  )
    fail("semantic_scope_invalid");
  const tuple = [
    head.projectKey,
    head.revision,
    head.digest,
    model.model,
    model.modelDigest,
    model.dimensions,
    POLICY,
  ];
  return Object.freeze({
    scopeId: "s_" + sha(JSON.stringify(tuple)),
    projectKey: head.projectKey,
    revision: head.revision,
    digest: head.digest,
    model: model.model,
    modelDigest: model.modelDigest,
    dimensions: model.dimensions,
    textPolicy: POLICY,
  });
}
function expectedRecords(head) {
  if (!head.counts || typeof head.counts !== "object") fail("semantic_projection_integrity");
  let n = 0;
  for (const [collection, count] of Object.entries(head.counts)) {
    if (!hasCollection(collection) || !Number.isSafeInteger(count) || count < 0)
      fail("semantic_projection_integrity");
    n += count;
  }
  return n;
}
export function createSemanticService({
  model,
  source,
  store,
  enabledProjects = [],
  maxRecords = DEFAULT_RANKED_RECORDS,
}) {
  validConfig(model);
  if (!Array.isArray(enabledProjects) || enabledProjects.some((x) => !validId(x, 128)))
    fail("semantic_configuration_invalid");
  const enabled = new Set(enabledProjects),
    building = new Set();
  async function getHead(req) {
    if (!req || !enabled.has(req.projectKey)) fail("semantic_not_enabled");
    if (
      !Number.isSafeInteger(req.expectedRevision) ||
      req.expectedRevision < 1 ||
      !HEX.test(req.digest ?? "")
    )
      fail("semantic_request_invalid");
    const head = await source.loadHead(req.projectKey);
    if (
      !head ||
      head.projectKey !== req.projectKey ||
      head.revision !== req.expectedRevision ||
      head.digest !== req.digest
    )
      fail("semantic_revision_conflict");
    return head;
  }
  async function embed(inputs) {
    const vectors = await model.embed(inputs);
    if (!Array.isArray(vectors) || vectors.length !== inputs.length)
      fail("semantic_vector_invalid");
    return vectors.map((v) => normalizeVector(v, model.dimensions));
  }
  return {
    /** Operator-only: call after distinct permission and project enablement check. */
    async build(req, options) {
      const head = await getHead(req),
        scope = makeScope(head, model),
        count = expectedRecords(head);
      if (building.has(scope.scopeId)) fail("semantic_index_busy");
      assertRankedCapacity(count, maxRecords, model.dimensions);
      building.add(scope.scopeId);
      try {
        const prepared = [],
          seen = new Set(),
          totals = {};
        for (let offset = 0; offset < count + 1; offset += PAGE) {
          const rows = await source.readRows(scope, offset, PAGE);
          if (!Array.isArray(rows) || rows.length > PAGE) fail("semantic_projection_integrity");
          for (const row of rows) {
            if (
              row.project_key !== scope.projectKey ||
              row.revision !== scope.revision ||
              !hasCollection(row.collection) ||
              !validId(row.record_id)
            )
              fail("semantic_projection_integrity");
            const key = JSON.stringify([row.collection, row.record_id]);
            if (seen.has(key) || seen.size >= count) fail("semantic_projection_integrity");
            seen.add(key);
            totals[row.collection] = (totals[row.collection] ?? 0) + 1;
            const text = embeddingText(row);
            if (text)
              prepared.push({
                collection: row.collection,
                recordId: row.record_id,
                text,
                textHash: sha(text),
              });
          }
          if (rows.length < PAGE) break;
        }
        if (
          seen.size !== count ||
          Object.keys(FIELDS).some((k) => (head.counts[k] ?? 0) !== (totals[k] ?? 0))
        )
          fail("semantic_projection_integrity");
        await model.verify();
        const vectors = [];
        for (let i = 0; i < prepared.length; i += BATCH) {
          await getHead(req);
          const batch = prepared.slice(i, i + BATCH),
            embeddings = await embed(batch.map((r) => r.text));
          for (let j = 0; j < batch.length; j++) {
            const { text: _, ...record } = batch[j];
            vectors.push({ ...record, embedding: embeddings[j] });
          }
        }
        await model.verify();
        await getHead(req);
        const artifact = await store.publish(scope, vectors, count, options);
        await getHead(req);
        return { ...scope, recordCount: count, vectorCount: vectors.length, artifact };
      } finally {
        building.delete(scope.scopeId);
      }
    },
    /** Service calls only after explicit semantic permission (never inferred from query text). */
    async query(req) {
      const head = await getHead(req),
        scope = makeScope(head, model);
      if (
        typeof req.text !== "string" ||
        !req.text.trim() ||
        Buffer.byteLength(req.text) > MAX_QUERY_BYTES ||
        !Number.isInteger(req.limit) ||
        req.limit < 1 ||
        req.limit > 20
      )
        fail("semantic_request_invalid");
      const manifest = await store.manifest(scope);
      if (!manifest || manifest.scopeId !== scope.scopeId) fail("semantic_index_unavailable");
      if (
        manifest.recordCount !== expectedRecords(head) ||
        !Number.isSafeInteger(manifest.vectorCount) ||
        manifest.vectorCount < 0 ||
        manifest.vectorCount > manifest.recordCount
      )
        fail("semantic_index_integrity");
      await model.verify();
      const [vector] = await embed([req.text.normalize("NFC")]);
      await model.verify();
      await getHead(req);
      const matches = await store.search(scope, vector, req.limit, manifest.generationId);
      if (!Array.isArray(matches) || matches.length > Math.min(req.limit, manifest.vectorCount))
        fail("semantic_index_integrity");
      const seen = new Set();
      const items = matches.map((row) => {
        if (
          row.scope_id !== scope.scopeId ||
          !hasCollection(row.collection) ||
          !validId(row.record_id) ||
          typeof row.score !== "number" ||
          !Number.isFinite(row.score) ||
          Math.abs(row.score) > 1.000001
        )
          fail("semantic_index_integrity");
        const identity = JSON.stringify([row.collection, row.record_id]);
        if (seen.has(identity)) fail("semantic_index_integrity");
        seen.add(identity);
        return {
          collection: row.collection,
          id: row.record_id,
          score: Math.max(-1, Math.min(1, row.score)),
        };
      });
      await getHead(req);
      return {
        projectKey: scope.projectKey,
        revision: scope.revision,
        digest: scope.digest,
        model: scope.model,
        modelDigest: scope.modelDigest,
        dimensions: scope.dimensions,
        textPolicy: scope.textPolicy,
        items,
      };
    },
  };
}
const identityText = JSON.stringify;
const decodeId = (text) => JSON.parse(text);
function expectRows(results) {
  if (!Array.isArray(results?.[0])) fail("semantic_index_integrity");
  return results[0];
}
/** Restrict source to the existing projected fields, not canonical snapshots. */
export function createSurrealSemanticSource(rpc, repository) {
  return {
    loadHead: (key) => repository.loadHead(key),
    async readRows(scope, offset, limit) {
      const result = await rpc.query(
        "SELECT project_key,revision,collection,record_id,field_json FROM lum_index_record WHERE project_key = $key AND revision = $rev ORDER BY collection,record_id LIMIT $limit START $offset;",
        { key: identityText(scope.projectKey), rev: scope.revision, limit, offset },
      );
      return expectRows(result).map((row) => ({
        ...row,
        project_key: decodeId(row.project_key),
        record_id: decodeId(row.record_id),
      }));
    },
  };
}
export const SEMANTIC_SCHEMA = `
DEFINE TABLE IF NOT EXISTS lum_semantic_manifest SCHEMAFULL TYPE NORMAL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS scope_id ON lum_semantic_manifest TYPE string;
DEFINE FIELD IF NOT EXISTS generation_id ON lum_semantic_manifest TYPE option<string>;
DEFINE FIELD IF NOT EXISTS project_key ON lum_semantic_manifest TYPE string;
DEFINE FIELD IF NOT EXISTS revision ON lum_semantic_manifest TYPE int;
DEFINE FIELD IF NOT EXISTS document_digest ON lum_semantic_manifest TYPE string;
DEFINE FIELD IF NOT EXISTS model ON lum_semantic_manifest TYPE string;
DEFINE FIELD IF NOT EXISTS model_digest ON lum_semantic_manifest TYPE string;
DEFINE FIELD IF NOT EXISTS dimensions ON lum_semantic_manifest TYPE int;
DEFINE FIELD IF NOT EXISTS text_policy ON lum_semantic_manifest TYPE string;
DEFINE FIELD IF NOT EXISTS record_count ON lum_semantic_manifest TYPE int;
DEFINE FIELD IF NOT EXISTS vector_count ON lum_semantic_manifest TYPE int;
DEFINE FIELD IF NOT EXISTS built_at ON lum_semantic_manifest TYPE datetime;
DEFINE INDEX IF NOT EXISTS semantic_manifest_identity ON lum_semantic_manifest FIELDS scope_id UNIQUE;
DEFINE TABLE IF NOT EXISTS lum_semantic_embedding SCHEMAFULL TYPE NORMAL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS scope_id ON lum_semantic_embedding TYPE string;
DEFINE FIELD IF NOT EXISTS collection ON lum_semantic_embedding TYPE string;
DEFINE FIELD IF NOT EXISTS record_id ON lum_semantic_embedding TYPE string;
DEFINE FIELD IF NOT EXISTS text_hash ON lum_semantic_embedding TYPE string;
DEFINE FIELD IF NOT EXISTS embedding ON lum_semantic_embedding TYPE array<float>;
DEFINE FIELD IF NOT EXISTS embedding.* ON lum_semantic_embedding TYPE float;
DEFINE INDEX IF NOT EXISTS semantic_embedding_scope ON lum_semantic_embedding FIELDS scope_id;
DEFINE INDEX IF NOT EXISTS semantic_embedding_identity ON lum_semantic_embedding FIELDS scope_id,collection,record_id UNIQUE;
`;
export function createSurrealSemanticStore(rpc, { memory = false } = {}) {
  if (memory) return withVectorMemory(rpc, createSurrealSemanticStore(rpc));
  return {
    async publish(scope, vectors, recordCount, { previousRevision } = {}) {
      const builtAt = new Date().toISOString();
      const generationId = "g_" + sha(JSON.stringify([scope.scopeId, randomUUID()]));
      const manifest = {
        scope_id: scope.scopeId,
        generation_id: generationId,
        project_key: identityText(scope.projectKey),
        revision: scope.revision,
        document_digest: scope.digest,
        model: identityText(scope.model),
        model_digest: scope.modelDigest,
        dimensions: scope.dimensions,
        text_policy: scope.textPolicy,
        record_count: recordCount,
        vector_count: vectors.length,
        built_at: rpc.datetime?.(builtAt) ?? builtAt,
      };
      const rows = vectors.map((v) => ({
        key: "v_" + sha(JSON.stringify([generationId, v.collection, v.recordId])),
        data: {
          scope_id: generationId,
          collection: v.collection,
          record_id: identityText(v.recordId),
          text_hash: v.textHash,
          embedding: normalizeVector(v.embedding, scope.dimensions),
        },
      }));
      // Stage immutable rows under an unpublished ID in requests below the Earth body limit.
      // Keep old generations available to readers that already pinned the old manifest.
      const chunk = Math.min(32, Math.max(1, Math.floor(400_000 / (scope.dimensions * 12 + 1000))));
      const tracked = artifactParams("semantic", generationId, scope);
      await assertSchema(rpc, SEMANTIC_SCHEMA, "semantic_schema_mismatch");
      await rpc.query(TRACK_ARTIFACT, tracked);
      let publishing = false;
      try {
        for (let offset = 0; offset < rows.length; offset += chunk) {
          await rpc.query(
            `
BEGIN TRANSACTION ISOLATION LEVEL SNAPSHOT;
LET $tracking = UPDATE type::record("lum_ranked_artifact", $generationId)
  SET started_at = time::now() RETURN VALUE id;
IF array::len($tracking) != 1 { THROW "LUM_RANKED_ARTIFACT_MISSING"; };
FOR $row IN $batch {
  CREATE type::record("lum_semantic_embedding", $row.key) CONTENT $row.data RETURN NONE;
};
COMMIT TRANSACTION;
`,
            { generationId, batch: rows.slice(offset, offset + chunk) },
          );
        }
        publishing = true;
        await rpc.query(
          `
BEGIN TRANSACTION ISOLATION LEVEL SNAPSHOT;
${RANKED_HEAD_GUARD}
LET $count = (SELECT VALUE count() FROM lum_semantic_embedding WHERE scope_id = $generationId GROUP ALL)[0] ?? 0;
IF $count != $manifest.vector_count { THROW "LUM_SEMANTIC_GENERATION_INCOMPLETE"; };
LET $prior = SELECT generation_id,scope_id FROM ONLY type::record("lum_semantic_manifest", $scopeId);
IF $prior != NONE {
  LET $oldGeneration = $prior.generation_id ?? $prior.scope_id;
  UPDATE type::record("lum_ranked_artifact", $oldGeneration)
    SET superseded_at = time::now() WHERE superseded_at = NONE RETURN NONE;
};
UPSERT type::record("lum_semantic_manifest", $scopeId) CONTENT $manifest RETURN NONE;
${FINISH_ARTIFACT}
COMMIT TRANSACTION;
`,
          {
            scopeId: scope.scopeId,
            generationId,
            manifest,
            headKey: sha(JSON.stringify(scope.projectKey)),
            key: identityText(scope.projectKey),
            candidate: previousRevision !== undefined,
            previousRevision: previousRevision ?? 0,
            ...tracked,
            revision: scope.revision,
            digest: scope.digest,
          },
        );
        return generationId;
      } catch (error) {
        // Once publication was attempted, a lost response could hide a successful commit.
        if (!publishing) {
          await rpc
            .query(
              `BEGIN TRANSACTION;
              DELETE lum_semantic_embedding WHERE scope_id = $generationId RETURN NONE;
              DELETE type::record("lum_ranked_artifact", $generationId) RETURN NONE;
              COMMIT TRANSACTION;`,
              { generationId },
            )
            .catch(() => undefined);
        }
        throw error;
      }
    },
    async manifest(scope) {
      const [row] = expectRows(
        await rpc.query(
          "SELECT scope_id,generation_id,project_key,revision,document_digest,model,model_digest,dimensions,text_policy,record_count,vector_count FROM type::record('lum_semantic_manifest',$scopeId);",
          { scopeId: scope.scopeId },
        ),
      );
      if (!row) return null;
      if (
        row.scope_id !== scope.scopeId ||
        (row.generation_id != null && !/^g_[a-f0-9]{64}$/.test(row.generation_id)) ||
        decodeId(row.project_key) !== scope.projectKey ||
        row.revision !== scope.revision ||
        row.document_digest !== scope.digest ||
        decodeId(row.model) !== scope.model ||
        row.model_digest !== scope.modelDigest ||
        row.dimensions !== scope.dimensions ||
        row.text_policy !== scope.textPolicy
      )
        fail("semantic_index_integrity");
      return {
        scopeId: row.scope_id,
        generationId: row.generation_id ?? row.scope_id,
        recordCount: row.record_count,
        vectorCount: row.vector_count,
      };
    },
    async search(scope, embedding, limit, generationId = scope.scopeId) {
      const rows = expectRows(
        await rpc.query(
          "SELECT scope_id,collection,record_id,vector::similarity::cosine(embedding,$query) AS score FROM lum_semantic_embedding WHERE scope_id = $scopeId ORDER BY score DESC,collection,record_id LIMIT $limit;",
          { scopeId: generationId, query: normalizeVector(embedding, scope.dimensions), limit },
        ),
      );
      return rows.map((row) => {
        if (row.scope_id !== generationId) fail("semantic_index_integrity");
        return { ...row, scope_id: scope.scopeId, record_id: decodeId(row.record_id) };
      });
    },
  };
}

// Cache one immutable generation per store. The service still checks the head,
// model and manifest on every search. An incomplete page never becomes visible.
function withVectorMemory(rpc, base) {
  let current, pending;
  async function load(scope, id, n) {
    const rows = [];
    for (let offset = 0; offset <= n; offset += 128) {
      const [part] = await rpc.query(
        "SELECT scope_id,collection,record_id,embedding FROM lum_semantic_embedding WHERE scope_id=$id ORDER BY collection,record_id LIMIT 128 START $offset;",
        { id, offset },
      );
      rows.push(...part);
      if (part.length < 128) break;
    }
    if (rows.length !== n) throw Error("vector_count");
    const seen = new Set();
    return rows.map((r) => {
      const key = JSON.stringify([r.collection, r.record_id]);
      const name = decodeId(r.record_id);
      if (r.scope_id !== id || !validId(name) || !hasCollection(r.collection) || seen.has(key))
        throw Error("vector_scope");
      seen.add(key);
      return {
        collection: r.collection,
        raw: r.record_id,
        record_id: name,
        vector: Float64Array.from(normalizeVector(r.embedding, scope.dimensions)),
      };
    });
  }
  return {
    ...base,
    async search(scope, embedding, limit, id) {
      if (typeof id !== "string" || !/^g_[a-f0-9]{64}$/.test(id))
        return base.search(scope, embedding, limit, id);
      const tag = scope.scopeId + ":" + id;
      let rows;
      try {
        if (current?.tag !== tag) {
          const m = await base.manifest(scope);
          if (
            m?.generationId !== id ||
            !Number.isSafeInteger(m.vectorCount) ||
            m.vectorCount < 1 ||
            m.vectorCount * scope.dimensions > 2000000
          )
            return base.search(scope, embedding, limit, id);
          if (!pending) pending = { tag, task: load(scope, id, m.vectorCount) };
          if (pending.tag !== tag) return base.search(scope, embedding, limit, id);
          const job = pending;
          try {
            rows = await job.task;
            current = { tag, rows };
          } finally {
            if (job === pending) pending = null;
          }
        } else rows = current.rows;
      } catch {
        return base.search(scope, embedding, limit, id);
      }
      const q = normalizeVector(embedding, scope.dimensions);
      const cmp = (a, b) => (a === b ? 0 : Buffer.compare(Buffer.from(a), Buffer.from(b)));
      return rows
        .map(({ collection, record_id, vector, raw }) => {
          let score = 0;
          for (let i = 0; i < q.length; i++) score += vector[i] * q[i];
          return { collection, record_id, raw, score, scope_id: scope.scopeId };
        })
        .sort((a, b) => b.score - a.score || cmp(a.collection, b.collection) || cmp(a.raw, b.raw))
        .slice(0, limit)
        .map(({ raw, ...item }) => item);
    },
  };
}
