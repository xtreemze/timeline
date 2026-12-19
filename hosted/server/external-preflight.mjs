import { readFile } from "node:fs/promises";
import { databaseCredentials } from "./config.mjs";
import { createSurrealRpc } from "./surreal.mjs";
import { createSurrealSdk } from "./surreal-sdk.mjs";

const VERSION = /^4\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/;
const NAME = /^[A-Za-z][A-Za-z0-9_]{0,62}$/;
const CLOUD_ORIGIN = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+surreal\.cloud\/?$/;
const EARTH_ORIGIN = /^https:\/\/[a-z0-9]+\.surrealdb\.earth\/?$/;
const HTTPS_ORIGIN =
  /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

export function externalSettings(env) {
  const {
    LUM_DB_URL: url,
    LUM_DB_NAMESPACE: namespace,
    LUM_DB_DATABASE: database,
    LUM_DB_EXPECTED_VERSION: expectedVersion,
    LUM_OIDC_ISSUER: issuer,
    LUM_OIDC_AUDIENCE: audience,
    LUM_APP_ORIGIN: appOrigin,
    LUM_AUTH_HOST: authHost,
  } = env;
  const earth = EARTH_ORIGIN.test(url ?? "");
  if (
    env.LUM_DB_MODE !== "surreal-cloud" ||
    (!earth && !CLOUD_ORIGIN.test(url ?? "")) ||
    !NAME.test(namespace ?? "") ||
    !NAME.test(database ?? "") ||
    !VERSION.test(expectedVersion ?? "") ||
    audience !== "lum-api" ||
    !HTTPS_ORIGIN.test(appOrigin ?? "") ||
    !HTTPS_ORIGIN.test(`https://${authHost ?? ""}`) ||
    appOrigin === `https://${authHost}` ||
    issuer !== `https://${authHost}/realms/lum` ||
    env.NODE_TLS_REJECT_UNAUTHORIZED === "0" ||
    [
      "LUM_DB_ROOT_USER_FILE",
      "LUM_DB_ROOT_PASSWORD_FILE",
      "LUM_DB_USER_FILE",
      "LUM_DB_PASSWORD_FILE",
      "LUM_DB_USER",
      "LUM_DB_PASSWORD",
      "LUM_DB_TOKEN",
    ].some((key) => env[key] !== undefined) ||
    !env.LUM_DB_BACKEND_USER_FILE?.startsWith("/") ||
    !env.LUM_DB_BACKEND_PASSWORD_FILE?.startsWith("/") ||
    env.LUM_DB_BACKEND_USER_FILE === env.LUM_DB_BACKEND_PASSWORD_FILE
  ) {
    throw new Error("external_settings_invalid");
  }
  return { url, namespace, database, issuer, expectedVersion, earth };
}

async function smallText(url, fetchImpl, limit) {
  const response = await fetchImpl(url, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok || !response.body) throw new Error("external_request_failed");
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error("external_response_too_large");
    }
    chunks.push(value);
  }
}

export async function connectExternalSurreal(
  env = process.env,
  { fetchImpl = fetch, credentials = databaseCredentials, connect } = {},
) {
  const { url, namespace, database, issuer, expectedVersion, earth } = externalSettings(env);
  if (
    (await smallText(new URL("/version", url), fetchImpl, 128)).trim() !==
    `surrealdb-${expectedVersion}`
  )
    throw new Error("external_version_mismatch");

  const metadata = JSON.parse(
    await smallText(new URL(`${issuer}/.well-known/openid-configuration`), fetchImpl, 65536),
  );
  const protocol = `${issuer}/protocol/openid-connect`;
  if (
    metadata.issuer !== issuer ||
    metadata.authorization_endpoint !== `${protocol}/auth` ||
    metadata.token_endpoint !== `${protocol}/token` ||
    metadata.jwks_uri !== `${protocol}/certs` ||
    !Array.isArray(metadata.code_challenge_methods_supported) ||
    !metadata.code_challenge_methods_supported.includes("S256")
  ) {
    throw new Error("external_identity_mismatch");
  }

  const account = await credentials(env);
  if (!NAME.test(account.username ?? "") || account.username.toLowerCase() === "root")
    throw new Error("external_backend_required");
  const settings = { url, namespace, database, ...account, fetchImpl };
  const makeDriver = connect ?? (earth ? createSurrealSdk : createSurrealRpc);
  // Earth uses the same restricted SDK connection for preflight and runtime.
  // Leave the dedicated-cloud JSON probe intact for its existing operators.
  const rpc = earth ? makeDriver(settings) : createSurrealRpc({ ...settings, timeoutMs: 10000 });
  try {
    await verifyExternalSchema(rpc, account.username);
    return earth ? rpc : makeDriver(settings);
  } catch (error) {
    await rpc.close?.().catch(() => undefined);
    throw error;
  }
}

async function verifyExternalSchema(rpc, username) {
  const [info] = await rpc.query("INFO FOR DB;");
  const role = info?.users?.[username];
  if (
    info?.compatibility !== 4 ||
    typeof role !== "string" ||
    !/\bON DATABASE\b.*\bROLES EDITOR(?: DURATION |$)/.test(role)
  ) {
    throw new Error("external_schema_or_backend_mismatch");
  }

  const ddl = await readFile(new URL("./schema.surql", import.meta.url), "utf8");
  const names = [...ddl.matchAll(/^DEFINE TABLE IF NOT EXISTS (\w+) /gm)].map((match) => match[1]);
  if (!names.length) throw new Error("external_schema_mismatch");
  for (const table of names) {
    const type =
      table === "lum_graph_action" ? /\bTYPE RELATION\b.*\bENFORCED\b/ : /\bTYPE NORMAL\b/;
    const definition = info?.tables?.[table];
    if (
      typeof definition !== "string" ||
      !type.test(definition) ||
      !/\bSCHEMAFULL\b/.test(definition) ||
      !/\bPERMISSIONS NONE\b/.test(definition)
    ) {
      throw new Error("external_schema_mismatch");
    }
    const [details] = await rpc.query(`INFO FOR TABLE ${table};`);
    for (const [, kind, name] of ddl.matchAll(
      new RegExp(`^DEFINE (FIELD|INDEX) IF NOT EXISTS (\\w+) ON ${table} `, "gm"),
    )) {
      if (!Object.hasOwn(details?.[kind === "FIELD" ? "fields" : "indexes"] ?? {}, name))
        throw new Error("external_schema_mismatch");
    }
  }
}
