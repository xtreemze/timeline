import assert from "node:assert/strict";
import { test } from "node:test";
import { childEnvironment, getAgentToken } from "./vault-reader.mjs";

const env = {
  BW_SESSION: "synthetic-session",
  BITWARDENCLI_APPDATA_DIR: "/private/test-vault",
  LUM_VAULT_SERVER: "https://vault.example.invalid",
  LUM_AGENT_ISSUER: "https://auth.example.invalid/realms/lum",
  LUM_AGENT_CLIENT_ID: "synthetic-agent",
  LUM_AGENT_VAULT_ITEM_ID: "56ef20a9-bcc6-496e-8bda-44161427ab22",
  LUM_ACCESS_TOKEN: "old-token",
  LUM_API_URL: "https://app.example.invalid",
};
function mock({ server = env.LUM_VAULT_SERVER, locked = false, failed = false } = {}) {
  const invocations = [];
  return {
    invocations,
    exec: async (file, args) => {
      invocations.push({ file, args });
      return {
        stdout:
          args[0] === "status"
            ? JSON.stringify({ serverUrl: server, status: locked ? "locked" : "unlocked" })
            : "synthetic-client-secret\n",
      };
    },
    fetchImpl: async (url, request) => {
      invocations.push({ url: String(url), request });
      return new Response(
        JSON.stringify({ access_token: "a.b.c", token_type: "Bearer", expires_in: 300 }),
        { status: failed ? 401 : 200 },
      );
    },
  };
}

test("lookup one unlocked vault item and exchange secret without CLI argument or output", async () => {
  const { exec, fetchImpl, invocations } = mock();
  assert.equal(await getAgentToken({ env, exec, fetchImpl }), "a.b.c");
  assert.deepEqual(invocations[0], { file: "bw", args: ["status"] });
  assert.deepEqual(invocations[1], {
    file: "bw",
    args: ["get", "password", env.LUM_AGENT_VAULT_ITEM_ID],
  });
  assert.equal(invocations[2].url, env.LUM_AGENT_ISSUER + "/protocol/openid-connect/token");
  assert.equal(invocations[2].request.redirect, "error");
  assert.equal(invocations[2].request.body.get("grant_type"), "client_credentials");
  assert.equal(invocations[2].request.body.get("client_secret"), "synthetic-client-secret");
});

test("wrong vault server, locked vault, failed exchange and unsafe issuer fail closed", async () => {
  for (const options of [
    { server: "https://wrong.example.invalid" },
    { locked: true },
    { failed: true },
  ]) {
    const { exec, fetchImpl, invocations } = mock(options);
    await assert.rejects(getAgentToken({ env, exec, fetchImpl }));
    if (!options.failed) assert.equal(invocations.length, 1);
  }
  const { exec, fetchImpl, invocations } = mock();
  await assert.rejects(
    getAgentToken({
      env: { ...env, LUM_AGENT_ISSUER: "http://auth.example.invalid/realms/lum" },
      exec,
      fetchImpl,
    }),
  );
  assert.equal(invocations.length, 0);
});

test("reader child has no vault session, old access token or credential item configuration", () => {
  const child = childEnvironment(env);
  assert.equal(child.LUM_API_URL, env.LUM_API_URL);
  for (const key of [
    "BW_SESSION",
    "BITWARDENCLI_APPDATA_DIR",
    "LUM_AGENT_ISSUER",
    "LUM_AGENT_CLIENT_ID",
    "LUM_AGENT_VAULT_ITEM_ID",
    "LUM_VAULT_SERVER",
    "LUM_ACCESS_TOKEN",
  ])
    assert.equal(Object.hasOwn(child, key), false);
});
