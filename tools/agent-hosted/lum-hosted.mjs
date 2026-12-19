#!/usr/bin/env node
import { pathToFileURL } from "node:url";

const KINDS = new Set(["metadata", "search", "record", "neighborhood", "task"]);
const FLAG_OPTIONS = new Set(["--token-stdin"]);
const OPTIONS = new Set([
  "--project",
  "--collection",
  "--text",
  "--id",
  "--entity-id",
  "--depth",
  "--fields",
  "--revision",
  "--cursor",
  "--limit",
  "--max-bytes",
  "--timeout-ms",
]);
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const FIELD = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const RESERVED_FIELDS = new Set([
  "attributes",
  "document",
  "token",
  "accesstoken",
  "password",
  "credential",
  "secret",
  "authorization",
  "blob",
  "binary",
  "base64",
  "storage",
]);
const RESPONSE_FIELDS = new Set(["projectKey", "revision", "digest", "items", "nextCursor"]);
const TOKEN_BYTES = 16_384;
const DEFAULT_LIMIT = 12;
const DEFAULT_MAX_BYTES = 24 * 1024;
const MAX_REQUEST_BYTES = 8 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;

class ClientError extends Error {}

const help = `Lūm hosted agent reader — read-only
Usage:
  node tools/agent-hosted/lum-hosted.mjs --project KEY task --revision N
  node tools/agent-hosted/lum-hosted.mjs --project KEY metadata
  node tools/agent-hosted/lum-hosted.mjs --project KEY search --text TEXT [--collection NAME]
  node tools/agent-hosted/lum-hosted.mjs --project KEY record --collection NAME --id ID [--id ID...]
  node tools/agent-hosted/lum-hosted.mjs --project KEY neighborhood --entity-id ID [--depth 1|2]
Options:
  --revision N --cursor CURSOR --limit N --fields id,title
  --max-bytes N --timeout-ms N --token-stdin
Environment:
  LUM_API_URL (HTTPS origin) and LUM_ACCESS_TOKEN (short-lived access token)
  LUM_ALLOW_LOOPBACK_HTTP=1 permits unencrypted loopback testing only.
No snapshot export, write operations, arbitrary queries, or implicit credential retrieval.
`;

function fail(message) {
  throw new ClientError(message);
}

function boundedInteger(value, min, max, label) {
  if (typeof value !== "string" || value.trim() !== value || !/^\d+$/.test(value))
    fail(`${label} must be an integer.`);
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max)
    fail(`${label} must be between ${min} and ${max}.`);
  return n;
}

function boundedString(value, maxBytes, label) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    Buffer.byteLength(value) > maxBytes ||
    /[\u0000-\u001F\u007F]/.test(value)
  ) {
    fail(`${label} is missing, malformed, or too large.`);
  }
  return value;
}

function identifier(value, label) {
  if (typeof value !== "string" || value.trim() !== value || !IDENTIFIER.test(value))
    fail(`${label} must be a simple stable identifier.`);
  return value;
}

function collectionName(value) {
  if (typeof value !== "string" || value.trim() !== value || !FIELD.test(value))
    fail("Collection must be a top-level name.");
  return value;
}

function fieldSelection(value) {
  const fields = value.split(",");
  if (
    fields.length > 12 ||
    new Set(fields).size !== fields.length ||
    fields.some(
      (field) =>
        field.trim() !== field || !FIELD.test(field) || RESERVED_FIELDS.has(field.toLowerCase()),
    )
  ) {
    fail("Select up to 12 distinct allowed top-level fields.");
  }
  return fields;
}

function parseArguments(argv) {
  const values = new Map();
  const ids = [];
  let kind;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (FLAG_OPTIONS.has(arg)) {
      if (values.has(arg)) fail("Duplicate option.");
      values.set(arg, true);
    } else if (OPTIONS.has(arg)) {
      const value = argv[(i += 1)];
      if (typeof value !== "string" || value.startsWith("--")) fail("Missing option value.");
      if (arg === "--id") {
        ids.push(value);
        if (ids.length > 50) fail("Too many record IDs.");
      } else {
        if (values.has(arg)) fail("Duplicate option.");
        values.set(arg, value);
      }
    } else if (KINDS.has(arg) && !kind) {
      kind = arg;
    } else {
      fail("Unsupported option or query kind. See --help.");
    }
  }
  if (!kind) fail("A read-only query kind is required. See --help.");
  return { kind, values, ids };
}

