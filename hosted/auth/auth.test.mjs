import { strict as assert } from "node:assert";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { AuthError, authErrorResponse, authorizeProject, createAuthenticator } from "./index.mjs";

const issuer = "https://auth.example.test/realms/lum";
const audience = "lum-api";
const initialTime = 1800000000000;
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const otherRsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = (pair, kid = "key-1") => ({
  ...pair.publicKey.export({ format: "jwk" }),
  kid,
  alg: "RS256",
  use: "sig",
});
const claims = (overrides = {}) => ({
  iss: issuer,
  aud: audience,
  sub: "synthetic-user",
  typ: "Bearer",
  iat: initialTime / 1000,
  exp: initialTime / 1000 + 300,
  ...overrides,
});
function token({
  payload = claims(),
  header = { alg: "RS256", kid: "key-1", typ: "JWT" },
  pair = rsa,
} = {}) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = `${encode(header)}.${encode(payload)}`;
  return `Bearer ${input}.${sign("RSA-SHA256", Buffer.from(input), pair.privateKey).toString("base64url")}`;
}
function harness({ keys = [jwk(rsa)], cacheTtlMs = 60_000, refreshCooldownMs = 5000 } = {}) {
  let time = initialTime;
  let requestCount = 0;
  let availableKeys = keys;
  const requests = [];
  const authenticate = createAuthenticator({
    issuer,
    audience,
    cacheTtlMs,
    refreshCooldownMs,
    now: () => time,
    fetchImpl: async (target, options) => {
      requestCount++;
      requests.push({ target, options });
      return new Response(JSON.stringify({ keys: availableKeys }), { status: 200 });
    },
  });
  return {
    authenticate,
    requests,
    calls: () => requestCount,
    advance: (delta) => {
      time += delta;
    },
    keys: (value) => {
      availableKeys = value;
    },
  };
}
async function denied(promise, status = 401) {
  await assert.rejects(
    promise,
    (e) =>
      e instanceof AuthError &&
      e.status === status &&
      !String(e.message).includes("synthetic-user"),
  );
}

test("valid Keycloak access token yields only immutable verified identity", async () => {
  const h = harness();
  const principal = await h.authenticate(
    token({
      payload: claims({
        aud: ["account", audience],
        email: "never-return@example.test",
        realm_access: { roles: ["owner"] },
      }),
    }),
  );
  assert.deepEqual(principal, { issuer, subject: "synthetic-user", expiresAt: claims().exp });
  assert.ok(Object.isFrozen(principal));
  assert.equal(h.calls(), 1);
  assert.equal(h.requests[0].target, `${issuer}/protocol/openid-connect/certs`);
  assert.equal(h.requests[0].options.redirect, "error");
});

test("reject malformed or non-Bearer credentials without network use", async () => {
  const h = harness();
  for (const bad of [
    undefined,
    "",
    [],
    "Basic abcd",
    "Bearer x.y.z",
    "Bearer " + "x".repeat(17000),
    `${token()}, ${token()}`,
    token().replace("Bearer ", "Bearer  "),
  ]) {
    await denied(h.authenticate(bad));
  }
  assert.equal(h.calls(), 0);
});

test("rejects wrong issuer/audience, incorrect token type, expiry, nbf, iat and missing subject", async () => {
  const h = harness();
  for (const overrides of [
    { iss: "https://evil.example/realms/lum" },
    { aud: "other-api" },
    { aud: ["other-api", 3] },
    { aud: undefined },
    { typ: "ID" },
    { typ: "Refresh" },
    { typ: undefined },
    { exp: claims().iat },
    { exp: "1800000300" },
    { exp: undefined },
    { nbf: claims().iat + 1 },
    { nbf: "soon" },
    { iat: claims().iat + 60 },
    { iat: undefined },
    { sub: "" },
    { sub: {} },
    { sub: "bad\u0000subject" },
  ])
    await denied(h.authenticate(token({ payload: claims(overrides) })));
  assert.equal(h.calls(), 0);
});

test("rejects algorithm confusion, untrusted key references and unsupported critical extensions", async () => {
  const h = harness();
  const base = { alg: "RS256", kid: "key-1", typ: "JWT" };
  for (const overrides of [
    { alg: "HS256" },
    { alg: "none" },
    { jku: "https://evil.example/jwks" },
    { jwk: jwk(otherRsa) },
    { x5u: "https://evil.example/key" },
    { crit: ["custom"] },
    { b64: false },
    { kid: undefined },
    { kid: "x".repeat(257) },
    { typ: "refresh+jwt" },
  ]) {
    await denied(h.authenticate(token({ header: { ...base, ...overrides } })));
  }
  assert.equal(h.calls(), 0);
});

