#!/usr/bin/env node
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { documentDigest } from "../../hosted/server/service.mjs";
import {
  createEmptyProjectInterchange,
  validateProjectInterchange,
} from "../../src/application/project-interchange.ts";
import { getAgentToken } from "../../tools/agent-hosted/vault-reader.mjs";

const SYNTHETIC_KEY = /^synthetic-acceptance-[0-9]{8}-[a-z0-9]{6,24}$/;
const HEX_DIGEST = /^[a-f0-9]{64}$/;
function expect(condition, code) {
  if (!condition) throw new Error(code);
}
function validatedOrigin(input, loopback = false) {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error("invalid_origin");
  }
  expect(
    url.origin === input &&
      !url.username &&
      !url.password &&
      (url.protocol === "https:" ||
        (loopback && url.protocol === "http:" && url.hostname === "127.0.0.1")),
    "invalid_origin",
  );
  return url.origin;
}
function tokenValue(token) {
  return typeof token === "string" && /^[A-Za-z0-9._~-]{12,16384}$/.test(token);
}
export function syntheticFixture(projectKey) {
  expect(SYNTHETIC_KEY.test(projectKey), "invalid_synthetic_project");
  const document = JSON.parse(
    createEmptyProjectInterchange({
      projectKey,
      savedAt: "2026-01-01T12:00:00.000Z",
    }),
  );
  document.project.entities = [
    {
      id: "synthetic-alice",
      type: "person",
      name: "Synthetic Alice",
      alternateNames: [],
      sourceIds: [],
      attributes: { private: "excluded from query" },
    },
    {
      id: "synthetic-bob",
      type: "person",
      name: "Synthetic Bob",
      alternateNames: [],
      sourceIds: [],
      attributes: {},
    },
  ];
  document.project.relationships = [
    {
      id: "synthetic-meeting",
      subjectId: "synthetic-alice",
      objectId: "synthetic-bob",
      predicate: "meets",
      itemIds: [],
      sourceIds: [],
      confidence: null,
      time: null,
      attributes: {},
    },
  ];
  document.project.sources = [
    {
      id: "synthetic-source",
      kind: "document",
      title: "Synthetic receipt",
      note: "Fictional acceptance fixture only.",
      attributes: {},
    },
  ];
  expect(validateProjectInterchange(JSON.stringify(document)).valid, "invalid_synthetic_fixture");
  return document;
}
async function readJson(response, code) {
  const maxBytes = 256 * 1024;
  expect(response.body && Number(response.headers.get("content-length") ?? 0) <= maxBytes, code);
  const chunks = [];
  let length = 0;
  try {
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      expect(length <= maxBytes, code);
      chunks.push(Buffer.from(chunk));
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error(code);
  }
}

