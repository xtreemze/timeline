# Optional private self-hosted Lūm stack (SEL / Hyper-V)

**Cloud-first direction:** for the preferred SurrealDB Earth deployment and the official hosted MCP / Cloud CLI, see [cloud workflow](HOSTED-CLOUD.md). This runbook is a fallback for the self-hosted stack, not a prerequisite.

Status: deployable infrastructure candidate; **not deployed or live-certified**. Do not copy restricted case material, actual hostnames, generated TLS keys, Vaultwarden item identifiers, tokens or passwords into the public Lūm repository, hosted CI, traces or agent conversation. Use synthetic data for initial certification.

## Design and trust boundaries

```text
MacBook / Android / iOS / approved VPN
                 LAN HTTPS :443 only
                          Caddy
             /                        \
  identity host: Keycloak        app host: /hosted/ static
        |                                /v1 API (authenticated)
  dedicated Postgres                    Node API
  identity data only                        |
                                      SurrealDB 4.1.1
                                      lum / projects
```

Keycloak is the account/identity authority; its PostgreSQL is not a second project database. SurrealDB owns the hosted canonical project revisions. The Lūm API owns authorization, canonical validation, revisions, and read/write/export policy: no browser or ordinary agent connects directly to SurrealDB. Project IDs, legal evidence and identity account IDs are separate concepts. Vector similarity is derived discovery, not factual adjudication.

The included Compose stack has dedicated identity and graph persistence volumes, internal identity/graph networks, separate proxy networks, guest and outbound network restrictions for SurrealDB, and only one published port bound to an explicitly chosen private IPv4 address. Passwords are materialized locally from a dedicated Vaultwarden development collection/account; the API mounts only its database-scoped credential, never root. The maintenance service mounts root credentials only for owner-run administrative tasks. The hosted profile is optional until the corresponding API and browser client changes are integrated.

No case data is bundled or copied into the Lūm code checkout. Case import/export/synchronization tooling belongs in the private case repositories, using revision-bound proposals and the hosted project API. Git retains exchangeable validated case snapshots, while the local database acts as the approved central source for live testing. Preserve source evidence binaries outside this public repository; secure object storage, access links, and original exhibit backups are separate work. The graph dump below does not back up original binary exhibits.

## 1. Prepare SEL without disclosing credentials

Use the [guarded SEL Hyper-V handoff](SEL-HYPERV-HANDOFF.md) to plan, preflight and explicitly provision a new isolated generation-2 Linux guest on Hyper-V, with a pre-existing, approved virtual switch and a fixed DHCP reservation (or locally managed static private IP). The native PowerShell checks must execute on SEL before provisioning. A reasonable initial **test** allocation is 4 vCPU, 8–16 GiB RAM and an expandable 80–100 GiB VHDX; measure graph/vector indexes, Keycloak and Postgres before sizing production. Linux containers run **inside the VM**, not as Linux images on a Windows container host.

Install a maintained Linux distribution, Docker Engine, Docker Compose **2.30+**, Python **3.11+**, Node.js **24** with npm, OpenSSL, Git, Bitwarden Password Manager CLI, and `age` for encrypted backups. Docker administration is privileged; tightly control VM users/docker group membership and use full guest-volume encryption. This recipe targets ordinary Linux Docker with local bind-mount permissions. Rootless/user-namespaced Docker deployments require independent permissions checks.

Keep the VM and host firewall restricted to the private LAN or approved WireGuard peers; never configure WAN port forwards, public tunnels, database ports (8000/5432), Keycloak direct/management ports (8080/9000) or an unrestricted Docker socket. Docker-published addresses require actual network/firewall verification; do not rely on a guest GUI firewall alone. Provide an authenticated operator SSH route only after owner authorization. No remote-access password, key or Vaultwarden token is needed in this repository.

Reserve **two distinct stable DNS names**, both resolving on the LAN/VPN to the VM's fixed address, for example:

- `lum-identity.home.arpa` → Keycloak.
- `lum-app.home.arpa` → same-origin hosted app and API.

These are examples, not the owner's hosts. Use a certificate covering both names (DNS SANs), matching server key, and a chain trusted by every browser/device. A certificate from a publicly trusted CA using DNS validation on an owned domain, with private DNS A records, is one option. For a private CA, deliberately install/trust only the owner-controlled CA on the VM, MacBook, phone and any approved agent client; ensure WebAuthn and the system browser actually consider the HTTPS origin secure. Never disable TLS verification. Do not store the private CA signing key in the VM merely for convenience. Changing the identity DNS hostname changes the passkey relying-party identifier; established passkeys will not automatically follow a hostname migration.

