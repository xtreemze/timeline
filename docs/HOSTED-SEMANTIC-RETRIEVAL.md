# Optional local semantic retrieval

The hosted Lūm API can rank a revision-bound projection with a local embedding
model and SurrealDB cosine similarity. Semantic scores express retrieval
relevance. Use the original evidence and its reviewed citations for factual or
legal conclusions. The project interchange remains canonical.

## Model / infrastructure choice

BAAI BGE-M3 (`bge-m3:latest`) is a candidate multilingual model with
1,024-dimensional dense embeddings. Validate the license, runtime version,
artifact digest and actual dimensions. Use synthetic Spanish, Swedish and English
retrieval examples before case use.

- [Ollama embedding API](https://docs.ollama.com/api/embed): batch `input`, explicit `truncate: false`.
- [Ollama model-list API](https://docs.ollama.com/api/tags): verify exact local model name and full digest.
- [Ollama local-only configuration](https://docs.ollama.com/faq): `OLLAMA_NO_CLOUD=1`; also require network egress denial.
- [BGE-M3 model entry](https://ollama.com/library/bge-m3), [model dimensions / artifact metadata](https://ollama.com/library/bge-m3/blobs/daec91ffb5dd).
- [SurrealDB native cosine similarity](https://surrealdb.com/learn/tour/page-31).

Run Ollama on the approved private API host or on its isolated internal
network. Pull and record the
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

## Runtime integration

[Ranked retrieval](HOSTED-RANKED-RETRIEVAL.md) describes the HTTP route,
authorization, and operator command. Set the exact allowlist with
`LUM_RANKED_PROJECTS`; semantic and hybrid modes additionally require
`LUM_SEMANTIC_ENABLED=1`, a pinned model tag and digest, its dimensions, and
`LUM_OLLAMA_ENDPOINT`. Use a literal private or loopback IPv4 address, or the
exact Compose service name `ollama`. An accepted service name resolves once
to a single private IPv4 address. The model client connects directly and
ignores environment proxies.

The indexing command builds a specific project, revision and canonical digest
from bounded projection fields. It validates counts and identity before
sending text to the local model. It stages vectors in bounded requests and
publishes a manifest only after checking the vector count and project head.
Each search uses an immutable published generation. Old generations require
an operator-reviewed retention policy. The search API returns canonical IDs
and source references, with a separate ranked-read grant. It never receives
database operator credentials.

## Provenance and bounds

Scope = SHA-256 over project key, revision, canonical document digest,
explicit model tag, verified full model digest, dimensions and policy version.
Manifest records scope, project/revision/digest, model, dimension, counts,
timestamp, and the published generation ID. Vector identity binds generation,
collection and record ID. The stored text hash covers the normalized input. All queries filter scope before computing native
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
response capped at 4 MiB. Exact cosine retrieval scans only the pinned generation. Measure recall,
latency and scope isolation before adopting approximate search.

## Verification

Run from the repository root:

```sh
node --test hosted/server/semantic.test.mjs
LUM_TEST_SURREAL_BINARY=/path/to/surreal-db node --test hosted/server/semantic.test.mjs hosted/server/semantic.live.test.mjs
```

The live test starts a temporary loopback-only SurrealDB instance with
synthetic records and a deterministic test embedder. A separate local
benchmark is needed to evaluate retrieval quality with the chosen model.

Before enabling real-case retrieval: complete separate authorization tests
(denied ordinary readers, read-only agents, rebuild denial, revocation during
query, no broad grant), encrypted storage and restore tests, egress proof
and model identity validation, Spanish/Swedish/English labeled retrieval
evaluation against keyword baseline, latency and memory benchmark on the target runtime,
operator job quotas, failure injection, and retention approval. No real
case text to cloud/remote inference. No changes to canonical record
authority or evidentiary classifications.
