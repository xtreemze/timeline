import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { MemoryRepository } from "../../hosted/server/repository.mjs";
import { createHandler } from "../../hosted/server/service.mjs";
import * as acceptance from "./acceptance.mjs";

const { runAcceptance } = acceptance;

const projectKey = "synthetic-acceptance-20261218-a1b2c3";
const ownerToken = "synthetic-test-owner-token";
const readerToken = "synthetic-test-reader-token";
async function fixture(t, { allowReaderExport = false, corruptExport = false } = {}) {
  const repository = new MemoryRepository();
  const calls = [];
  const handler = createHandler({
    repository,
    authenticate: async (authorization) => {
      if (![ownerToken, readerToken].some((token) => authorization === "Bearer " + token))
        throw Object.assign(new Error("not authenticated"), {
          status: 401,
          code: "unauthenticated",
        });
      return authorization === "Bearer " + ownerToken ? "owner" : "reader";
    },
    authorize: async (identity, key, action) => {
      if (
        key !== projectKey ||
        (identity === "reader" && action !== "read" && !(allowReaderExport && action === "export"))
      ) {
        throw Object.assign(new Error("not authorized"), { status: 403, code: "forbidden" });
      }
    },
  });
  const server = createServer((req, res) => {
    calls.push({ method: req.method, path: req.url });
    return handler(req, res);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const fetchImpl = async (url, init) => {
    const response = await fetch(url, init);
    if (corruptExport && response.ok && init.method === "GET" && url.endsWith("/snapshot")) {
      const body = await response.json();
      body.digest = "0".repeat(64);
      return Response.json(body);
    }
    return response;
  };
  return {
    options: { origin, projectKey, ownerToken, readerToken, fetchImpl, allowLoopbackHttp: true },
    calls,
    repository,
  };
}

test("synthetic acceptance verifies denied scopes, graph reads, CAS, and digest round trip without reading real data", async (t) => {
  const { options, calls, repository } = await fixture(t);
  const result = await runAcceptance(options);
  assert.equal(result.projectKey, projectKey);
  assert.equal(result.finalRevision, 2);
  assert.ok(result.checks.length >= 12);
  assert.match(result.digest, /^[0-9a-f]{64}$/);
  assert.equal((await repository.loadHead(projectKey)).revision, 2);
  assert.ok(calls.every(({ path }) => path.includes(projectKey)));
  assert.equal(JSON.stringify(result).includes(ownerToken), false);
  assert.equal(JSON.stringify(result).includes(readerToken), false);
  await assert.rejects(runAcceptance(options), /project_must_be_absent/);
  assert.equal((await repository.loadHead(projectKey)).revision, 2);
});

test("dangerous reader permission fails before first write", async (t) => {
  const { options, repository } = await fixture(t, { allowReaderExport: true });
  await assert.rejects(runAcceptance(options), /reader_export_denied/);
  assert.equal(await repository.loadHead(projectKey), null);
});

test("acceptance cannot address a non-synthetic project or direct credentials to a URL with path or userinfo", async () => {
  for (const [origin, key] of [
    ["https://lum.example", "velasco-family-master"],
    ["https://lum.example/path", projectKey],
    ["https://name@lum.example", projectKey],
    ["http://lum.example", projectKey],
  ]) {
    await assert.rejects(
      runAcceptance({
        origin,
        projectKey: key,
        ownerToken,
        readerToken,
        fetchImpl: async () => assert.fail("must reject before network"),
      }),
      /invalid_(origin|synthetic_project)/,
    );
  }
});

test("a corrupted export is never certified", async (t) => {
  const { options } = await fixture(t, { corruptExport: true });
  await assert.rejects(runAcceptance(options), /export_digest_mismatch/);
});

test("Vault-backed acceptance requests two distinct service client credentials and keeps both tokens out of logs", async () => {
  const calls = [];
  const env = {
    LUM_API_URL: "https://lum.example",
    LUM_ACCEPTANCE_OWNER_CLIENT_ID: "test-writer",
    LUM_ACCEPTANCE_OWNER_VAULT_ITEM_ID: "00000000-0000-4000-8000-000000000001",
    LUM_ACCEPTANCE_READER_CLIENT_ID: "test-reader",
    LUM_ACCEPTANCE_READER_VAULT_ITEM_ID: "00000000-0000-4000-8000-000000000002",
  };
  const getToken = async ({ env }) => {
    calls.push([env.LUM_AGENT_CLIENT_ID, env.LUM_AGENT_VAULT_ITEM_ID]);
    return env.LUM_AGENT_CLIENT_ID === "test-writer" ? ownerToken : readerToken;
  };
  assert.deepEqual(await acceptance.getAcceptanceTokens(env, "https://lum.example", getToken), {
    ownerToken,
    readerToken,
  });
  assert.deepEqual(
    calls.map((call) => call[0]),
    ["test-writer", "test-reader"],
  );
  await assert.rejects(
    acceptance.getAcceptanceTokens(
      { ...env, LUM_ACCEPTANCE_READER_VAULT_ITEM_ID: env.LUM_ACCEPTANCE_OWNER_VAULT_ITEM_ID },
      "https://lum.example",
      getToken,
    ),
    /distinct_test_clients_required/,
  );
  await assert.rejects(
    acceptance.getAcceptanceTokens(env, "https://different.example", getToken),
    /vault_api_origin_mismatch/,
  );
  assert.equal(calls.length, 2);
});
