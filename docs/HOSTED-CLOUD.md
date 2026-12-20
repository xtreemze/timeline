# SurrealDB Earth: cloud-first operator and agent workflow

**Direction (2026-12-19):** use an existing owner-selected SurrealDB Earth instance as the preferred hosted development database. Do not deploy another instance, incur charges, reconfigure a LAN host, or remove existing infrastructure to make this work. Self-hosted SurrealDB remains a portable fallback. No instance is identified or credentials or private data supplied by this public repository.

## 1. Official tooling, not a second control plane

On the trusted coordinator's Codex client, configure the [official SurrealDB MCP](https://surrealdb.com/docs/agents/codex) once:

```sh
codex mcp add surrealdb --url https://mcp.surrealdb.com
codex mcp list
# Optional, on the trusted client after reviewing vendor skills:
npx skills add surrealdb/agent-skills
```

Approve OAuth through the provider when prompted. A trusted project can instead set `[mcp_servers.surrealdb]` with `url = "https://mcp.surrealdb.com"` in Codex config. Neither setting authenticates a session by itself. Unattended operation requires a separately approved, minimally scoped credential injected by a trusted runtime; for native MCP use `bearer_token_env_var = "SURREALDB_TOKEN"` only if that variable is available to the process. Never commit or print its value. Do not hand an account-owner OAuth session or PAT to a delegated agent or store case content in Agent Memory.