// Never uses a real case project. An explicit fresh synthetic key is needed
// per execution; a partial run is left for operator inspection, not overwritten.
export async function runAcceptance({
  origin,
  projectKey,
  ownerToken,
  readerToken,
  fetchImpl = fetch,
  allowLoopbackHttp = false,
}) {
  expect(
    typeof projectKey === "string" && SYNTHETIC_KEY.test(projectKey),
    "invalid_synthetic_project",
  );
  const base = validatedOrigin(origin, allowLoopbackHttp);
  expect(
    tokenValue(ownerToken) && tokenValue(readerToken) && ownerToken !== readerToken,
    "invalid_distinct_test_tokens",
  );
  const checks = [];
  async function request(code, key, route, method, token, body, status, json = false) {
    let response;
    const url = base + "/v1/projects/" + encodeURIComponent(key) + "/" + route;
    try {
      response = await fetchImpl(url, {
        method,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: {
          ...(token ? { authorization: "Bearer " + token } : {}),
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new Error(code + "_transport_failed");
    }
    expect(response.status === status, code + "_unexpected_status_" + response.status);
    checks.push(code);
    if (!json) {
      await response.body?.cancel();
      return null;
    }
    return readJson(response, code + "_invalid_response");
  }
  const doc = syntheticFixture(projectKey);
  const digest = documentDigest(doc);
  const put = { expectedRevision: 0, document: doc };
  const deniedKey = projectKey + "-not-granted";
  const meta = { kind: "metadata" };
  await request("anonymous_denied", projectKey, "query", "POST", null, meta, 401);
  await request("reader_export_denied", projectKey, "snapshot", "GET", readerToken, undefined, 403);
  await request("reader_write_denied", projectKey, "snapshot", "PUT", readerToken, put, 403);
  await request("reader_cross_project_denied", deniedKey, "query", "POST", readerToken, meta, 403);
  await request("owner_cross_project_denied", deniedKey, "query", "POST", ownerToken, meta, 403);
  await request(
    "project_must_be_absent",
    projectKey,
    "snapshot",
    "GET",
    ownerToken,
    undefined,
    404,
  );
  await request("reader_grant_exists", projectKey, "query", "POST", readerToken, meta, 404);
  const saved = await request(
    "publish_synthetic",
    projectKey,
    "snapshot",
    "PUT",
    ownerToken,
    put,
    200,
    true,
  );
  expect(
    saved.projectKey === projectKey &&
      saved.revision === 1 &&
      saved.digest === digest &&
      documentDigest(saved.document) === digest,
    "initial_digest_mismatch",
  );
  const exported = await request(
    "export_synthetic",
    projectKey,
    "snapshot",
    "GET",
    ownerToken,
    undefined,
    200,
    true,
  );
  expect(
    exported.projectKey === projectKey &&
      exported.revision === 1 &&
      exported.digest === digest &&
      documentDigest(exported.document) === digest,
    "export_digest_mismatch",
  );
  const query = await request(
    "metadata",
    projectKey,
    "query",
    "POST",
    readerToken,
    { ...meta, expectedRevision: 1 },
    200,
    true,
  );
  expect(
    query.projectKey === projectKey &&
      query.revision === 1 &&
      query.digest === digest &&
      query.items?.some((item) => item.collection === "entities" && item.count === 2) &&
      !Object.hasOwn(query, "document"),
    "metadata_mismatch",
  );
  const records = await request(
    "keyword_search",
    projectKey,
    "query",
    "POST",
    readerToken,
    {
      kind: "search",
      collection: "entities",
      text: "Synthetic Alice",
      expectedRevision: 1,
      limit: 1,
    },
    200,
    true,
  );
  expect(
    records.revision === 1 &&
      records.digest === digest &&
      records.items?.length === 1 &&
      records.items[0].id === "synthetic-alice" &&
      !Object.hasOwn(records.items[0].fields ?? {}, "attributes"),
    "bounded_record_mismatch",
  );
  const graph = await request(
    "graph_neighborhood",
    projectKey,
    "query",
    "POST",
    readerToken,
    { kind: "neighborhood", entityId: "synthetic-alice", depth: 1, expectedRevision: 1 },
    200,
    true,
  );
  expect(
    graph.revision === 1 &&
      graph.digest === digest &&
      ["synthetic-bob", "synthetic-meeting"].every((id) =>
        graph.items?.some((item) => item.id === id),
      ),
    "graph_mismatch",
  );
  await request("stale_write_denied", projectKey, "snapshot", "PUT", ownerToken, put, 409);
  const invalid = structuredClone(doc);
  invalid.project.relationships[0].objectId = "synthetic-absent";
  await request(
    "invalid_graph_denied",
    projectKey,
    "snapshot",
    "PUT",
    ownerToken,
    { expectedRevision: 1, document: invalid },
    422,
  );
  doc.project.entities[0].name = "Synthetic Alice updated";
  const nextDigest = documentDigest(doc);
  const updated = await request(
    "conditional_update",
    projectKey,
    "snapshot",
    "PUT",
    ownerToken,
    { expectedRevision: 1, document: doc },
    200,
    true,
  );
  expect(
    updated.revision === 2 &&
      updated.digest === nextDigest &&
      documentDigest(updated.document) === nextDigest,
    "updated_digest_mismatch",
  );
  await request(
    "stale_query_denied",
    projectKey,
    "query",
    "POST",
    readerToken,
    { ...meta, expectedRevision: 1 },
    409,
  );
  const final = await request(
    "final_export",
    projectKey,
    "snapshot",
    "GET",
    ownerToken,
    undefined,
    200,
    true,
  );
  expect(
    final.revision === 2 &&
      final.digest === nextDigest &&
      HEX_DIGEST.test(final.digest) &&
      documentDigest(final.document) === nextDigest,
    "final_digest_mismatch",
  );
  return { projectKey, finalRevision: 2, digest: nextDigest, checks };
}

export async function getAcceptanceTokens(env, origin, getToken = getAgentToken) {
  expect(validatedOrigin(env.LUM_API_URL) === origin, "vault_api_origin_mismatch");
  const owner = env.LUM_ACCEPTANCE_OWNER_CLIENT_ID;
  const reader = env.LUM_ACCEPTANCE_READER_CLIENT_ID;
  const ownerItem = env.LUM_ACCEPTANCE_OWNER_VAULT_ITEM_ID;
  const readerItem = env.LUM_ACCEPTANCE_READER_VAULT_ITEM_ID;
  expect(
    owner &&
      reader &&
      ownerItem &&
      readerItem &&
      owner !== reader &&
      ownerItem.toLowerCase() !== readerItem.toLowerCase(),
    "distinct_test_clients_required",
  );
  expect(
    [owner, reader].every((client) => /^[-a-zA-Z0-9_]{1,128}$/.test(client)) &&
      [ownerItem, readerItem].every((item) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item),
      ),
    "invalid_test_client_configuration",
  );
  try {
    const ownerToken = await getToken({
      env: { ...env, LUM_AGENT_CLIENT_ID: owner, LUM_AGENT_VAULT_ITEM_ID: ownerItem },
    });
    const readerToken = await getToken({
      env: { ...env, LUM_AGENT_CLIENT_ID: reader, LUM_AGENT_VAULT_ITEM_ID: readerItem },
    });
    return { ownerToken, readerToken };
  } catch {
    throw new Error("test_token_exchange_failed");
  }
}
async function tokenFile(path) {
  let handle;
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = await handle.stat();
    expect(
      stat.isFile() && stat.uid === process.getuid() && !(stat.mode & 0o077) && stat.size <= 16385,
      "invalid_test_token_file",
    );
    const buffer = Buffer.alloc(16386);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    expect(bytesRead <= 16385, "invalid_test_token_file");
    const token = buffer
      .subarray(0, bytesRead)
      .toString("utf8")
      .replace(/\r?\n$/, "");
    expect(tokenValue(token), "invalid_test_token_file");
    return token;
  } catch {
    throw new Error("invalid_test_token_file");
  } finally {
    await handle?.close();
  }
}
async function main() {
  const { values } = parseArgs({
    options: {
      origin: { type: "string" },
      project: { type: "string" },
      "owner-token-file": { type: "string" },
      "reader-token-file": { type: "string" },
      vault: { type: "boolean" },
      execute: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
    strict: true,
    allowPositionals: false,
  });
  if (values.help) {
    console.log(
      "Usage: node infra/local/acceptance.mjs --origin https://<local-app-host> --project synthetic-acceptance-YYYYMMDD-<random> (--vault | --owner-token-file /private/owner --reader-token-file /private/reader) --execute",
    );
    return;
  }
  expect(values.execute, "explicit_execute_required");
  expect(SYNTHETIC_KEY.test(values.project ?? ""), "invalid_synthetic_project");
  validatedOrigin(values.origin);
  expect(
    values.vault
      ? !values["owner-token-file"] && !values["reader-token-file"]
      : values["owner-token-file"] && values["reader-token-file"],
    "choose_one_test_token_source",
  );
  const tokens = values.vault
    ? await getAcceptanceTokens(process.env, values.origin)
    : {
        ownerToken: await tokenFile(values["owner-token-file"]),
        readerToken: await tokenFile(values["reader-token-file"]),
      };
  const result = await runAcceptance({
    origin: values.origin,
    projectKey: values.project,
    ...tokens,
  });
  console.log(JSON.stringify(result));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    // Don't print raw request bodies, URL parse errors or stack traces, even for
    // malformed operator arguments. Only the script's fixed failure labels are safe.
    const msg = error?.message;
    console.error(
      typeof msg === "string" && /^[a-z0-9_]{1,100}$/.test(msg) ? msg : "acceptance_failed",
    );
    process.exitCode = 1;
  });
}
