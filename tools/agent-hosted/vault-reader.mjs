import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { createRequest } from "./lum-hosted.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHILD_KEYS = [
  "PATH",
  "HOME",
  "USERPROFILE",
  "SYSTEMROOT",
  "WINDIR",
  "LANG",
  "LC_ALL",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "LUM_API_URL",
];
function httpsUrl(value) {
  if (typeof value !== "string" || value.length > 2048)
    throw new Error("Missing HTTPS configuration");
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    throw new Error("Invalid HTTPS configuration");
  return url.href.replace(/\/$/, "");
}
async function responseJson(response) {
  if (!response.ok || !response.body) throw new Error("Token exchange failed");
  const stream = response.body.getReader(),
    chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await stream.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 65536) {
        await stream.cancel();
        throw new Error("Token response too large");
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("Token exchange failed");
  }
}
export function childEnvironment(env) {
  return Object.fromEntries(
    CHILD_KEYS.filter((key) => typeof env[key] === "string").map((key) => [key, env[key]]),
  );
}
export async function getAgentToken({
  env = process.env,
  exec = promisify(execFile),
  fetchImpl = fetch,
} = {}) {
  const vault = httpsUrl(env.LUM_VAULT_SERVER);
  const issuer = httpsUrl(env.LUM_AGENT_ISSUER);
  if (!issuer.endsWith("/realms/lum")) throw new Error("Unexpected configured realm");
  httpsUrl(env.LUM_API_URL);
  const client = env.LUM_AGENT_CLIENT_ID,
    item = env.LUM_AGENT_VAULT_ITEM_ID;
  if (
    !/^[a-zA-Z0-9_-]{1,128}$/.test(client ?? "") ||
    !UUID.test(item ?? "") ||
    !env.BW_SESSION ||
    !env.BITWARDENCLI_APPDATA_DIR
  )
    throw new Error("Missing dedicated vault setup");
  const options = { env, timeout: 15000, maxBuffer: 16384, encoding: "utf8", windowsHide: true };
  const { stdout: statusText } = await exec("bw", ["status"], options);
  const status = JSON.parse(statusText);
  if (status.status !== "unlocked" || httpsUrl(status.serverUrl) !== vault)
    throw new Error("Expected dedicated unlocked vault");
  const { stdout } = await exec("bw", ["get", "password", item], options);
  const secret = stdout.replace(/\r?\n$/, "");
  if (!secret || secret.length > 4096 || /[\r\n\u0000]/.test(secret))
    throw new Error("Invalid development credential");
  const response = await fetchImpl(issuer + "/protocol/openid-connect/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: client,
      client_secret: secret,
    }),
    redirect: "error",
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.timeout(15000),
  });
  const result = await responseJson(response);
  if (
    result.token_type?.toLowerCase() !== "bearer" ||
    typeof result.access_token !== "string" ||
    result.access_token.length > 16384 ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(result.access_token) ||
    !Number.isInteger(result.expires_in) ||
    result.expires_in < 1 ||
    result.expires_in > 3600
  )
    throw new Error("Invalid short-lived access token");
  return result.access_token;
}
async function main() {
  const args = process.argv.slice(2);
  if (!args.length || args.includes("--token-stdin"))
    throw new Error("Specify bounded reader arguments");
  createRequest(["--token-stdin", ...args], childEnvironment(process.env));
  const token = await getAgentToken();
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("./lum-hosted.mjs", import.meta.url)), "--token-stdin", ...args],
    {
      env: childEnvironment(process.env),
      stdio: ["pipe", "inherit", "inherit"],
      windowsHide: true,
    },
  );
  child.stdin.on("error", () => {});
  child.stdin.end(token + "\n");
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 1;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(() => {
    process.stderr.write(
      "Vault-backed reader failed. Verify the approved local HTTPS configuration, unlocked dedicated vault, and scoped service account. No credentials were printed.\n",
    );
    process.exitCode = 1;
  });
}
