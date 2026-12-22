import { readFileSync } from "node:fs";
import { BoundQuery, DateTime, Surreal } from "surrealdb";
import { collectRankedArtifacts, registerExistingArtifacts } from "./ranked-artifacts.mjs";
import { RANKED_LEXICAL_SCHEMA } from "./ranked-retrieval.mjs";
import { configureRankedComponents } from "./ranked-runtime.mjs";
import { assertSchema } from "./schema-metadata.mjs";
import { SEMANTIC_SCHEMA } from "./semantic.mjs";
import { SAFE_NAME, SurrealRepository } from "./surreal.mjs";
import { boundedSdkFetch } from "./surreal-sdk.mjs";

let client;
try {
  const [mode, projectKey, revision, digest, ...extra] = process.argv.slice(2);
  const namespace = process.env.LUM_DB_NAMESPACE;
  const database = process.env.LUM_DB_DATABASE;
  const endpoint = new URL(process.env.LUM_DB_URL);
  const expectedRevision = Number(revision);
  const migration = mode === "schema";
  const revisionArgsValid = migration
    ? revision === undefined && digest === undefined
    : /^[1-9][0-9]*$/.test(revision ?? "") &&
      Number.isSafeInteger(expectedRevision) &&
      /^[a-f0-9]{64}$/.test(digest ?? "");
  if (
    extra.length ||
    !["fulltext", "semantic", "hybrid", "prune", "prune-apply", "schema"].includes(mode) ||
    !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(projectKey ?? "") ||
    !revisionArgsValid ||
    ![namespace, database].every((n) => SAFE_NAME.test(n ?? "")) ||
    !["https:", "wss:"].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    !["/", "/rpc"].includes(endpoint.pathname) ||
    process.stdin.isTTY
  ) {
    throw new Error("ranked_operator_config_invalid");
  }
  endpoint.protocol = "https:";
  endpoint.pathname = "/";
  client = new Surreal({
    streaming: false,
    fetchImpl: boundedSdkFetch(endpoint.origin, fetch, 120000),
  });
  const pruning = mode === "prune" || mode === "prune-apply";
  const rpc = {
    query: (sql, params = {}) => client.query(new BoundQuery(sql, params)).requestTimeout(120000),
    datetime: (value) => new DateTime(value),
  };
  const repository = new SurrealRepository(rpc);
  const components = configureRankedComponents(process.env, rpc, repository);
  if (
    !components?.enabledProjects.includes(projectKey) ||
    (!pruning && !migration && mode !== "fulltext" && !components.semantic)
  )
    throw new Error("ranked_operator_config_invalid");

  const authentication = readFileSync(0, "utf8").trim();
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(authentication) || authentication.length > 8192)
    throw new Error("ranked_operator_token_invalid");
  // One-shot operators use the same TLS host through the stateless HTTP SDK transport.
  await client.connect(endpoint.href, {
    namespace,
    database,
    authentication,
    reconnect: false,
    retry: false,
  });
  if (migration) {
    const [info] = await rpc.query("INFO FOR DB;");
    if (info?.compatibility !== 4) throw new Error("ranked_schema_mismatch");
    const base = readFileSync(new URL("./schema.surql", import.meta.url), "utf8");
    const schema = base + RANKED_LEXICAL_SCHEMA + SEMANTIC_SCHEMA;
    await rpc.query(`BEGIN TRANSACTION;
${schema}
COMMIT TRANSACTION;`);
    await assertSchema(rpc, schema, "ranked_schema_mismatch");
    const registered = await registerExistingArtifacts(rpc, projectKey);
    process.stdout.write(JSON.stringify({ mode, registered }) + "\n");
  } else {
    const head = await repository.loadHead(projectKey);
    if (
      head?.projectKey !== projectKey ||
      head.revision !== expectedRevision ||
      head.digest !== digest
    )
      throw new Error("ranked_revision_conflict");

    const request = { projectKey, expectedRevision, digest };
    const receipt = { revision: expectedRevision, digest, mode };
    if (pruning)
      Object.assign(
        receipt,
        await collectRankedArtifacts(rpc, projectKey, { apply: mode === "prune-apply" }),
      );
    if (!pruning && mode !== "semantic") {
      await rpc.query(RANKED_LEXICAL_SCHEMA);
      const completed = await components.lexical.build(request);
      receipt.lexicalRecords = completed.recordCount;
    }
    if (!pruning && mode !== "fulltext") {
      await rpc.query(SEMANTIC_SCHEMA);
      const completed = await components.semantic.build(request);
      receipt.semanticVectors = completed.vectorCount;
    }
    process.stdout.write(JSON.stringify(receipt) + "\n");
  }
} catch (error) {
  const reason = error?.code ?? error?.message;
  const safe =
    typeof reason === "string" && /^(ranked_|semantic_)[a-z_]{1,60}$/.test(reason)
      ? reason
      : "ranked_operator_failed";
  process.stderr.write(safe + "\n");
  process.exitCode = 1;
} finally {
  if (client?.isConnected) await client.close().catch(() => undefined);
}