### Verified operator release, separate from Codex checkout

**Never mount the writable agent checkout into a service holding a database
credential.** A read-only Docker bind mount does not protect against edits
by a host-side developer. Use a separate trusted local operator identity
with Docker access and a private release directory. Ordinary agent OS users
must have no write permission to the release, runtime, deployment-config
or secret directories, no Docker socket access, and no operator vault
session. Development with unrestricted agents uses synthetic data and a
separate test service.

Before opening the vault, stage a reviewed integration commit from a
trusted Lūm Git checkout (replace the SHA with the exact accepted commit):

```bash
umask 077
mkdir -p "$HOME/.local/share/lum-releases"
chmod 700 "$HOME/.local/share/lum-releases"
REVIEWED_SHA='<full-reviewed-commit-sha>'
SOURCE='<trusted-lum-checkout>'
RELEASE="$HOME/.local/share/lum-releases/$REVIEWED_SHA"
# Execute only the reviewed version of the script, not a dirty worktree file.
git -C "$SOURCE" show "$REVIEWED_SHA:infra/local/stage-release.sh" |
  bash -s -- "$SOURCE" "$REVIEWED_SHA" "$RELEASE"
cd "$RELEASE"
```

This stages tracked release files from the exact commit, not mutable
working-tree changes, private case files, caches or .git. It refuses to
replace an existing release. The credential preparation command refuses
an unstaged checkout. This boundary relies on separate OS users and
operator-controlled files, not on file permissions against the same
operator account. Review each new release and re-materialize the
configuration before recreating services; retain the old reviewed
release for rollback. Run all subsequent deployment commands from
this operator release, not the agent code checkout.

## 2. Materialize development credentials from Vaultwarden

Reuse the existing Vaultwarden server, not a second password manager. On your own devices configure the official Bitwarden desktop/browser/mobile clients for the self-hosted server using its trusted HTTPS URL. In macOS enable **Unlock with Touch ID** in the desktop app; if desired enable browser integration and biometric unlock in the extension. Use the supported Mac App Store desktop build for browser biometrics if required by Bitwarden. Android/iOS enable biometric unlock in the mobile client. These unlock the **vault**, not Keycloak; the application sign-in is a separate WebAuthn operation.

### MacBook SSH and Git keys

Use the existing Vaultwarden with current official Bitwarden desktop clients.
Store personal and development SSH keys as distinct SSH-key vault items.
Enable Bitwarden’s **SSH Agent** and choose the policy that asks for
authorization for each signing request. Enable Touch ID vault unlock per
account. On macOS, the SSH agent's local socket differs by distribution:

- Mac App Store: `~/Library/Containers/com.bitwarden.desktop/Data/.bitwarden-ssh-agent.sock`
- DMG download: `~/.bitwarden-ssh-agent.sock`

Prefer a per-host OpenSSH `IdentityAgent` setting rather than changing the
whole Mac's agent. Use [the sample](../infra/local/ssh-config.example)
and set the host, user and public-key path locally; verify the installed
client exposes the selected socket. Only the public key belongs on SEL or
GitHub. The private key remains in Vaultwarden/agent custody. Use distinct
development keys for Git SSH authentication and signing if your policy
requires that separation; repository-local Git configuration can set
`gpg.format ssh` and `user.signingKey` to the public-key file. Verify
`ssh -T` against the approved Git host and a synthetic signed commit.
Touch ID unlock can be followed by a separate authorization dialog,
depending on Bitwarden policy and installed client. This is separate
from Keycloak platform passkey authentication.

