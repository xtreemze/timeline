import { readFile } from "node:fs/promises";
import { createServer } from "node:https";
import { authorizeProject, createAuthenticator } from "../auth/index.mjs";
import { databaseConfig, databaseCredentials } from "./config.mjs";
import { configureRankedRetrieval } from "./ranked-runtime.mjs";
import { createHandler } from "./service.mjs";
import { SurrealRepository } from "./surreal.mjs";
import { createSurrealSdk } from "./surreal-sdk.mjs";

function reply(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

export function createRankedLoopbackHandler({
  project,
  repository,
  authenticate,
  authorize,
  ranked,
  onFailure,
}) {
  const handler = createHandler({ repository, authenticate, authorize, ranked, onFailure });
  const prefix = "/v1/projects/" + encodeURIComponent(project);
  return async (req, res) => {
    if (req.url === prefix + "/ranked") return handler(req, res);
    if (req.url === "/healthz" && req.method === "GET") return handler(req, res);
    if (req.url !== prefix + "/ranked-head" || req.method !== "GET")
      return reply(res, 404, { error: "not_found" });
    try {
      const principal = await authenticate(req.headers.authorization);
      await authorize(principal, project, "read");
      await authorize(principal, project, "ranked-read");
      const head = await repository.loadHead(project);
      await authorize(principal, project, "read");
      await authorize(principal, project, "ranked-read");
      if (!head || head.projectKey !== project) return reply(res, 404, { error: "not_found" });
      return reply(res, 200, {
        projectKey: project,
        revision: head.revision,
        digest: head.digest,
      });
    } catch (error) {
      const status = [401, 403].includes(error?.status) ? error.status : 503;
      return reply(res, status, { error: status === 503 ? "service_unavailable" : error.code });
    }
  };
}

async function start() {
  let driver;
  try {
    const env = process.env;
    const project = env.LUM_RANKED_PROJECTS ?? "";
    const port = Number(env.LUM_API_PORT);
    const db = databaseConfig(env);
    if (
      !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(project) ||
      !Number.isInteger(port) ||
      port < 1024 ||
      port > 65535 ||
      env.NODE_TLS_REJECT_UNAUTHORIZED === "0" ||
      !/^https:\/\/[a-z0-9]+\.surrealdb\.earth\/?$/.test(db.url ?? "")
    )
      throw new Error("ranked_loopback_settings_invalid");

    const credentials = await databaseCredentials(env);
    driver = createSurrealSdk({ ...db, ...credentials });
    const [scope] = await driver.query(
      "RETURN { ns: session::ns(), db: session::db(), compatibility: (INFO FOR DB).compatibility, role: (INFO FOR DB).users[$identity] };",
      { identity: credentials.username },
    );
    if (
      scope?.ns !== db.namespace ||
      scope?.db !== db.database ||
      scope?.compatibility !== 4 ||
      !/\bON DATABASE\b.*\bROLES VIEWER(?: DURATION |$)/.test(scope.role ?? "")
    )
      throw new Error("ranked_loopback_requires_database_viewer");

    const repository = new SurrealRepository(driver);
    const authenticate = createAuthenticator({
      issuer: env.LUM_OIDC_ISSUER,
      audience: env.LUM_OIDC_AUDIENCE ?? "lum-api",
    });
    const authorize = (principal, key, action) =>
      authorizeProject(principal, key, action, (identity) => repository.resolveGrant(identity));
    const ranked = configureRankedRetrieval(env, driver, repository);
    const onFailure = (code) => process.stderr.write("Lūm ranked API unavailable: " + code + "\n");
    const server = createServer(
      {
        cert: await readFile(env.LUM_API_TLS_CERT_FILE),
        key: await readFile(env.LUM_API_TLS_KEY_FILE),
        minVersion: "TLSv1.2",
        requestTimeout: 25000,
        headersTimeout: 10000,
        maxHeaderSize: 16384,
      },
      createRankedLoopbackHandler({
        project,
        repository,
        authenticate,
        authorize,
        ranked,
        onFailure,
      }),
    );
    server.listen(port, "127.0.0.1", () =>
      process.stdout.write("Lūm ranked API listening on loopback.\n"),
    );
    server.on("error", () => {
      process.stderr.write("Lūm ranked API listen failed.\n");
      process.exitCode = 1;
    });
    for (const signal of ["SIGINT", "SIGTERM"])
      process.once(signal, () => server.close(() => void driver.close().catch(() => undefined)));
  } catch (error) {
    await driver?.close().catch(() => undefined);
    const code = /^ranked_loopback_[a-z_]+$/.test(error?.message ?? "")
      ? error.message
      : "startup_failed";
    process.stderr.write("Lūm ranked API unavailable: " + code + "\n");
    process.exitCode = 1;
  }
}

if (import.meta.main) await start();
