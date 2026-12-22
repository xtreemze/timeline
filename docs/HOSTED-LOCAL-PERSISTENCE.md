# Hosted persistence: SurrealDB Earth/cloud + Keycloak

Status: cloud-first deployment candidate, 2026-12-19. Use the existing owner-selected SurrealDB Earth instance and the [native cloud operator workflow](HOSTED-CLOUD.md) first. Self-hosting is an optional fallback, not a prerequisite. This is not a production certification or a replacement for existing browser-local storage.

## Ownership and interchange

- SurrealDB owns the **hosted accepted revision** after initial approved
  private import. Lūm's actual whole-project interchange validator remains
  authoritative; the database adapter does not invent a new domain schema.
- The existing IndexedDB repository, local-first app and versioned
  `.lum.json` interchange remain available. A case repository retains
  original sources, generator inputs, accepted exports and Git review
  history. Do not edit the DB and a Git snapshot as independent authorities
  without reconciling first. Export, validate and review before replacing
  tracked material. An approved Git revision is a portable checkpoint, not
  automatically the latest central revision.
- A hosted revision is an independent monotonically increasing sequence.
  The embedded document revision is the original interchange revision,
  untouched by the transport. Both boundaries must be preserved during
  proposal validation and publication.
- Account identity is Keycloak's verified (issuer, subject), not a
  case entity. Credentials originate in the owner's Vaultwarden and
  are materialized by trusted operators. Use the [cloud workflow](HOSTED-CLOUD.md), optional [local deployment runbook](LOCAL-STACK.md) and [identity contract](../hosted/auth/README.md).
  The public code repository and CI accept synthetic fixtures only.

## Implementation and review boundaries

`hosted/server/` contains the Node 24 API, SurrealDB 4.1.1 schema,
operator-only bootstrap/grant CLI, adapters and executable contracts.
The remote persistence adapter stores immutable whole interchange
documents with SHA-256 digests and a lightweight head. One database
transaction checks the expected head revision, writes a new checkpoint,
materializes revision-scoped query rows and native enforced graph
relationships, and updates the head. SurrealKV offers snapshot isolation;
competing updates write the same head and unique revision, so conflicting
writes abort. Larger requests are transported in bounded private batches.
The final transaction verifies the staged payload, materializes the records
and removes the batches when it advances the head.
The graph is a **rebuildable projection**; original occurrence/time/place
records are preserved losslessly in the canonical document. Audit actor
identity is recorded on each committed revision outside the portable
document. Runtime user grants remain in a separate table managed via the
operator CLI.

SurrealDB JSON RPC can infer UUID/date values from lexical strings.
Identity and record IDs use JSON-quoted string encoding in indexed
database fields and deterministic hashed internal IDs; the API exposes
original identifiers. This is a persistence detail, not an ontology
change. `saved_at` is a database datetime; document dates, precision and
uncertainty remain unmodified. Keep revision history and encrypted
backups; a database restart check is not backup-restore certification.

