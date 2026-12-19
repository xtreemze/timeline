import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { connectExternalSurreal, externalSettings } from "./external-preflight.mjs";

const env = {
  LUM_DB_MODE: "surreal-cloud",
  LUM_DB_URL: "https://demo.aws-euw1.surreal.cloud",
  LUM_DB_NAMESPACE: "demo",
  LUM_DB_DATABASE: "projects",
  LUM_DB_EXPECTED_VERSION: "4.0.2",
  LUM_AUTH_HOST: "identity.lan.example",
  LUM_APP_ORIGIN: "https://app.lan.example",
  LUM_OIDC_ISSUER: "https://identity.lan.example/realms/lum",
  LUM_OIDC_AUDIENCE: "lum-api",
  LUM_DB_BACKEND_USER_FILE: "/synthetic/user",
  LUM_DB_BACKEND_PASSWORD_FILE: "/synthetic/pass",
};
const schema = await readFile(new URL("./schema.surql", import.meta.url), "utf8");

function fake({
  version = "surrealdb-4.0.2",
  metadata = {},
  missing = false,
  role = "EDITOR",
} = {}) {
  const calls = [];
  const issuer = env.LUM_OIDC_ISSUER;
  const oidc = `${issuer}/protocol/openid-connect`;
  const tables = Object.fromEntries(
    [...schema.matchAll(/^DEFINE TABLE IF NOT EXISTS (\w+) (.+);$/gm)].map(([, name, ddl]) => [
      name,
      ddl,
    ]),
  );
  const rpc = (result) => Response.json({ result: [{ status: "OK", result }] });
  return {
    calls,
    credentials: async () => ({ username: "service", password: "synthetic-only" }),
    fetchImpl: async (target, options) => {
      const url = new URL(target);
      calls.push(url.pathname);
      assert.equal(options.redirect, "error");
      if (url.pathname === "/version") return new Response(version);
      if (url.href === `${issuer}/.well-known/openid-configuration`) {
        return Response.json({
          issuer,
          authorization_endpoint: `${oidc}/auth`,
          token_endpoint: `${oidc}/token`,
          jwks_uri: `${oidc}/certs`,
          code_challenge_methods_supported: ["S256"],
          ...metadata,
        });
      }
      assert.equal(url.origin, env.LUM_DB_URL);
      if (url.pathname === "/signin") {
        assert.deepEqual(JSON.parse(options.body), {
          user: "service",
          pass: "synthetic-only",
          NS: "demo",
          DB: "projects",
        });
        return Response.json({ token: "synthetic-token" });
      }
      assert.equal(url.pathname, "/rpc");
      assert.equal(options.headers["surreal-ns"], "demo");
      assert.equal(options.headers["surreal-db"], "projects");
      const [sql] = JSON.parse(options.body).params;
      if (sql === "INFO FOR DB;") {
        return rpc({ compatibility: 4, tables, users: { service: `ON DATABASE ROLES ${role}` } });
      }
      const [, table] = /^INFO FOR TABLE (\w+);$/.exec(sql) ?? [];
      assert.ok(table);
      const details = { fields: {}, indexes: {} };
      for (const [, kind, name] of schema.matchAll(
        new RegExp(`^DEFINE (FIELD|INDEX) IF NOT EXISTS (\\w+) ON ${table} `, "gm"),
      )) {
        details[kind === "FIELD" ? "fields" : "indexes"][name] = "present";
      }
      if (missing) delete details.fields.project_key;
      return rpc(details);
    },
  };
}

test("external startup verifies version, Keycloak, database scope, role and schema", async () => {
  const deps = fake();
  const rpc = await connectExternalSurreal(env, deps);
  assert.equal(typeof rpc.query, "function");
  assert.deepEqual(deps.calls.slice(0, 3), [
    "/version",
    "/realms/lum/.well-known/openid-configuration",
    "/signin",
  ]);
  assert.equal(deps.calls.filter((call) => call === "/rpc").length, 6);
});

