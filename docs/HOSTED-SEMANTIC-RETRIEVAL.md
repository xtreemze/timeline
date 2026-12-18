# Optional local semantic retrieval — integration candidate (synthetic only)

This is a tested, dependency-free Node module for the existing hosted Lūm
SurrealDB projection; it is **not deployed, enabled, or connected to case data
data**. The project interchange remains canonical. Semantic retrieval does not
create facts, mutate evidence, change the existing ontology, or determine
whether an allegation is proven. Its score is relevance only.

## Model / infrastructure choice

Candidate: locally installed BAAI BGE-M3 (`bge-m3:latest`, 1,024-dimensional
dense embedding according to the Ollama model metadata). This multilingual
candidate should be benchmarked on synthetic Spanish, Swedish and English
retrieval examples before case use. No real model was downloaded or tested in
this scratch environment. Validate license, pinned runtime/image, artifact digest and
actual dimensionality as separate provisioning gates; do not infer them from
the model tag. Free/open availability does not imply free compute.

- [Ollama embedding API](https://docs.ollama.com/api/embed): batch `input`, explicit `truncate: false`.
- [Ollama model-list API](https://docs.ollama.com/api/tags): verify exact local model name and full digest.
- [Ollama local-only configuration](https://docs.ollama.com/faq): `OLLAMA_NO_CLOUD=1`; also require network egress denial.
- [BGE-M3 model entry](https://ollama.com/library/bge-m3), [model dimensions / artifact metadata](https://ollama.com/library/bge-m3/blobs/daec91ffb5dd).
- [SurrealDB native cosine similarity](https://surrealdb.com/learn/tour/page-31).

Run the Ollama service on the private SEL Hyper-V deployment network, beside
the API and DB, not on the public-facing reverse proxy. Pull and record the
model digest **before** introducing any case data; then disconnect/block all
Ollama external egress, turn off cloud features and remove any cloud
credentials. Do not mount case repositories or document storage into the
model service. Restrict its API to GET /api/tags and POST /api/embed through a
private internal gateway or equivalent network policy; prevent model mutation,
pull, push, logs containing inputs and other API access. Ideally protect model
storage against concurrent mutation; allowlisted gateway is especially
important since the digest check before/after cannot detect a malicious daemon
or an intervening change-and-revert. Never expose port 11434 to the LAN/WAN.
Bind local gateway on isolated network; this module uses HTTP only on that
trusted network, never public/cloud endpoints. If the topology cannot provide
isolated transport, do not enable. Establish a dedicated internal virtual
network or use local loopback instead. Disable process debugging/request body
logging and sensitive crash dumps. Model service must not be a shared
multi-tenant inference endpoint; embeddings and text hashes are private
case-derived data, and require the same protection as the case records.

## Runtime integration (proposed, not yet wired)

1. The module lives at `hosted/server/semantic.mjs`. Integrate
   `SEMANTIC_SCHEMA` into an explicit optional migration run by the DB
   administrator, not the public/browser build. The module uses only
   `lum_semantic_manifest` and `lum_semantic_embedding`; the former stores
   provenance and the latter only scope, record identity, text SHA-256, vector.
   Store neither embedding input nor raw evidence, attachments or snapshots.
   Do not grant the DB user directly to agents. Apply the same sensitive
   backup/restore/encryption and retention policy as existing case storage.
2. Add **explicit disabled-by-default** backend settings: a boolean
   `LUM_SEMANTIC_ENABLED`, exact per-project allowlist
   `LUM_SEMANTIC_PROJECTS`, `LUM_OLLAMA_ENDPOINT` (e.g.
   `http://ollama:11434` only if that specific single private address resolves),
   `LUM_OLLAMA_MODEL=bge-m3:latest`, `LUM_OLLAMA_MODEL_DIGEST=<64 hex>`,
   `LUM_OLLAMA_DIMENSIONS=1024`. No secret tokens needed for this isolated
   endpoint. Keep settings in private local runtime; do not commit real case
   project keys or digest values to public repos. Parse and validate config
   before enabling any route. Only configured literal RFC1918 IPv4 or
   127.0.0.1, or exact single Compose service name `ollama`, accepted; that
   hostname resolves once to one vetted private IPv4 per process, and connects
   to the pinned literal via direct Node HTTP (no environment proxy). If
   address changes, restart/configure backend; no fallback to another host.
3. Instantiate internally:
   ```js
   const model = createOllamaEmbedder({ endpoint, model: modelName, modelDigest, dimensions });
   const semantic = createSemanticService({
     model, source: createSurrealSemanticSource(rpc, repository),
     store: createSurrealSemanticStore(rpc), enabledProjects,
   });
   ```
4. **Do not piggyback on generic read automatically.** Add separate,
   explicitly assigned project grant actions `semantic_read` and
   `semantic_rebuild` via the existing `authorizeProject` grant resolver
   (not broad default service role grants). Keep rebuild operator-only —
   no public rebuild endpoint, no browser token with rebuild grant. Require
   existing project `read` **and** explicit semantic-read action; re-check
   grant after model/DB work and before response. It is the integration
   caller's responsibility to enforce this; module APIs are trusted internal
   calls, not HTTP/auth middleware. Ensure no partial authorization if either
   permission denied. Revocation must be checked through central grants.
5. Operator command rebuilds a specific project/revision/digest using
   `semantic.build({ projectKey, expectedRevision, digest })`. Verify
   privileges against local DB/identity, never accept opaque user SQL,
   arbitrary endpoint/model, or externally supplied embeddings. Build scans
   only existing immutable projection rows and verifies their project,
   revision, counts and unique identities before any model input; it never
   reads canonical document. On a head change, old generation is isolated
   and never returned. Publish vectors and manifest in one native DB
   transaction after verifying model digest and head. Failed rebuild leaves
   the last complete generation (only usable at same head/model).
6. Add a distinct strict variant to the existing query parser, e.g.
   `POST /v1/projects/{projectKey}/query` body
   `{"kind":"semantic","expectedRevision":1,"digest":"<64 hex>","text":"skydd","limit":10}`.
   Reject unknown fields in the route, no arbitrary model/URL/cursor/SQL.
   Expected revision and digest required. Do not silently fall back to
   keyword search when model or index unavailable. Calls
   `semantic.query({projectKey,expectedRevision,digest,text,limit})`.
   Response includes project/revision/digest/model/modelDigest/dimensions/
   policy plus `items: [{collection,id,score}]`, and no vector, hashes,
   arbitrary fields, snippets or raw document. Hydrate only via the existing
   bounded, scope-approved record query when an agent actually needs details.
   A relevance result is not evidence; obtain provenance via the record
   before making a claim. Use fixed error codes/statuses (SemanticError).
   Do not log request content, query text, database errors or model errors.
7. For token-efficient agents, document:
   metadata -> current revision/digest -> keyword or explicit semantic
   query -> selected record IDs -> bounded record fields -> graph
   neighborhood and evidence/source references. No bulk snapshot or
   embedding payload for reasoning agents. Make semantic tool optional
   and concise. Limit concurrent model jobs per project and globally in
   the authenticated route; rate-limit based on principal/project and
   impose an operator job timeout. Module prevents duplicate in-process
   builds of same scope; distributed locks/queue not implemented.
8. Keep offline repo interchange and central CAS unchanged. Each new
   revision requires a new index scope. Build asynchronously **operator
   initiated** (not automatic on user write); semantic route must report
   index unavailable until new index built. Reindex any model digest,
   dimension or text-policy version change. Garbage-collect old vector
   generations only via a local scoped operator process after confirming
   current manifest/head and applicable retention requirements. Do not
   delete authoritative documents. Retention/cleanup command not implemented.

## Provenance and bounds

Scope = SHA-256 over project key, revision, canonical document digest,
explicit model tag, verified full model digest, dimensions and policy version.
Manifest records scope, project/revision/digest, model, dimension, counts,
timestamp. Record identity binds scope+collection+record ID and the
normalized input's hash. All queries filter scope before computing native
cosine; exact retrieval avoids approximate-index cross-project candidates.
No HNSW yet: do not introduce a blanket shared HNSW index that can rank
cross-project vectors first and filter afterwards. For larger scale, evaluate
physically isolated project/revision/model indexes or proven filtered ANN;
measure candidate isolation, recall, latency, leakage, update cost and
deletion under synthetic multi-project loads before enabling.

Allowlisted text only: entity type, name, alternate names; relationship
predicate, role, occurrence type; occurrence title/type; place name/geographic
identifier; source kind/title/source name; category name; story title/description.
No trajectory location samples, source notes, identifiers, URLs as fields,
attachment metadata, arbitrary attributes or raw source content. Values can
still contain private information (including URLs or identifiers manually
entered into an allowed title), so explicitly review allowlisted text policy
against case restrictions before enabling. Policy is intentionally narrower
than existing read projection. NFC Unicode maintained; clipped text (200
codepoints per string, max 4 alternate names, 1,200 UTF-8 bytes per record)
and 16-record batches. Query max 1,024 UTF-8 bytes; top-k 1–20. Strict vector
shape, finite values, nonzero norm and normalized cosine vectors. Project
max scan 2,000 records and max total vector dimensions 2,000,000 (1,953
records at 1,024 dimensions); fail rather than partial indexing. Model
response capped at 4 MiB. This prototype provides a bounded exact native
vector scan, not a claim of scalable ANN or real-case measured performance.

## Verification

Run from the repository root:

```sh
node --test hosted/server/semantic.test.mjs
LUM_TEST_SURREAL_BINARY=/path/to/surreal-db node --test hosted/server/semantic.test.mjs hosted/server/semantic.live.test.mjs
```

The live test imports the existing hosted backend adapter and schema. It runs a new temporary loopback-only in-memory
Surreal instance with synthetic records; no case data. The local model is a
fake deterministic embedder for tests; actual semantic multilingual quality
is **not** demonstrated. Native cosine and scoped storage are tested against
SurrealDB 4.1.1.

Before enabling real-case retrieval: complete separate authorization tests
(denied ordinary readers, read-only agents, rebuild denial, revocation during
query, no broad grant), encrypted storage and restore tests, egress proof
and model identity validation, Spanish/Swedish/English labeled retrieval
evaluation against keyword baseline, latency/memory benchmark on SEL,
operator job quotas, failure injection, and retention approval. No real
case text to cloud/remote inference. No changes to canonical record
authority or evidentiary classifications.