No arbitrary database queries, public DB ports, user-provided graph
predicates as executable syntax, public raw case endpoints or browser
database credentials. The backend database user is a scoped database
EDITOR, not root. The application rejects unauthorized requests before
retrieval or writes; it rechecks grants before committing. Project
membership is the default isolation unit. Ordinary read field caps are
not evidence ACLs. The separate `task` role provides a fixed, expiring,
revision-bound record/field allowlist with no broader access; see the
[task-view contract](HOSTED-AGENT-TOOLS.md#revision-bound-confidential-task-views).
This does not implement generalized evidence-label or binary ACLs. An
identity with an export grant can download the complete project.

## Installed app settings and offline files

View preferences such as timeline orientation stay in this browser profile's
site storage. Reopening the installed app on that profile restores them without
an account preference store; profiles and devices do not sync them.

The public service worker precaches only build-listed app files. It does not
save runtime account responses, hosted revisions or hosted evidence for offline
use. The hosted route and API must independently retain `Cache-Control: no-store`.
An explicit operating-system share into Lūm still uses a separate temporary
inbox drained on startup; explicit local imports and exports remain local
copies and are not revoked by an account sign-out.

## API contract

All application traffic goes through the trusted HTTPS application origin. Bearer tokens must be Keycloak access tokens for the exact
configured issuer and `lum-api` audience. Revocation of the server-owned
grant denies subsequent requests, including previously issued tokens.

| Route | Role action | Behavior |
| --- | --- | --- |
| GET `/v1/projects/{key}/snapshot` | export | Current complete verified interchange envelope |
| PUT `/v1/projects/{key}/snapshot` | write | Explicit whole-document, revision-conditioned replace |
| POST `/v1/projects/{key}/query` | read | Bounded metadata, keyword, record or graph-neighborhood retrieval |
| GET `/v1/projects/{key}/task` | task-read | Fixed operator-approved revision, digest, record and field scope; no selectors |
| GET `/v1/projects/{key}/proposal/base` | read | Hosted and portable revision binding only |
| POST `/v1/projects/{key}/proposal/validate` | review | Validate typed bounded delta, no mutation |
| POST `/v1/projects/{key}/proposal/approve` | owner + write | Explicit approval of exact reviewed proposal, conditional atomic publication |

GET/PUT response: `{projectKey, revision, savedAt, document, digest}`.
PUT body: `{expectedRevision, document}`. Revision 0 only creates an
absent project after a grant exists; stale writes return HTTP 409.
Missing projects return 404 **after** authorization. Invalid portable
documents or mismatched project keys return 422. Digest = SHA-256 of
compact UTF-8 JSON with recursively sorted object keys, unchanged array
order, JSON primitive serialization. The canonical document is preserved
exactly semantically (not byte formatting). The server rejects invalid
or excessively deep input and returns only safe diagnostic codes.
After an ambiguous network failure, retrieve the current revision and
digest; never blindly retry a write.

Query response: `{projectKey,revision,digest,items,nextCursor}`.
Optional expected revision and signed, process-local cursors bind
pagination to the project, identity, revision and identical query.
A service restart invalidates cursors. Requests return at most 50 rows
(default 12); the entire serialized response is limited to 20 KiB,
including the envelope and cursor. Long values are truncated explicitly,
arbitrary attributes excluded. A single oversized row fails with
`query_row_too_large` (422), not silent truncation of its canonical ID. Search is case-insensitive
literal keyword search over allowlisted text. Record lookup selects
specific IDs; neighborhood is one or two hops with a bounded 250 edges
per hop, not an exhaustive graph export. Use the [agent reader](HOSTED-AGENT-TOOLS.md);
no full snapshot is retrieved for each agent task.

The initial write endpoint uses complete validated documents and
rebuilds the revisioned query projection. The new [hosted proposal contract](HOSTED-PROPOSALS.md)
reduces transfers for small changes: standard Lūm v1 proposals, whole-project
validation, compact preview and owner approval bound to the exact base and
candidate digest. The server still stores a complete authoritative revision
and rebuilds the projection transactionally; incremental database storage
and projection updates remain performance work. Do not allow raw SurrealQL
or bypass the existing approval process. An optional [local semantic retrieval
module](HOSTED-SEMANTIC-RETRIEVAL.md) proves native scope-filtered cosine,
model provenance and atomic indexing with synthetic embeddings. It is not
wired into production routes or configuration yet. Multilingual model
quality, local egress and performance, semantic-specific authorization and
restricted-evidence visibility remain acceptance gates. Keep embeddings local by default; do not send private
documents to an external embedding service automatically. Original
evidence binaries and their access control/backup are separate from
the JSON graph store.

## Testing and rollout

1. Integrate and certify the code with synthetic fixtures; keep the
   public repository and GitHub CI free of confidential records and
   real credentials.
2. Use the existing Earth instance through native SurrealDB MCP or Cloud CLI.
   Follow the [cloud operator workflow](HOSTED-CLOUD.md) to verify identity, network policy, schema, synthetic CAS and graph/vector acceptance, and encrypted logical export/restore. Host the Lūm API and Keycloak separately on an approved runtime; the database service does not host them. Verify device-native passkeys and grant revocation. A managed local machine can be an operator fallback; the [Hyper-V handoff](SEL-HYPERV-HANDOFF.md) is not required.
3. Validate the existing private repository snapshot from its exact
   reviewed commit. Create separate project grants and import the family
   master and Swedish case as distinct project keys via their own
   bridges. Compare full digest, stable IDs, counts, source references,
   schema/validator results and repo round trip. Do not merge the two
   independent case documents implicitly.
4. Testing of authorized private project work then uses the cloud
   central snapshot as its baseline. Public CI remains synthetic.
   Coordinator fetches metadata once, hands workers key/revision/digest,
   IDs and a narrow task; confidential workers use explicitly scoped task
   accounts and field/byte limits (only authorized broad readers use query). Coordinator reconciles findings and creates
   revision-bound validated candidates for explicit owner approval; separate
   review permission is required for server proposal validation. Publish
   accepted central changes and retain validated repository exports.
5. Measure graph/query/write p50/p95, storage growth, backup time and
   10x/100x workload limits on the selected Earth instance and actual application runtime before claiming
   performance or production readiness. Current full-document API
   requests are capped at 32 MiB; database HTTP RPC cap is 128 MiB.
   Larger projects require separately measured incremental or bulk
   import support.

Focused contracts:

```sh
node --test hosted/server/admin.test.mjs hosted/server/server.test.mjs hosted/server/proposal.test.mjs hosted/server/semantic.test.mjs hosted/auth/auth.test.mjs tools/agent-hosted/*.test.mjs infra/local/acceptance.test.mjs infra/local/hyperv/hyperv-plan.test.mjs
(cd infra/local && python3 -m unittest -v test_prepare.py test_stage_release.py)
(cd site/hosted && npm ci --ignore-scripts && npm test)
# Optional live test with the official verified standalone 4.1.1 DB binary:
LUM_TEST_SURREAL_BINARY=/path/to/surreal-db node --test hosted/server/surreal.live.test.mjs hosted/server/semantic.live.test.mjs
```

The live test starts disposable temporary loopback SurrealKV datastores with
random synthetic credentials. It verifies schema bootstrap and restart,
actual signed-token checking using a synthetic JWKS, database-backed
grant revocation, CAS conflict, immutable checkpoint, graph projection,
bounded CLI retrieval and HNSW capability. It verifies the official
CLI schema/readiness/export/import and compares revision history, canonical
snapshots, graph and grant recovery on a separate fresh server. The
canonical test server denies the built-in HTTP MCP endpoint; the official
MCP tools are tested separately against disposable synthetic memory. It never uses the real
Vaultwarden, Keycloak, case database or the owner's data. A ~0.93 MB
synthetic workload reports observed local write/query latency and
bounded response size; it is not an SEL or production benchmark.

See [local stack](LOCAL-STACK.md), [hosted agent tools](HOSTED-AGENT-TOOLS.md)
and [project persistence](PROJECT-PERSISTENCE.md) for precise contracts.

### Account project catalog and device-only resume

`GET /v1/projects` returns the signed-in account’s accepted project keys and opaque
account-bound resume identifiers, limited to current snapshot export grants. The
catalog is bounded to 128 grant candidates and does not expose identity claims or
project titles. A successful explicit selection stores only one resume identifier
in this browser’s origin-local storage. Nothing is written to the server or Earth.
A later launch matches the identifier against a freshly authorized catalog before
loading a snapshot; the snapshot independently rechecks access and verifies its
digest. Sign-out, account changes, and loss of access clear the remembered selection.
A definitive project denial clears only the matching saved identifier, not a
different choice saved in another tab. Temporary request failures leave the
preference intact without granting access.
No private project content is added to offline storage. Browsers can share storage
between tabs and an installed app of the same origin; other profiles and devices
do not sync this preference.

`GET /v1/projects/{key}/revision` returns only the current project key, revision,
digest and saved timestamp; it does not read the project document. Both endpoints
are protected and use `Cache-Control: no-store`. `GET /v1/default-project` remains a
compatibility fallback for older deployments.

The additive [catalog index](../hosted/server/schema-account-catalog.surql) is included
in bundled operator initialization. No preference table or runtime DDL is needed.

Roll out the hosted API and frontend together. The preceding catalog version
exposes a server-owned preference instead of per-entry resume identifiers; the
new client does not use or migrate that preference. The new API no longer reads
or writes the legacy table. Updating the deployment does not drop a legacy table
or delete its existing records. Treat any cleanup as a separate reviewed
operation. Revert the frontend and API as a pair if rollback is necessary.