test("rejects a token signed with a different key and never trusts claimed roles", async () => {
  const h = harness();
  await denied(h.authenticate(token({ pair: otherRsa })));
  const principal = await h.authenticate(
    token({
      payload: claims({
        realm_access: { roles: ["owner"] },
        resource_access: { "lum-api": { roles: ["owner"] } },
      }),
    }),
  );
  await denied(
    authorizeProject(principal, "project-a", "manage", async () => null),
    403,
  );
});

test("bounded cache deduplicates loads, accepts key rotation, throttles unknown keys, and drops stale keys", async () => {
  const h = harness();
  await Promise.all(Array.from({ length: 5 }, () => h.authenticate(token())));
  assert.equal(h.calls(), 1);
  h.keys([jwk(otherRsa, "key-2")]);
  const newToken = token({ header: { alg: "RS256", kid: "key-2", typ: "JWT" }, pair: otherRsa });
  await denied(h.authenticate(newToken));
  assert.equal(h.calls(), 1);
  h.advance(5000);
  await h.authenticate(newToken);
  assert.equal(h.calls(), 2);
  await denied(h.authenticate(token()));
  assert.equal(h.calls(), 2);
  h.advance(60_000);
  await h.authenticate(newToken);
  assert.equal(h.calls(), 3);
});

test("failure to fetch current trusted keys fails closed without stale-key use", async () => {
  let time = initialTime;
  let working = true;
  const authenticate = createAuthenticator({
    issuer,
    audience,
    cacheTtlMs: 5000,
    refreshCooldownMs: 1000,
    now: () => time,
    fetchImpl: async () => {
      if (!working) throw new Error("confidential transport details");
      return new Response(JSON.stringify({ keys: [jwk(rsa)] }));
    },
  });
  await authenticate(token());
  working = false;
  time += 5001;
  await denied(authenticate(token()), 503);
  await denied(authenticate(token()), 503);
});

test("JWK key usage, duplicate key IDs and RSA minimum strength enforced", async () => {
  const weak = generateKeyPairSync("rsa", { modulusLength: 1024 });
  for (const keys of [
    [{ ...jwk(rsa), use: "enc" }],
    [{ ...jwk(rsa), alg: "PS256" }],
    [{ ...jwk(rsa), key_ops: ["encrypt"] }],
    [jwk(rsa), jwk(otherRsa)],
    [jwk(weak)],
  ]) {
    const h = harness({ keys });
    await denied(h.authenticate(token()), 503);
  }
});

test("unsafe configured URLs and oversized JWKS are rejected", async () => {
  assert.throws(() =>
    createAuthenticator({ issuer: "http://auth.example.test/realms/lum", audience }),
  );
  assert.throws(() => createAuthenticator({ issuer: `${issuer}?q=x`, audience }));
  const authenticate = createAuthenticator({
    issuer,
    audience,
    now: () => initialTime,
    fetchImpl: async () => new Response("x".repeat(140_000)),
  });
  await denied(authenticate(token()), 503);
});

test("resolver receives verified issuer/subject and exact requested key; membership is checked per request", async () => {
  const h = harness();
  const p = await h.authenticate(token());
  const calls = [];
  let grant = { role: "investigator" };
  const resolver = async (input) => {
    calls.push(input);
    return grant;
  };
  assert.deepEqual(await authorizeProject(p, "project-a", "write", resolver), {
    projectKey: "project-a",
    role: "investigator",
    actions: ["read", "write", "export"],
  });
  assert.deepEqual(calls, [{ issuer, subject: "synthetic-user", projectKey: "project-a" }]);
  grant = null;
  await denied(authorizeProject(p, "project-a", "write", resolver), 403);
  assert.equal(calls.length, 2);
});