test("secure scope rejects misconfigured or broadened environment before I/O", async () => {
  for (const change of [
    { LUM_DB_URL: "http://demo.aws-euw1.surreal.cloud" },
    { LUM_DB_URL: "https://demo.surreal.cloud.example" },
    { LUM_DB_URL: "https://demo.surreal.cloud:444" },
    { LUM_DB_URL: "https://user:pass@demo.surreal.cloud" },
    { LUM_DB_URL: "https://demo.surreal.cloud/rpc" },
    { LUM_DB_NAMESPACE: "*" },
    { LUM_DB_DATABASE: "" },
    { LUM_DB_EXPECTED_VERSION: "4.*" },
    { LUM_OIDC_AUDIENCE: "*" },
    { LUM_OIDC_ISSUER: "https://identity.lan.example/realms/master" },
    { LUM_APP_ORIGIN: "http://app.lan.example" },
    { LUM_APP_ORIGIN: "https://identity.lan.example" },
    { LUM_DB_ROOT_USER_FILE: "/synthetic/root" },
    { LUM_DB_USER_FILE: "/old/ambiguous" },
    { LUM_DB_PASSWORD: "synthetic-should-not-leak" },
    { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
  ])
    assert.throws(() => externalSettings({ ...env, ...change }), /external_settings_invalid/);
});

test("refuses version and trust mismatches before sending database credentials", async () => {
  for (const [options, match] of [
    [{ version: "surrealdb-4.1.1" }, /external_version_mismatch/],
    [{ metadata: { jwks_uri: "https://wrong.lan.example/certs" } }, /external_identity_mismatch/],
  ]) {
    const deps = fake(options);
    await assert.rejects(() => connectExternalSurreal(env, deps), match);
    assert.ok(!deps.calls.includes("/signin"));
  }
});

test("rejects broader DB role and absent schema fields", async () => {
  await assert.rejects(
    () => connectExternalSurreal(env, fake({ role: "OWNER" })),
    /external_schema_or_backend_mismatch/,
  );
  await assert.rejects(
    () => connectExternalSurreal(env, fake({ missing: true })),
    /external_schema_mismatch/,
  );
});

test("operator command fails closed without disclosing invalid configuration", () => {
  const run = spawnSync(process.execPath, ["hosted/server/external-check.mjs"], {
    env: { ...env, LUM_DB_URL: "https://synthetic-private.example" },
    encoding: "utf8",
  });
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.equal(run.stderr.trim(), "External database preflight failed: external_settings_invalid");
});

test("Earth Free uses the scoped SDK for both preflight and application queries", async () => {
  const earth = { ...env, LUM_DB_URL: "https://synthetic.surrealdb.earth" };
  const expected = fake();
  const calls = [];
  const driver = {
    async query(sql) {
      calls.push(sql);
      const response = await expected.fetchImpl(env.LUM_DB_URL + "/rpc", {
        redirect: "error",
        headers: { "surreal-ns": "demo", "surreal-db": "projects" },
        body: JSON.stringify({ params: [sql] }),
      });
      return (await response.json()).result.map(({ result }) => result);
    },
  };
  const deps = {
    credentials: expected.credentials,
    async fetchImpl(target, options) {
      assert.notEqual(
        new URL(target).pathname,
        "/signin",
        "Earth must not use legacy JSON sign-in",
      );
      assert.notEqual(new URL(target).pathname, "/rpc", "Earth preflight must use the SDK");
      return expected.fetchImpl(target, options);
    },
    connect(settings) {
      assert.equal(settings.url, earth.LUM_DB_URL);
      assert.equal(settings.namespace, "demo");
      assert.equal(settings.database, "projects");
      return driver;
    },
  };
  assert.equal(await connectExternalSurreal(earth, deps), driver);
  assert.equal(calls[0], "INFO FOR DB;");
  assert.equal(calls.length, 6);
  assert.ok(calls.slice(1).every((sql) => /^INFO FOR TABLE \w+;$/.test(sql)));
});

test("Earth rejects lookalike or credential-bearing origins before I/O", async () => {
  for (const url of [
    "https://synthetic.surrealdb.earth.example",
    "https://synthetic.surrealdb.earth:444",
    "https://user@synthetic.surrealdb.earth",
    "https://synthetic.surrealdb.earth/rpc",
    "https://nested.synthetic.surrealdb.earth",
  ])
    assert.throws(() => externalSettings({ ...env, LUM_DB_URL: url }), /external_settings_invalid/);
});

test("Earth closes the SDK on rejected database permissions", async () => {
  const earth = { ...env, LUM_DB_URL: "https://synthetic.surrealdb.earth" };
  let closed = false;
  await assert.rejects(
    () =>
      connectExternalSurreal(earth, {
        ...fake(),
        connect: () => ({
          query: async () => [{ compatibility: 4, users: { service: "ON DATABASE ROLES VIEWER" } }],
          close: async () => {
            closed = true;
          },
        }),
      }),
    /external_schema_or_backend_mismatch/,
  );
  assert.equal(closed, true);
});
