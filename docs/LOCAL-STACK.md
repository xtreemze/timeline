# Private local Lūm stack (SEL / Hyper-V)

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

Use an isolated generation-2 Linux guest on Hyper-V, with a pre-existing, approved virtual switch and a fixed DHCP reservation (or locally managed static private IP). A reasonable initial **test** allocation is 4 vCPU, 8–16 GiB RAM and an expandable 80–100 GiB VHDX; measure graph/vector indexes, Keycloak and Postgres before sizing production. Linux containers run **inside the VM**, not as Linux images on a Windows container host.

Install a maintained Linux distribution, Docker Engine, Docker Compose **2.30+**, Python **3.11+**, OpenSSL, Git, Bitwarden Password Manager CLI, and `age` for encrypted backups. Docker administration is privileged; tightly control VM users/docker group membership and use full guest-volume encryption. This recipe targets ordinary Linux Docker with local bind-mount permissions. Rootless/user-namespaced Docker deployments require independent permissions checks.

Keep the VM and host firewall restricted to the private LAN or approved WireGuard peers; never configure WAN port forwards, public tunnels, database ports (8000/5432), Keycloak direct/management ports (8080/9000) or an unrestricted Docker socket. Docker-published addresses require actual network/firewall verification; do not rely on a guest GUI firewall alone. Provide an authenticated operator SSH route only after owner authorization. No remote-access password, key or Vaultwarden token is needed in this repository.

Reserve **two distinct stable DNS names**, both resolving on the LAN/VPN to the VM's fixed address, for example:

- `lum-identity.home.arpa` → Keycloak.
- `lum-app.home.arpa` → same-origin hosted app and API.

These are examples, not the owner's hosts. Use a certificate covering both names (DNS SANs), matching server key, and a chain trusted by every browser/device. A certificate from a publicly trusted CA using DNS validation on an owned domain, with private DNS A records, is one option. For a private CA, deliberately install/trust only the owner-controlled CA on the VM, MacBook, phone and any approved agent client; ensure WebAuthn and the system browser actually consider the HTTPS origin secure. Never disable TLS verification. Do not store the private CA signing key in the VM merely for convenience. Changing the identity DNS hostname changes the passkey relying-party identifier; established passkeys will not automatically follow a hostname migration.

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

Generate independently random passwords of 32–128 ASCII letters/digits/hyphen/underscore; the provisioning script rejects other formats to prevent dotenv expansion or newline injection. Record item UUIDs on the operator's VM, not in Git. For each future machine client store its own credential in the same restricted development collection, not in the case dataset.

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

Set `RUNTIME` to the actual local runtime path chosen in settings. From the Lūm checkout:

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

Use a restricted `service` grant with explicit allowed actions for each machine client; do not reuse the owner subject. The `admin revoke --issuer ... --subject ... --project ...` command withdraws case membership. Use the project API/import bridge, not direct graph SQL, to modify case snapshots. A stale base revision must fail explicitly. Seed and test **synthetic projects first**; after authorization/isolation/restore tests pass, use the private case repository CLI and owner's approval to synchronize case data. Never include full restricted case data in the public Lūm checkout mounted by API or admin.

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
"${compose[@]}" exec -T api node -e 'fetch("http://127.0.0.1:8080/healthz").then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))'
python3 infra/local/smoke.py --settings "$HOME/.config/lum-local/settings.toml" --hosted
```

Caddy serves only the generated hosted UI and proxies `/v1` unchanged; no raw database, Docker API, private case files, or management health/metrics port is public. TLS and same-origin browsing allow secure passkey sign-in. The API resolves the issuer over Caddy's private network DNS alias and validates against the provided CA using Node's additional trusted CA setting.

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
