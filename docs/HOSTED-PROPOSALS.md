# Hosted typed proposals

The hosted proposal API extends the existing [Lūm change proposal contract](LUM-AGENT-PROPOSALS.md).
It does not introduce raw database mutations, another proposal format, automatic merges,
or an alternate validator. It evaluates a bounded existing `lum-change-proposal-v1`
against the complete authoritative source project on the server. An agent need not
transfer that complete snapshot merely to validate a change.

## Two revisions, two checks

A hosted project has an independent compare-and-swap revision and SHA-256 document
digest; its interchange document has an embedded revision. Full Git interchange
preserves the embedded document unchanged, so the two revision integers can differ.
The hosted API checks both, and never rewrites an embedded revision simply to make
a stale proposal pass.

### 1. Find the proposal base

An authorized read grant may request:

```text
GET /v1/projects/{projectKey}/proposal/base
```

The response contains only `projectKey`, hosted `revision`, document `digest` and
`interchangeRevision`. It loads the server's canonical snapshot to verify integrity
without sending it to the agent. Use ordinary [bounded hosted retrieval](HOSTED-AGENT-TOOLS.md)
at that hosted revision; propagate the same key, revision, digest and interchange
revision to each authorized worker.

### 2. Validate a typed delta

```text
POST /v1/projects/{projectKey}/proposal/validate
```

The request wrapper adds hosted revision and digest binding to the existing proposal:

```json
{
  "expectedRevision": 3,
  "expectedDigest": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "proposal": {
    "$schema": "https://xtreemze.github.io/timeline/schemas/lum-change-proposal-v1.schema.json",
    "format": "lum-change-proposal",
    "version": 1,
    "projectKey": "synthetic-case",
    "expectedRevision": 8,
    "verificationRequired": true,
    "instruction": "Correct the title of a fictional source",
    "unresolvedFacts": [],
    "operations": [
      {
        "op": "replace",
        "collection": "sources",
        "record": {
          "id": "sample-1",
          "kind": "document",
          "title": "Synthetic report",
          "attributes": {}
        }
      }
    ]
  }
}
```

This is a non-mutating evaluation, available only to an authorized explicit
`review` grant — a reviewer or project owner, or a separately scoped service
principal. A normal read-only agent cannot request validation or diagnostic probes. It invokes the original CLI proposal implementation, including complete
source and candidate semantic validation and composer parity. A malformed or
invalid proposal receives compact diagnostic codes and safe proposal-owned paths,
not private source values or a complete candidate. The existing private
CLI/export workflow can give an authorized reviewer full diagnostics when needed.
The hosted transport caps batches at 32 distinct record targets, preview bodies
at 60 KiB compact JSON, approval bodies at 64 KiB, and individual target IDs at
512 bytes. Use smaller batches, not opaque raw database queries or partial
document mutations.

On success the response has:

- the exact base project key, hosted revision, digest and interchange revision;
- `valid: true`, `verificationRequired: true`;
- `proposalDigest`, `candidateDigest`, `candidateInterchangeRevision`;
- a list of operation names, canonical collection/IDs, before/after record
  digests and changed top-level field names;
- a short-lived signed `approvalReceipt` and `receiptExpiresAt`.

The receipt binds the exact proposal, source revision/digest, generated candidate
digest and canonical serialization timestamp. It is valid for ten minutes and
only in the API process that signed it. The receipt is not a bearer grant;
authenticated owner authorization is still required. Do not send it to external
models or store it in public Git.

The service refuses silent change, reordering or normalization of untouched raw
records. A semantic equivalent that the canonical serializer would normalize
outside the proposal requires a separate authorized normalization/review step.
Replacement operations are **whole canonical records**, not patches. Agents
must not construct them from clipped query results and silently erase hidden
attributes or provenance. For review, compare exact prior records, the proposed
records and their digests from the authorized private checkout/export. The
changed-field list is an orientation aid, not evidence review or owner approval.

### 3. Approve an exact candidate

```text
POST /v1/projects/{projectKey}/proposal/approve
```

