import { createServer } from "node:http";
import { authorizeProject, createAuthenticator } from "../auth/index.mjs";
import { databaseConfig, databaseCredentials } from "./config.mjs";
import { createHandler } from "./service.mjs";
import { createSurrealRpc, SurrealRepository } from "./surreal.mjs";

try {
  const repository = new SurrealRepository(
    createSurrealRpc({ ...databaseConfig(), ...(await databaseCredentials()) }),
  );
  const authenticate = createAuthenticator({
    issuer: process.env.LUM_OIDC_ISSUER,
    audience: process.env.LUM_OIDC_AUDIENCE ?? "lum-api",
  });
  const handler = createHandler({
    defaultProjectKey: process.env.LUM_DEFAULT_PROJECT_KEY,
    repository,
    authenticate,
    authorize: (principal, key, action) =>
      authorizeProject(principal, key, action, (identity) => repository.resolveGrant(identity)),
    onFailure: (code) => process.stderr.write("Lūm API unavailable: " + code + "\n"),
  });
  const port = Number(process.env.LUM_API_PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid API port");
  const server = createServer(
    { requestTimeout: 150000, headersTimeout: 10000, maxHeaderSize: 32768 },
    handler,
  );
  await repository.health();
  server.listen(port, "0.0.0.0", () => process.stdout.write("Lūm hosted API listening.\n"));
  server.on("error", () => {
    process.stderr.write("Lūm API listen failed.\n");
    process.exitCode = 1;
  });
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close());
} catch {
  process.stderr.write(
    "Lūm hosted API failed to start. Check mounted configuration, schema and connectivity.\n",
  );
  process.exitCode = 1;
}
