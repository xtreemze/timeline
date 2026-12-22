# Private hosted workspace transfer (opt-in)

This is the first browser-facing integration for the locally operated Lūm API.
It is intentionally a **separate, private deployment route**, not a new
authority inside the existing local-first renderer or a GitHub Pages feature.
It does not register a service worker, hydrate IndexedDB, change the open
workspace, or automatically publish local changes.

## Saved projects and interactive reading

From the public Lūm client, **Project actions → Account** opens a private
workspace URL provided by the reader or their administrator. The public app
does not send credentials, load private data, or embed a default case URL.
Readers can explicitly remember or forget that URL on their device.

Install or bookmark the **private** `/hosted/` workspace, not the public example app. Its manifest launches that same HTTPS URL. Each fresh launch or reload checks Keycloak for an existing browser session, then requests the account's accessible hosted projects and opens the last explicitly chosen one (or the only available project). If there are multiple projects and no previous choice, choose one from **Saved projects**. An expired session still requires sign-in. No JSON import is needed.

The server owns the last-opened preference, keyed by the authenticated issuer and subject. It exposes only accepted projects with a current export grant. Apply the documented additive account-catalog schema on existing databases before rolling out the matching backend and browser build. `LUM_DEFAULT_PROJECT_KEY` remains a compatibility fallback for older API deployments; no preference provisions a project, assigns access, or overwrites a revision.

For interactive deployments build the trusted renderer at the same commit with `pnpm build`, then pass its `dist` directory as `LUM_INTERACTIVE_DIST` to the prepare command below. Private snapshots are fetched online and verified before rendering. Foregrounding an active interactive window checks its authorized revision; the visible window also rechecks once per minute. A newer revision opens only after its full digest is verified. An unchanged revision does not download the document again. A failed authorization check, logout or leaving the page removes the frame.

**Project actions → Copy view link** creates an explicitly digest-bound view: a copied link never silently opens a different revision. Reloading a view navigated within the same tab can open the latest accepted revision and drop the stale position. If a link was intended for another saved project, select that project at the picker. **Workspace** returns to the project picker and transfer controls.

The PWA manifest contains no private data and the private workspace registers no service worker, persists no case snapshots, keeps no browser-local account project preferences, and provides no offline case reading. The trusted renderer does not use the local editor database, authoring, or agent tools and receives no bearer token. Only deploy reviewed assets on this host. Physical device install and the actual identity/database deployment still need live checks.

To exercise the packaged reader, run `node tests/hosted-interactive.browser.mjs` after the production build, Chromium installation and hosted client dependency installation. It uses synthetic authentication and data.

## Deployment

The operator deploys the exact HTTPS origin and Keycloak realm configured for
the local stack. The public browser client is `lum-web` (no client secret) in
realm `lum`. Configure:

- Authorization Code / standard flow, PKCE S256, public client; no implicit,
  direct-access password, or service-account grant for this client.
- Exact redirect URI **`https://<app-host>/hosted/`**, exact post-logout
  redirect URI of the same URL, and exact Web Origin `https://<app-host>`.
  Do not use wildcard origins or redirects. The Keycloak audience mapper must
  include `lum-api` in access tokens.
- The identity provider's WebAuthn passwordless/passkey policy and account
  management. A stable, trusted TLS hostname is essential to the relying
  party identity. Enrolling/changing a passkey happens at the identity
  provider, not in Lūm code.
- MacBook Touch ID and phone/desktop device unlock use the platform's passkey
  UI when supported by the browser and OS. Fingerprint/biometric material is
  never requested, uploaded, stored, or available through this application.
  Keep a separate account recovery method and test it before excluding
  fallbacks.
- Trust the local deployment CA on each authorized device. Do **not**
  disable TLS certificate validation. Use the same stable identity hostname
  both on LAN and through an approved private remote route.

Build the standalone assets from the pinned official Keycloak JavaScript
adapter and its verified npm lockfile:

```sh
cd site/hosted
npm ci --ignore-scripts
npm test
LUM_APP_ORIGIN=https://<app-host> \
  LUM_OIDC_ISSUER=https://<auth-host>/realms/lum \
  node prepare.mjs --out /private/web/hosted
```

Replace the example hostnames with the operator-approved actual hostnames.
`LUM_AUTH_ISSUER` is also accepted as an alias for `LUM_OIDC_ISSUER`.
`LUM_WORKSPACE_PATH=/lum/` can optionally enable an explicit same-origin
link **only** if the trusted local Lūm renderer is deployed at that path.
The build destination must be absent or a genuine empty directory (as
precreated by first-time provisioning). Symlinks and nonempty directories
are refused. If Caddy already mounted the empty directory, explicitly
recreate Caddy after the atomic build so it mounts the new directory.
For updates, prepare a new
private directory and explicitly switch the static serving root. Do not copy
this output into public Pages assets.

Serve the prepared output at `/hosted/` (including its exact trailing slash)
on the private HTTPS app host. Forward same-origin `/v1/*` unchanged to
the hosted API. Serve `.mjs` as JavaScript and `config.json` as JSON.
The generated `config.json` contains only the non-secret app origin, issuer and
optional workspace path and interactive mode flag. There is no browser-configurable API URL, database
host, client secret, or arbitrary query endpoint. The adapter is served
locally, with no third-party runtime script/CDN.