Do not forward the personal SSH agent socket to cloud Codex, containers or
untrusted remote hosts. Use a dedicated allowed host identity for local
Codex tasks and separately scoped Keycloak service identities for API
retrieval. Compatibility of the installed Vaultwarden/Bitwarden versions,
Mac agent socket and Touch ID must be verified on the owner's devices.
See [Bitwarden SSH Agent](https://bitwarden.com/help/ssh-agent/) and
[biometric unlock](https://bitwarden.com/help/biometrics/).

For SEL provisioning, use a dedicated development account/collection with only deployment items (separate from the personal vault), a separate Bitwarden CLI session/configuration, and four distinct login items:

- PostgreSQL Keycloak database password.
- SurrealDB bootstrap root password (operator only).
- SurrealDB backend database user password (runtime service).
- Temporary Keycloak bootstrap administrator password (operator only).

Generate independently random passwords of 32–128 ASCII letters/digits/hyphen/underscore; the provisioning script rejects other formats to prevent dotenv expansion or newline injection. Record item UUIDs on the operator's VM, not in Git. For each future machine client store its credential in a distinct restricted machine-client collection/account, never in the root/admin deployment collection or the case dataset. Use an operator-controlled broker or explicit injected short-lived access token for autonomous agents; never give an agent the vault session itself.

Prepare local settings and use the CLI interactively on the VM:

```bash
umask 077
mkdir -p "$HOME/.config/lum-local"
chmod 700 "$HOME/.config/lum-local"
cp infra/local/settings.example.toml "$HOME/.config/lum-local/settings.toml"
chmod 600 "$HOME/.config/lum-local/settings.toml"
# Edit settings privately: real LAN IP, DNS names, vault URL, TLS paths and item UUIDs.
# Isolate this CLI configuration from your personal vault.
export BITWARDENCLI_APPDATA_DIR="$HOME/.config/lum-local/bw"
mkdir -p "$BITWARDENCLI_APPDATA_DIR"
chmod 700 "$BITWARDENCLI_APPDATA_DIR"
bw config server https://YOUR-PRIVATE-VAULTWARDEN-HOST
bw login
export BW_SESSION="$(bw unlock --raw)"
bw sync
python3 infra/local/prepare.py --settings "$HOME/.config/lum-local/settings.toml" --bootstrap
bw lock
unset BW_SESSION
# For a temporary dedicated session, log out as well:
bw logout
```

Use an interactive operator shell without xtrace, shell history of secrets, transcript recording, or agents observing credential-entry sessions. The script confirms the vault-server URL and unlocked status, retrieves only the four configured item UUIDs, validates TLS chain/hostname/key, and writes service-specific files with restrictive permissions into the configured runtime directory **outside** the checkout. The generated Compose settings contain only non-secret host configuration. The TLS key is provided as a protected external file, not fetched as arbitrary text from a personal vault. The runtime directory remains sensitive; Vaultwarden protects source credentials but does not magically encrypt runtime environments, process memory, Docker inspection or backup storage. Docker administrators can access runtime secrets. Do not run `docker compose config` without `--quiet`, inspect containers into a transcript, or print the runtime files.

The bootstrap credentials are first-start inputs, not an automatic rotation mechanism. Changing an item in Vaultwarden does not rotate existing PostgreSQL/SurrealDB accounts. Perform database-native rotation in a maintenance window, update the vault and re-materialize locally, recreate only affected services and verify authorization before resuming case writes. Do not reset persistent volumes to fix a credential mismatch.

## 3. Start the base stack, provision identities, then hosted API

Set `RUNTIME` to the actual local runtime path chosen in settings. From the reviewed operator release:

```bash
RUNTIME="$HOME/.local/share/lum-local"
compose=(docker compose --env-file "$RUNTIME/compose.env" -f infra/local/compose.yaml)
"${compose[@]}" --profile hosted --profile maintenance config --quiet
"${compose[@]}" --profile hosted --profile maintenance pull
"${compose[@]}" up -d identity-db surrealdb keycloak caddy
"${compose[@]}" ps
python3 infra/local/smoke.py --settings "$HOME/.config/lum-local/settings.toml"
```

Wait for the identity realm to finish first startup before running the smoke check. Check the exact discovered issuer, PKCE S256 and HTTPS chain. Verify locally with `ss -lnt` and from another trusted LAN device that 443 is reachable while 8000, 5432, 8080 and 9000 on the VM LAN IP are not. Review image versions/digests and security updates at deployment and record the actual image digests. SurrealDB is digest-pinned; Keycloak/Caddy use exact release versions; PostgreSQL 17 and Node 24 use maintained major-line tags (record and pin pulled digests in the local deployment manifest).

### Keycloak administration and passkeys

1. Open `https://<auth-host>/admin/` on a trusted LAN client. Sign in with the temporary `lum-bootstrap` account; create named administrator and separate recovery administrator, configure MFA/passkeys and confirm both can sign in. Restrict administrative privileges to required administration.
2. Remove the bootstrap administrator only after testing independent recovery. Re-run `prepare.py` **without** `--bootstrap` in a newly unlocked operator-only vault session, lock/logout, and recreate Keycloak: `"${compose[@]}" up -d --force-recreate keycloak`. The persistent identity DB is retained. The realm import is a one-time seed: changes to an existing realm require explicit admin edits/migrations, not container restarts.
3. In the **lum** realm create named users/invitations by owner action; self-registration is disabled. Initial setup may use a temporary password, then require **WebAuthn Register Passwordless**. In the realm authentication policies verify passwordless passkeys are enabled, `RP ID` is the exact identity hostname, conditional mediation is enabled, resident credentials and user verification are required. The initial import configures these settings but actual Keycloak/browser behavior needs verification.
4. Sign in through the hosted app via authorization code + PKCE S256, then register a platform passkey in the Keycloak account console. On macOS select the platform passkey provider and confirm with Touch ID when available; on Android/iOS use the native authenticator (fingerprint, biometric or device PIN as OS policy permits). WebAuthn user verification does not let the application mandate one specific biometric modality or obtain biometric data. Register another authenticator/recovery mechanism to recover from device loss. Verify login after signing out and across browser sessions. If a browser offers Bitwarden as a passkey provider, select the platform provider for device-native credentials or use Bitwarden deliberately; those are distinct choices.
5. The public web client ID is `lum-web`; application origin is exactly configured app origin, redirect and post-logout URI exactly `https://<app-host>/hosted/`. Access tokens, not ID tokens, bear the `lum-api` audience. Password/direct and implicit grants are disabled. The hosted API validates issuer/audience/signature and enforces project membership independently. Email recovery is disabled in this seed until controlled SMTP/recovery policy is configured.
6. For each approved machine/sub-agent identity create a **distinct confidential OIDC client** in the realm (e.g. `lum-agent-case-read`), enable client authentication and service accounts, disable standard/implicit/direct grants. Add an audience protocol mapper with included custom audience `lum-api`, Add to access token on, ID token off. Save the generated credential in a distinct development-vault item. Obtain short-lived client-credentials access tokens in the local operator/tool process; never provide the client secret, token, or human credential to an LLM prompt. Grant the service account's actual verified token `sub` only the project/actions needed using the API's administrative grant below. Rotate/revoke the client credential and revoke the case grant when the task ends. Do not grant the service account administrator access.

### Initial project database/grants

After the hosted server changes are present in the checkout, run owner-only maintenance; this creates database schema and a dedicated DB-scoped backend user. Initial admin service mounts root credential and backend password; the persistent API mounts only backend credential.

```bash
"${compose[@]}" --profile maintenance run --rm admin init
# Use actual verified user ID (sub) from the lum realm; placeholders are NOT credentials.
"${compose[@]}" --profile maintenance run --rm admin grant \
  --issuer 'https://<auth-host>/realms/lum' \
  --subject '<verified-owner-sub>' \
  --project '<private-case-project-key>' --role owner
```

For confidential delegated work, prefer a distinct `task` grant with `--role task --task-scope /private/path/task.json`, following the [task-view contract](HOSTED-AGENT-TOOLS.md#revision-bound-confidential-task-views). Use a distinct `service` grant with explicit allowed actions and `--visibility project-wide` only when broad access is separately approved. The latter is an operator disclosure acknowledgment, not a granular access policy. Do not reuse the owner subject. The `admin revoke --issuer ... --subject ... --project ...` command withdraws case membership. Use the project API/import bridge, not direct graph SQL, to modify case snapshots. A stale base revision must fail explicitly. Seed and test **synthetic projects first**; after authorization/isolation/restore tests pass, use the private case repository CLI and owner's approval to synchronize Velasco. Never include full restricted case data in the public Lūm checkout mounted by API or admin.

A task scope file must not be added to the release checkout or mounted
in the long-running API. From the trusted operator shell, mount just the
reviewed, private, owner-readable manifest into the one-off maintenance
container (ensure the runtime UID can read the single file):

```bash
TASK_SCOPE=/private/owner/task-scope.json
"${compose[@]}" --profile maintenance run --rm \
  --volume "$TASK_SCOPE:/run/task-scope.json:ro" admin grant \
  --issuer 'https://<auth-host>/realms/lum' --subject '<verified-dedicated-task-sub>' \
  --project '<approved-project-key>' --role task --task-scope /run/task-scope.json
```

Before enabling any confidential task account on SEL, exercise the same
route against the synthetic acceptance project: choose one source ID and
one permitted field at the final verified revision/digest, test via the
separate task identity and confirm ordinary query, graph, export and
proposal requests are denied. Confirm expiration, grant revocation and
revision-change denial, then remove the synthetic grant. This is separate
from the basic two-account acceptance runner below.

### Same-origin hosted client

After the hosted web client changes are present, install its independently locked dependency and generate the non-secret static output on SEL. Do not mount case repositories into the static file server:

```bash
(
  cd site/hosted
  npm ci --ignore-scripts
  export LUM_OIDC_ISSUER='https://<auth-host>/realms/lum'
  export LUM_APP_ORIGIN='https://<app-host>'
  node prepare.mjs --out "$RUNTIME/web"
)
"${compose[@]}" --profile hosted up -d api
# Initial static build atomically replaced the empty bind-mount directory.
# Recreate Caddy so it mounts the new directory, without changing DB volumes.
"${compose[@]}" up -d --force-recreate caddy
"${compose[@]}" exec -T api node -e 'fetch("http://127.0.0.1:8080/healthz").then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))'
python3 infra/local/smoke.py --settings "$HOME/.config/lum-local/settings.toml" --hosted
```

Caddy serves only the generated hosted UI and proxies `/v1` unchanged; no raw database, Docker API, private case files, or management health/metrics port is public. TLS and same-origin browsing allow secure passkey sign-in. The API resolves the issuer over Caddy's private network DNS alias and validates against the provided CA using Node's additional trusted CA setting.

### Synthetic authenticated acceptance (required before case import)

Run on the actual local Linux guest, against the private trusted HTTPS
origin, after preparing the API and identities. Supply a **new explicitly
named synthetic project only**, e.g. `synthetic-acceptance-20261218-a1b2c3`.
Create two different temporary Keycloak service accounts with the exact
`lum-api` audience and short expiry. Grant the writer only
`read,write,export` and the reader only `read` on that synthetic key, not
on the private Velasco projects. Verify the actual token subjects in
Keycloak before creating the grants. No other project should be granted to
either client. See the existing owner-only `admin grant` command, using
`--role service --actions read,write,export --visibility project-wide` and
`--role service --actions read --visibility project-wide`.

In a **trusted operator shell** with the dedicated development-only
Bitwarden CLI unlocked, set the following non-secret configuration
privately (actual values are not in Git):

```bash
export LUM_API_URL='https://<app-host>'
export LUM_AGENT_ISSUER='https://<auth-host>/realms/lum'
export LUM_VAULT_SERVER='https://<vault-host>'
export LUM_ACCEPTANCE_OWNER_CLIENT_ID='<dedicated-synthetic-writer-client>'
export LUM_ACCEPTANCE_OWNER_VAULT_ITEM_ID='<item-uuid>'
export LUM_ACCEPTANCE_READER_CLIENT_ID='<dedicated-synthetic-reader-client>'
export LUM_ACCEPTANCE_READER_VAULT_ITEM_ID='<different-item-uuid>'
export NODE_EXTRA_CA_CERTS="$RUNTIME/ca.crt"
node infra/local/acceptance.mjs --origin "$LUM_API_URL" \
  --project synthetic-acceptance-20261218-a1b2c3 --vault --execute
bw lock
unset BW_SESSION
```

The acceptance runner obtains separate short-lived tokens in memory;
it never writes or prints them. Alternatively supply two owner-only
0600 token files with `--owner-token-file` and `--reader-token-file`
instead of `--vault`. Do not pass access tokens as command-line values.
The script refuses normal case keys and requires `--execute`. It checks
anonymous denial, reader export/write denial, cross-project denial, absent
project, verified import/export digests, graph traversal, bounded keyword
queries, optimistic updates, canonical invalid-graph rejection and stale
revision rejection. It reports only check names, the synthetic key and
its final digest/revision. Successful execution leaves two synthetic
revisions for inspection. A partially executed run is never overwritten:
use a new synthetic key, diagnose the failure and revoke the old grants.
Revoke both temporary grants and disable the test clients afterward.

This is not a passkey, real user or backup-restore certification. Repeat
the interactive checks and restore exercise below. The operator owns the
vault configuration and credentials: an arbitrary agent shell must not
inherit an unlocked personal or development vault session, nor be able
to alter issuer, vault host or trusted CA settings while exchanging a
client secret. Do not treat the helper as a sandbox. Keep actual case
projects inaccessible to autonomous agents until full project-level
visibility is explicitly authorized by the owner or a tested finer-grained
record/evidence ACL is available.

## Native SurrealDB operator and agent tools

Use the reviewed, pinned SurrealDB **4.1.1** CLI on the local operator runner
or the database image's bundled executable. Verify the version before
deployment; do not upgrade implicitly during a case import. From the
reviewed Lūm checkout with a version-pinned official CLI:

```sh
surreal db version
surreal db validate hosted/server/schema.surql
# The official container bundles the database component directly.
"${compose[@]}" exec -T surrealdb /surreal is-ready --endpoint http://127.0.0.1:8000
```

Use the native export/import for protected, whole-database recovery
including explicit immutable revision records, projections and grants.
Use fixed native SurrealQL diagnostics as a trusted local maintainer.
Do not pass root credentials on command lines, log decrypted exports,
or give database credentials to delegated agents. Import a portable
Lūm project through its validated API/bridge (not raw SurrealQL
`CREATE` or `UPSERT`); an owner-reviewed Git reconciliation still must
pass the case-local and pinned Lūm checks.

SurrealDB's official [Agent Skills](https://surrealdb.com/docs/build/ai-agents/agent-skills)
cover SurrealQL and vector indexing; review and pin the upstream
[agent-skills repository](https://github.com/surrealdb/agent-skills)
before enabling the selected skills in the local coding agent. They
are supplementary technology knowledge, not authority to change Lūm
ontology, private case facts or access rules.

For disposable **synthetic-only** graph experiments, an operator
may register a separate in-memory native MCP server in Codex using
the official CLI (after checking the installed component/version):

```sh
codex mcp add lum-surreal-synthetic -- surreal db mcp --ns synthetic --db pilot --deny-net -- memory
```

Its stdio surface runs with owner privileges on its own ephemeral
datastore and provides unrestricted tools such as query/create/relate.
Do not point this tool at the SEL persistent datastore or import private
records into it. Never add a real database token to a shared agent
configuration. On the canonical private SurrealDB server, the
`--deny-http=mcp` capability closes the native HTTP MCP endpoint even
for an authenticated database user, while internal RPC and operator
export/import continue to work. Real case agents use the bounded Lūm
task views/proposal tools through Keycloak instead. The official hosted SurrealDB Cloud MCP is a separate control-plane/authorized diagnostics route for the preferred Earth deployment. Use the [cloud workflow](HOSTED-CLOUD.md) for authentication, least privilege and restricted-data acceptance; never substitute unrestricted MCP access for the canonical revision and grant policy. See [native MCP CLI](https://surrealdb.com/docs/reference/cli/db/commands/mcp)
and [capabilities](https://surrealdb.com/docs/learn/security/authorization/capabilities).

## 4. Recovery and backups

Before any deployment update, establish an owner-approved maintenance window, stop project writes (`"${compose[@]}" stop api`), and pause identity administration. The following produces separately transaction-consistent graph and identity logical backups, encrypted in transit from the dump stream to disk. It is not a single atomic multi-service transaction; retain compatible snapshot/revision timestamps and original exhibit backups separately. A Hyper-V checkpoint is supplemental, not the only backup.

```bash
mkdir -p "$HOME/lum-private-backups"
chmod 700 "$HOME/lum-private-backups"
# age recipient is a PUBLIC encryption key; keep private recovery key off SEL.
bash infra/local/backup.sh "$RUNTIME" "$HOME/lum-private-backups" 'age1...'
cd "$HOME/lum-private-backups/lum-YYYYMMDDTHHMMSSZ" && sha256sum -c SHA256SUMS
```

Copy the encrypted backups to a separately controlled storage location; maintain a retention schedule approved by the owner. Never commit even encrypted real-case archives to this public repository. Graph exports contain schema/data and may contain identity grants/credential hash material; identity dumps include account records and passkey registrations. Protect both. Encrypted VM storage is still necessary to protect live volumes.

Restore only into a **new isolated test VM/stack** using equivalent image versions and a separate private configuration; never experiment on the live source. Keep maintainer access and passwords in Vaultwarden (a graph database export is not the root user backup). Verify SHA256SUMS, decrypt graph export to a mode-0600 file in a protected temporary directory on the test VM, install the graph with the same DB namespace/database using a one-off SurrealDB CLI container with a read-only mount of the export, and securely remove the temporary file afterward. For the new isolated identity DB, stop Keycloak, restore the dump to the fresh initialized PostgreSQL database using `pg_restore` via `docker compose exec -T identity-db` (target must be the disposable recovery DB), then start Keycloak and verify accounts and RP ID. Do not run destructive `pg_restore --clean` or `docker compose down -v` on the authoritative stack. If testing an actual registered passkey against recovery, use the original identity hostname under isolated DNS and appropriate TLS; do not allow both stacks to accept writes. Restoring to a different host name is not proof of passkey continuity.

Acceptance: after restoring, compare canonical project IDs, revisions, project hash/source IDs, whole-project validator and read-only audit, compare approved user grants, and verify an explicit test sign-in, read, and unauthorized access denial. Record actual RPO/RTO, not estimates. Only resume writes after owner verification.

The optional native 4.1.1 live contract test below exercises CLI schema
validation, readiness, native export/import to a distinct disposable
loopback server, compares three synthetic project heads and exact portable
documents, retained older checkpoints, native graph traversal, restored
grant scopes and revoked identities, and vector index results. It also
tests native MCP graph tools in a separate in-memory datastore, and denies
the HTTP MCP route on the canonical test server. This is a **logical
database recovery** rehearsal, not proof of encryption/identity recovery,
SEL operation, real-case synchronization or deployed device authentication.

```sh
LUM_TEST_SURREAL_BINARY=/verified/path/to/surreal-db node --test hosted/server/surreal.live.test.mjs
```

## 5. Verification gates

Offline preparation (synthetic only):

```bash
(cd infra/local && python3 -m unittest -v test_prepare.py)
bash -n infra/local/backup.sh
python3 -m py_compile infra/local/prepare.py infra/local/smoke.py
```

Live SEL certification, before confidential import:

- Compose validation and successful pull of pinned images; Caddy config valid; database and identity survive restart without losing records.
- Trusted HTTPS hostname/SANs on the VM, Mac, mobile and authorized agent runner, private-only port exposure; no outbound WAN access from data/identity networks.
- Browser login, logout, Touch ID/passkey, a backup authenticator, Android/iOS platform authentication where supported, and revoked-session/membership behavior. Test actual devices rather than claiming biometric certification from OIDC discovery.
- Access tokens scoped to the exact issuer, API audience, validated actual subject and project; anonymous requests denied, wrong issuer and audience denied, direct cross-project queries denied, agent account cannot administer other cases.
- Synthetic-project whole-project validation, revision-gated edits, round-trip interchange and restore tests. Restricted data import only through the private case workflow once approved; no data or secret-bearing logs in cloud Codex/public CI.
- Measure p50/p95 load, update, correction, graph/vector query and agent context size with representative datasets. Local-first and interchangeable project export remain hard requirements.

## Upstream references (reviewed December 2026)

- [SurrealDB installation/current stable version](https://surrealdb.com/docs/running/installation), [official v4.1.1 OCI image](https://hub.docker.com/layers/surrealdb/surrealdb/v4.1.1/images/sha256-24819d69f486a414cd6ac5c71a87a47ce55a584bd791afb67a7a4422a76513fa), [Docker Compose](https://surrealdb.com/docs/running/docker/compose), [CLI export](https://surrealdb.com/docs/reference/cli/db/commands/export).
- [Keycloak 26.8.3 release](https://www.keycloak.org/2026/12/keycloak-2683-released), [container](https://www.keycloak.org/server/containers), [reverse proxy](https://www.keycloak.org/server/reverseproxy.html), [Postgres compatibility](https://www.keycloak.org/server/db), [passkeys and administration](https://www.keycloak.org/docs/latest/server_admin/).
- [Bitwarden CLI](https://bitwarden.com/help/cli/), [vault biometric unlock](https://bitwarden.com/help/biometrics/), [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).

## Optional: managed Surreal Cloud, private Keycloak

Use the default bundled, digest-pinned SurrealDB unless remote persistence is
explicitly desired. The opt-in overlay connects the API to an already
provisioned Surreal Cloud instance (including Earth Free when it passes
the same gates). Use the internal API port's `GET /livez` or a process check
for recurring liveness probes. `/livez` does not touch the database. Keep
the real startup database checks, and use `GET /healthz` only for deliberate
database-backed checks: frequent requests can keep [Earth cells active](https://surrealdb.com/docs/operate/instances/earth#what-is-measured)
and consume the free allowance even when nobody uses Lūm. Do not expose
these internal endpoints at the reverse proxy. The app and Keycloak remain
behind the existing private Caddy
listener; do not broaden ingress to accommodate the database. The overlay
does not provision, seed, migrate, copy, back up, or open access to a remote
database. Do not run `admin init` against it.

1. In a separate, operator-owned runtime directory made with the usual private
   Vaultwarden procedure, put **only a database-scoped EDITOR** username and
   password into the API's backend credential files. They must be distinct
   from the local deployment's credentials. Provision the scope and reviewed
   `hosted/server/schema.surql` separately using operator access. Do not put
   operator credentials into the API, use account-wide credentials, or reuse
   the bundled graph store and live project as a test fixture.
2. In a private Compose interpolation environment, set
   `LUM_EXTERNAL_DB_URL` to the exact instance **HTTPS origin** (use the host
   from the [Cloud endpoint](https://surrealdb.com/docs/reference/cli/cloud/commands/instance),
   without credentials, path, or query); explicitly set
   `LUM_EXTERNAL_DB_NAMESPACE` and `LUM_EXTERNAL_DB_DATABASE` to the intended
   disposable scope. Set `LUM_EXTERNAL_DB_VERSION` to the exact stable 4.x
   server version confirmed by [GET /version](https://surrealdb.com/docs/reference/protocols/http-protocol#GET-version),
   not a dashboard or Studio version. If labels disagree, or an upgrade
   changes the server response, leave the API stopped until the runtime build
   and synthetic acceptance are verified. No wildcards or automatic bump.
3. Restrict the Cloud allowlist to the VM's verified public egress address
   where available and ensure the VM/container egress rules restrict DNS and
   outbound HTTPS to the needed destinations. Compose's outbound bridge does
   **not** implement a destination allowlist. Check that internal Keycloak DNS
   resolves from the API container and keep normal TLS certificate validation.
4. From the staged release, use a separate Compose project and only start
   the named services. Choose distinct private LAN listener/IP for an isolated
   rehearsal or leave other stacks stopped; don't run two writers against the
   same project.

   ```bash
   compose=(docker compose --project-name lum-cloud-rehearsal --env-file "$RUNTIME/compose.env" \
      -f infra/local/compose.yaml -f infra/local/compose.surreal-cloud.yaml --profile external)
   "${compose[@]}" config --quiet
   "${compose[@]}" up -d identity-db keycloak caddy
   "${compose[@]}" run --rm --no-deps api node hosted/server/external-check.mjs
   # Only after preflight and operator review, for synthetic testing:
   "${compose[@]}" up -d api
   "${compose[@]}" up -d --force-recreate caddy
   ```

The check validates the exact server version, configured Keycloak discovery
issuer/endpoints and PKCE S256 metadata, database-scoped login and EDITOR role,
compatibility level, and the expected schema objects. It issues metadata-only
queries and never prints credentials, endpoints, or response bodies. For a
vendor-issued Earth HTTPS origin, the preflight and API use the same scoped
SurrealDB JavaScript SDK connection. The dedicated Cloud probe continues to
use its existing JSON transport. The same check runs before the external API
listens. It does not certify Cloud IP rules,
all schema semantics, editorial writes, passkeys, quotas, recoverability, or
release compatibility. Run the existing smoke check and synthetic hosted
browser/API acceptance from the private LAN: signed-in read/write/reopen,
anonymous/other-project denial, concurrency, restart/read, FTS/graph as
applicable, and encrypted backup/restore to an isolated scope. Verify real
passkeys and API recovery separately before any sensitive import. Keep Earth
plan limits, sleep, and version changes in the availability plan. The
bundled backup script is not a Cloud backup. Stop only the rehearsal API if
any gate fails; do not import private data or change the bundled stack.

### Hosted database runtime SDK

The hosted API uses the official [SurrealDB JavaScript SDK](https://surrealdb.com/docs/sdk/javascript)
from the server-only `hosted/server` package and its exact npm lockfile. Neither
the browser nor agent tools import it. The operator's release-staging step
installs the locked production dependencies into that release before it is
mounted read-only, with npm lifecycle scripts disabled. The staged release
keeps dependencies separate from runtime secrets; CI uses the same lock.
For a source-tree development run, install with
`npm --prefix hosted/server ci --omit=dev --ignore-scripts --no-audit --no-fund`.

The application retains its existing schema, bounded query shapes, canonical
digest, transactional expected-revision checks, and Keycloak-based permissions.
The official SDK uses database-scoped HTTP authentication and typed timestamp
bindings. Its per-instance transport restricts the configured origin and
protocol paths, denies redirects, and applies request/response byte caps and
deadlines. Do not enable automatic transaction replay; a confirmed transaction
conflict surfaces as HTTP 409, whereas an ambiguous timeout does not. Local
bootstrap and Cloud compatibility verification retain the separate, bounded
JSON RPC transport; operator credentials never pass through the hosted API.

To qualify the SDK against a disposable local 4.x executable, run
`LUM_TEST_SURREAL_DRIVER=sdk LUM_TEST_SURREAL_BINARY=/trusted/path/to/surreal node --test hosted/server/surreal.live.test.mjs`.
The harness starts and destroys its own localhost-only database with synthetic
data. This is not a replacement for the private Cloud acceptance,
the real Keycloak deployment or passkey and recovery tests.
