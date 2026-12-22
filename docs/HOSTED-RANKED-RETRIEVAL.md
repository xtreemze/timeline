# Ranked retrieval on SurrealDB

The hosted API can rank an approved Lūm projection using BM25, exact cosine similarity, or reciprocal rank fusion. Each request binds the project, hosted revision and canonical digest. For each hit the API verifies its source IDs against the same revision. A source hit references its own canonical source ID. Evidence references describe explicit source links. Pinpoint locators should come from the reviewed evidence register where available.

## Ranking and scope

- **Full text.** The operator builds one lexical index table per project, revision, digest and retrieval policy. SurrealDB computes BM25 statistics over an entire indexed corpus. Physically distinct indexes keep another project or revision from changing scores or ranks. The analyzer retains Unicode accents and folds case. The projection indexes canonical IDs and the same bounded text fields used to prepare embeddings. Source notes, source URLs and arbitrary attributes are outside this projection. Test Spanish, Swedish and English vocabulary against a reviewed relevance set before tuning the analyzer. [SurrealDB BM25 scoring](https://surrealdb.com/docs/learn/data-models/full-text-search/scoring-and-ranking)
- **Semantic.** The existing semantic manifest pins the project, revision, document digest, model digest, dimensions and text policy. Search uses exact cosine within that scope. Keep inference local and verify the [semantic deployment gates](HOSTED-SEMANTIC-RETRIEVAL.md) before processing confidential content. Use measured recall, latency and isolation on representative datasets to decide whether to adopt a filtered vector index. [SurrealDB vector pre-filtering](https://surrealdb.com/docs/learn/data-models/vector-search/similarity-search)
- **Hybrid.** SurrealDB fuses up to 20 candidates from each rank list with reciprocal rank fusion. Equal fused scores are ordered by canonical collection and ID. Results are limited to 20 hits, with up to eight verified source IDs per hit and a truncation flag. Scores measure retrieval relevance. [SurrealDB rank fusion](https://surrealdb.com/docs/reference/query-language/functions/database-functions/search#searchrrf)
- **Publication.** On an enabled writer, snapshot uploads and approved typed proposals prepare the candidate's lexical and configured semantic indexes before switching the canonical head. Current-revision queries continue during preparation. The writer rechecks the publication grant, then the final compare-and-swap checks the prepared manifests. A failed build leaves the current revision searchable. Queries pin the semantic generation for the duration of a read and resolve evidence against the same revision. The reviewed interchange remains the canonical mutation boundary.

## Follow a ranked hit into the graph

The full hosted API already has two separate, bounded operations; no new graph or embedding index is needed to follow an entity hit. This composition does not add a route to the ranked-only loopback process.

1. With an approved project-wide `read` + `ranked-read` grant, call `/ranked` with the expected revision and digest. Use only a returned canonical entity ID for the neighborhood seed. Keep other hits as citations/reference candidates, not graph vertices.
2. On the full API at the same project key, call `POST /v1/projects/{projectKey}/query` with `kind: "neighborhood"`, `entityId`, `expectedRevision` from the ranked response, and an explicit depth, page limit, and field allowlist. Use depth 1 by default. Compare the returned project key, revision **and digest** with the ranked response before combining results; discard both on mismatch or conflict. An authorization denial is not a reason to fall back to a database operator credential.
3. Preserve edge and source IDs without asserting that neighborhood relevance corroborates the hit. Respect pagination and only retrieve further approved records when necessary. Fixed task-view accounts still use `/task`: receiving a ranked hit or graph ID out of band does not grant those accounts access to either route.

The optional native `hosted/server/semantic.live.test.mjs` check exercises both API requests against one isolated SurrealDB projection, including a same-ID decoy in another project, a valid fixed-task grant, and a stale revision. Synthetic local only; it is not a certification of production retrieval quality or PDF provenance.

## Enable and build

Set `LUM_RANKED_PROJECTS` to an explicit comma-separated list of project keys for the hosted runtime. Leave it unset to disable the endpoint. To enable semantic and hybrid modes, configure `LUM_SEMANTIC_ENABLED=1` and the local model settings described in [semantic retrieval](HOSTED-SEMANTIC-RETRIEVAL.md). Issue a project-scoped service grant with both `read` and `ranked-read` for approved callers. Fixed task-view accounts retain their separate record and field scope.

The default build limit is 4,000 projected records. Set `LUM_RANKED_MAX_RECORDS` to an integer from 1 to 10,000 after testing the deployment's capacity. Semantic builds also cap the product of record count and embedding dimensions at 16 million values. The writer processes one ranked publication at a time per process. Capacity failures return an explicit size error and concurrent preparations can be retried after the current build.

Run the operator tool from an approved workstation. Set `LUM_DB_URL`, `LUM_DB_NAMESPACE`, `LUM_DB_DATABASE` and the retrieval settings explicitly. Pipe a short-lived database token from the authenticated native CLI. The runtime keeps its separate database editor identity.

For a reviewed SurrealDB 4 upgrade, apply the additive schema and register existing artifacts whose manifests identify them. The receipt is a count. Run this before enabling the upgraded writer on an existing Earth database.

```sh
surreal cloud --profile "$OPERATOR_PROFILE" instance token "$INSTANCE_ID" \
  | node hosted/server/ranked-index.mjs schema "$PROJECT_KEY"
```

To repair or rebuild an already-published revision, choose `fulltext`, `semantic`, or `hybrid`. The operator verifies the exact head and effective schema before publishing a retrieval manifest.

```sh
surreal cloud --profile "$OPERATOR_PROFILE" instance token "$INSTANCE_ID" \
  | node hosted/server/ranked-index.mjs fulltext "$PROJECT_KEY" "$REVISION" "$DIGEST"
```

Use the same pinned revision arguments with `prune` for a dry run and `prune-apply` for reviewed deletion. The tool retains active indexes and gives superseded or abandoned artifacts and transport batches a 24-hour grace period. Each invocation processes at most 100 index artifacts and 512 transport batches. The tool can associate legacy artifacts through existing manifests. Inspect untracked legacy artifacts separately when their manifests are missing. Canonical snapshots, graph records, grants and original evidence stay outside derived-index cleanup. Follow the [Earth publication workflow](HOSTED-CLOUD.md) for live case changes.

Send a request to `POST /v1/projects/{projectKey}/ranked` through the authenticated hosted API.

```json
{
  "mode": "hybrid",
  "expectedRevision": 3,
  "digest": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "text": "synthetic archival reference",
  "limit": 10
}
```

The response includes the revision and digest, ranked canonical IDs, relevance scores and source references. An unavailable generation or stale head returns a conflict. The service rechecks grants after retrieval before returning the page.

Use isolated synthetic projects to certify score and result isolation, source resolution, stale-revision rejection and backup restore. Case readout checks should report aggregates and safe receipts under the approved disclosure scope. Earth has no managed snapshots. [Earth operational limits](https://surrealdb.com/docs/operate/instances/earth)

## Private workstation deployment

`hosted/server/ranked-loopback.mjs` serves HTTPS on `127.0.0.1` with an explicit project allowlist and separate database-scoped `VIEWER` account. It serves ranked search and ranked head metadata. Use the existing Keycloak token verifier and CA trust in the client process. The Earth database continues to enforce its existing ingress policy. The build operator has a separate short-lived database capability.

Keep Ollama on a separate loopback port with cloud features disabled and a host egress restriction. Pin and verify the model digest before use. Verify cross-language ranking on synthetic inputs and complete the case scope review before building a live generation. Keep the reusable service login in the approved password vault. The API receives short-lived tokens rather than the client secret.

### Check the local SDK connection

Use the approved Earth HTTPS origin and explicitly set `LUM_DB_NAMESPACE`
and `LUM_DB_DATABASE`. Point `LUM_DB_BACKEND_USER_FILE` and
`LUM_DB_BACKEND_PASSWORD_FILE` at the private files for the database
`VIEWER`. The same connector starts the loopback API.

```sh
npm --prefix hosted/server run check:earth
```

With a single `LUM_RANKED_PROJECTS` key, the check also reads the current
hosted revision. Its receipt contains connection status, compatibility,
role and optional revision. It uses the official JavaScript SDK over HTTPS.

## Optional exact vector cache

Set `LUM_VECTOR_MEMORY=1` in the ranked service environment and restart it. Leave the flag unset or use `0` for database cosine. Keep the environment outside replaceable release directories. The service retains one immutable generation of normalized vectors in process memory, up to 2,000,000 components. Only use this on hosts authorized to hold embeddings. Stop the service to clear the cache immediately.

The first search reads ordered pages of 128 rows. A new generation or scope triggers another load. Oversize, legacy and incomplete generations use database cosine. Project authorization, head and manifest checks still run for each request. The cache optimizes scoring only. Measure cold and warm latency separately.

Run `node --test hosted/server/semantic-memory.test.mjs` and `node hosted/server/semantic-memory.bench.mjs`. The latter compares sorted IDs and scores for 32 seeded synthetic queries against independent CPU cosine. It excludes network, database and model latency. CI enforces correctness without a machine-dependent timing threshold.
