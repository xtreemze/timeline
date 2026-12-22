import { LOAD_PUBLICATION_PAYLOAD, withStagedPayload } from "./publication-staging.mjs";
import { canonicalJson, documentDigest, HttpError, recordKey } from "./service.mjs";

export const MAX_RPC_REQUEST_BYTES = 4 * 1024 * 1024;
export const MAX_RPC_RESPONSE_BYTES = 40 * 1024 * 1024;
export const SAFE_NAME = /^[A-Za-z][A-Za-z0-9_]{0,62}$/;
export const identityText = (value) => JSON.stringify(value);
const identityValue = (value) => JSON.parse(value);
const decodeRow = (row) => ({ ...row, record_id: identityValue(row.record_id) });
export class DatabaseError extends Error {
  constructor(kind = "database_unavailable") {
    super(kind);
    this.kind = kind;
  }
}
async function boundedResponse(response, cap) {
  if (!response.body) throw new DatabaseError();
  const reader = response.body.getReader(),
    chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > cap) {
        await reader.cancel();
        throw new DatabaseError("database_response_too_large");
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new DatabaseError();
  }
}
// All data values are JSON RPC parameters, never executable query text.
export function createSurrealRpc({
  url,
  namespace,
  database,
  username,
  password,
  root = false,
  fetchImpl = fetch,
  timeoutMs = 120000,
}) {
  const endpoint = new URL(url);
  if (
    !["http:", "https:"].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    (endpoint.pathname !== "/" && endpoint.pathname !== "")
  )
    throw new Error("Invalid database endpoint");
  if (
    !SAFE_NAME.test(namespace) ||
    !SAFE_NAME.test(database) ||
    !SAFE_NAME.test(username) ||
    typeof password !== "string" ||
    !password.length
  )
    throw new Error("Invalid database connection settings");
  let session = null,
    inflight = null;
  async function login() {
    if (session?.expires > Date.now()) return session.token;
    if (inflight) return inflight;
    inflight = (async () => {
      const response = await fetchImpl(new URL("/signin", endpoint), {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          user: username,
          pass: password,
          ...(root ? {} : { NS: namespace, DB: database }),
        }),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new DatabaseError("database_authentication_failed");
      const data = await boundedResponse(response, 65536);
      if (typeof data.token !== "string" || data.token.length > 16384)
        throw new DatabaseError("database_authentication_failed");
      session = { token: data.token, expires: Date.now() + 240000 };
      return session.token;
    })();
    try {
      return await inflight;
    } finally {
      inflight = null;
    }
  }
  async function rpc(sql, params = {}, scope = "database") {
    const body = JSON.stringify({ id: 1, method: "query", params: [sql, params] });
    if (Buffer.byteLength(body) > MAX_RPC_REQUEST_BYTES)
      throw new HttpError(413, "database_request_too_large");
    async function send(token) {
      const headers = {
        "content-type": "application/json",
        accept: "application/json",
        authorization: "Bearer " + token,
      };
      if (scope !== "root") headers["surreal-ns"] = namespace;
      if (scope === "database") headers["surreal-db"] = database;
      return fetchImpl(new URL("/rpc", endpoint), {
        method: "POST",
        headers,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    }
    let response;
    try {
      response = await send(await login());
      if (response.status === 401) {
        session = null;
        await response.body?.cancel();
        response = await send(await login());
      }
      if (!response.ok) throw new DatabaseError();
      const data = await boundedResponse(response, MAX_RPC_RESPONSE_BYTES);
      if (data?.error || !Array.isArray(data?.result))
        throw new DatabaseError("database_query_failed");
      const errors = data.result.filter((entry) => entry?.status !== "OK");
      if (errors.length) {
        // SurrealDB errors may contain private values; only recognize fixed internal conflict markers.
        const conflict = errors.some(
          (entry) =>
            typeof entry.result === "string" &&
            /LUM_REVISION_CONFLICT|transaction conflict|write conflict/i.test(entry.result),
        );
        throw new DatabaseError(conflict ? "conflict" : "database_query_failed");
      }
      return data.result.map((entry) => entry.result);
    } catch (error) {
      if (error instanceof DatabaseError || error instanceof HttpError) throw error;
      throw new DatabaseError();
    }
  }
  return { query: rpc };
}
const BEGIN_WRITE = `
BEGIN TRANSACTION ISOLATION LEVEL SNAPSHOT;
LET $head_id = type::record("lum_project_head", $key);
LET $previous = SELECT VALUE revision FROM $head_id;
LET $current = $previous[0] ?? 0;
IF $current != $expected { THROW "LUM_REVISION_CONFLICT"; };
FOR $artifact IN $artifacts {
  LET $tracked = SELECT * FROM ONLY type::record("lum_ranked_artifact", $artifact);
  IF $tracked.project_key != $head_data.project_key OR $tracked.revision != $head_data.revision
      OR $tracked.digest != $head_data.digest OR $tracked.published_at = NONE {
    THROW "LUM_RANKED_NOT_READY";
  };
  IF $tracked.kind = "lexical" {
    LET $manifest = SELECT * FROM ONLY type::record("lum_lexical_manifest", $tracked.scope_id);
    IF $manifest.record_count != $rankedCount { THROW "LUM_RANKED_NOT_READY"; };
  } ELSE IF $tracked.kind = "semantic" {
    LET $manifest = SELECT * FROM ONLY type::record("lum_semantic_manifest", $tracked.scope_id);
    IF $manifest.generation_id != $artifact OR $manifest.record_count != $rankedCount
      OR $manifest.vector_count < 0 OR $manifest.vector_count > $rankedCount {
      THROW "LUM_RANKED_NOT_READY";
    };
  } ELSE { THROW "LUM_RANKED_NOT_READY"; };
  UPDATE $tracked.id SET published_at = time::now() RETURN NONE;
};
`;
const CREATE_REVISION = `
CREATE type::record("lum_project_revision", $revision_key) CONTENT $revision_data RETURN NONE;
`;
const WRITE_ROWS = `
-- Bind endpoints to entity rows of this exact project and revision before bulk insertion.
LET $entities = object::from_entries($rows.filter(|$r|
  $r.data.collection = "entities" AND $r.data.project_key = $head_data.project_key
    AND $r.data.revision = $head_data.revision
).map(|$r| [$r.key, $r.data.record_id]));
IF !$edges.all(|$e| $e.data.project_key = $head_data.project_key
    AND $e.data.revision = $head_data.revision
    AND $entities[$e.from] = $e.data.subject_id
    AND $entities[$e.to] = $e.data.object_id) {
  THROW "LUM_GRAPH_SCOPE_MISMATCH";
};
IF array::len($rows) > 0 {
  LET $records = $rows.map(|$r| object::extend($r.data, { id: type::record("lum_index_record", $r.key) }));
  INSERT INTO lum_index_record $records RETURN NONE;
};
IF array::len($edges) > 0 {
  LET $relations = $edges.map(|$e| object::extend($e.data, {
    in: type::record("lum_index_record", $e.from),
    out: type::record("lum_index_record", $e.to)
  }));
  INSERT RELATION INTO lum_graph_action $relations RETURN NONE;
};
`;
const ADVANCE = `
IF array::len($artifacts) > 0 AND $current > 0 {
  UPDATE lum_ranked_artifact SET superseded_at = time::now()
    WHERE project_key = $head_data.project_key AND revision = $current AND superseded_at = NONE
    RETURN NONE;
};
UPSERT $head_id CONTENT $head_data RETURN NONE;
`;
const COMMIT = "COMMIT TRANSACTION;";
const WRITE = CREATE_REVISION + WRITE_ROWS + ADVANCE;
const SDK_INSERTS = `
IF array::len($records) > 0 { INSERT INTO lum_index_record $records RETURN NONE; };
IF array::len($relations) > 0 { INSERT RELATION INTO lum_graph_action $relations RETURN NONE; };
`;
const SDK_WRITE = BEGIN_WRITE + CREATE_REVISION + SDK_INSERTS + ADVANCE + COMMIT;
const SDK_STAGED_WRITE =
  BEGIN_WRITE +
  LOAD_PUBLICATION_PAYLOAD +
  `
LET $revision_data = object::extend($revision_meta, { document_json: $payload.document_json });
` +
  CREATE_REVISION +
  SDK_INSERTS +
  ADVANCE +
  `
DELETE lum_publication_batch WHERE attempt = $attempt RETURN NONE;
` +
  COMMIT;
const DIRECT_WRITE = BEGIN_WRITE + WRITE + COMMIT;
const STAGED_WRITE =
  BEGIN_WRITE +
  `
${LOAD_PUBLICATION_PAYLOAD}LET $revision_data = object::extend($revision_meta, { document_json: $payload.document_json });
LET $rows = $payload.rows;
LET $edges = $payload.edges;
` +
  WRITE +
  `
DELETE lum_publication_batch WHERE attempt = $attempt RETURN NONE;
` +
  COMMIT;

function savedAtFrom(value) {
  // Hosted revision timestamps use the same millisecond format across transports.
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) throw new DatabaseError("database_integrity_failure");
  return new Date(instant).toISOString();
}

function headFrom(row) {
  if (!row) return null;
  const revision = Number(row.revision);
  if (!Number.isSafeInteger(revision) || revision < 1 || !/^[a-f0-9]{64}$/.test(row.digest))
    throw new DatabaseError("database_integrity_failure");
  return {
    projectKey: identityValue(row.project_key),
    revision,
    savedAt: savedAtFrom(row.saved_at),
    digest: row.digest,
    counts: JSON.parse(row.counts_json),
  };
}
export class SurrealRepository {
  constructor(rpc) {
    this.rpc = rpc;
  }
  async health() {
    await this.rpc.query("RETURN 1;");
  }
  async loadHead(key) {
    const [rows] = await this.rpc.query(
      'SELECT project_key, revision, saved_at, digest, counts_json FROM type::record("lum_project_head", $key);',
      { key: documentDigest(key) },
    );
    return headFrom(rows[0]);
  }
  async loadSnapshot(key, revision) {
    const [rows] = await this.rpc.query(
      'SELECT project_key, revision, saved_at, digest, document_json FROM type::record("lum_project_revision", $id);',
      { id: documentDigest([key, revision]) },
    );
    const row = rows[0];
    if (!row) return null;
    const document = JSON.parse(row.document_json);
    if (
      identityValue(row.project_key) !== key ||
      Number(row.revision) !== revision ||
      documentDigest(document) !== row.digest
    )
      throw new DatabaseError("database_integrity_failure");
    return {
      projectKey: key,
      revision,
      savedAt: savedAtFrom(row.saved_at),
      digest: row.digest,
      document,
    };
  }
  async save(snapshot, expectedRevision, projection, principal = {}, { beforeCommit } = {}) {
    const common = {
      project_key: identityText(snapshot.projectKey),
      revision: snapshot.revision,
      saved_at: this.rpc.datetime?.(snapshot.savedAt) ?? snapshot.savedAt,
      digest: snapshot.digest,
    };
    const document_json = canonicalJson(snapshot.document);
    const { rows, edges, revision_meta, ...params } = {
      key: documentDigest(snapshot.projectKey),
      expected: expectedRevision,
      rankedCount: projection.rows.length,
      revision_key: documentDigest([snapshot.projectKey, snapshot.revision]),
      revision_meta: {
        ...common,
        actor_issuer: identityText(principal.issuer ?? ""),
        actor_subject: identityText(principal.subject ?? ""),
      },
      head_data: { ...common, counts_json: canonicalJson(projection.counts) },
      rows: projection.rows.map(({ key, data }) => ({
        key,
        data: {
          ...data,
          project_key: identityText(data.project_key),
          record_id: identityText(data.record_id),
          search_text: " " + data.search_text,
        },
      })),
      edges: projection.edges.map(({ from, to, data }) => ({
        from,
        to,
        data: {
          ...data,
          project_key: identityText(data.project_key),
          record_id: identityText(data.record_id),
          subject_id: identityText(data.subject_id),
          object_id: identityText(data.object_id),
        },
      })),
    };
    const serialized = JSON.stringify({ document_json, rows, edges });
    try {
      // For bounded SDK requests, bind native record IDs directly. Avoid retaining
      // the entire projection inside each server-side iterator on small instances.
      if (this.rpc.indexId && Buffer.byteLength(JSON.stringify({ rows, edges })) <= 900 * 1024) {
        const { projectKey, revision } = snapshot;
        const entities = new Map();
        const records = rows.map(({ key, data }) => {
          if (
            data.project_key !== common.project_key ||
            data.revision !== revision ||
            key !== recordKey(projectKey, revision, data.collection, identityValue(data.record_id))
          )
            throw new DatabaseError("database_query_failed");
          const id = this.rpc.indexId(key);
          if (data.collection === "entities") entities.set(key, { id, canonical: data.record_id });
          return { ...data, id };
        });
        const relations = edges.map(({ from, to, data }) => {
          const left = entities.get(from),
            right = entities.get(to);
          if (
            data.project_key !== common.project_key ||
            data.revision !== revision ||
            !left ||
            !right ||
            left.canonical !== data.subject_id ||
            right.canonical !== data.object_id
          )
            throw new DatabaseError("database_query_failed");
          return { ...data, in: left.id, out: right.id };
        });
        const typed = { ...params, records, relations };
        if (Buffer.byteLength(serialized) <= 1024 * 1024) {
          const artifacts = (await beforeCommit?.()) ?? [];
          await this.rpc.query(SDK_WRITE, {
            ...typed,
            revision_data: { ...revision_meta, document_json },
            artifacts,
          });
        } else {
          if (((await this.loadHead(projectKey))?.revision ?? 0) !== expectedRevision)
            throw new HttpError(409, "revision_conflict");
          await withStagedPayload(
            this.rpc,
            projectKey,
            JSON.stringify({ document_json }),
            async (batch) => {
              const artifacts = (await beforeCommit?.()) ?? [];
              await this.rpc.query(SDK_STAGED_WRITE, {
                ...typed,
                revision_meta,
                artifacts,
                ...batch,
              });
            },
          );
        }
        return;
      }
      if (Buffer.byteLength(serialized) <= 1024 * 1024) {
        const artifacts = (await beforeCommit?.()) ?? [];
        await this.rpc.query(DIRECT_WRITE, {
          artifacts,
          ...params,
          revision_data: { ...revision_meta, document_json },
          rows,
          edges,
        });
        return;
      }

      if (((await this.loadHead(snapshot.projectKey))?.revision ?? 0) !== expectedRevision)
        throw new HttpError(409, "revision_conflict");
      await withStagedPayload(this.rpc, snapshot.projectKey, serialized, async (batch) => {
        const artifacts = (await beforeCommit?.()) ?? [];
        await this.rpc.query(STAGED_WRITE, { ...params, revision_meta, artifacts, ...batch });
      });
    } catch (error) {
      if (error instanceof DatabaseError && error.kind === "conflict")
        throw new HttpError(409, "revision_conflict");
      if (error instanceof DatabaseError && error.kind === "database_query_failed") {
        const current = await this.loadHead(snapshot.projectKey);
        if ((current?.revision ?? 0) !== expectedRevision)
          throw new HttpError(409, "revision_conflict");
      }
      throw error;
    }
  }
  async listProjectGrantKeys({ issuer, subject }, limit) {
    const [rows] = await this.rpc.query(
      "SELECT project_key FROM lum_project_grant WHERE issuer = $issuer AND subject = $subject LIMIT $limit;",
      { issuer: identityText(issuer), subject: identityText(subject), limit },
    );
    return rows.map(({ project_key }) => identityValue(project_key));
  }
  async loadLastProject({ issuer, subject }) {
    const [rows] = await this.rpc.query(
      'SELECT project_key FROM type::record("lum_account_preference", $id);',
      { id: documentDigest([issuer, subject]) },
    );
    return rows[0] ? identityValue(rows[0].project_key) : null;
  }
  async saveLastProject({ issuer, subject }, key) {
    await this.rpc.query(
      'UPSERT type::record("lum_account_preference", $id) SET project_key = $key RETURN NONE;',
      { id: documentDigest([issuer, subject]), key: identityText(key) },
    );
  }
  async resolveGrant({ issuer, subject, projectKey }) {
    const [rows] = await this.rpc.query(
      'SELECT issuer, subject, project_key, role, actions, task_scope_json FROM type::record("lum_project_grant", $id);',
      { id: documentDigest([projectKey, issuer, subject]) },
    );
    const grant = rows[0];
    return grant
      ? {
          role: grant.role,
          issuer: identityValue(grant.issuer),
          subject: identityValue(grant.subject),
          projectKey: identityValue(grant.project_key),
          ...(grant.role === "service" ? { actions: grant.actions } : {}),
          ...(grant.role === "task"
            ? { taskScope: JSON.parse(grant.task_scope_json ?? "null") }
            : {}),
        }
      : null;
  }
  async listRows(key, revision, opts, offset, limit) {
    const conditions = ["project_key = $key", "revision = $revision"];
    const params = { key: identityText(key), revision, offset, limit };
    if (opts.collection) {
      conditions.push("collection = $collection");
      params.collection = opts.collection;
    }
    if (opts.text) {
      conditions.push("string::contains(search_text, $text)");
      params.text = opts.text;
    }
    if (opts.ids) {
      conditions.push("record_id IN $ids");
      params.ids = opts.ids.map(identityText);
    }
    const [rows] = await this.rpc.query(
      "SELECT collection, record_id, field_json FROM lum_index_record WHERE " +
        conditions.join(" AND ") +
        " ORDER BY collection, record_id LIMIT $limit START $offset;",
      params,
    );
    return rows.map(decodeRow);
  }
  async neighborhood(key, revision, opts, offset, limit) {
    const selected = new Set([opts.entityId]),
      actions = new Set();
    let frontier = [opts.entityId];
    for (let d = 0; d < opts.depth && frontier.length; d++) {
      const [edges] = await this.rpc.query(
        "SELECT record_id, subject_id, object_id FROM lum_graph_action WHERE project_key = $key AND revision = $revision AND (subject_id IN $frontier OR object_id IN $frontier) ORDER BY record_id LIMIT 250;",
        { key: identityText(key), revision, frontier: frontier.map(identityText) },
      );
      const next = new Set();
      for (const edge of edges) {
        actions.add(identityValue(edge.record_id));
        for (const id of [edge.subject_id, edge.object_id].map(identityValue)) {
          if (!selected.has(id)) next.add(id);
          selected.add(id);
        }
      }
      frontier = [...next];
    }
    const [rows] = await this.rpc.query(
      'SELECT collection, record_id, field_json FROM lum_index_record WHERE project_key = $key AND revision = $revision AND ((collection = "entities" AND record_id IN $entities) OR (collection = "relationships" AND record_id IN $actions)) ORDER BY collection, record_id LIMIT $limit START $offset;',
      {
        key: identityText(key),
        revision,
        entities: [...selected].map(identityText),
        actions: [...actions].map(identityText),
        offset,
        limit,
      },
    );
    return rows.map(decodeRow);
  }
}
