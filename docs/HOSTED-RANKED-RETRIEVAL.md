# Ranked retrieval on SurrealDB

The hosted API can rank an approved Lūm projection using BM25, exact cosine similarity, or reciprocal rank fusion. Each request binds the project, hosted revision and canonical digest. For each hit the API verifies its source IDs against the same revision. A source hit references its own canonical source ID. Evidence references describe explicit source links. Pinpoint locators should come from the reviewed evidence register where available.

## Ranking and scope

- **Full text.** The operator builds one lexical index table per project, revision, digest and retrieval policy. SurrealDB computes BM25 statistics over an entire indexed corpus. Physically distinct indexes keep another project or revision from changing scores or ranks. The analyzer retains Unicode accents and folds case. The projection indexes canonical IDs and the same bounded text fields used to prepare embeddings. Source notes, source URLs and arbitrary attributes are outside this projection. Test Spanish, Swedish and English vocabulary against a reviewed relevance set before tuning the analyzer. [SurrealDB BM25 scoring](https://surrealdb.com/docs/learn/data-models/full-text-search/scoring-and-ranking)
- **Semantic.** The existing semantic manifest pins the project, revision, document digest, model digest, dimensions and text policy. Search uses exact cosine within that scope. Keep inference local and verify the [semantic deployment gates](HOSTED-SEMANTIC-RETRIEVAL.md) before processing confidential content. Use measured recall, latency and isolation on representative datasets to decide whether to adopt a filtered vector index. [SurrealDB vector pre-filtering](https://surrealdb.com/docs/learn/data-models/vector-search/similarity-search)
- **Hybrid.** SurrealDB fuses up to 20 candidates from each rank list with reciprocal rank fusion. Equal fused scores are ordered by canonical collection and ID. Results are limited to 20 hits, with up to eight verified source IDs per hit and a truncation flag. Scores measure retrieval relevance. [SurrealDB rank fusion](https://surrealdb.com/docs/reference/query-language/functions/database-functions/search#searchrrf)
- **Publication.** Lexical rebuild checks the current head and corpus counts and publishes the index and manifest in one transaction. Semantic vectors are staged under a private generation ID in bounded requests. A revision and vector-count check atomically switches the manifest to the completed generation. Queries pin that generation for the duration of a read. Hybrid requests require both generations. A head advance makes older requests stale. Previous index tables and vector generations require an operator-reviewed retention policy. The reviewed interchange remains the canonical mutation boundary.

## Enable and build

Set `LUM_RANKED_PROJECTS` to an explicit comma-separated list of project keys for the hosted runtime. Leave it unset to disable the endpoint. To enable semantic and hybrid modes, configure `LUM_SEMANTIC_ENABLED=1` and the local model settings described in [semantic retrieval](HOSTED-SEMANTIC-RETRIEVAL.md). Issue a project-scoped service grant with both `read` and `ranked-read` for approved callers. Fixed task-view accounts retain their separate record and field scope.

Run the operator tool from an approved workstation. Set `LUM_DB_URL`, `LUM_DB_NAMESPACE`, `LUM_DB_DATABASE` and the retrieval settings explicitly. Pipe a short-lived database token from the authenticated native CLI. The runtime keeps its separate database editor identity.

```sh
surreal cloud --profile "$OPERATOR_PROFILE" instance token "$INSTANCE_ID" \
  | node hosted/server/ranked-index.mjs fulltext "$PROJECT_KEY" "$REVISION" "$DIGEST"
```

Choose `fulltext`, `semantic`, or `hybrid` as the build mode. The command checks the exact head before applying retrieval schema and returns a compact build receipt. Changes to live case data follow the [Earth publication workflow](HOSTED-CLOUD.md).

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
