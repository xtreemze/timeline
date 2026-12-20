#!/usr/bin/env node
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const SHA = /^[a-f0-9]{64}$/;
const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const FIELD = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const COLLECTIONS = new Set([
  "entities",
  "relationships",
  "occurrences",
  "trajectories",
  "places",
  "sources",
  "categories",
  "stories",
]);
const MAX_FILE_BYTES = 56 * 1024;
const MAX_BODY_BYTES = 60 * 1024;
const MAX_TOKEN_BYTES = 16_384;
const OPTIONS = new Set([
  "--project",
  "--revision",
  "--digest",
  "--file",
  "--receipt-file",
  "--max-bytes",
  "--timeout-ms",
]);
const BASE_FIELDS = ["projectKey", "revision", "digest", "interchangeRevision"];
const VALID_FIELDS = [
  ...BASE_FIELDS,
  "valid",
  "verificationRequired",
  "proposalDigest",
  "candidateDigest",
  "candidateInterchangeRevision",
  "operations",
  "receiptExpiresAt",
  "approvalReceipt",
];
const INVALID_FIELDS = [...BASE_FIELDS, "valid", "verificationRequired", "diagnostics"];
const help = `Lūm hosted proposal preview (no write or approval route)
  node tools/agent-hosted/lum-proposal.mjs --project KEY base
  node tools/agent-hosted/lum-proposal.mjs --project KEY preview --revision HOSTED_REV --digest HOSTED_DIGEST --file change.lum-proposal.json
  Optional: --receipt-file PRIVATE_NEW_PATH --token-stdin --max-bytes N --timeout-ms N
Use LUM_API_URL and LUM_ACCESS_TOKEN (or a non-interactive credential pipe).
The preview requires an explicit review grant. Receipts never appear on stdout;
if requested they are written to a new private file for independent owner review.
`;
class ClientError extends Error {}
function fail(message) {
  throw new ClientError(message);
}
function object(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function digest(x) {
  return typeof x === "string" && x.length === 64 && SHA.test(x);
}
function rev(x) {
  return Number.isSafeInteger(x) && x >= 1 && x < Number.MAX_SAFE_INTEGER;
}
function exact(value, fields) {
  return (
    object(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((f) => Object.hasOwn(value, f))
  );
}
function num(value, min, max) {
  if (typeof value !== "string" || value.trim() !== value || !/^\d+$/.test(value))
    fail("Expected a bounded integer.");
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max)
    fail("Integer exceeds its allowed range.");
  return number;
}
function origin(env) {
  let url;
  try {
    url = new URL(env.LUM_API_URL);
  } catch {
    fail("Set LUM_API_URL to the approved HTTPS origin.");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && loopback && env.LUM_ALLOW_LOOPBACK_HTTP === "1"))
  ) {
    fail("HTTPS origin required (explicit loopback HTTP for tests only).");
  }
  return url;
}
function parseArgs(argv, env) {
  let command,
    tokenStdin = false;
  const opts = new Map();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--token-stdin") {
      if (tokenStdin) fail("Duplicate option.");
      tokenStdin = true;
    } else if (OPTIONS.has(arg)) {
      if (opts.has(arg)) fail("Duplicate option.");
      const value = argv[++i];
      if (!value || value.startsWith("--")) fail("Missing option value.");
      opts.set(arg, value);
    } else if (["base", "preview"].includes(arg) && !command) command = arg;
    else fail("Unsupported option or command.");
  }
  const projectKey = opts.get("--project");
  if (
    !command ||
    typeof projectKey !== "string" ||
    projectKey.trim() !== projectKey ||
    !KEY.test(projectKey)
  )
    fail("A valid project key and base/preview command are required.");
  const config = {
    command,
    projectKey,
    tokenStdin,
    url: new URL(
      `/v1/projects/${encodeURIComponent(projectKey)}/proposal/${command === "base" ? "base" : "validate"}`,
      origin(env),
    ),
    maxBytes: num(opts.get("--max-bytes") ?? "24576", 512, 65536),
    timeoutMs: num(opts.get("--timeout-ms") ?? "15000", 20, 120000),
  };
  if (command === "base") {
    if (["--revision", "--digest", "--file", "--receipt-file"].some((k) => opts.has(k)))
      fail("Base does not accept proposal or receipt options.");
  } else {
    config.expectedRevision = num(opts.get("--revision"), 1, Number.MAX_SAFE_INTEGER - 1);
    config.expectedDigest = opts.get("--digest");
    config.file = opts.get("--file");
    config.receiptFile = opts.get("--receipt-file");
    if (
      !digest(config.expectedDigest) ||
      typeof config.file !== "string" ||
      !config.file.endsWith(".lum-proposal.json")
    )
      fail("Preview requires a hosted digest and a local .lum-proposal.json file.");
  }
  return config;
}
function canonical(value, depth = 0) {
  if (depth > 64) fail("Proposal exceeds its nesting budget.");
  if (Array.isArray(value)) return "[" + value.map((v) => canonical(v, depth + 1)).join(",") + "]";
  if (object(value))
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + canonical(value[k], depth + 1))
        .join(",") +
      "}"
    );
  if (typeof value === "number" && !Number.isFinite(value))
    fail("Proposal contains an invalid JSON number.");
  return JSON.stringify(value);
}
async function loadProposal(config) {
  let handle;
  let proposal;
  try {
    handle = await open(
      config.file,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    );
    const details = await handle.stat();
    if (!details.isFile() || details.size > MAX_FILE_BYTES)
      fail("Proposal file exceeds its byte budget or is not a regular file.");
    const buffer = Buffer.alloc(MAX_FILE_BYTES + 1);
    let read = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, read, buffer.length - read, read);
      if (bytesRead === 0) break;
      read += bytesRead;
      if (read > MAX_FILE_BYTES) fail("Proposal file exceeds its byte budget.");
    }
    proposal = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, read)),
    );
  } catch (error) {
    if (error instanceof ClientError) throw error;
    fail("Unable to read a valid bounded local proposal file.");
  } finally {
    await handle?.close();
  }
  // Client-side envelope hygiene only; the server's canonical proposal validator owns semantics.
  if (
    !object(proposal) ||
    proposal.projectKey !== config.projectKey ||
    proposal.format !== "lum-change-proposal" ||
    proposal.version !== 1 ||
    proposal.verificationRequired !== true ||
    !rev(proposal.expectedRevision) ||
    !Array.isArray(proposal.operations) ||
    proposal.operations.length < 1 ||
    proposal.operations.length > 32
  ) {
    fail("Proposal envelope does not match the selected project, version, or operation budget.");
  }
  const body = {
    expectedRevision: config.expectedRevision,
    expectedDigest: config.expectedDigest,
    proposal,
  };
  if (Buffer.byteLength(canonical(body)) > MAX_BODY_BYTES)
    fail("Proposal request exceeds its byte budget.");
  return { body, proposalDigest: createHash("sha256").update(canonical(proposal)).digest("hex") };
}
async function tokenFor(config, env, stdin) {
  let token = env.LUM_ACCESS_TOKEN;
  if (config.tokenStdin) {
    if (token || stdin.isTTY) fail("Choose exactly one noninteractive credential source.");
    const chunks = [];
    let bytes = 0;
    for await (const chunk of stdin) {
      const value = Buffer.from(chunk);
      bytes += value.length;
      if (bytes > MAX_TOKEN_BYTES + 2) fail("Credential input exceeds its byte limit.");
      chunks.push(value);
    }
    token = Buffer.concat(chunks).toString("utf8").trim();
  }
  if (
    typeof token !== "string" ||
    !token ||
    token.trim() !== token ||
    Buffer.byteLength(token) > MAX_TOKEN_BYTES ||
    !/^[A-Za-z0-9._~+/-]+=*$/.test(token)
  )
    fail("Missing or malformed bearer credential.");
  return token;
}
async function responseJson(response, maxBytes) {
  const size = response.headers.get("content-length");
  if (size && Number(size) > maxBytes) {
    await response.body?.cancel();
    fail("Response exceeds byte budget.");
  }
  if (!response.body) fail("No proposal response.");
  const reader = response.body.getReader(),
    chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {}
        fail("Response exceeds byte budget.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    fail("Invalid proposal response JSON.");
  }
}
function checkBase(data, config) {
  if (
    !object(data) ||
    data.projectKey !== config.projectKey ||
    !rev(data.revision) ||
    !digest(data.digest) ||
    !rev(data.interchangeRevision)
  )
    fail("Invalid proposal base response.");
}
function checkPreview(data, config, submitted, status) {
  checkBase(data, config);
  if (
    data.revision !== config.expectedRevision ||
    data.digest !== config.expectedDigest ||
    data.interchangeRevision !== submitted.body.proposal.expectedRevision ||
    data.verificationRequired !== true
  )
    fail("Proposal response does not match its exact base revision.");
  if (status === 422) {
    if (
      !exact(data, INVALID_FIELDS) ||
      data.valid !== false ||
      !Array.isArray(data.diagnostics) ||
      data.diagnostics.length < 1 ||
      data.diagnostics.length > 30 ||
      !data.diagnostics.every((d) => {
        return (
          (exact(d, ["severity", "code"]) || exact(d, ["severity", "code", "path"])) &&
          d.severity === "error" &&
          typeof d.code === "string" &&
          d.code.trim() === d.code &&
          /^[A-Za-z0-9_-]{1,80}$/.test(d.code) &&
          (d.path === undefined ||
            (typeof d.path === "string" &&
              d.path.length <= 160 &&
              (/^\/operations\/\d+(?:\/(?:op|collection|id|record|composerSentence|sourceRefs))?$/.test(
                d.path,
              ) ||
                [
                  "/expectedRevision",
                  "/verificationRequired",
                  "/projectKey",
                  "/format",
                  "/version",
                  "/$schema",
                  "/operations",
                ].includes(d.path))))
        );
      })
    )
      fail("Invalid proposal diagnostic envelope.");
    return;
  }
  if (
    !exact(data, VALID_FIELDS) ||
    data.valid !== true ||
    data.proposalDigest !== submitted.proposalDigest ||
    !digest(data.candidateDigest) ||
    data.candidateInterchangeRevision !== data.interchangeRevision + 1 ||
    typeof data.receiptExpiresAt !== "string" ||
    !Number.isFinite(Date.parse(data.receiptExpiresAt)) ||
    typeof data.approvalReceipt !== "string" ||
    data.approvalReceipt.trim() !== data.approvalReceipt ||
    data.approvalReceipt.length > 4096 ||
    !/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(data.approvalReceipt) ||
    !Array.isArray(data.operations) ||
    data.operations.length !== submitted.body.proposal.operations.length
  )
    fail("Invalid or mismatched proposal preview.");
  for (const [i, operation] of data.operations.entries()) {
    const expected = submitted.body.proposal.operations[i];
    if (
      !exact(operation, [
        "op",
        "collection",
        "id",
        "beforeDigest",
        "afterDigest",
        "changedFields",
      ]) ||
      !["create", "replace", "delete"].includes(operation.op) ||
      operation.op !== expected?.op ||
      !COLLECTIONS.has(operation.collection) ||
      operation.collection !== expected?.collection ||
      typeof operation.id !== "string" ||
      !operation.id.trim() ||
      Buffer.byteLength(operation.id) > 512 ||
      /[\u0000-\u001f\u007f]/.test(operation.id) ||
      operation.id !== (operation.op === "delete" ? expected?.id : expected?.record?.id) ||
      (operation.op === "create"
        ? operation.beforeDigest !== null
        : !digest(operation.beforeDigest)) ||
      (operation.op === "delete"
        ? operation.afterDigest !== null
        : !digest(operation.afterDigest)) ||
      !Array.isArray(operation.changedFields) ||
      operation.changedFields.length > 32 ||
      !operation.changedFields.every(
        (f) => typeof f === "string" && f.trim() === f && FIELD.test(f),
      )
    )
      fail("Invalid proposal operation summary.");
  }
}
async function request(config, token, submitted, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const result = await fetchImpl(config.url, {
      method: config.command === "base" ? "GET" : "POST",
      redirect: "error",
      signal: controller.signal,
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        ...(submitted ? { "content-type": "application/json" } : {}),
      },
      ...(submitted ? { body: JSON.stringify(submitted.body) } : {}),
    });
    if (result.status !== 200 && !(submitted && result.status === 422)) {
      await result.body?.cancel();
      if (result.status === 409)
        fail("Proposal revision conflict (409). Reload base before retrying.");
      fail(`Hosted proposal request failed (HTTP ${result.status}).`);
    }
    const data = await responseJson(result, config.maxBytes);
    if (!submitted) {
      if (!exact(data, BASE_FIELDS)) fail("Invalid proposal base envelope.");
      checkBase(data, config);
    } else checkPreview(data, config, submitted, result.status);
    return data;
  } catch (error) {
    if (controller.signal.aborted) fail("Hosted proposal request timed out.");
    if (error instanceof ClientError) throw error;
    fail("Hosted proposal request failed.");
  } finally {
    clearTimeout(timer);
  }
}
async function storeReceipt(path, data) {
  try {
    await writeFile(
      path,
      JSON.stringify({
        projectKey: data.projectKey,
        revision: data.revision,
        digest: data.digest,
        interchangeRevision: data.interchangeRevision,
        proposalDigest: data.proposalDigest,
        candidateDigest: data.candidateDigest,
        receiptExpiresAt: data.receiptExpiresAt,
        approvalReceipt: data.approvalReceipt,
      }) + "\n",
      { flag: "wx", mode: 0o600 },
    );
  } catch {
    fail("Unable to create the requested new private receipt file.");
  }
}
export async function runCli(
  argv,
  {
    env = process.env,
    stdin = process.stdin,
    stdout = process.stdout,
    stderr = process.stderr,
    fetchImpl = globalThis.fetch,
  } = {},
) {
  if (argv.length === 1 && ["--help", "-h"].includes(argv[0])) {
    stdout.write(help);
    return 0;
  }
  try {
    const config = parseArgs(argv, env);
    const submitted = config.command === "preview" ? await loadProposal(config) : undefined;
    const token = await tokenFor(config, env, stdin);
    const data = await request(config, token, submitted, fetchImpl);
    let output = data;
    if (data.valid === true) {
      if (config.receiptFile) await storeReceipt(config.receiptFile, data);
      const { approvalReceipt: _privateReceipt, ...summary } = data;
      output = { ...summary, receiptSaved: !!config.receiptFile };
    }
    const compact = JSON.stringify(output) + "\n";
    if (Buffer.byteLength(compact) > config.maxBytes) fail("Output exceeds byte budget.");
    stdout.write(compact);
    return data.valid === false ? 2 : 0;
  } catch (error) {
    stderr.write(
      `Lūm proposal preview: ${error instanceof ClientError ? error.message : "Execution failed."}\n`,
    );
    return 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await runCli(process.argv.slice(2));
