import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { connectExternalSurreal, externalSettings } from "./external-preflight.mjs";
import { createSurrealRpc } from "./surreal.mjs";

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
  drift = false,
  role = "EDITOR",
} = {}) {
  const calls = [];
  const issuer = env.LUM_OIDC_ISSUER;
  const oidc = `${issuer}/protocol/openid-connect`;
  const tables = Object.fromEntries(
    [...schema.matchAll(/^DEFINE TABLE IF NOT EXISTS (\w+) (.+);$/gm)].map(([, name, ddl]) => [
      name,
      `DEFINE TABLE ${name} ${ddl.replace(/^SCHEMAFULL (TYPE .+?) PERMISSIONS/, "$1 SCHEMAFULL PERMISSIONS")}`,
    ]),
  );
  const rpc = (result) => Response.json({ result: [{ status: "OK", result }] });
  return {
    calls,
    connect: createSurrealRpc,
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
      for (const [, kind, name, definition] of schema.matchAll(
        new RegExp(`^DEFINE (FIELD|INDEX) IF NOT EXISTS (\\S+) ON ${table} (.+);$`, "gm"),
      )) {
        details[kind === "FIELD" ? "fields" : "indexes"][name] =
          `DEFINE ${kind} ${name} ON ${table} ${definition}`;
      }
      if (missing) delete details.fields.project_key;
      if (drift && details.indexes.revision_identity)
        details.indexes.revision_identity =
          "DEFINE INDEX revision_identity ON lum_project_revision FIELDS project_key,revision";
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
  assert.equal(deps.calls.filter((call) => call === "/rpc").length, 8);
});

test("Earth is accepted through the same scoped external settings", () => {
  const url = "https://synthetic.surrealdb.earth";
  assert.equal(externalSettings({ ...env, LUM_DB_URL: url }).url, url);
});

test("rejects schema drift behind the expected names", async () => {
  await assert.rejects(
    () => connectExternalSurreal(env, fake({ drift: true })),
    /external_schema_mismatch/,
  );
});

test("secure scope rejects misconfigured or broadened environment before I/O", async () => {
  for (const change of [
    { LUM_DB_URL: "http://demo.aws-euw1.surreal.cloud" },
    { LUM_DB_URL: "https://demo.surreal.cloud.example" },
    { LUM_DB_URL: "https://demo.surrealdb.earth.example" },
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
