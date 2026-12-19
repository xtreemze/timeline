import { readFileSync } from "node:fs";
import { BoundQuery, DateTime, Surreal } from "surrealdb";
import { RANKED_LEXICAL_SCHEMA } from "./ranked-retrieval.mjs";
import { configureRankedComponents } from "./ranked-runtime.mjs";
import { SEMANTIC_SCHEMA } from "./semantic.mjs";
import { SAFE_NAME, SurrealRepository } from "./surreal.mjs";

const client = new Surreal({ streaming: false });
try {
  const [mode, projectKey, revision, digest, ...extra] = process.argv.slice(2);
  const namespace = process.env.LUM_DB_NAMESPACE;
  const database = process.env.LUM_DB_DATABASE;
  const endpoint = new URL(process.env.LUM_DB_URL);
  const expectedRevision = Number(revision);
  if (
    extra.length ||
    !["fulltext", "semantic", "hybrid"].includes(mode) ||
    !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(projectKey ?? "") ||
    !/^[1-9][0-9]*$/.test(revision ?? "") ||
    !Number.isSafeInteger(expectedRevision) ||
    !/^[a-f0-9]{64}$/.test(digest ?? "") ||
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
  const rpc = {
    query: (sql, params = {}) => client.query(new BoundQuery(sql, params)).requestTimeout(120000),
    datetime: (value) => new DateTime(value),
  };
  const repository = new SurrealRepository(rpc);
  const components = configureRankedComponents(process.env, rpc, repository);
  if (
    !components?.enabledProjects.includes(projectKey) ||
    (mode !== "fulltext" && !components.semantic)
  )
    throw new Error("ranked_operator_config_invalid");

  const authentication = readFileSync(0, "utf8").trim();
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(authentication) || authentication.length > 8192)
    throw new Error("ranked_operator_token_invalid");
  // One-shot operators use the same TLS host through the stateless HTTP SDK transport.
  endpoint.protocol = "https:";
  endpoint.pathname = "/";
  await client.connect(endpoint.href, {
    namespace,
    database,
    authentication,
    reconnect: false,
    retry: false,
  });
  const head = await repository.loadHead(projectKey);
  if (
    head?.projectKey !== projectKey ||
    head.revision !== expectedRevision ||
    head.digest !== digest
  )
    throw new Error("ranked_revision_conflict");

  const request = { projectKey, expectedRevision, digest };
  const receipt = { revision: expectedRevision, digest, mode };
  if (mode !== "semantic") {
    await rpc.query(RANKED_LEXICAL_SCHEMA);
    const completed = await components.lexical.build(request);
    receipt.lexicalRecords = completed.recordCount;
  }
  if (mode !== "fulltext") {
    await rpc.query(SEMANTIC_SCHEMA);
    const completed = await components.semantic.build(request);
    receipt.semanticVectors = completed.vectorCount;
  }
  process.stdout.write(JSON.stringify(receipt) + "\n");
} catch (error) {
  const reason = error?.code ?? error?.message;
  const safe =
    typeof reason === "string" && /^(ranked_|semantic_)[a-z_]{1,60}$/.test(reason)
      ? reason
      : "ranked_operator_failed";
  process.stderr.write(safe + "\n");
  process.exitCode = 1;
} finally {
  if (client.isConnected) await client.close().catch(() => undefined);
}
