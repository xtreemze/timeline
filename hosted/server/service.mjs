import { createHash, createHmac, randomBytes } from "node:crypto";
import { validateProjectInterchange } from "../../src/application/project-interchange.ts";
import { createProposalService, PROPOSAL_BYTES } from "./proposal.mjs";

const PROJECT_KEY = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const LIMIT_BYTES = 32 * 1024 * 1024;
const QUERY_BYTES = 32 * 1024;
const MAX_PAGE_BYTES = 20 * 1024;
const MAX_OFFSET = 10000;
export const COLLECTIONS = [
  "entities",
  "relationships",
  "occurrences",
  "trajectories",
  "places",
  "sources",
  "categories",
  "stories",
];
const FIELDS = {
  entities: ["type", "name", "alternateNames", "identityResolution", "sourceIds"],
  relationships: [
    "subjectId",
    "objectId",
    "predicate",
    "role",
    "occurrenceType",
    "placeId",
    "itemIds",
    "sourceIds",
    "time",
  ],
  occurrences: ["title", "occurrenceType", "time", "placeId", "relationshipIds", "sourceIds"],
  trajectories: [
    "observedEntityIds",
    "sourceIds",
    "sourceArtifactIds",
    "sampleCount",
    "time",
    "bounds",
  ],
  places: ["name", "geographicIdentifier", "sourceIds"],
  sources: ["kind", "title", "sourceName", "note", "publishedAt"],
  categories: ["name", "description"],
  stories: ["title", "description", "occurrenceIds", "placeIds"],
};
const ALL_FIELDS = new Set(Object.values(FIELDS).flat());
export class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
function invalid(code = "invalid_request") {
  throw new HttpError(400, code);
}

export function canonicalJson(value, depth = 0) {
  if (depth > 64) throw new HttpError(422, "document_too_deep");
  if (Array.isArray(value))
    return "[" + value.map((v) => canonicalJson(v, depth + 1)).join(",") + "]";
  if (value !== null && typeof value === "object") {
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key], depth + 1))
        .join(",") +
      "}"
    );
  }
  if (typeof value === "number" && !Number.isFinite(value))
    throw new HttpError(422, "invalid_json_number");
  return JSON.stringify(value);
}
export function documentDigest(document) {
  return createHash("sha256").update(canonicalJson(document)).digest("hex");
}
export function recordKey(projectKey, revision, collection, recordId) {
  return documentDigest([projectKey, revision, collection, recordId]);
}
export function buildProjection(projectKey, revision, document) {
  const rows = [],
    edges = [],
    counts = {};
  for (const collection of COLLECTIONS) {
    const records = document.project[collection] ?? [];
    counts[collection] = records.length;
    for (const item of records) {
      const fieldData = Object.fromEntries(
        FIELDS[collection].filter((f) => Object.hasOwn(item, f)).map((f) => [f, item[f]]),
      );
      const key = recordKey(projectKey, revision, collection, item.id);
      rows.push({
        key,
        data: {
          project_key: projectKey,
          revision,
          collection,
          record_id: item.id,
          field_json: canonicalJson(fieldData),
          search_text: [
            item.id,
            ...Object.values(fieldData)
              .filter(
                (v) =>
                  typeof v === "string" ||
                  (Array.isArray(v) && v.every((x) => typeof x === "string")),
              )
              .flat(),
          ]
            .join(" ")
            .toLowerCase(),
        },
      });
      if (collection === "relationships") {
        edges.push({
          from: recordKey(projectKey, revision, "entities", item.subjectId),
          to: recordKey(projectKey, revision, "entities", item.objectId),
          data: {
            project_key: projectKey,
            revision,
            record_id: item.id,
            subject_id: item.subjectId,
            object_id: item.objectId,
            predicate: item.predicate,
          },
        });
      }
    }
  }
  return { rows, edges, counts };
}

function assertPlain(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) invalid();
}
function assertKeys(value, allowed) {
  assertPlain(value);
  if (Object.keys(value).some((k) => !allowed.includes(k))) invalid("unknown_request_field");
}
function integer(v, min, max) {
  return Number.isSafeInteger(v) && v >= min && v <= max;
}
function cleanText(s, max = 256) {
  return typeof s === "string" && s.length > 0 && s.length <= max;
}

