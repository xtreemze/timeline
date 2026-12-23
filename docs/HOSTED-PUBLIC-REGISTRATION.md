# Public Lūm accounts: release boundary

Status: local proof, not a deployable identity service. The public demo stays usable without an account.

## Identity and authorization

- Public registration establishes a verified public identity and a session. It does not create case membership, copy a case, expose a project address, or grant access by a matching email. Scope identities to an immutable issuer and subject, not a mutable email address.
- Keep registration and support tooling separate from the private case instance. Never expose the private database's registration endpoint or add a public origin to its allowlist merely to launch public signup.
- Managers can suspend and recover public accounts using audited, narrowly scoped operations. Case access is a separate, explicit grant by an authorized case administrator; support access confers neither read nor publication privileges.
- Keep PWA presentation preferences on the user's device. Do not send them to the new account service. Cache the versioned public shell and public examples separately from private case and evidence responses. A revoked user must not be able to reopen a private view from a public shell cache.
- Continue to publish case revisions through the existing reviewed publication and validation flow. This project does not create a second writer or a route to private artifacts.

## Proof and limitations

Run `node hosted/server/earth-record-auth.pilot.mjs /absolute/path/to/surreal-4.0.2` after installing the locked hosted/server dependencies. It starts an in-memory server bound to loopback. The fixture proves signup creates an unverified identity even when the client supplies privileged fields, that the identity cannot self-verify or read account rows, and that neither pending nor verified public credentials can read a synthetic private case, even with a matching email. A privileged fixture update stands in for verified email; there is no real email, recovery, rate limiting, manager UI, or public deployment. The same-instance database separation is a test fixture; it is not the recommended production topology.

## Release sequence and acceptance

1. Deploy a dedicated public identity service or realm with email verification, single-use expiring links, reset/recovery, abuse limits, and a private audited manager interface. Keep operator secrets in server custody. Prevent anonymous signups from consuming private case capacity.
2. Connect public Lūm Account actions to that identity service over HTTPS, using a supported browser flow. Test registration, verification, login, reset, logout, and account suspension from installed desktop and phone PWAs. Confirm the demo still functions anonymously.
3. Verify with two fresh accounts and a manager that public sessions access only their own account, staff cannot read cases, no email match confers a case grant, and suspension/revocation is enforced before new protected reads. Test old sessions, saved URLs, and cached responses.
4. Only then open registration. Keep existing private workspace endpoints and network policy unchanged. No production Velasco data, names, credentials, or live evidence in public tests or assets.