function apiOrigin(env) {
  let url;
  try {
    url = new URL(env.LUM_API_URL);
  } catch {
    fail("Set LUM_API_URL to the HTTPS origin of the Lūm API.");
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    fail("LUM_API_URL must be an origin without credentials, path, query or fragment.");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && loopback && env.LUM_ALLOW_LOOPBACK_HTTP === "1")
  ) {
    fail("HTTPS is required; HTTP is only available for explicitly enabled loopback tests.");
  }
  return url;
}

/** Fixed read-only route with a provider-neutral bounded request. */
export function createRequest(argv, env = process.env) {
  const { kind, values, ids } = parseArguments(argv);
  const get = (option) => values.get(option);
  const has = (option) => values.has(option);
  const projectKey = identifier(get("--project"), "Project key");
  const url = new URL(
    `/v1/projects/${encodeURIComponent(projectKey)}/${kind === "task" ? "task" : "query"}`,
    apiOrigin(env),
  );
  const limit = boundedInteger(get("--limit") ?? String(DEFAULT_LIMIT), 1, 50, "Limit");
  const maxBytes = boundedInteger(
    get("--max-bytes") ?? String(DEFAULT_MAX_BYTES),
    512,
    65_536,
    "Response bytes",
  );
  const timeoutMs = boundedInteger(
    get("--timeout-ms") ?? String(DEFAULT_TIMEOUT_MS),
    20,
    120_000,
    "Timeout",
  );
  if (kind === "task") {
    if (
      !has("--revision") ||
      ids.length ||
      [...values.keys()].some(
        (flag) =>
          !["--project", "--revision", "--max-bytes", "--timeout-ms", "--token-stdin"].includes(
            flag,
          ),
      )
    )
      fail("Task views require the pinned revision and do not accept selectors.");
    const expectedRevision = boundedInteger(
      get("--revision"),
      1,
      Number.MAX_SAFE_INTEGER,
      "Revision",
    );
    return {
      url,
      projectKey,
      body: { kind, limit: 16, expectedRevision },
      maxBytes,
      timeoutMs,
      tokenStdin: has("--token-stdin"),
    };
  }
  const body = { kind, limit };

  if (has("--collection")) {
    if (!["search", "record"].includes(kind))
      fail("Collection is only supported for search or record.");
    body.collection = collectionName(get("--collection"));
  }
  if (kind === "record" && !body.collection) fail("Record queries require a collection.");
  if (ids.length) {
    if (kind !== "record") fail("IDs are only supported for record queries.");
    if (ids.length > limit || new Set(ids).size !== ids.length)
      fail("Record IDs must be distinct and fit the limit.");
    body.ids = ids.map((id) => boundedString(id, 256, "Record ID"));
  } else if (kind === "record") {
    fail("Record queries require at least one ID.");
  }
  if (has("--fields")) {
    if (kind === "metadata") fail("Field selection is not supported for metadata.");
    body.fields = fieldSelection(get("--fields"));
  }
  if (has("--revision"))
    body.expectedRevision = boundedInteger(
      get("--revision"),
      0,
      Number.MAX_SAFE_INTEGER,
      "Revision",
    );
  if (has("--cursor")) body.cursor = boundedString(get("--cursor"), 2_048, "Cursor");
  if (has("--text")) {
    if (kind !== "search") fail("Text is only supported for search queries.");
    body.text = boundedString(get("--text"), 1_024, "Search text");
  } else if (kind === "search") {
    fail("Search queries require text.");
  }
  if (kind === "neighborhood") {
    body.entityId = boundedString(get("--entity-id"), 256, "Entity ID");
    if (has("--depth")) body.depth = boundedInteger(get("--depth"), 1, 2, "Depth");
  } else if (has("--entity-id") || has("--depth")) {
    fail("Entity ID and depth are only supported for neighborhood queries.");
  }
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_REQUEST_BYTES)
    fail("Request exceeds its byte budget.");
  return { url, projectKey, body, maxBytes, timeoutMs, tokenStdin: has("--token-stdin") };
}

function bearerCredential(token) {
  if (
    typeof token !== "string" ||
    !token ||
    token.trim() !== token ||
    Buffer.byteLength(token) > TOKEN_BYTES ||
    !/^[A-Za-z0-9._~+/-]+=*$/.test(token)
  ) {
    fail("Missing or malformed bearer credential.");
  }
  return token;
}

