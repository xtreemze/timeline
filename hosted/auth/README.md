# Hosted authentication and authorization boundary

This standalone Node 24+ ESM adapter is the resource-server side of the local Lūm
hosted API. It does not own login UI, user passwords, passkeys, browser sessions,
credential storage, database connections, or grants. It never needs a Keycloak
administrator or client secret. It does not require the existing local-first
application to connect to an identity provider.

## Keycloak integration

- Configure realm `lum` with issuer `LUM_AUTH_ISSUER=https://<auth-host>/realms/lum`.
  The issuer is exact and must not have a trailing slash.
- Configure access token audience `LUM_API_AUDIENCE=lum-api` in the identity provider.
  Map this audience to web access tokens and explicitly approved machine clients;
  do not accept tokens issued for the account console only. Use Keycloak's default
  RS256 realm signature algorithm and ordinary Bearer access-token claims. The API
  accepts only signed access tokens with issuer, audience, subject, issuance and
  expiry, and Keycloak payload `typ=Bearer`; no ID or refresh token is accepted.
- The public `lum-web` client uses authorization code + PKCE S256 and an exact
  registered HTTPS callback. The browser redirects to Keycloak for WebAuthn /
  passkeys. MacBook Touch ID and phone biometrics stay in the OS/browser authenticator;
  Lūm receives tokens, not fingerprint data. Actual authenticator availability is
  device- and browser-specific and must be verified on the LAN deployment.
- Machine clients use separate confidential service accounts and short-lived
  access tokens. Keep their client credentials in the owner's Vaultwarden and inject
  them into the approved local execution environment. Do not copy credentials or
  tokens into repositories, argument lists, model prompts, or logs. A machine
  account has no project permission until its exact issuer/subject is granted one.
- Use short access-token lifetimes, synchronized clocks, stable HTTPS hostnames,
  trusted TLS certificates and a verified local CA if applicable. Never disable TLS
  verification; the existing Keycloak certs endpoint supplies public signing keys.

## Application API

```js
import { createAuthenticator, authorizeProject, authErrorResponse } from '../auth/index.mjs';

const authenticate = createAuthenticator({
  issuer: process.env.LUM_AUTH_ISSUER,
  audience: process.env.LUM_API_AUDIENCE,
});

// On each project-scoped request, before any project or evidence access:
const principal = await authenticate(request.headers.authorization);
const grant = await authorizeProject(principal, projectKey, 'read', resolveGrant);
// Apply the same project constraints to every database/attachment/search operation.
```

`authenticate` returns a frozen, internally branded `{issuer, subject, expiresAt}`;
`expiresAt` is Unix seconds. A caller cannot turn a plain object into an authenticated
principal. The full JWT and profile claims are never returned or forwarded to the
storage/query adapter. Do not log the authorization header, token, principal, or
provider response/error. A structured audit record should use the existing protected
service-owned identifiers only where authorized, not raw credentials or claims.

`resolveGrant({ issuer, subject, projectKey })` is a trusted asynchronous service
lookup, not a request value and not a token-role mapper. It returns `null` for
absent/inactive/revoked membership or `{role, actions?}` for active membership;
optional `issuer`, `subject` and `projectKey` fields are checked if returned. If
provided, `actions` narrows a human role and explicitly scopes a service role;
unknown roles/actions or mismatched bindings are denied. For the `task` role, the resolver also returns the operator-owned `taskScope` manifest. The API validates its exact revision, digest, record/field selection and expiry. No other role has `task-read`. Provide a lookup scoped
by the exact tuple, never email, display name, or client-supplied role. Resolve
permissions anew per request. A resolver failure is a closed 503, not a bypass.

| Role | Read/query | Write | Review | Manage | Export/full snapshot |
| --- | --- | --- | --- | --- | --- |
| owner | yes | yes | yes | yes | yes |
| admin | yes | yes | yes | yes | yes |
| investigator | yes | yes | no | no | yes |
| reviewer | yes | no | yes | no | no |
| reader | yes | no | no | no | no |
| service | explicit only | explicit only | explicit only | explicit only | explicit only |
| task | no (only `task-read` on fixed task endpoint) | no | no | no | no |

Use `export` rather than `read` for whole-project downloads, including the snapshot
GET endpoint. Use `read` for bounded queries, `write` for validated revision-bound
changes, `review` for proposal review, and `manage` for membership administration.
Grant only the required operations; never give routine agent accounts export or
manage privileges by default. This boundary does not itself enforce per-record
restrictions; the API/query/storage layer must enforce project and any narrower
restrictions on every graph hop, semantic/full-text result, excerpt and attachment.
It must also reject direct database access by clients and enforce mutation validation.

`AuthError` contains a safe status and code. `authErrorResponse(error)` returns
`{status, headers, body}` with generic 401 (missing/invalid credentials), 403
(unassigned/denied grant), 503 (identity/grant service unavailable) or 500 (other
error), a Bearer challenge for 401 and `Cache-Control: no-store`; it never includes
remote error messages or token data.

## Key rollover and boundaries

The adapter pins the HTTPS JWKS endpoint `${issuer}/protocol/openid-connect/certs`.
An optional custom `jwksUri` is administrator configuration, never a request field.
Only RSA signature keys declaring RS256, at least 2048 bits and at most 8192 bits,
are accepted. JWT URLs, embedded keys, critical extensions, ID tokens and refresh
tokens are rejected. JWKS loads use a five-second timeout, no redirects, 128 KiB /
32-key maximums, deduplicated in-flight refreshes, a 60-second default cache (maximum
five minutes), and five-second unknown-key refresh cooldown. An unknown new key can
be denied briefly during rollover; use short bounded backoff. Expired caches are not
used if refresh fails. Requests resolve grants again for immediate membership
revocation, but the token itself remains valid until expiry: live token revocation/
introspection is intentionally out of scope. Use short token lifetimes, remove grants
when accounts are disabled, and securely operate the identity provider.

## Verification

```sh
node --test hosted/auth/auth.test.mjs
```

Tests use generated RSA signing keys and mock HTTPS JWKS responses only; no real user
or case records or provider secrets are needed. A live acceptance test must confirm
Keycloak-generated access tokens for both browser PKCE/passkey and approved machine
accounts, exact issuer/audience/type, certificate trust from the API host, expiry,
role revocation, project isolation, logout/login on the target MacBook and phones,
and denied full snapshot access for search-only agents. The adapter is a narrow,
reviewable Keycloak RS256 profile rather than a general JOSE library; wider algorithms
or token forms require explicit design, regression tests and security review.

References: [Keycloak OIDC endpoints](https://www.keycloak.org/securing-apps/oidc-layers),
[JWT Best Current Practices (RFC 8725)](https://www.rfc-editor.org/rfc/rfc8725.html),
[Node crypto](https://nodejs.org/docs/latest-v24.x/api/crypto.html).