Configure the reverse proxy to provide `Cache-Control: no-store` for the
hosted route and API responses and a response header containing
`Content-Security-Policy: frame-ancestors 'none'` to prevent framing outside the renderer. Only the private renderer subtree permits same-origin framing. Use the policy in `infra/local/Caddyfile` for that subtree. The
prepared index has a restrictive additional meta CSP limited to same-origin
scripts/styles/API and the exact TLS identity origin. Avoid service workers
with broad scope on this origin that could intercept the hosted route/API.

## Auth and permissions

The application uses Keycloak's official [JavaScript adapter](https://www.keycloak.org/securing-apps/javascript-adapter)
at the exact version in `package-lock.json`. Keycloak owns OAuth transaction
state, nonce, S256 challenge, callback and refresh. The adapter's short-lived
callback transaction storage may contain the state, verifier and nonce; **no
access, refresh, or ID token is placed in application persistent storage**.
Tokens stay in the adapter instance in memory, and access/refresh tokens are
not shown or logged. Before a request, the adapter refreshes a near-expiry
token; a rejected session requires explicit sign-in. Logout clears local
preview data and uses POST logout to avoid an ID-token hint in the URL.
The adapter's background third-party-cookie iframe is disabled; thus server
session changes on other tabs are detected at the next refresh or rejected API
request rather than by a cross-origin background check.

The transfer UI requires a server-granted `export` permission to load the
whole snapshot and `write` permission to publish. The view does not treat
provider/user claims or a visible control as proof that an operation is
authorized. The API verifies bearer tokens and project grants on each action.
Reader or agent grants without export authority are deliberately unable to
download a project using this route; bounded agent tools have a separate
read-only API.

Vaultwarden is an operator-side secret source for the local stack and
development credentials. No Vaultwarden credential, server root key, database
credential, or IdP client secret belongs in this browser app, its build
configuration, repository, or browser storage.

## Explicit transfer workflow

1. Sign in and open a saved project (or enter a project key on a legacy deployment).
   The database revision and document's independent interchange revision are
   not interchangeable.
   After verification, the in-memory read-only preview shows ordered walkthrough stops first, then other stories
   followed by all entries in file order. It displays five entries per page and
   record IDs, original clocks, attributed bases and up to three directly referenced source titles per entry. Long text ends in
   an ellipsis. Use the full project to assess evidence, dates and provenance.
   Copy the browser address to share the current section and page. The fragment
   contains only section and page offsets and a SHA-256 selector bound to the
   verified document digest and story ID. Treat it as sensitive navigation
   metadata. It grants no permissions and contains no project key or tokens.
   On refresh or another device, sign in and choose from the authorized project list when prompted.
   The reader restores the position only after a fresh authorized snapshot
   load and digest verification. A mismatch opens the first section with
   a warning. A sign-in redirect carries only the validated fragment in
   tab session storage. If storage is disabled, reopen the link after login.
   Clear preview discards the loaded project and any staged candidate. Logout,
   a change of key, page exit or a rejected save also clears the preview.
   This uses the existing export grant. Presentation limits do not restrict
   which fields reach the browser or replace access controls.
2. The browser verifies the project identity and SHA-256 of canonical JSON
   (recursively lexicographically sorted object keys, preserved array order)
   before making a download available. The file is the original interchange
   document, not the database wrapper. Open it explicitly using the existing
   trusted local Lūm import flow. Downloaded files are local copies and should
   be kept on protected devices; logout does not erase the user's downloads.
3. Edit and validate the selected local project using the existing authoring
   process. Export the candidate as `.lum.json`; choose the exact resulting
   file and click **Review file**. This parses the candidate in memory, verifies
   its key, compares counts and digest, but sends no write.
4. Review the actual candidate in Lūm; the counts are **not a semantic diff**,
   and this route does not replace the canonical validator. Confirm the
   target database revision, and explicitly publish the reviewed file. This
   is a full-document replacement, not a merge.
5. The client sends `{expectedRevision,document}` to
   `PUT /v1/projects/{projectKey}/snapshot`. Server validation and compare-
   and-swap own the write. A successful response must contain the same digest
   and exactly the next database revision before the UI reports success.
   A stale revision, invalid result, timeout or lost write acknowledgement
   clears the preview and requires a fresh central load and review; no
   automatic retry overwrites newer work.

The client currently caps outgoing requests at 32 MiB to match the server
and caps response decoding at 64 MiB. Initial project creation/import is a
separate operator-controlled action; the browser can publish only to an
existing explicitly loaded revision. This route does not implement record-
level restricted grants, offline synchronization, attachment transfer,
agent writes, or direct renderer hydration. These are separate follow-on
work, not capabilities silently implied by the browser UI.

## Verification

Run the isolated unit test command above. The repository browser
certification uses synthetic HTTPS routes, a fake identity adapter and fake
API responses (no private project data or credentials):

```sh
pnpm exec playwright test tests/browser/hosted-workspace.spec.mjs \
  --project="Desktop Chrome" --project="Mobile Chrome"
```

The test exercises both colour schemes, explicit download, digest review,
confirmation, CAS write, conflict reset, and logout on desktop and phone
viewports. A live local LAN certification must still verify the actual
SurrealDB/API, Keycloak issuer/audience/client settings, trusted TLS on
desktop/mobile, administrator revocation, hardware/device passkey
enrollment/sign-in, and recovery. Synthetic browser testing is not a
certificate of deployed identity security.