An explicit, authenticated **project owner** must inspect the exact typed delta,
its supporting sources/uncertainty, affected records, and candidate receipt. Send
the same wrapper and full *proposal* plus two application-level fields:

```json
{"approve":true,"approvalReceipt":"<exact signed preview receipt>"}
```

This example shows the two added fields only; do not omit the three original
wrapper fields. Do not infer approval from a valid preview, a reviewer role,
or an automated agent return. The API checks the trusted current grant's owner
role (not claims provided in the body), validates the exact same candidate again
with its signed timestamp, compares the digests, rechecks the owner grant,
then uses the existing atomic hosted revision CAS. A concurrent update does not
rebase or silently replay the proposal; it returns conflict.

The approval response includes only accepted project key, revision, digest,
interchange revision, proposal digest and hosted save time. The hosted
revision/checkpoint remains the auditable accepted project; its document has
the exact preview timestamp and digest. A successful approval does not prove
investigative truth, source authenticity, or the physical presence of a user;
it is an authenticated owner-initiated application action. Keep human-owner
credentials separate from agents. If step-up passkey confirmation for each
approval is required, certify that identity/UX flow separately rather than
assuming a prior login proves intent.

The existing repository records the accepting actor and whole immutable
checkpoint. This initial receipt design does **not** persist a separate
proposal-review history table; preserve the proposal and review facts in the
controlled case workspace. Receipt expiry or process restart requires new
validation. Revocation is rechecked immediately before the save; the existing
grant-read and database-write transactions are distinct, so do not claim
transactional grant-revocation atomicity. A future durable review audit or
transaction-bound grant check belongs at the hosted repository boundary, not in
canonical evidentiary attributes.

## Dependency-free proposal preview CLI

Use the separately scoped review-granted identity and its short-lived
access token from the approved local credential workflow. As with the
ordinary hosted reader, use `LUM_API_URL` and `LUM_ACCESS_TOKEN` or
`--token-stdin`; never put real credentials in command arguments or case
files. The CLI has **no approval, snapshot or write route**.

```sh
node tools/agent-hosted/lum-proposal.mjs --project synthetic-case base
node tools/agent-hosted/lum-proposal.mjs --project synthetic-case preview \
  --revision 3 --digest aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
  --file private-change.lum-proposal.json
```

The preview command reads only a bounded local proposal file (56 KiB,
regular-file check and no symlink following where supported), validates
the response's base revision/digest, and checks the proposal's canonical
SHA-256 digest locally. It prints one compact JSON summary. A canonical
validation rejection prints only checked diagnostic codes/paths and exits
with status 2; transport or permission failure exits with status 1.

A valid receipt is omitted from stdout so it need not enter model context.
If an authorized local operator wants a private approval handoff, the
optional `--receipt-file <new-private-file>` creates only a new file
with restricted mode (0600 on POSIX; use the approved ACL-protected
directory on Windows), containing the signed receipt and both revision/
digest bindings. It will never overwrite a file. The owner independently
reviews the exact proposal and original records; the agent CLI cannot
accept the proposal. Treat the receipt file and proposal as private case
artifacts, not public source fixtures. The base and preview commands use
one bounded request, no redirect, no implicit retries, and response/output
byte budget (24 KiB default, up to 64 KiB).

## Required gates

```sh
node --test hosted/server/proposal.test.mjs hosted/server/server.test.mjs hosted/auth/auth.test.mjs tools/agent-hosted/lum-proposal.test.mjs
```

Add the focused proposal contract to .github/workflows/hosted-local.yml. Test
real SurrealDB with synthetic data separately using the documented live suite.
Do not test confidential case records or actual identity secrets in public CI.

This implementation reduces network/LLM input by transferring a compact delta
instead of a full candidate; it still loads, validates and reindexes the
complete document on the server using existing safe persistence semantics.
Measure the actual cost before introducing incremental database projections.
The existing complete case audit, prior repository checkpoints and explicit
human verification remain necessary before approving actual investigative edits.