function seal(secret, value) {
  return createHmac("sha256", secret).update(canonicalJson(value)).digest("hex");
}
function parseQuery(raw, head, principal, secret) {
  assertKeys(raw, [
    "kind",
    "expectedRevision",
    "collection",
    "limit",
    "cursor",
    "fields",
    "text",
    "ids",
    "entityId",
    "depth",
  ]);
  if (!["metadata", "search", "record", "neighborhood"].includes(raw.kind))
    invalid("unknown_query_kind");
  if (raw.expectedRevision !== undefined) {
    if (!integer(raw.expectedRevision, 0, Number.MAX_SAFE_INTEGER)) invalid("invalid_revision");
    if (raw.expectedRevision !== head.revision) throw new HttpError(409, "revision_conflict");
  }
  const opts = { kind: raw.kind, limit: raw.limit ?? 12 };
  if (!integer(opts.limit, 1, 50)) invalid("invalid_limit");
  if (raw.collection !== undefined) {
    if (!COLLECTIONS.includes(raw.collection) || !["search", "record"].includes(raw.kind))
      invalid("invalid_collection");
    opts.collection = raw.collection;
  }
  if (raw.fields !== undefined) {
    if (
      raw.kind === "metadata" ||
      !Array.isArray(raw.fields) ||
      raw.fields.length > 12 ||
      raw.fields.some(
        (f) =>
          f !== "id" &&
          (!ALL_FIELDS.has(f) || (opts.collection && !FIELDS[opts.collection].includes(f))),
      )
    )
      invalid("invalid_fields");
    opts.fields = [...new Set(raw.fields)].filter((f) => f !== "id").sort();
  }
  if (raw.kind === "search") {
    if (typeof raw.text !== "string" || !cleanText(raw.text.trim(), 256))
      invalid("invalid_search_text");
    opts.text = raw.text.trim().toLowerCase();
  } else if (raw.text !== undefined) invalid("invalid_search_text");
  if (raw.kind === "record") {
    if (
      !opts.collection ||
      !Array.isArray(raw.ids) ||
      raw.ids.length < 1 ||
      raw.ids.length > 50 ||
      raw.ids.some((id) => !cleanText(id, 512))
    )
      invalid("invalid_record_ids");
    opts.ids = [...new Set(raw.ids)].sort();
  } else if (raw.ids !== undefined) invalid("invalid_record_ids");
  if (raw.kind === "neighborhood") {
    if (!cleanText(raw.entityId, 512) || !integer(raw.depth ?? 1, 1, 2))
      invalid("invalid_neighborhood");
    opts.entityId = raw.entityId;
    opts.depth = raw.depth ?? 1;
  } else if (raw.entityId !== undefined || raw.depth !== undefined) invalid("invalid_neighborhood");
  const identity =
    typeof principal === "object" ? [principal.issuer, principal.subject] : [principal];
  const fingerprint = seal(secret, [head.projectKey, head.revision, identity, opts]);
  let offset = 0;
  if (raw.cursor !== undefined) {
    if (!cleanText(raw.cursor, 512)) invalid("invalid_cursor");
    try {
      const c = JSON.parse(Buffer.from(raw.cursor, "base64url").toString("utf8"));
      if (
        c.fingerprint !== fingerprint ||
        !integer(c.offset, 1, MAX_OFFSET) ||
        c.signature !== seal(secret, [fingerprint, c.offset])
      )
        invalid("invalid_cursor");
      offset = c.offset;
    } catch {
      invalid("invalid_cursor");
    }
  }
  return { opts, fingerprint, offset };
}
function clippedFields(row, fields, searchTerm) {
  const original = JSON.parse(row.field_json);
  const values = {},
    truncatedFields = [];
  for (const field of fields ?? FIELDS[row.collection]) {
    if (!Object.hasOwn(original, field)) continue;
    const value = original[field];
    // Never return arbitrary attributes, raw attachments, credentials or long source bodies.
    // Truncation is explicit; original source remains in the authorized export.
    const size = Buffer.byteLength(JSON.stringify(value));
    if (size > 1000) {
      if (typeof value === "string") {
        const match = searchTerm ? value.toLowerCase().indexOf(searchTerm) : -1;
        const start = match < 0 ? 0 : Math.max(0, match - 60);
        values[field] = Array.from(value.slice(start)).slice(0, 200).join("");
      } else if (Array.isArray(value))
        values[field] = value
          .slice(0, 5)
          .filter((v) => Buffer.byteLength(JSON.stringify(v)) <= 200);
      truncatedFields.push(field);
    } else values[field] = value;
  }
  return {
    collection: row.collection,
    id: row.record_id,
    fields: values,
    ...(truncatedFields.length ? { truncatedFields } : {}),
  };
}
// Operator-owned task manifests never inherit project-wide visibility. A scope is
// pinning and field authorization, not automatic evidence classification.
export function normalizeTaskScope(scope, nowMs) {
  const deny = () => {
    throw new HttpError(403, "invalid_task_scope");
  };
  const exact = (obj, keys) =>
    obj &&
    typeof obj === "object" &&
    !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length &&
    keys.every((k) => Object.hasOwn(obj, k));
  if (
    !exact(scope, ["revision", "digest", "expiresAt", "records"]) ||
    !integer(scope.revision, 1, Number.MAX_SAFE_INTEGER) ||
    typeof scope.digest !== "string" ||
    !/^[a-f0-9]{64}$/.test(scope.digest) ||
    typeof scope.expiresAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(scope.expiresAt) ||
    !Array.isArray(scope.records) ||
    scope.records.length < 1 ||
    scope.records.length > 16
  )
    deny();
  const expiresMs = Date.parse(scope.expiresAt);
  if (
    !Number.isFinite(expiresMs) ||
    new Date(expiresMs).toISOString() !== scope.expiresAt ||
    !Number.isFinite(nowMs) ||
    expiresMs <= nowMs ||
    expiresMs - nowMs > 24 * 60 * 60 * 1000
  )
    deny();
  const seen = new Set();
  for (const record of scope.records) {
    if (
      !exact(record, ["collection", "id", "fields"]) ||
      !COLLECTIONS.includes(record.collection) ||
      !cleanText(record.id, 512) ||
      /[\u0000-\u001f\u007f]/u.test(record.id) ||
      !Array.isArray(record.fields) ||
      record.fields.length < 1 ||
      record.fields.length > FIELDS[record.collection].length ||
      !record.fields.every((f) => FIELDS[record.collection].includes(f)) ||
      new Set(record.fields).size !== record.fields.length
    )
      deny();
    const identity = canonicalJson([record.collection, record.id]);
    if (seen.has(identity)) deny();
    seen.add(identity);
  }
  if (Buffer.byteLength(canonicalJson(scope)) > 16 * 1024) deny();
  return structuredClone(scope);
}
async function taskView(repository, key, scope) {
  const head = await repository.loadHead(key);
  if (!head || head.revision !== scope.revision || head.digest !== scope.digest)
    throw new HttpError(409, "task_revision_conflict");
  if (head.projectKey !== key) throw new HttpError(503, "snapshot_integrity_failure");
  const groups = new Map();
  for (const record of scope.records) {
    const group = groups.get(record.collection) ?? [];
    group.push(record.id);
    groups.set(record.collection, group);
  }
  const rows = (
    await Promise.all(
      [...groups].map(([collection, ids]) =>
        repository.listRows(key, scope.revision, { collection, ids }, 0, ids.length),
      ),
    )
  ).flat();
  const items = scope.records.map((record) => {
    const matching = rows.filter(
      (row) => row.collection === record.collection && row.record_id === record.id,
    );
    if (matching.length !== 1) throw new HttpError(422, "task_record_unavailable");
    return clippedFields(matching[0], record.fields);
  });
  const result = {
    projectKey: key,
    revision: head.revision,
    digest: head.digest,
    items,
    nextCursor: null,
  };
  if (Buffer.byteLength(JSON.stringify(result)) > MAX_PAGE_BYTES)
    throw new HttpError(422, "task_view_too_large");
  return result;
}
function publicHead(head) {
  return {
    projectKey: head.projectKey,
    revision: head.revision,
    savedAt: head.savedAt,
    digest: head.digest,
  };
}
function cursorFor(secret, fingerprint, offset) {
  return Buffer.from(
    JSON.stringify({ fingerprint, offset, signature: seal(secret, [fingerprint, offset]) }),
  ).toString("base64url");
}
async function runQuery(repository, key, raw, principal, secret) {
  const head = await repository.loadHead(key);
  if (!head) throw new HttpError(404, "project_not_found");
  if (head.projectKey !== key) throw new HttpError(503, "snapshot_integrity_failure");
  const { opts, fingerprint, offset } = parseQuery(raw, head, principal, secret);
  const envelope = { projectKey: key, revision: head.revision, digest: head.digest };
  if (opts.kind === "metadata") {
    const items = COLLECTIONS.slice(offset, offset + opts.limit).map((collection) => ({
      collection,
      count: head.counts[collection] ?? 0,
    }));
    const next = offset + items.length;
    return {
      ...envelope,
      items,
      nextCursor: next < COLLECTIONS.length ? cursorFor(secret, fingerprint, next) : null,
    };
  }
  let rows;
  if (opts.kind === "neighborhood") {
    rows = await repository.neighborhood(key, head.revision, opts, offset, opts.limit + 1);
  } else {
    rows = await repository.listRows(key, head.revision, opts, offset, opts.limit + 1);
  }
  let page = { ...envelope, items: [], nextCursor: null };
  for (const row of rows.slice(0, opts.limit)) {
    const item = clippedFields(row, opts.fields, opts.text);
    const items = [...page.items, item];
    const next = offset + items.length;
    const more = rows.length > items.length && next <= MAX_OFFSET;
    const candidate = {
      ...envelope,
      items,
      nextCursor: more ? cursorFor(secret, fingerprint, next) : null,
    };
    // Count the exact JSON response, including IDs, multibyte characters and pagination.
    if (Buffer.byteLength(JSON.stringify(candidate)) > MAX_PAGE_BYTES) {
      // Preserve canonical IDs and pagination; never silently truncate or skip an oversized row.
      if (page.items.length === 0) throw new HttpError(422, "query_row_too_large");
      break;
    }
    page = candidate;
  }
  return page;
}
async function jsonBody(req, cap) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? ""))
    throw new HttpError(415, "expected_json");
  const contentLength = req.headers["content-length"];
  if (contentLength && (!/^\d+$/.test(contentLength) || Number(contentLength) > cap))
    throw new HttpError(413, "body_too_large");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > cap) throw new HttpError(413, "body_too_large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    invalid("invalid_json");
  }
}
function send(res, status, data, extra = {}) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extra,
  });
  res.end(JSON.stringify(data));
}
export function createHandler({
  repository,
  defaultProjectKey = "",
  authenticate,
  authorize,
  ranked,
  preparePublication,
  now = () => new Date().toISOString(),
  onFailure = () => {},
}) {
  if (
    typeof defaultProjectKey !== "string" ||
    (defaultProjectKey && !PROJECT_KEY.test(defaultProjectKey))
  )
    throw new TypeError("Invalid default project key");
  const cursorSecret = randomBytes(32);
  const publish = (next, expected, projection, principal, verifyGrant) =>
    repository.save(next, expected, projection, principal, {
      beforeCommit: async () => {
        if (preparePublication) await verifyGrant();
        const artifacts = await preparePublication?.(next, expected, projection);
        await verifyGrant();
        return artifacts ?? [];
      },
    });
  // Preferences never grant access. Use the same export boundary as snapshots and
  // conceal both an unavailable and an unauthorized key at these entry points.
  const canExport = async (principal, key) => {
    try {
      await authorize(principal, key, "export");
      return true;
    } catch (error) {
      if (error?.status === 403) return false;
      throw error;
    }
  };
  const requireExport = async (principal, key) => {
    if (!(await canExport(principal, key))) throw new HttpError(404, "not_found");
  };
  const acceptedHead = async (key) => {
    const head = await repository.loadHead(key);
    if (head && head.projectKey !== key) throw new HttpError(503, "snapshot_integrity_failure");
    return head;
  };
  const accountCatalog = async (principal) => {
    const limit = 128;
    const candidates = await repository.listProjectGrantKeys(principal, limit + 1);
    if (candidates.length > limit) throw new HttpError(422, "project_catalog_too_large");
    const keys = [
      ...new Set(candidates.filter((key) => typeof key === "string" && PROJECT_KEY.test(key))),
    ].sort();
    const last = keys.length ? await repository.loadLastProject(principal) : null;
    const projects = [];
    // Bound parallel remote queries; recheck the export grant after the metadata read.
    for (let offset = 0; offset < keys.length; offset += 8) {
      const current = await Promise.all(
        keys
          .slice(offset, offset + 8)
          .map(async (key) =>
            (await canExport(principal, key)) &&
            (await acceptedHead(key)) &&
            (await canExport(principal, key))
              ? { projectKey: key }
              : null,
          ),
      );
      projects.push(...current.filter(Boolean));
    }
    return {
      projects,
      lastProjectKey: projects.some(({ projectKey }) => projectKey === last) ? last : null,
    };
  };
  const proposals = createProposalService({ repository, authorize, now, publish });
  return async (req, res) => {
    try {
      if (req.url === "/healthz" && req.method === "GET") {
        await repository.health();
        return send(res, 200, { status: "ok" });
      }
      if (req.url === "/v1/default-project") {
        if (req.method !== "GET") throw new HttpError(405, "method_not_allowed");
        const principal = await authenticate(req.headers.authorization);
        if (!defaultProjectKey) throw new HttpError(404, "not_found");
        try {
          await authorize(principal, defaultProjectKey, "export");
        } catch (error) {
          // A denied default must look the same as an unconfigured one.
          if (error?.status === 403) throw new HttpError(404, "not_found");
          throw error;
        }
        // No project list, access token or snapshot. The normal snapshot route
        // independently rechecks the grant when the client requests the file.
        return send(res, 200, { projectKey: defaultProjectKey });
      }
      if (req.url === "/v1/projects") {
        if (req.method !== "GET") throw new HttpError(405, "method_not_allowed");
        const principal = await authenticate(req.headers.authorization);
        return send(res, 200, await accountCatalog(principal));
      }
      if (req.url === "/v1/projects/last-opened") {
        if (req.method !== "PUT") throw new HttpError(405, "method_not_allowed");
        const principal = await authenticate(req.headers.authorization);
        const body = await jsonBody(req, 1024);
        assertKeys(body, ["projectKey"]);
        const key = body.projectKey;
        if (typeof key !== "string" || !PROJECT_KEY.test(key)) invalid("invalid_project_key");
        await requireExport(principal, key);
        if (!(await acceptedHead(key))) throw new HttpError(404, "not_found");
        await requireExport(principal, key);
        await repository.saveLastProject(principal, key);
        await requireExport(principal, key);
        res.writeHead(204, { "cache-control": "no-store", "x-content-type-options": "nosniff" });
        return res.end();
      }
      const match =
        /^\/v1\/projects\/([^/?]+)\/(snapshot|revision|query|ranked|task|proposal\/(?:base|validate|approve))$/.exec(
          req.url ?? "",
        );
      if (!match) throw new HttpError(404, "not_found");
      let key;
      try {
        key = decodeURIComponent(match[1]);
      } catch {
        invalid("invalid_project_key");
      }
      if (!PROJECT_KEY.test(key)) invalid("invalid_project_key");
      const route = match[2],
        method = req.method;
      if (route === "revision") {
        if (method !== "GET") throw new HttpError(405, "method_not_allowed");
        const principal = await authenticate(req.headers.authorization);
        await requireExport(principal, key);
        const head = await acceptedHead(key);
        if (!head) throw new HttpError(404, "not_found");
        await requireExport(principal, key);
        return send(res, 200, publicHead(head));
      }
      if (route === "ranked") {
        if (!ranked) throw new HttpError(404, "not_found");
        if (method !== "POST") throw new HttpError(405, "method_not_allowed");
        const principal = await authenticate(req.headers.authorization);
        const checkAccess = async () => {
          await authorize(principal, key, "read");
          await authorize(principal, key, "ranked-read");
        };
        await checkAccess();
        const body = await jsonBody(req, 4096);
        assertKeys(body, ["mode", "expectedRevision", "digest", "text", "limit"]);
        await checkAccess();
        const result = await ranked.query({ ...body, projectKey: key });
        if (Buffer.byteLength(JSON.stringify(result)) > MAX_PAGE_BYTES)
          throw new HttpError(422, "query_page_too_large");
        await checkAccess();
        return send(res, 200, result);
      }
      if (route === "task") {
        if (method !== "GET") throw new HttpError(405, "method_not_allowed");
        const principal = await authenticate(req.headers.authorization);
        const initial = await authorize(principal, key, "task-read");
        if (initial?.role !== "task") throw new HttpError(403, "invalid_task_scope");
        const scope = normalizeTaskScope(initial.taskScope, Date.parse(now()));
        const result = await taskView(repository, key, scope);
        const currentHead = await repository.loadHead(key);
        if (
          !currentHead ||
          currentHead.revision !== scope.revision ||
          currentHead.digest !== scope.digest
        )
          throw new HttpError(409, "task_revision_conflict");
        const current = await authorize(principal, key, "task-read");
        if (
          current?.role !== "task" ||
          canonicalJson(normalizeTaskScope(current.taskScope, Date.parse(now()))) !==
            canonicalJson(scope)
        )
          throw new HttpError(403, "task_scope_changed");
        return send(res, 200, result);
      }
      if (route.startsWith("proposal/")) {
        if (route === "proposal/base" ? method !== "GET" : method !== "POST")
          throw new HttpError(405, "method_not_allowed");
        const principal = await authenticate(req.headers.authorization);
        if (route === "proposal/base") return send(res, 200, await proposals.base(key, principal));
        // Authorize before buffering any request body. The proposal service repeats its
        // checks, including the owner grant immediately before the final CAS.
        const approval = route === "proposal/approve";
        const grant = await authorize(principal, key, approval ? "write" : "review");
        if (approval && grant?.role !== "owner")
          throw new HttpError(403, "owner_approval_required");
        const body = await jsonBody(req, PROPOSAL_BYTES);
        if (approval) return send(res, 200, await proposals.approve(key, body, principal));
        const result = await proposals.validate(key, body, principal);
        return send(res, result.valid ? 200 : 422, result);
      }
      const action =
        route === "query" && method === "POST"
          ? "read"
          : route === "snapshot" && method === "GET"
            ? "export"
            : route === "snapshot" && method === "PUT"
              ? "write"
              : null;
      if (!action) throw new HttpError(405, "method_not_allowed");
      const principal = await authenticate(req.headers.authorization);
      await authorize(principal, key, action);
      if (action === "read") {
        const body = await jsonBody(req, QUERY_BYTES);
        // The initial grant could expire or be revoked while the request body streams.
        await authorize(principal, key, action);
        const result = await runQuery(repository, key, body, principal, cursorSecret);
        if (Buffer.byteLength(JSON.stringify(result)) > MAX_PAGE_BYTES)
          throw new HttpError(422, "query_page_too_large");
        // Resolve current permissions again immediately before returning case data.
        await authorize(principal, key, action);
        return send(res, 200, result);
      }
      if (action === "export") {
        const head = await repository.loadHead(key);
        if (!head) throw new HttpError(404, "project_not_found");
        const snapshot = await repository.loadSnapshot(key, head.revision);
        if (
          head.projectKey !== key ||
          !snapshot ||
          snapshot.digest !== head.digest ||
          documentDigest(snapshot.document) !== head.digest
        )
          throw new HttpError(503, "snapshot_integrity_failure");
        await authorize(principal, key, action);
        return send(res, 200, { ...publicHead(head), document: snapshot.document });
      }
      const body = await jsonBody(req, LIMIT_BYTES);
      assertKeys(body, ["expectedRevision", "document"]);
      if (!integer(body.expectedRevision, 0, Number.MAX_SAFE_INTEGER - 1))
        invalid("invalid_revision");
      if (body.document?.projectKey !== key) throw new HttpError(422, "project_key_mismatch");
      const rawDocument = canonicalJson(body.document);
      const validation = validateProjectInterchange(rawDocument);
      if (!validation.valid) {
        // Only diagnostic codes are returned, never full evidence text or server stack traces.
        return send(res, 422, {
          error: "invalid_project",
          diagnosticCodes: [...new Set(validation.diagnostics.map((d) => d.code))].slice(0, 30),
        });
      }
      const revision = body.expectedRevision + 1;
      const snapshot = {
        projectKey: key,
        revision,
        savedAt: now(),
        digest: documentDigest(body.document),
        document: body.document,
      };
      const projection = buildProjection(key, revision, body.document);
      await authorize(principal, key, action);
      await publish(snapshot, body.expectedRevision, projection, principal, () =>
        authorize(principal, key, action),
      );
      return send(res, 200, snapshot);
    } catch (error) {
      const status =
        Number.isInteger(error?.status) &&
        [400, 401, 403, 404, 405, 409, 413, 415, 422, 503].includes(error.status)
          ? error.status
          : 503;
      const code =
        typeof error?.code === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(error.code)
          ? error.code
          : "service_unavailable";
      if (status >= 500) onFailure(code);
      if (!res.headersSent)
        send(res, status, { error: code }, status === 401 ? { "www-authenticate": "Bearer" } : {});
      else res.destroy();
    }
  };
}