test("role matrix, explicit service scopes, restricted human grants, and wrong-project grants", async () => {
  const p = await harness().authenticate(token());
  const capabilities = {
    owner: ["read", "write", "review", "manage", "export"],
    admin: ["read", "write", "review", "manage", "export"],
    investigator: ["read", "write", "export"],
    reviewer: ["read", "review"],
    reader: ["read"],
    exporter: [],
    service: [],
  };
  for (const [role, actions] of Object.entries(capabilities)) {
    for (const action of ["read", "write", "review", "manage", "export"]) {
      const req = authorizeProject(p, "project-a", action, async () => ({ role }));
      if (actions.includes(action)) await req;
      else await denied(req, 403);
    }
  }
  await authorizeProject(p, "project-a", "read", async () => ({
    role: "service",
    actions: ["read"],
  }));
  await denied(
    authorizeProject(p, "project-a", "write", async () => ({ role: "service", actions: ["read"] })),
    403,
  );
  await denied(
    authorizeProject(p, "project-a", "export", async () => ({
      role: "service",
      actions: ["read"],
    })),
    403,
  );
  await authorizeProject(p, "project-a", "export", async () => ({
    role: "service",
    actions: ["export"],
  }));
  await denied(
    authorizeProject(p, "project-a", "manage", async () => ({
      role: "reader",
      actions: ["manage"],
    })),
    403,
  );
  await denied(
    authorizeProject(p, "project-a", "write", async () => ({ role: "owner", actions: ["read"] })),
    403,
  );
  await denied(
    authorizeProject(p, "project-b", "read", async () => ({
      role: "reader",
      projectKey: "project-a",
    })),
    403,
  );
  await denied(
    authorizeProject(p, "project-a", "read", async () => ({
      role: "reader",
      subject: "other-user",
    })),
    403,
  );
  await denied(
    authorizeProject(p, "project-a", "read", async () => ({ role: "reader", issuer: "wrong" })),
    403,
  );
  await denied(
    authorizeProject(p, "project-a", "read", async () => ({ role: "__proto__" })),
    403,
  );
});

test("unverified or expired principal cannot access even a permissive resolver; resolver errors sanitized", async () => {
  const h = harness();
  const principal = await h.authenticate(token());
  let calls = 0;
  const resolver = async () => {
    calls++;
    return { role: "owner" };
  };
  await denied(authorizeProject({ ...principal }, "project-a", "read", resolver));
  assert.equal(calls, 0);
  await denied(
    authorizeProject(principal, "project-a", "read", async () => {
      throw new Error("private data");
    }),
    503,
  );
  h.advance(301_000);
  await denied(authorizeProject(principal, "project-a", "read", resolver));
  assert.equal(calls, 0);
});

test("safe HTTP error envelope has no token, provider detail or principal; 401 challenge supplied", async () => {
  let error;
  try {
    await harness().authenticate("Bearer invalid");
  } catch (e) {
    error = e;
  }
  const response = authErrorResponse(error);
  assert.equal(response.status, 401);
  assert.deepEqual(response.body, { error: "unauthorized" });
  assert.equal(response.headers["www-authenticate"], 'Bearer realm="lum"');
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal(authErrorResponse(new Error("private stack")).status, 500);
});

test("task grant has only task-read and never exposes broader service permissions", async () => {
  const h = harness();
  const p = await h.authenticate(token());
  const taskScope = { revision: 1 };
  const resolver = async () => ({ role: "task", taskScope });
  assert.deepEqual(await authorizeProject(p, "project-a", "task-read", resolver), {
    role: "task",
    projectKey: "project-a",
    actions: ["task-read"],
    taskScope,
  });
  for (const action of ["read", "write", "review", "export", "manage"])
    await denied(authorizeProject(p, "project-a", action, resolver), 403);
  await denied(
    authorizeProject(p, "project-a", "task-read", async () => ({
      role: "service",
      actions: ["task-read"],
    })),
    403,
  );
});

test("snapshot exporter requires an unexpired revision scope and approved browser client", async () => {
  const h = harness();
  const p = await h.authenticate(token({ payload: claims({ azp: "lum-browser" }) }));
  const other = await h.authenticate(token({ payload: claims({ azp: "other-client" }) }));
  const scope = {
    revision: 1,
    digest: "a".repeat(64),
    clientId: "lum-browser",
    expiresAt: initialTime / 1000 + 60,
  };
  const grant = async () => ({ role: "exporter", exportScope: scope });
  assert.deepEqual((await authorizeProject(p, "project-a", "export", grant)).exportScope, scope);
  await denied(authorizeProject(other, "project-a", "export", grant), 403);
  await denied(authorizeProject(p, "project-a", "read", grant), 403);
  h.advance(60_000);
  await denied(authorizeProject(p, "project-a", "export", grant), 403);
});