Prefer MCP to discover organisations, exact instance identity, availability, usage, selected namespace/database, and schema metadata. `read:cloud` is suitable for monitoring; `query:cloud-instances` grants data **reads and writes**, not read-only per-project access. A PAT follows its account/scopes and has no automatic expiry; revoke when no longer needed. No grant changes or raw canonical writes from delegated agents. [MCP tools and scopes](https://surrealdb.com/docs/build/ai-agents/mcp).

If MCP is not available, use the [official Cloud CLI](https://surrealdb.com/docs/reference/cli/cloud) from an approved reachable coordinator (including the owner's Mac as a fallback). The CLI is an alternative, not a requirement for every worker. If both tools are absent or require authorization, stop before changes; do not broaden network policy to bypass them.

```sh
surreal install cloud
surreal cloud auth login
surreal cloud whoami
surreal cloud org list
surreal cloud instance list --json
# Set INSTANCE_ID, NS and DB privately to explicitly reviewed values first.
surreal cloud instance get "$INSTANCE_ID" --json
surreal cloud instance usage "$INSTANCE_ID"
printf 'INFO FOR DB;\n' | surreal cloud instance sql "$INSTANCE_ID" --namespace "$NS" --database "$DB"
```

The account login and data-plane direct credentials differ. Native CLI manages the Cloud control plane and hands SQL/export/import off to its data-plane component. Its PAT is read-only on the Cloud management surface; do not infer database read-only privileges. Do not use token reveal or expose endpoint/namespace details in public logs. Review schema information privately: it can include sensitive access definitions. Official [CLI authentication](https://surrealdb.com/docs/reference/cli/cloud/authentication) and [instance commands](https://surrealdb.com/docs/reference/cli/cloud/commands/instance).

## 2. Live acceptance, before migration

- Confirm exact organization, immutable instance ID, plan, engine version, network restrictions, guest access disabled, placement and enabled capabilities. Never infer identity from a display name alone. An IP policy applies to HTTP/WebSocket; verify the approved MCP path separately, without removing that policy. Do not switch to a different protocol to evade restrictions.
- Earth documentation describes location selection as placement rather than a binding storage/processing guarantee. Its free plan is metered, and Earth has no managed snapshots, logs or metrics; use usage counters and an owner-approved encrypted logical export schedule. See the [Earth documentation](https://surrealdb.com/docs/operate/instances/earth). A real sensitive-data import needs the approved disclosure scope, destination and recovery policy. Keep originals, privileged material, protected locations, credentials, medical/sensitive evidence and embeddings outside this instance unless independently reviewed and approved. Public CI always uses synthetic data.
- Inventory the existing tables with native MCP/SurrealQL `INFO FOR DB`, then `INFO FOR TABLE` for the expected tables, comparing fields, types, indexes, strict permissions, relation constraints and roles to the exact reviewed [adapter schema](../hosted/server/schema.surql). The optional semantic index is separate. Five table names alone do not prove compatibility. Preserve existing tables and inspect drift; never blindly rerun initialization or reset the namespace. Check readiness and explicitly approve any additive migration, tested on synthetic isolated data first. Verify scope-limited editor connection and reject root credentials for runtime.
- Exercise synthetic data in a separate approved test namespace/database with no confidential records. Use the native engine to verify transactional CAS behavior, graph relationships, native HNSW, bounded reads, rejected unauthorized writes and restart/retrieval behavior. Keep the existing Lūm validator/proposal gates; direct record edits via native MCP would bypass these gates and are not an accepted canonical publication path.
- Earth has no snapshot restore. Use native logical export to a restricted private file; encrypt outside the public repository, verify hashes and restore in a separate disposable approved database. Native import may commit earlier statements before a subsequent failure; never blindly replay into the authoritative database. Confirm namespace-level users/access definitions and key recovery separately because the database dump alone is insufficient. Verify counts, full digest, revision history, graph, grant policy and restore before accepting real data. Measure cold/warm reads, write and graph/vector p50/p95, request/storage growth, quota exhaustion and conflict behavior against actual Earth, not a local synthetic benchmark. [Native import/export](https://surrealdb.com/docs/manage/instances/import-and-export).

## 3. Application and case boundary

Earth supplies database infrastructure, not hosted Node API compute or Keycloak. The existing [hosted persistence](HOSTED-LOCAL-PERSISTENCE.md) and [identity contract](../hosted/auth/README.md) stay in force. Select an approved HTTPS application/identity runtime independently (cloud first; managed Mac as fallback). Confirm the backend's egress can reach the restricted Earth data plane. Use the documented HTTPS origin (without the RPC path) as `LUM_DB_URL` and private scoped database user/password files, not a Cloud account PAT. The current adapter has a database-scoped sign-in flow; verify actual Earth compatibility before publication. Keep the operator's root/bootstrap or cloud control-plane identity separate. Do not configure cloud CI with personal vault credentials. Vaultwarden stores personal/development credentials; Keycloak authenticates end users through platform passkeys (macOS Touch ID and phone OS user verification, not raw biometric data). Credential materialization is private and independent from the database rollout.

Only after live synthetic acceptance and reviewed destination/data approval, seed the exact validated private Git revision through the Lūm API and existing bridge, not raw native import into the canonical tables. Keep separate project keys. Pin the source commit, candidate digest, expected hosted revision and digest; independently reread and verify using the case's pinned validator. Stage central exports, reconcile into the source registers, rebuild, validate and review Git changes, then verify the accepted Git digest against central. Once accepted, Earth is the active testing authority; Git preserves interchangeable portable checkpoints and source custody. Do not create two independent writers. A native recovery dump is not the case interchange.

Use native MCP/CLI for control-plane operations and authorized operator database diagnostics, and existing [Lūm bounded query and task-view tools](HOSTED-AGENT-TOOLS.md) for delegated confidential case work. Coordinator obtains revision/digest once, hands workers precise IDs, permitted fields and a token/byte budget. A native account-wide query capability is not a substitute for revision-bound project grant enforcement. Reviewers submit typed, validated proposals; approved writes use CAS. Never expose private evidence in prompts or logs outside its reviewed scope.

**Acceptance status:** this runbook records the target workflow, not a live Cloud certification. Record actual authentication, configuration and synthetic test outcomes privately before importing real records. No cloud configuration change is implicit in this documentation.

### Optional dedicated Cloud metadata preflight

The operator may invoke `node hosted/server/external-check.mjs` explicitly
from the repository root. This diagnostic is not called by startup and does
not change the bundled RPC driver, application routing, identity configuration,
or any cloud resource. It checks read-only metadata; it never creates schema
or assigns a grant. The pilot supports vendor HTTPS origins under
`surreal.cloud`; Earth launch and write certification are separate.

Set `LUM_DB_MODE=surreal-cloud`, `LUM_DB_URL`, `LUM_DB_NAMESPACE`,
`LUM_DB_DATABASE`, and the exact `LUM_DB_EXPECTED_VERSION` (4.x.y). Supply the
private Keycloak settings `LUM_AUTH_HOST`, `LUM_APP_ORIGIN`,
`LUM_OIDC_ISSUER`, and `LUM_OIDC_AUDIENCE=lum-api`. Supply the database-level
Editor through distinct mounted backend user and password files
(`LUM_DB_BACKEND_USER_FILE` and `LUM_DB_BACKEND_PASSWORD_FILE`); do not use
root credentials, inline secrets, or disabled certificate validation.

The check verifies discovery, reported compatibility, table constraints, and
required field/index names. A pass is not a full schema parity certificate,
OIDC authorization proof, or permission to publish case data.