async function cancelBody(body) {
  try {
    await body?.cancel();
  } catch {
    // Cleanup must not reveal transport diagnostics or mask the intended error.
  }
}

async function readBoundedBody(response, budget) {
  const length = response.headers.get("content-length");
  if (length && /^\d+$/.test(length) && Number(length) > budget) {
    await cancelBody(response.body);
    fail("Response exceeds byte budget. Reduce limit or select narrower fields.");
  }
  if (!response.body) fail("Hosted API returned an empty response.");
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > budget) {
        try {
          await reader.cancel();
        } catch {
          // Limit violation takes priority over cleanup failure.
        }
        fail("Response exceeds byte budget. Reduce limit or select narrower fields.");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

function validateResponse(data, req) {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).some((key) => !RESPONSE_FIELDS.has(key)) ||
    data.projectKey !== req.projectKey ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 0 ||
    typeof data.digest !== "string" ||
    data.digest.length !== 64 ||
    !/^[a-f0-9]{64}$/.test(data.digest) ||
    !Array.isArray(data.items) ||
    data.items.length > req.body.limit ||
    (req.body.kind === "task" && data.nextCursor !== null) ||
    data.items.some((item) => !item || typeof item !== "object" || Array.isArray(item)) ||
    !(
      data.nextCursor === null ||
      (typeof data.nextCursor === "string" &&
        data.nextCursor.trim().length > 0 &&
        Buffer.byteLength(data.nextCursor) <= 2_048 &&
        !/[\u0000-\u001F\u007F]/.test(data.nextCursor))
    )
  ) {
    fail("Hosted API returned an invalid or unbounded query envelope.");
  }
  if (req.body.expectedRevision !== undefined && data.revision !== req.body.expectedRevision) {
    fail("Hosted revision does not match the requested revision. Reload metadata before retrying.");
  }
  if (Buffer.byteLength(JSON.stringify(data)) + 1 > req.maxBytes) {
    fail("Output exceeds byte budget. Reduce limit or select narrower fields.");
  }
  return data;
}

/** One bounded HTTP request. No implicit pagination, retries, or credential acquisition. */
export async function queryHostedProject(req, token, fetchImpl = globalThis.fetch) {
  const credential = bearerCredential(token);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.timeoutMs);
  try {
    const result = await fetchImpl(req.url, {
      method: req.body.kind === "task" ? "GET" : "POST",
      redirect: "error",
      signal: controller.signal,
      headers: {
        authorization: `Bearer ${credential}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      ...(req.body.kind === "task" ? {} : { body: JSON.stringify(req.body) }),
    });
    if (!result.ok) {
      await cancelBody(result.body);
      if (result.status === 409)
        fail("Hosted project revision conflict (409). Reload metadata before retrying.");
      fail(`Hosted query failed (HTTP ${result.status}).`);
    }
    const raw = await readBoundedBody(result, req.maxBytes);
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      fail("Hosted API returned invalid JSON.");
    }
    return validateResponse(data, req);
  } catch (error) {
    if (controller.signal.aborted) fail("Hosted query timed out.");
    if (error instanceof ClientError) throw error;
    fail("Hosted query transport failed.");
  } finally {
    clearTimeout(timer);
  }
}

async function readCredentialFromStdin(stdin) {
  if (stdin.isTTY) fail("--token-stdin requires a noninteractive credential pipe.");
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stdin) {
    const value = Buffer.from(chunk);
    bytes += value.length;
    if (bytes > TOKEN_BYTES + 2) fail("Bearer credential input exceeds the byte limit.");
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8").trim();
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
    const req = createRequest(argv, env);
    if (req.tokenStdin && env.LUM_ACCESS_TOKEN) fail("Choose exactly one credential source.");
    const token = req.tokenStdin ? await readCredentialFromStdin(stdin) : env.LUM_ACCESS_TOKEN;
    const data = await queryHostedProject(req, token, fetchImpl);
    stdout.write(`${JSON.stringify(data)}\n`);
    return 0;
  } catch (error) {
    stderr.write(
      `Lūm hosted reader: ${error instanceof ClientError ? error.message : "Execution failed."}\n`,
    );
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runCli(process.argv.slice(2));
}
