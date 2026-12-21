import { LOAD_PUBLICATION_PAYLOAD, withStagedPayload } from "./publication-staging.mjs";
import {
  artifactParams,
  assertRankedCapacity,
  DEFAULT_RANKED_RECORDS,
  FINISH_ARTIFACT,
  lexicalScope,
  RANKED_HEAD_GUARD,
  TRACK_ARTIFACT,
} from "./ranked-artifacts.mjs";
import { assertSchema } from "./schema-metadata.mjs";
import { embeddingText } from "./semantic.mjs";
import { COLLECTIONS, documentDigest, HttpError, recordKey } from "./service.mjs";

const PAGE = 100;
const MAX_LIMIT = 20;
const MAX_REFERENCES = 8;
const digestPattern = /^[a-f0-9]{64}$/;
const validId = (id) => typeof id === "string" && id.length > 0 && Buffer.byteLength(id) <= 512;
const identity = (item) => JSON.stringify([item.collection, item.id]);
const ranks = (items) => items.map((item) => ({ id: identity(item) }));

function failure(code, status = 503) {
  return new HttpError(status, code);
}
function requireRows(results) {
  if (!Array.isArray(results?.[0])) throw failure("ranked_index_integrity");
  return results[0];
}
function scope(req) {
  if (
    typeof req?.projectKey !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(req.projectKey) ||
    !Number.isSafeInteger(req.expectedRevision) ||
    req.expectedRevision < 1 ||
    !digestPattern.test(req.digest ?? "")
  )
    throw failure("ranked_request_invalid", 400);
  const { projectKey, expectedRevision: revision, digest } = req;
  return { projectKey, revision, digest, ...lexicalScope(projectKey, revision, digest) };
}
async function currentHead(source, s) {
  const head = await source.loadHead(s.projectKey);
  if (
    !head ||
    head.projectKey !== s.projectKey ||
    head.revision !== s.revision ||
    head.digest !== s.digest
  )
    throw failure("ranked_revision_conflict", 409);
  return head;
}
function scopeParams(s) {
  return { key: JSON.stringify(s.projectKey), revision: s.revision };
}
export function corpusSize(counts) {
  if (
    !counts ||
    Object.entries(counts).some(
      ([name, count]) => !COLLECTIONS.includes(name) || !Number.isSafeInteger(count) || count < 0,
    )
  )
    throw failure("ranked_index_integrity");
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

export const RANKED_LEXICAL_SCHEMA = `
DEFINE ANALYZER IF NOT EXISTS lum_lexical_v1 TOKENIZERS BLANK,PUNCT FILTERS LOWERCASE;
DEFINE TABLE IF NOT EXISTS lum_lexical_manifest TYPE NORMAL SCHEMAFULL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS record_count ON lum_lexical_manifest TYPE int;
`;

/** The operator owns DDL. Each immutable revision has its own BM25 statistics. */
export function createSurrealLexicalIndex({ rpc, source, maxRecords = DEFAULT_RANKED_RECORDS }) {
  return {
    async build(req, { previousRevision } = {}) {
      const s = scope(req);
      const head = await currentHead(source, s);
      const count = corpusSize(head.counts);
      assertRankedCapacity(count, maxRecords);
      const rows = [],
        seen = new Set(),
        totals = {};
      for (let offset = 0; offset < count + 1; offset += PAGE) {
        const page = await source.readRows(s, offset, PAGE);
        if (!Array.isArray(page) || page.length > PAGE) throw failure("ranked_index_integrity");
        for (const row of page) {
          const key = identity({ collection: row.collection, id: row.record_id });
          if (
            row.project_key !== s.projectKey ||
            row.revision !== s.revision ||
            !COLLECTIONS.includes(row.collection) ||
            !validId(row.record_id) ||
            seen.has(key) ||
            rows.length >= count
          )
            throw failure("ranked_index_integrity");
          seen.add(key);
          totals[row.collection] = (totals[row.collection] ?? 0) + 1;
          rows.push({
            collection: row.collection,
            record_id: JSON.stringify(row.record_id),
            text: row.record_id.normalize("NFC") + " " + embeddingText(row),
          });
        }
        if (page.length < PAGE) break;
      }
      if (
        rows.length !== count ||
        COLLECTIONS.some((c) => (head.counts[c] ?? 0) !== (totals[c] ?? 0))
      )
        throw failure("ranked_index_integrity");

      // Only application-generated SHA-256 identifiers become SurrealQL identifiers.
      const schema = `
DEFINE TABLE IF NOT EXISTS ${s.table} TYPE NORMAL SCHEMAFULL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS collection ON ${s.table} TYPE string;
DEFINE FIELD IF NOT EXISTS record_id ON ${s.table} TYPE string;
DEFINE FIELD IF NOT EXISTS text ON ${s.table} TYPE string;
DEFINE INDEX IF NOT EXISTS lexical_identity ON ${s.table} FIELDS collection, record_id UNIQUE;
DEFINE INDEX IF NOT EXISTS lexical_text ON ${s.table} FIELDS text FULLTEXT ANALYZER lum_lexical_v1 BM25;
`;
      const params = {
        ...scopeParams(s),
        headKey: documentDigest(s.projectKey),
        digest: s.digest,
        scopeId: s.scopeId,
        count,
        candidate: previousRevision !== undefined,
        previousRevision: previousRevision ?? 0,
        ...artifactParams("lexical", s.table, s),
      };
      await assertSchema(rpc, RANKED_LEXICAL_SCHEMA, "ranked_schema_mismatch");
      await rpc.query(TRACK_ARTIFACT, params);
      await rpc.query(schema);
      await assertSchema(rpc, schema, "ranked_schema_mismatch");
      // A previous attempt can finish the immutable candidate index before
      // the canonical transaction fails. Avoid deleting and rebuilding the
      // same scoped full-text index if every indexed field still matches.
      if (previousRevision !== undefined) {
        const [manifest, tracked] = await rpc.query(
          'SELECT record_count FROM type::record("lum_lexical_manifest", $scopeId); SELECT published_at FROM type::record("lum_ranked_artifact", $artifact);',
          { scopeId: s.scopeId, artifact: s.table },
        );
        if (manifest[0]?.record_count === count && tracked[0]?.published_at) {
          const remaining = new Map(
            rows.map((row) => [
              identity({ collection: row.collection, id: row.record_id }),
              row.text,
            ]),
          );
          for (let offset = 0; offset <= count; offset += PAGE) {
            const page = requireRows(
              await rpc.query(
                `SELECT collection,record_id,text FROM ${s.table} ORDER BY collection,record_id LIMIT $limit START $offset;`,
                { limit: PAGE, offset },
              ),
            );
            if (page.length !== Math.min(PAGE, count - offset))
              throw failure("ranked_index_integrity");
            for (const row of page) {
              const key = identity({ collection: row.collection, id: row.record_id });
              if (!remaining.has(key) || remaining.get(key) !== row.text)
                throw failure("ranked_index_integrity");
              remaining.delete(key);
            }
          }
          if (remaining.size) throw failure("ranked_index_integrity");
          await currentHead(source, s);
          return {
            projectKey: s.projectKey,
            revision: s.revision,
            digest: s.digest,
            recordCount: count,
            artifact: s.table,
          };
        }
      }
      const serialized = JSON.stringify(rows);
      const publish = (batch) =>
        rpc.query(
          `
BEGIN TRANSACTION ISOLATION LEVEL SNAPSHOT;
${RANKED_HEAD_GUARD}
${batch ? LOAD_PUBLICATION_PAYLOAD + "LET $rows = $payload;" : ""}
DELETE ${s.table} RETURN NONE;
IF $count > 0 { INSERT INTO ${s.table} $rows RETURN NONE; };
UPSERT type::record("lum_lexical_manifest", $scopeId) SET record_count = $count RETURN NONE;
${FINISH_ARTIFACT}
${batch ? "DELETE lum_publication_batch WHERE attempt = $attempt RETURN NONE;" : ""}
COMMIT TRANSACTION;
`,
          { ...params, ...(batch ?? { rows }) },
        );
      if (Buffer.byteLength(serialized) > 1024 * 1024)
        await withStagedPayload(rpc, s.projectKey, serialized, publish);
      else await publish();
      await currentHead(source, s);
      return {
        projectKey: s.projectKey,
        revision: s.revision,
        digest: s.digest,
        recordCount: count,
        artifact: s.table,
      };
    },
    async query(s, text, limit, count) {
      const [manifest] = requireRows(
        await rpc.query(
          'SELECT record_count FROM type::record("lum_lexical_manifest", $scopeId);',
          { scopeId: s.scopeId },
        ),
      );
      if (!manifest) throw failure("ranked_index_unavailable", 409);
      if (manifest.record_count !== count) throw failure("ranked_index_integrity");
      const rows = requireRows(
        await rpc.query(
          `SELECT collection, record_id, search::score(1) AS score FROM ${s.table}
         WHERE text @1@ $text ORDER BY score DESC, collection, record_id LIMIT $limit;`,
          { text, limit },
        ),
      );
      return rows.map(({ collection, record_id, score }) => ({
        collection,
        id: JSON.parse(record_id),
        score,
      }));
    },
  };
}

function checkHits(items, limit) {
  if (!Array.isArray(items) || items.length > limit) throw failure("ranked_index_integrity");
  const found = new Map();
  for (const item of items) {
    if (
      !COLLECTIONS.includes(item.collection) ||
      !validId(item.id) ||
      !Number.isFinite(item.score) ||
      found.has(identity(item))
    )
      throw failure("ranked_index_integrity");
    found.set(identity(item), item);
  }
  return found;
}

async function evidenceReferences(rpc, s, items) {
  if (!items.length) return [];
  const keyed = new Map(
    items.map((item) => [recordKey(s.projectKey, s.revision, item.collection, item.id), item]),
  );
  const rows = requireRows(
    await rpc.query(
      `SELECT collection, record_id, IF collection = "sources" { NONE } ELSE { field_json } AS fields
     FROM $keys.map(|$id| type::record("lum_index_record", $id))
     WHERE project_key = $key AND revision = $revision;`,
      { ...scopeParams(s), keys: [...keyed.keys()] },
    ),
  );
  const references = new Map();
  for (const row of rows) {
    const item = { collection: row.collection, id: JSON.parse(row.record_id) };
    const key = identity(item);
    const original = keyed.get(recordKey(s.projectKey, s.revision, item.collection, item.id));
    if (!original || references.has(key)) throw failure("ranked_index_integrity");
    const raw = row.collection === "sources" ? [item.id] : (JSON.parse(row.fields).sourceIds ?? []);
    if (!Array.isArray(raw) || !raw.every(validId)) throw failure("ranked_index_integrity");
    const ids = [...new Set(raw)];
    references.set(key, {
      ids: ids.slice(0, MAX_REFERENCES),
      truncated: ids.length > MAX_REFERENCES,
    });
  }
  if (references.size !== items.length) throw failure("ranked_index_integrity");
  const sourceIds = [...new Set([...references.values()].flatMap(({ ids }) => ids))];
  if (sourceIds.length) {
    const sources = requireRows(
      await rpc.query(
        `SELECT VALUE record_id FROM $keys.map(|$id| type::record("lum_index_record", $id))
       WHERE project_key = $key AND revision = $revision AND collection = "sources";`,
        {
          ...scopeParams(s),
          keys: sourceIds.map((id) => recordKey(s.projectKey, s.revision, "sources", id)),
        },
      ),
    );
    const found = new Set(sources.map((id) => JSON.parse(id)));
    if (sourceIds.some((id) => !found.has(id))) throw failure("ranked_index_integrity");
  }
  return items.map(({ collection, id, score }) => {
    const evidence = references.get(identity({ collection, id }));
    return {
      collection,
      id,
      score,
      evidence: evidence.ids.map((sourceId) => ({ sourceId })),
      evidenceTruncated: evidence.truncated,
    };
  });
}

/** Read-only hosted service. Revision and digest bind ranking and evidence resolution. */
export function createRankedRetrieval({ rpc, source, lexical, semantic, enabledProjects }) {
  const projects = new Set(enabledProjects);
  return {
    async query(req) {
      const s = scope(req);
      if (!projects.has(s.projectKey)) throw failure("ranked_not_enabled", 403);
      const { mode, text, limit } = req;
      if (
        !["fulltext", "semantic", "hybrid"].includes(mode) ||
        typeof text !== "string" ||
        !text.trim() ||
        Buffer.byteLength(text) > 1024 ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > MAX_LIMIT
      )
        throw failure("ranked_request_invalid", 400);
      if (mode !== "fulltext" && !semantic) throw failure("ranked_semantic_not_enabled", 403);
      const head = await currentHead(source, s);
      const candidateLimit = mode === "hybrid" ? MAX_LIMIT : limit;
      const lexicalItems =
        mode === "semantic"
          ? []
          : await lexical.query(
              s,
              text.trim().normalize("NFC"),
              candidateLimit,
              corpusSize(head.counts),
            );
      const semanticResult =
        mode === "fulltext" ? null : await semantic.query({ ...req, limit: candidateLimit });
      if (
        semanticResult &&
        (semanticResult.projectKey !== s.projectKey ||
          semanticResult.revision !== s.revision ||
          semanticResult.digest !== s.digest)
      )
        throw failure("ranked_index_integrity");
      const vectorItems = semanticResult?.items ?? [];
      const lex = checkHits(lexicalItems, candidateLimit);
      const vec = checkHits(vectorItems, candidateLimit);
      let ranked;
      if (mode === "hybrid") {
        const [result] = await rpc.query(
          "SELECT id, rrf_score FROM search::rrf($lists, $poolSize, 60) ORDER BY rrf_score DESC, id LIMIT $limit;",
          {
            lists: [ranks(lexicalItems), ranks(vectorItems)],
            poolSize: MAX_LIMIT * 2,
            limit,
          },
        );
        if (!Array.isArray(result) || result.length > limit)
          throw failure("ranked_index_integrity");
        ranked = result.map(({ id, rrf_score }) => {
          const item = lex.get(id) ?? vec.get(id);
          if (!item) throw failure("ranked_index_integrity");
          return { ...item, score: rrf_score };
        });
        checkHits(ranked, limit);
      } else {
        ranked = mode === "fulltext" ? lexicalItems : vectorItems;
      }
      const items = await evidenceReferences(rpc, s, ranked);
      await currentHead(source, s);
      return {
        projectKey: s.projectKey,
        revision: s.revision,
        digest: s.digest,
        mode,
        items,
        ...(semanticResult
          ? {
              model: semanticResult.model,
              modelDigest: semanticResult.modelDigest,
              dimensions: semanticResult.dimensions,
              textPolicy: semanticResult.textPolicy,
            }
          : {}),
      };
    },
  };
}
